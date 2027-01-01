/**
 * Medicine delivery. Patients: send a prescription, accept the price, receive.
 * Pharmacies (/pharmacy/...): check the prescription, set the price, send a rider, enter the delivery code.
 * EmCab takes no payment here: the patient pays the pharmacy's rider by cash or UPI.
 */
const router = require('express').Router();
const crypto = require('crypto');
const config = require('../config/env');
const { query, one, transaction } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { HttpError, ah, lat, lng, optStr } = require('../utils');
const { parsePhoto } = require('../services/photo');
const { phoneOrNull } = require('../services/medical');
const { round2 } = require('../services/pricing');
const { ACTIVE, COLS, FROM, getOrder, forCitizen, forPharmacy, notifyId, nearby, assignNext, passOn } = require('../services/medicines');

const MAX_PRESCRIPTION = 1.5 * 1024 * 1024;
const MAX_TRIES = 5;

router.use(requireAuth);

/** Change an order only if it is still in one of `from`, so two people can't act on it at once. */
async function move(id, from, fields, extraSql = '') {
  const r = await query(`UPDATE medicine_orders SET ?${extraSql} WHERE id = ? AND status IN (?)`, [fields, id, from]);
  if (!r.affectedRows) throw new HttpError(409, 'This order has changed. Refresh to see its latest state.');
  return notifyId(id);
}

// ---------- patient ----------
async function mine(req) {
  const o = await getOrder(req.params.id);
  if (!o || o.citizen_id !== req.user.id) throw new HttpError(404, 'Order not found');
  return o;
}

router.get('/', ah(async (req, res) => {
  const rows = await query(`SELECT ${COLS} ${FROM} WHERE o.citizen_id = ? ORDER BY o.id DESC LIMIT 30`, [req.user.id]);
  res.json({
    orders: rows.map(forCitizen), target_min: config.medTargetMin, delivery_fee: config.medDeliveryFee, radius_km: config.medRadiusKm,
  });
}));

/** How many open pharmacies can reach this point, so people know before they upload anything. */
router.get('/availability', ah(async (req, res) => {
  const list = await nearby(lat(req.query.lat), lng(req.query.lng));
  res.json({ pharmacies: list.length, nearest_km: list.length ? round2(list[0].km) : null });
}));

