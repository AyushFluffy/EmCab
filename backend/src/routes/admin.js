const router = require('express').Router();
const config = require('../config/env');
const { query, one, transaction } = require('../config/db');
const { round2, split, UNPAID, unpaidTrips, bankView, BANK_COLS } = require('../services/payouts');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { HttpError, ah, lat, lng, optStr } = require('../utils');
const { emitToUser } = require('../services/realtime');
const { phoneOrNull } = require('../services/medical');

router.use(requireAuth, requireAdmin);

router.get('/stats', ah(async (req, res) => {
  const users = await one('SELECT COUNT(*) AS n FROM users');
  const drivers = await one('SELECT COUNT(*) AS total, COALESCE(SUM(is_online),0) AS online FROM drivers');
  const byStatus = await query('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status');
  const revenue = await one(`SELECT COALESCE(SUM(final_fare),0) AS total FROM bookings WHERE status = 'completed'`);
  const today = await one('SELECT COUNT(*) AS n FROM bookings WHERE created_at >= CURDATE()');
  const blood = await one(`SELECT COUNT(*) AS n FROM blood_requests WHERE status = 'open'`);
  res.json({
    open_blood_requests: blood.n,
    users: users.n,
    drivers_total: Number(drivers.total),
    drivers_online: Number(drivers.online),
    bookings_by_status: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
    bookings_today: today.n,
    revenue: Number(revenue.total),
  });
}));

router.get('/bookings', ah(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.status) {
    where = 'WHERE b.status = ?';
    params.push(String(req.query.status));
  }
  const rows = await query(
    `SELECT b.id, b.status, b.created_at, b.pickup_address, b.pickup_lat, b.pickup_lng, b.estimated_fare, b.final_fare,
            b.change_fee, c.name AS category_name, cu.full_name AS citizen_name, cu.phone AS citizen_phone,
            du.full_name AS driver_name
       FROM bookings b JOIN service_categories c ON c.id = b.category_id JOIN users cu ON cu.id = b.citizen_id
       LEFT JOIN drivers d ON d.id = b.driver_id LEFT JOIN users du ON du.id = d.user_id
       ${where} ORDER BY b.id DESC LIMIT 200`,
    params
  );
  res.json({ bookings: rows });
}));

router.get('/payments', ah(async (req, res) => {
  const rows = await query(
    `SELECT p.*, u.full_name AS citizen_name, u.phone AS citizen_phone, c.name AS category_name
       FROM payments p JOIN users u ON u.id = p.citizen_id JOIN bookings b ON b.id = p.booking_id
       JOIN service_categories c ON c.id = b.category_id
      ORDER BY (p.status = 'verifying') DESC, p.id DESC LIMIT 200`
  );
  res.json({ payments: rows });
}));

