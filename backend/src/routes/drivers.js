const router = require('express').Router();
const config = require('../config/env');
const { query, one } = require('../config/db');
const { requireAuth, requireDriver } = require('../middleware/auth');
const { HttpError, ah, lat, lng } = require('../utils');
const matching = require('../services/matching');
const { emitToUser } = require('../services/realtime');
const { getBookingDetail, etaTarget } = require('../services/bookingView');
const { haversineKm, etaMinutes, round2 } = require('../services/pricing');
const { getRoute, tripProgress } = require('../services/routing');
const { earnings, bankView, BANK_COLS } = require('../services/payouts');
const { encrypt } = require('../services/secrets');

router.use(requireAuth, requireDriver);

router.patch('/me/status', ah(async (req, res) => {
  const online = !!req.body.is_online;
  const me = req.user.driver;
  if (online) {
    const fresh = await one(
      'SELECT id FROM drivers WHERE id = ? AND location_updated_at >= NOW() - INTERVAL ? SECOND',
      [me.id, config.locationFreshSec]
    );
    if (!fresh) throw new HttpError(400, 'Share your live GPS location before going online');
  } else {
    const busy = await one(
      `SELECT id FROM bookings WHERE driver_id = ? AND status IN ('accepted','arrived','picked_up')`,
      [me.id]
    );
    if (busy) throw new HttpError(409, 'Complete your active trip before going offline');
    // Hand back any pending offer.
    const pending = await one(`SELECT id FROM bookings WHERE offered_driver_id = ? AND status = 'searching'`, [me.id]);
    if (pending) await matching.declineOffer(pending.id, me.id, 'rejected');
  }
  await query('UPDATE drivers SET is_online = ? WHERE id = ?', [online ? 1 : 0, me.id]);
  if (online) {
    // A driver coming online may unblock bookings that are waiting for a match.
    const waiting = await query(
      `SELECT id FROM bookings WHERE status = 'searching' AND offered_driver_id IS NULL AND category_id = ?`,
      [me.category_id]
    );
    for (const b of waiting) await matching.offerNext(b.id);
  }
  res.json({ is_online: online });
}));

/** Real GPS position from the driver's device. Streams to the citizen if on a trip. */
router.post('/me/location', ah(async (req, res) => {
  const pos = { lat: lat(req.body.lat), lng: lng(req.body.lng) };
  const accuracy = req.body.accuracy != null && Number.isFinite(Number(req.body.accuracy)) ? Number(req.body.accuracy) : null;
  const me = req.user.driver;
  await query('UPDATE drivers SET current_lat = ?, current_lng = ?, location_updated_at = NOW() WHERE id = ?', [pos.lat, pos.lng, me.id]);

  const active = await one(
    `SELECT b.*, c.avg_speed_kmh FROM bookings b JOIN service_categories c ON c.id = b.category_id
      WHERE b.driver_id = ? AND b.status IN ('accepted','arrived','picked_up') LIMIT 1`,
    [me.id]
  );
  let progress = {};
  if (active) {
    await query('INSERT INTO driver_locations (driver_id, booking_id, lat, lng, accuracy_m) VALUES (?,?,?,?,?)', [
      me.id, active.id, pos.lat, pos.lng, accuracy,
    ]);
    const target = etaTarget(active);
    if (target && active.status !== 'arrived') {
      const p = await tripProgress(active, pos, target);
      progress = { distance_km: p.remaining_km, along_km: p.along, route_id: p.leg.id };
    } else if (target) {
      progress = { distance_km: round2(haversineKm(pos.lat, pos.lng, target.lat, target.lng)) };
    }
    progress.eta_min = progress.distance_km != null ? etaMinutes(progress.distance_km, active) : null;
    emitToUser(active.citizen_id, 'driver:location', {
      booking_id: active.id, lat: pos.lat, lng: pos.lng, ...progress, at: new Date().toISOString(),
    });
  }
  res.json({ ok: true, booking_id: active?.id || null, eta_min: null, ...progress });
}));

router.get('/me/current', ah(async (req, res) => {
  const me = req.user.driver;
  const offerRow = await one(
    `SELECT id, TIMESTAMPDIFF(SECOND, offered_at, NOW()) AS age FROM bookings WHERE offered_driver_id = ? AND status = 'searching'`,
    [me.id]
  );
  const activeRow = await one(
    `SELECT id FROM bookings WHERE driver_id = ? AND status IN ('accepted','arrived','picked_up') LIMIT 1`,
    [me.id]
  );
  let offer = null;
  if (offerRow) {
    offer = await getBookingDetail(offerRow.id);
    offer.expires_in_sec = Math.max(0, config.offerTimeoutSec - Number(offerRow.age));
    // Road distances for the offer card, and the way to the patient for the map.
    const pickup = { lat: offer.pickup_lat, lng: offer.pickup_lng };
    const wait = 1500;
    const [approach, trip] = await Promise.all([
      me.current_lat != null && getRoute({ lat: me.current_lat, lng: me.current_lng }, pickup, { wait }),
      offer.drop_lat != null && getRoute(pickup, { lat: offer.drop_lat, lng: offer.drop_lng }, { wait }),
    ]);
    offer.approach_km = approach ? round2(approach.km) : null;
    offer.trip_km = trip ? round2(trip.km) : null;
    if (approach) offer.route = { id: `offer-${offer.id}-${approach.approximate}`, points: approach.points, km: offer.approach_km, approximate: approach.approximate };
  }
  res.json({
    driver: req.user.driver,
    offer,
    active: activeRow ? await getBookingDetail(activeRow.id) : null,
  });
}));