router.post('/', ah(async (req, res) => {
  const b = req.body;
  const at = { lat: lat(b.lat), lng: lng(b.lng) };
  const patient = optStr(b.patient_name, 120);
  const address = optStr(b.address);
  if (!patient) throw new HttpError(400, "Enter the patient's name, as written on the prescription");
  if (!address) throw new HttpError(400, 'Enter the delivery address');
  const { buf, type } = parsePhoto(b.image, MAX_PRESCRIPTION);
  if (!(await nearby(at.lat, at.lng)).length) {
    throw new HttpError(409, `No open pharmacy within ${config.medRadiusKm} km right now. Please try a pharmacy near you.`);
  }
  const id = await transaction(async (c) => {
    await c.q('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]); // one order at a time, even on a double tap
    const [open] = await c.q('SELECT id FROM medicine_orders WHERE citizen_id = ? AND status IN (?) LIMIT 1', [req.user.id, ACTIVE]);
    if (open) throw new HttpError(409, 'You already have a medicine order in progress');
    const ins = await c.q('INSERT INTO medicine_orders SET ?', [{
      citizen_id: req.user.id, prescription: buf, prescription_type: type, patient_name: patient, address, ...at,
      allergies: optStr(b.allergies), notes: optStr(b.notes, 500), delivery_fee: config.medDeliveryFee,
      delivery_code: String(crypto.randomInt(10000)).padStart(4, '0'),
    }]);
    return ins.insertId;
  });
  await assignNext(id);
  res.status(201).json({ order: forCitizen(await getOrder(id)) });
}));

/** The photo: only for the patient and the pharmacy handling the order now. */
router.get('/:id/prescription', ah(async (req, res) => {
  const o = await one(
    `SELECT o.prescription, o.prescription_type FROM medicine_orders o LEFT JOIN pharmacies p ON p.id = o.pharmacy_id AND p.is_active = 1
      WHERE o.id = ? AND (o.citizen_id = ? OR p.user_id = ?)`,
    [Number(req.params.id), req.user.id, req.user.id]
  );
  if (!o) throw new HttpError(404, 'Order not found');
  res.set({ 'Content-Type': o.prescription_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(o.prescription);
}));

/** Accept the medicines and the price: the delivery clock starts now. */
router.post('/:id/confirm', ah(async (req, res) => {
  const o = await mine(req);
  if (o.status === 'quoted' && Number(req.body.total) !== Number(o.total)) throw new HttpError(409, 'The price has changed. Please check it again.');
  const next = await move(o.id, ['quoted'], { status: 'confirmed' }, `, confirmed_at = NOW(), due_at = NOW() + INTERVAL ${Number(config.medTargetMin)} MINUTE`);
  res.json({ order: forCitizen(next) });
}));

router.post('/:id/cancel', ah(async (req, res) => {
  const o = await mine(req);
  if (o.status === 'on_the_way') throw new HttpError(409, 'Your medicines are already on the way. Call the pharmacy to cancel.');
  const next = await move(o.id, ['requested', 'quoted', 'confirmed'], { status: 'cancelled', cancelled_by: 'citizen', reason: optStr(req.body.reason) });
  res.json({ order: forCitizen(next) });
}));

/** The patient says it arrived, if the rider didn't enter the code. */
router.post('/:id/received', ah(async (req, res) => {
  const o = await mine(req);
  res.json({ order: forCitizen(await move(o.id, ['on_the_way'], { status: 'delivered' }, ', delivered_at = NOW()')) });
}));

// ---------- pharmacy ----------
const counter = require('express').Router();
counter.use((req, res, next) => next(req.user.pharmacy ? undefined : new HttpError(403, 'Pharmacy account required')));

async function theirs(req) {
  const o = await getOrder(req.params.id);
  if (!o || o.pharmacy_id !== req.user.pharmacy.id) throw new HttpError(404, 'This order is no longer with your pharmacy');
  return o;
}

counter.get('/orders', ah(async (req, res) => {
  const rows = await query(
    `SELECT ${COLS} ${FROM} WHERE o.pharmacy_id = ? ORDER BY o.status IN (?) DESC, o.id DESC LIMIT 60`, [req.user.pharmacy.id, ACTIVE]
  );
  res.json({ pharmacy: req.user.pharmacy, orders: rows.map(forPharmacy), target_min: config.medTargetMin });
}));

counter.patch('/status', ah(async (req, res) => {
  const open = req.body.is_open === true;
  await query('UPDATE pharmacies SET is_open = ? WHERE id = ?', [open ? 1 : 0, req.user.pharmacy.id]);
  res.json({ is_open: open });
}));

/** The pharmacist has checked the prescription and lists what will be sent, with prices. */
counter.post('/orders/:id/quote', ah(async (req, res) => {
  const o = await theirs(req);
  if (req.body.checked !== true) throw new HttpError(400, 'Confirm that the pharmacist has checked the prescription');
  const list = Array.isArray(req.body.items) ? req.body.items : [];
  if (!list.length || list.length > 30) throw new HttpError(400, 'Add between 1 and 30 medicines');
  const items = list.map((i) => {
    const name = optStr(i?.name, 120);
    const qty = Number(i?.qty);
    const price = round2(Number(i?.price));
    if (!name) throw new HttpError(400, 'Every medicine needs a name');
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) throw new HttpError(400, `Enter a quantity for ${name}`);
    if (!(price > 0 && price <= 100000)) throw new HttpError(400, `Enter a price for ${name}`);
    return { name, qty, price };
  });
  const medicines = round2(items.reduce((n, i) => n + i.price, 0));
  const next = await move(o.id, ['requested'], {
    status: 'quoted', items: JSON.stringify(items), medicines_total: medicines, total: round2(medicines + Number(o.delivery_fee)),
  }, ', quoted_at = NOW()');
  res.json({ order: forPharmacy(next) });
}));

/** Not in stock: another pharmacy gets it. */
counter.post('/orders/:id/pass', ah(async (req, res) => {
  const o = await theirs(req);
  if (!(await passOn(o.id, o.pharmacy_id, 'passed'))) throw new HttpError(409, 'This order has changed. Refresh to see its latest state.');
  res.json({ ok: true });
}));

/** The prescription can't be used (unreadable, expired, not signed…): the order ends and the patient sees why. */
counter.post('/orders/:id/reject', ah(async (req, res) => {
  const o = await theirs(req);
  const reason = optStr(req.body.reason);
  if (!reason) throw new HttpError(400, 'Tell the patient why');
  res.json({ order: forPharmacy(await move(o.id, ['requested'], { status: 'rejected', reason })) });
}));

counter.post('/orders/:id/dispatch', ah(async (req, res) => {
  const o = await theirs(req);
  const rider = optStr(req.body.rider_name, 120);
  const phone = phoneOrNull(req.body.rider_phone, "rider's phone number");
  if (!rider || !phone) throw new HttpError(400, "Enter the rider's name and phone number");
  res.json({ order: forPharmacy(await move(o.id, ['confirmed'], { status: 'on_the_way', rider_name: rider, rider_phone: phone }, ', dispatched_at = NOW()')) });
}));

counter.post('/orders/:id/deliver', ah(async (req, res) => {
  const o = await theirs(req);
  if (o.status !== 'on_the_way') throw new HttpError(409, 'This order is not on the way');
  // Count the try first, so several guesses at once can't get past the limit.
  const t = await query('UPDATE medicine_orders SET code_tries = code_tries + 1 WHERE id = ? AND code_tries < ?', [o.id, MAX_TRIES]);
  if (!t.affectedRows) throw new HttpError(429, 'Too many wrong codes. Ask the patient to tap "I have received it".');
  if (String(req.body.code || '').trim() !== o.delivery_code) throw new HttpError(400, 'Wrong code. Ask the patient for the 4-digit code in their app.');
  res.json({ order: forPharmacy(await move(o.id, ['on_the_way'], { status: 'delivered' }, ', delivered_at = NOW()')) });
}));

counter.post('/orders/:id/cancel', ah(async (req, res) => {
  const o = await theirs(req);
  const reason = optStr(req.body.reason);
  if (!reason) throw new HttpError(400, 'Tell the patient why');
  res.json({ order: forPharmacy(await move(o.id, ['quoted', 'confirmed', 'on_the_way'], { status: 'cancelled', cancelled_by: 'pharmacy', reason })) });
}));

module.exports = { medicines: router, pharmacy: [requireAuth, counter] };