/** After checking the UPI account statement for the reference number. */
router.post('/payments/:id/verify', ah(async (req, res) => {
  const p = await one(`SELECT * FROM payments WHERE id = ? AND status = 'verifying'`, [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'No UPI payment waiting for checks with this id');
  const status = req.body.approve === true ? 'paid' : 'rejected';
  await query('UPDATE payments SET status = ?, verified_by = ?, verified_at = NOW() WHERE id = ?', [status, req.user.id, p.id]);
  emitToUser(p.citizen_id, 'payment:updated', { booking_id: p.booking_id, status });
  res.json({ payment: await one('SELECT * FROM payments WHERE id = ?', [p.id]) });
}));

// --- Driver payouts: drivers get DRIVER_SHARE_PCT of their completed fares, EmCab keeps the rest ---
router.get('/payouts', ah(async (req, res) => {
  const drivers = await query(
    `SELECT d.id, u.full_name, u.phone, d.vehicle_number, d.payout_upi, c.name AS category_name, ${BANK_COLS},
            u.email LIKE ? AS is_simulated,
            COUNT(b.id) AS due_trips, COALESCE(SUM(b.final_fare),0) AS due_gross,
            (SELECT COALESCE(SUM(p.amount),0) FROM driver_payouts p WHERE p.driver_id = d.id) AS paid,
            (SELECT MAX(p.created_at) FROM driver_payouts p WHERE p.driver_id = d.id) AS last_paid_at,
            (SELECT COUNT(*) FROM bookings x WHERE x.driver_id = d.id AND x.status = 'completed') AS total_trips
       FROM drivers d JOIN users u ON u.id = d.user_id JOIN service_categories c ON c.id = d.category_id
       LEFT JOIN bookings b ON b.driver_id = d.id AND b.${UNPAID}
      GROUP BY d.id ORDER BY is_simulated, due_gross DESC, d.id DESC`,
    [`%${config.demoDomain}`]
  );
  for (const d of drivers) {
    const s = split(d.due_gross);
    Object.assign(d, {
      is_simulated: !!d.is_simulated, due_trips: Number(d.due_trips), paid: round2(d.paid),
      due_gross: s.gross, due: s.amount, due_commission: s.commission, bank: bankView(d),
    });
    for (const k of ['bank_holder', 'bank_name', 'bank_ifsc', 'bank_account_enc', 'bank_last4', 'bank_updated_at']) delete d[k];
  }
  const all = await one(`SELECT COALESCE(SUM(final_fare),0) AS gross FROM bookings WHERE status = 'completed' AND final_fare IS NOT NULL`);
  const payouts = await query(
    `SELECT p.*, u.full_name AS driver_name, a.full_name AS paid_by_name
       FROM driver_payouts p JOIN drivers d ON d.id = p.driver_id JOIN users u ON u.id = d.user_id
       JOIN users a ON a.id = p.paid_by ORDER BY p.id DESC LIMIT 100`
  );
  const paid = round2(drivers.reduce((n, d) => n + d.paid, 0));
  const due = round2(drivers.reduce((n, d) => n + d.due, 0));
  res.json({
    share_pct: config.driverSharePct,
    totals: { gross: round2(all.gross), paid, due, commission: round2(round2(all.gross) - paid - due) },
    drivers,
    payouts,
  });
}));

/** The trips a payout would cover, so the admin can check the amount before sending. */
router.get('/payouts/drivers/:id', ah(async (req, res) => {
  const d = await one(
    `SELECT d.id, u.full_name, u.phone, d.payout_upi, d.vehicle_number, ${BANK_COLS}
       FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.id = ?`,
    [Number(req.params.id)]
  );
  if (!d) throw new HttpError(404, 'Driver not found');
  d.bank = bankView(d, true); // the full account number, so the admin can send the money
  for (const k of ['bank_holder', 'bank_name', 'bank_ifsc', 'bank_account_enc', 'bank_last4', 'bank_updated_at']) delete d[k];
  const trips = (await unpaidTrips(d.id)).map((t) => ({ ...t, ...split(t.final_fare) }));
  res.json({ driver: d, share_pct: config.driverSharePct, trips, ...split(trips.reduce((n, t) => n + Number(t.final_fare), 0)) });
}));

const PAYOUT_METHODS = ['upi', 'bank', 'cash'];

/**
 * Record a payout after the admin has sent the money (UPI, bank transfer or cash). It settles every
 * unpaid completed trip of the driver. `expected_amount` must match, so a trip finished in the
 * meantime can't silently change what is recorded.
 */
router.post('/payouts', ah(async (req, res) => {
  const driverId = Number(req.body.driver_id);
  const method = req.body.method;
  if (!PAYOUT_METHODS.includes(method)) throw new HttpError(400, 'method must be upi, bank or cash');
  const reference = optStr(req.body.reference, 60);
  if (method !== 'cash' && (!reference || reference.length < 4)) {
    throw new HttpError(400, 'Enter the UPI or bank transaction reference');
  }
  const note = optStr(req.body.note, 255);
  const payout = await transaction(async (c) => {
    const [d] = await c.q('SELECT d.id, d.user_id, d.payout_upi, d.bank_last4, d.bank_ifsc FROM drivers d WHERE d.id = ? FOR UPDATE', [driverId]);
    if (!d) throw new HttpError(404, 'Driver not found');
    const trips = await c.q(`SELECT id, final_fare FROM bookings WHERE driver_id = ? AND ${UNPAID} FOR UPDATE`, [driverId]);
    if (!trips.length) throw new HttpError(409, 'Nothing to pay: this driver has no unpaid trips');
    const s = split(trips.reduce((n, t) => n + Number(t.final_fare), 0));
    if (req.body.expected_amount !== undefined && round2(req.body.expected_amount) !== s.amount) {
      throw new HttpError(409, `The amount due changed to ₹${s.amount}. Check it again before sending.`);
    }
    const r = await c.q('INSERT INTO driver_payouts SET ?', [{
      driver_id: driverId, trips: trips.length, gross: s.gross, commission: s.commission, amount: s.amount,
      share_pct: config.driverSharePct, method, reference, note, paid_to: method === 'upi' ? d.payout_upi : method === 'bank' && d.bank_last4 ? `A/c ••••${d.bank_last4} · ${d.bank_ifsc}` : null, paid_by: req.user.id,
    }]);
    await c.q('UPDATE bookings SET payout_id = ? WHERE id IN (?)', [r.insertId, trips.map((t) => t.id)]);
    return { id: r.insertId, user_id: d.user_id };
  });
  const row = await one('SELECT * FROM driver_payouts WHERE id = ?', [payout.id]);
  emitToUser(payout.user_id, 'payout:sent', { id: row.id, amount: row.amount, trips: row.trips });
  res.status(201).json({ payout: row });
}));

/** Blood donors: how many can give each group today, every request with its outcome, and the donor list. */
router.get('/blood', ah(async (req, res) => {
  const { GAP_DAYS, RESTED, NOT_ON_TRIP } = require('./blood');
  const { BLOOD } = require('../services/medical');
  const demo = `%${config.demoDomain}`;
  const byGroup = await query(
    `SELECT u.blood_group, COUNT(*) AS donors, SUM(${RESTED} AND ${NOT_ON_TRIP}) AS available
       FROM users u WHERE u.blood_donor = 1 AND u.blood_group IS NOT NULL AND u.email NOT LIKE ? GROUP BY u.blood_group`,
    [demo]
  );
  const groups = BLOOD.map((g) => {
    const r = byGroup.find((x) => x.blood_group === g);
    return { blood_group: g, donors: r ? Number(r.donors) : 0, available: r ? Number(r.available) : 0 };
  });
  const requests = await query(
    `SELECT r.id, r.booking_id, r.blood_group, r.hospital, r.units_needed, r.donors_alerted, r.alerted_at, r.status,
            r.created_at, r.closed_at, ru.full_name AS requested_by_name, cu.full_name AS patient_name,
            (SELECT COUNT(*) FROM blood_responses x WHERE x.request_id = r.id) AS offered,
            (SELECT COUNT(*) FROM blood_responses x WHERE x.request_id = r.id AND x.status = 'donated') AS donated
       FROM blood_requests r JOIN users ru ON ru.id = r.requested_by JOIN bookings b ON b.id = r.booking_id
       JOIN users cu ON cu.id = b.citizen_id
      ORDER BY (r.status = 'open') DESC, r.id DESC LIMIT 100`
  );
  const donors = await query(
    `SELECT u.id, u.full_name, u.phone, u.blood_group, u.donations_count,
            DATE_FORMAT(u.last_donated_at, '%Y-%m-%d') AS last_donated_at, ${RESTED} AS rested
       FROM users u WHERE u.blood_donor = 1 AND u.blood_group IS NOT NULL AND u.email NOT LIKE ?
      ORDER BY u.donations_count DESC, u.full_name LIMIT 500`,
    [demo]
  );
  const totals = await one(
    `SELECT (SELECT COUNT(*) FROM blood_responses WHERE status = 'donated') AS donations,
            (SELECT COUNT(*) FROM blood_requests WHERE status = 'open') AS open_requests,
            (SELECT COUNT(*) FROM blood_requests r WHERE (SELECT COUNT(*) FROM blood_responses x
              WHERE x.request_id = r.id AND x.status = 'donated') >= r.units_needed) AS fulfilled`
  );
  res.json({
    gap_days: GAP_DAYS,
    totals: { donors: donors.length, donations: Number(totals.donations), open_requests: Number(totals.open_requests), fulfilled: Number(totals.fulfilled) },
    groups,
    requests: requests.map((r) => ({ ...r, offered: Number(r.offered), donated: Number(r.donated) })),
    donors: donors.map((d) => ({ ...d, rested: !!d.rested })),
  });
}));

router.get('/users', ah(async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.is_admin, u.active_role, u.created_at, d.id AS driver_id
       FROM users u LEFT JOIN drivers d ON d.user_id = u.id ORDER BY u.id DESC LIMIT 500`
  );
  res.json({ users: rows });
}));

router.get('/drivers', ah(async (req, res) => {
  const rows = await query(
    `SELECT d.id, u.full_name, u.phone, d.vehicle_number, d.license_number, d.is_online, d.current_lat, d.current_lng,
            d.location_updated_at, c.name AS category_name, u.active_role,
            (SELECT b.id FROM bookings b WHERE b.driver_id = d.id AND b.status IN ('accepted','arrived','picked_up') LIMIT 1) AS active_booking_id,
            (SELECT COUNT(*) FROM bookings b WHERE b.driver_id = d.id AND b.status = 'completed') AS completed_trips
       FROM drivers d JOIN users u ON u.id = d.user_id JOIN service_categories c ON c.id = d.category_id
      ORDER BY d.is_online DESC, d.id DESC`
  );
  res.json({ drivers: rows });
}));

router.put('/categories/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const cur = await one('SELECT * FROM service_categories WHERE id = ?', [id]);
  if (!cur) throw new HttpError(404, 'Category not found');
  const fields = ['base_fare', 'per_km', 'per_min', 'min_fare', 'max_fare', 'avg_speed_kmh'];
  const next = {};
  for (const f of fields) {
    const v = req.body[f] === undefined ? cur[f] : Number(req.body[f]);
    if (!Number.isFinite(v) || v < 0) throw new HttpError(400, `${f} must be a non-negative number`);
    next[f] = v;
  }
  if (next.min_fare > next.max_fare) throw new HttpError(400, 'min_fare cannot exceed max_fare');
  if (next.avg_speed_kmh < 1) throw new HttpError(400, 'avg_speed_kmh must be at least 1');
  const isActive = req.body.is_active === undefined ? cur.is_active : req.body.is_active ? 1 : 0;
  await query(
    `UPDATE service_categories SET base_fare=?, per_km=?, per_min=?, min_fare=?, max_fare=?, avg_speed_kmh=?, is_active=? WHERE id=?`,
    [next.base_fare, next.per_km, next.per_min, next.min_fare, next.max_fare, next.avg_speed_kmh, isActive, id]
  );
  res.json({ category: await one('SELECT * FROM service_categories WHERE id = ?', [id]) });
}));

// ---------- pharmacies (medicine delivery) ----------
router.get('/pharmacies', ah(async (req, res) => {
  const rows = await query(
    `SELECT p.*, u.full_name AS owner_name, u.email AS owner_email, COUNT(o.id) AS orders,
            COALESCE(SUM(o.status = 'delivered'),0) AS delivered, COALESCE(SUM(o.status = 'delivered' AND o.delivered_at <= o.due_at),0) AS on_time,
            COALESCE(SUM(o.status IN ('requested','quoted','confirmed','on_the_way')),0) AS active
       FROM pharmacies p JOIN users u ON u.id = p.user_id LEFT JOIN medicine_orders o ON o.pharmacy_id = p.id
      GROUP BY p.id ORDER BY p.id DESC`
  );
  res.json({ pharmacies: rows.map((r) => ({ ...r, is_open: !!r.is_open, is_active: !!r.is_active, delivered: Number(r.delivered), on_time: Number(r.on_time), active: Number(r.active) })) });
}));

/** Add a pharmacy to an existing account, after checking its drug licence outside the app. */
router.post('/pharmacies', ah(async (req, res) => {
  const b = req.body;
  const user = await one('SELECT id, is_admin FROM users WHERE email = ?', [String(b.email || '').trim().toLowerCase()]);
  if (!user) throw new HttpError(404, 'No account with that email. Ask the pharmacy to sign up first.');
  if (user.is_admin) throw new HttpError(400, 'Use a separate account for the pharmacy, not an admin');
  if (await one('SELECT id FROM drivers WHERE user_id = ?', [user.id])) throw new HttpError(409, 'That account belongs to a driver');
  if (await one('SELECT id FROM pharmacies WHERE user_id = ?', [user.id])) throw new HttpError(409, 'That account already has a pharmacy');
  const f = {
    name: optStr(b.name, 120), licence_number: optStr(b.licence_number, 60), pharmacist_name: optStr(b.pharmacist_name, 120),
    phone: phoneOrNull(b.phone, 'pharmacy phone number'), address: optStr(b.address),
  };
  if (Object.values(f).some((v) => !v)) throw new HttpError(400, 'Fill in every field');
  if (b.licence_checked !== true) throw new HttpError(400, 'Confirm that you have checked the drug licence');
  const ins = await query('INSERT INTO pharmacies SET ?', [{ ...f, user_id: user.id, lat: lat(b.lat), lng: lng(b.lng) }]);
  res.status(201).json({ id: ins.insertId });
}));

/** A blocked pharmacy gets no new orders and can't open its counter. */
router.patch('/pharmacies/:id', ah(async (req, res) => {
  const active = req.body.is_active === true;
  const id = Number(req.params.id);
  if (!active && await one(`SELECT id FROM medicine_orders WHERE pharmacy_id = ? AND status IN ('quoted','confirmed','on_the_way') LIMIT 1`, [id])) {
    throw new HttpError(409, 'This pharmacy has orders in progress. Wait until they are finished.');
  }
  const r = await query('UPDATE pharmacies SET is_active = ?, is_open = IF(?, is_open, 0) WHERE id = ?', [active ? 1 : 0, active ? 1 : 0, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Pharmacy not found');
  res.json({ ok: true });
}));

module.exports = router;
