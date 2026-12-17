/**
 * Emergency blood donors. A patient's family, crew or an admin asks for blood for a booking; people who
 * opted in as donors with a compatible group get an alert, and those who answer "I can donate" share
 * their name and number with the requester.
 */
const router = require('express').Router();
const config = require('../config/env');
const { query, one } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { loadAuthorized } = require('../services/bookingView');
const { emitToUser } = require('../services/realtime');
const { CAN_RECEIVE_FROM, bloodGroup } = require('../services/medical');
const { HttpError, ah, optStr } = require('../utils');

const WINDOW_H = 24; // requests stay open this long after they are made, and can be made up to this long after a trip

router.use(requireAuth);

/** Donor groups that can give to `group`, as SQL placeholders and values. */
const donorGroups = (group) => CAN_RECEIVE_FROM[group];
const canGive = (donor, patient) => donorGroups(patient).includes(donor);

/** Everyone who should hear about a request: whoever asked, the patient's account and the crew. */
async function audience(r) {
  const b = await one(
    `SELECT b.citizen_id, d.user_id AS driver_user_id FROM bookings b LEFT JOIN drivers d ON d.id = b.driver_id WHERE b.id = ?`,
    [r.booking_id]
  );
  return [...new Set([r.requested_by, b.citizen_id, b.driver_user_id].filter(Boolean))];
}

router.post('/requests', ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.body.booking_id, req.user);
  if (as === 'driver' && booking.driver_id !== req.user.driver.id) throw new HttpError(403, 'Accept the trip first');
  const recent = booking.is_active || (booking.status === 'completed' && booking.completed_age_min < WINDOW_H * 60);
  if (!recent) throw new HttpError(409, 'Blood can be requested during a trip or up to 24 hours after it');
  const open = await one(`SELECT id FROM blood_requests WHERE booking_id = ? AND status = 'open'`, [booking.id]);
  if (open) throw new HttpError(409, 'There is already an open blood request for this trip');
  const group = bloodGroup(req.body.blood_group) || booking.medical?.blood_group
    || (await one('SELECT blood_group FROM users WHERE id = ?', [booking.citizen_id])).blood_group;
  if (!group) throw new HttpError(400, "Choose the patient's blood group");
  const hospital = optStr(req.body.hospital, 160) || booking.report?.hospital_name || booking.drop_address || null;
  const r = await query('INSERT INTO blood_requests (booking_id, requested_by, blood_group, hospital) VALUES (?,?,?,?)', [
    booking.id, req.user.id, group, hospital,
  ]);
  const request = await one('SELECT * FROM blood_requests WHERE id = ?', [r.insertId]);

  // Alert compatible donors, never the patient's own account or the person asking.
  const donors = await query(
    `SELECT id FROM users WHERE blood_donor = 1 AND blood_group IN (?) AND id NOT IN (?, ?)`,
    [donorGroups(group), booking.citizen_id, req.user.id]
  );
  for (const d of donors) emitToUser(d.id, 'blood:request', { id: request.id, blood_group: group, hospital });
  if (config.demoMode) require('../services/demo').simulateDonors(request).catch((e) => console.error('demo donors:', e.message));
  res.status(201).json({ request, donors_alerted: donors.length });
}));

/** Open requests this donor can help with. */
router.get('/requests', ah(async (req, res) => {
  const me = await one('SELECT blood_donor, blood_group FROM users WHERE id = ?', [req.user.id]);
  if (!me.blood_donor || !me.blood_group) return res.json({ donor: false, requests: [] });
  const rows = await query(
    `SELECT r.id, r.blood_group, r.hospital, r.created_at, b.pickup_lat, b.pickup_lng,
            EXISTS (SELECT 1 FROM blood_responses x WHERE x.request_id = r.id AND x.donor_id = ?) AS responded
       FROM blood_requests r JOIN bookings b ON b.id = r.booking_id
      WHERE r.status = 'open' AND r.created_at >= NOW() - INTERVAL ? HOUR AND b.citizen_id <> ? AND r.requested_by <> ?
      ORDER BY r.id DESC LIMIT 20`,
    [req.user.id, WINDOW_H, req.user.id, req.user.id]
  );
  const requests = rows.filter((r) => canGive(me.blood_group, r.blood_group)).map((r) => ({
    // Only a rough area (about 1 km), never the exact pickup point.
    ...r, responded: !!r.responded, area: { lat: Number(r.pickup_lat).toFixed(2), lng: Number(r.pickup_lng).toFixed(2) },
    pickup_lat: undefined, pickup_lng: undefined,
  }));
  res.json({ donor: true, blood_group: me.blood_group, requests });
}));

router.post('/requests/:id/respond', ah(async (req, res) => {
  const r = await one('SELECT * FROM blood_requests WHERE id = ?', [Number(req.params.id)]);
  if (!r || r.status !== 'open') throw new HttpError(404, 'This request is closed');
  const me = await one('SELECT blood_donor, blood_group FROM users WHERE id = ?', [req.user.id]);
  if (!me.blood_donor || !me.blood_group) throw new HttpError(403, 'Turn on "I can donate blood" in your profile first');
  if (!canGive(me.blood_group, r.blood_group)) throw new HttpError(409, `Your blood group (${me.blood_group}) cannot be given to ${r.blood_group}`);
  if ((await audience(r)).includes(req.user.id)) throw new HttpError(409, 'You cannot answer your own request');
  await query('INSERT IGNORE INTO blood_responses (request_id, donor_id) VALUES (?,?)', [r.id, req.user.id]);
  for (const u of await audience(r)) emitToUser(u, 'blood:response', { request_id: r.id, booking_id: r.booking_id });
  res.json({ ok: true });
}));

router.post('/requests/:id/close', ah(async (req, res) => {
  const r = await one('SELECT * FROM blood_requests WHERE id = ?', [Number(req.params.id)]);
  if (!r) throw new HttpError(404, 'Request not found');
  if (!req.user.is_admin && !(await audience(r)).includes(req.user.id)) throw new HttpError(404, 'Request not found');
  await query(`UPDATE blood_requests SET status = 'closed', closed_at = NOW() WHERE id = ? AND status = 'open'`, [r.id]);
  for (const u of await audience(r)) emitToUser(u, 'blood:response', { request_id: r.id, booking_id: r.booking_id });
  res.json({ ok: true });
}));

module.exports = router;