router.get('/me/trips', ah(async (req, res) => {
  const trips = await query(
    `SELECT b.id, b.status, b.created_at, b.completed_at, b.pickup_address, b.drop_address, b.final_fare, b.payout_id,
            u.full_name AS citizen_name, c.name AS category_name, c.code AS category_code, i.distance_km,
            sc.title AS case_title, sc.severity AS case_severity
       FROM bookings b JOIN users u ON u.id = b.citizen_id JOIN service_categories c ON c.id = b.category_id
       LEFT JOIN invoices i ON i.booking_id = b.id LEFT JOIN simulated_cases sc ON sc.booking_id = b.id
      WHERE b.driver_id = ? ORDER BY b.created_at DESC LIMIT 100`,
    [req.user.driver.id]
  );
  const totals = await one(
    `SELECT COUNT(*) AS completed, COALESCE(SUM(final_fare),0) AS earnings FROM bookings WHERE driver_id = ? AND status = 'completed'`,
    [req.user.driver.id]
  );
  res.json({ trips, totals });
}));

/** The driver's share of their trips: earned, paid out by EmCab, and still due. */
router.get('/me/earnings', ah(async (req, res) => {
  const payouts = await query(
    'SELECT id, trips, gross, commission, amount, share_pct, method, reference, paid_to, created_at FROM driver_payouts WHERE driver_id = ? ORDER BY id DESC LIMIT 50',
    [req.user.driver.id]
  );
  const row = await one(`SELECT d.payout_upi, ${BANK_COLS} FROM drivers d WHERE d.id = ?`, [req.user.driver.id]);
  res.json({ ...(await earnings(req.user.driver.id)), payout_upi: row.payout_upi, bank: bankView(row), payouts });
}));

const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

/** Where EmCab sends the driver's money. */
router.patch('/me/payout', ah(async (req, res) => {
  const upi = String(req.body.payout_upi ?? '').trim();
  if (upi && !UPI_RE.test(upi)) throw new HttpError(400, 'Enter a valid UPI ID, like name@okbank');
  await query('UPDATE drivers SET payout_upi = ? WHERE id = ?', [upi || null, req.user.driver.id]);
  res.json({ payout_upi: upi || null });
}));

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** The bank account EmCab pays the driver into. The account number is stored encrypted. */
router.put('/me/bank', ah(async (req, res) => {
  const holder = String(req.body.account_holder ?? '').trim().replace(/\s+/g, ' ');
  const number = String(req.body.account_number ?? '').replace(/[\s-]/g, '');
  const ifsc = String(req.body.ifsc ?? '').trim().toUpperCase();
  const bankName = String(req.body.bank_name ?? '').trim().slice(0, 80) || null;
  if (holder.length < 3 || holder.length > 120) throw new HttpError(400, 'Enter the account holder’s name as it appears at the bank');
  if (!/^[0-9]{9,18}$/.test(number)) throw new HttpError(400, 'Account number must be 9 to 18 digits');
  if (req.body.confirm_account_number !== undefined && String(req.body.confirm_account_number).replace(/[\s-]/g, '') !== number) {
    throw new HttpError(400, 'The two account numbers don’t match');
  }
  if (!IFSC_RE.test(ifsc)) throw new HttpError(400, 'Enter a valid IFSC code, like SBIN0001234');
  await query(
    `UPDATE drivers SET bank_holder = ?, bank_name = ?, bank_ifsc = ?, bank_account_enc = ?, bank_last4 = ?, bank_updated_at = NOW()
      WHERE id = ?`,
    [holder, bankName, ifsc, encrypt(number), number.slice(-4), req.user.driver.id]
  );
  const row = await one(`SELECT ${BANK_COLS} FROM drivers d WHERE d.id = ?`, [req.user.driver.id]);
  res.json({ bank: bankView(row) });
}));

router.delete('/me/bank', ah(async (req, res) => {
  await query(
    `UPDATE drivers SET bank_holder = NULL, bank_name = NULL, bank_ifsc = NULL, bank_account_enc = NULL, bank_last4 = NULL,
            bank_updated_at = NULL WHERE id = ?`,
    [req.user.driver.id]
  );
  res.json({ bank: null });
}));

module.exports = router;
