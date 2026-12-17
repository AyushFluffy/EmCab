/**
 * Paying for a completed trip.
 * - Card and netbanking: test mode only (PAYMENT_MODE=test). Nothing is charged and the card number never
 *   reaches the server: the browser checks it and sends only the brand and last 4 digits.
 * - UPI: the citizen pays with the EmCab QR code in their UPI app, types the 12-digit UPI reference (UTR),
 *   and an admin checks it against the account before marking it paid.
 */
const router = require('express').Router();
const crypto = require('crypto');
const config = require('../config/env');
const { query, one } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { HttpError, ah, optStr } = require('../utils');

const BANKS = ['State Bank of India', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'Punjab National Bank', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India', 'IDFC FIRST Bank'];
const BRANDS = ['visa', 'mastercard', 'rupay', 'amex', 'card'];
const testMode = () => config.paymentMode === 'test';

router.use(requireAuth);

router.get('/options', (req, res) => res.json({
  test_mode: testMode(), banks: BANKS, upi: { upi_id: config.upiId || null, payee: config.upiPayee, qr: '/upi-qr.jpg' },
}));

/** The citizen's completed, unpaid trip and the amount due. */
async function payable(req) {
  const b = await one(
    `SELECT b.id, b.citizen_id, b.status, i.total FROM bookings b LEFT JOIN invoices i ON i.booking_id = b.id WHERE b.id = ?`,
    [Number(req.body.booking_id)]
  );
  if (!b || b.citizen_id !== req.user.id) throw new HttpError(404, 'Booking not found');
  if (b.status !== 'completed' || b.total == null) throw new HttpError(409, 'You can pay once the trip is completed');
  const done = await one(`SELECT status FROM payments WHERE booking_id = ? AND status IN ('paid','verifying') LIMIT 1`, [b.id]);
  if (done) throw new HttpError(409, done.status === 'paid' ? 'This trip is already paid' : 'Your UPI payment is being checked');
  return b;
}

async function record(b, req, fields) {
  const r = await query('INSERT INTO payments SET ?', [{ booking_id: b.id, citizen_id: req.user.id, amount: b.total, ...fields }]);
  return one('SELECT * FROM payments WHERE id = ?', [r.insertId]);
}
const testRef = () => `TEST-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

router.post('/card', ah(async (req, res) => {
  if (!testMode()) throw new HttpError(503, 'Card payments need a payment gateway account. Pay by UPI for now.');
  const b = await payable(req);
  const last4 = String(req.body.last4 || '');
  const brand = BRANDS.includes(req.body.brand) ? req.body.brand : 'card';
  if (!/^\d{4}$/.test(last4)) throw new HttpError(400, 'Card details are incomplete');
  // Test cards: any valid number works, except one ending in 0002 (e.g. 4000 0000 0000 0002), which is declined.
  const ok = last4 !== '0002';
  const payment = await record(b, req, { method: 'card', status: ok ? 'paid' : 'failed', reference: testRef(), card_brand: brand, card_last4: last4, is_test: 1 });
  if (!ok) throw new HttpError(402, 'Card declined by the bank (test card ending 0002). Try another card.');
  res.status(201).json({ payment });
}));

router.post('/netbanking', ah(async (req, res) => {
  if (!testMode()) throw new HttpError(503, 'Netbanking needs a payment gateway account. Pay by UPI for now.');
  const b = await payable(req);
  if (!BANKS.includes(req.body.bank)) throw new HttpError(400, 'Choose your bank');
  const ok = req.body.approved === true;
  const payment = await record(b, req, { method: 'netbanking', status: ok ? 'paid' : 'failed', reference: testRef(), bank: req.body.bank, is_test: 1 });
  if (!ok) throw new HttpError(402, 'The payment was cancelled at the bank. No money was taken.');
  res.status(201).json({ payment });
}));

router.post('/upi', ah(async (req, res) => {
  const b = await payable(req);
  const utr = optStr(req.body.utr, 20)?.replace(/\s/g, '');
  if (!utr || !/^\d{12}$/.test(utr)) throw new HttpError(400, 'Enter the 12-digit UPI reference number (UTR) from your UPI app');
  if (await one(`SELECT id FROM payments WHERE method = 'upi' AND reference = ? AND status <> 'rejected'`, [utr])) {
    throw new HttpError(409, 'This UPI reference has already been used');
  }
  res.status(201).json({ payment: await record(b, req, { method: 'upi', status: 'verifying', reference: utr }) });
}));

module.exports = { payments: router, BANKS };
