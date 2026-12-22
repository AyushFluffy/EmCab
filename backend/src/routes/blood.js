/**
 * Emergency blood donors. A patient's family, crew or an admin asks for blood for a booking; people who
 * opted in as donors with a compatible group get an alert, and those who answer "I can donate" share
 * their name and number with the requester. The family, crew or an admin then marks each donor as
 * "donated" or "not needed"; a donation starts the donor's 90-day rest, and the request closes by
 * itself once enough units are given.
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
const GAP_DAYS = 90; // rest between whole-blood donations
const REALERT_MIN = 2; // wait at least this long before alerting donors again
const MAX_UNITS = 4;
// Donation dates are calendar days in India time (the database session runs in UTC).
const TODAY = 'DATE(NOW() + INTERVAL 330 MINUTE)';

router.use(requireAuth);

const donorGroups = (group) => CAN_RECEIVE_FROM[group];
const canGive = (donor, patient) => donorGroups(patient).includes(donor);

/** SQL: a donor (users row `u`) who has rested long enough since their last donation. */
const RESTED = `(u.last_donated_at IS NULL OR u.last_donated_at <= ${TODAY} - INTERVAL ${GAP_DAYS} DAY)`;
/** SQL: not driving a trip right now (drivers on a case are never asked to leave and donate). */
const NOT_ON_TRIP = `u.id NOT IN (SELECT d.user_id FROM drivers d JOIN bookings b ON b.driver_id = d.id
  WHERE b.status IN ('accepted','arrived','picked_up'))`;
/** SQL: a real person, not a simulated demo account. */
const REAL = 'u.email NOT LIKE ?';
const demoLike = `%${config.demoDomain}`;

/** Everyone who should hear about a request: whoever asked, the patient's account and the crew. */
async function audience(r) {
  const b = await one(
    `SELECT b.citizen_id, d.user_id AS driver_user_id FROM bookings b LEFT JOIN drivers d ON d.id = b.driver_id WHERE b.id = ?`,
    [r.booking_id]
  );
  return [...new Set([r.requested_by, b.citizen_id, b.driver_user_id].filter(Boolean))];
}
const notify = async (r) => {
  for (const u of await audience(r)) emitToUser(u, 'blood:response', { request_id: r.id, booking_id: r.booking_id });
};

/** The family, crew or an admin may manage a request; anyone else is told it does not exist. */
async function loadManaged(id, user) {
  const r = await one('SELECT * FROM blood_requests WHERE id = ?', [Number(id)]);
  if (!r || (!user.is_admin && !(await audience(r)).includes(user.id))) throw new HttpError(404, 'Request not found');
  return r;
}

/** Eligible donors for a group, leaving out the given user ids. Returns ids (for alerts) or a count. */
async function eligibleDonors(group, exclude, { skipRequest } = {}) {
  const ids = exclude.length ? exclude : [0];
  const rows = await query(
    `SELECT u.id FROM users u
      WHERE u.blood_donor = 1 AND u.blood_group IN (?) AND u.id NOT IN (?) AND ${RESTED} AND ${NOT_ON_TRIP} AND ${REAL}
        ${skipRequest ? 'AND u.id NOT IN (SELECT donor_id FROM blood_responses WHERE request_id = ?)' : ''}`,
    skipRequest ? [donorGroups(group), ids, demoLike, skipRequest] : [donorGroups(group), ids, demoLike]
  );
  return rows.map((r) => r.id);
}

/** Alert donors about a request and record how many were reached. */
async function alertDonors(r, ids) {
  for (const id of ids) emitToUser(id, 'blood:request', { id: r.id, blood_group: r.blood_group, hospital: r.hospital });
  await query('UPDATE blood_requests SET donors_alerted = donors_alerted + ?, alerted_at = NOW() WHERE id = ?', [ids.length, r.id]);
}

/** Before asking: how many registered donors could give this group right now (a count, no names). */
router.get('/donors/count', ah(async (req, res) => {
  const group = bloodGroup(req.query.blood_group);
  if (!group) throw new HttpError(400, 'Choose a blood group');
  const row = await one(
    `SELECT COUNT(*) AS n FROM users u
      WHERE u.blood_donor = 1 AND u.blood_group IN (?) AND u.id <> ? AND ${RESTED} AND ${NOT_ON_TRIP} AND ${REAL}`,
    [donorGroups(group), req.user.id, demoLike]
  );
  res.json({ blood_group: group, can_give: donorGroups(group), eligible: row.n });
}));

router.post('/requests', ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.body.booking_id, req.user);
  if (booking.for_pets) throw new HttpError(400, 'Blood donors on EmCab are for people, not pets');
  if (as === 'driver' && booking.driver_id !== req.user.driver.id) throw new HttpError(403, 'Accept the trip first');
  const recent = booking.is_active || (booking.status === 'completed' && booking.completed_age_min < WINDOW_H * 60);
  if (!recent) throw new HttpError(409, 'Blood can be requested during a trip or up to 24 hours after it');
  const open = await one(`SELECT id FROM blood_requests WHERE booking_id = ? AND status = 'open'`, [booking.id]);
  if (open) throw new HttpError(409, 'There is already an open blood request for this trip');
  const group = bloodGroup(req.body.blood_group) || booking.medical?.blood_group
    || (await one('SELECT blood_group FROM users WHERE id = ?', [booking.citizen_id])).blood_group;
  if (!group) throw new HttpError(400, "Choose the patient's blood group");
  const units = req.body.units_needed === undefined ? 1 : Number(req.body.units_needed);
  if (!Number.isInteger(units) || units < 1 || units > MAX_UNITS) throw new HttpError(400, `Units needed must be 1 to ${MAX_UNITS}`);
  const hospital = optStr(req.body.hospital, 160) || booking.report?.hospital_name || booking.drop_address || null;
  const ins = await query('INSERT INTO blood_requests (booking_id, requested_by, blood_group, hospital, units_needed) VALUES (?,?,?,?,?)', [
    booking.id, req.user.id, group, hospital, units,
  ]);
  const request = await one('SELECT * FROM blood_requests WHERE id = ?', [ins.insertId]);

  // Alert compatible, rested donors who are not on a trip; never the patient's own account or the person asking.
  const ids = await eligibleDonors(group, [booking.citizen_id, req.user.id]);
  await alertDonors(request, ids);
  if (config.demoMode) require('../services/demo').simulateDonors(request).catch((e) => console.error('demo donors:', e.message));
  res.status(201).json({ request: await one('SELECT * FROM blood_requests WHERE id = ?', [request.id]), donors_alerted: ids.length });
}));

/** Alert donors again: only those who have not answered yet. */
router.post('/requests/:id/realert', ah(async (req, res) => {
  const r = await loadManaged(req.params.id, req.user);
  if (r.status !== 'open') throw new HttpError(409, 'This request is closed');
  const since = await one('SELECT TIMESTAMPDIFF(SECOND, ?, NOW()) AS s', [r.alerted_at || r.created_at]);
  if (since.s < REALERT_MIN * 60) throw new HttpError(429, `Donors were just alerted. Try again in ${Math.ceil((REALERT_MIN * 60 - since.s) / 60)} min`);
  const b = await one('SELECT citizen_id FROM bookings WHERE id = ?', [r.booking_id]);
  const ids = await eligibleDonors(r.blood_group, [b.citizen_id, r.requested_by], { skipRequest: r.id });
  await alertDonors(r, ids);
  await notify(r);
  res.json({ donors_alerted: ids.length });
}));

/** The signed-in donor: status, next eligible date and their past answers. */
router.get('/me', ah(async (req, res) => {
  const me = await one(
    `SELECT blood_donor, blood_group, donations_count, DATE_FORMAT(last_donated_at, '%Y-%m-%d') AS last_donated_at,
            DATE_FORMAT(last_donated_at + INTERVAL ${GAP_DAYS} DAY, '%Y-%m-%d') AS next_eligible_on,
            (last_donated_at IS NULL OR last_donated_at <= ${TODAY} - INTERVAL ${GAP_DAYS} DAY) AS eligible
       FROM users WHERE id = ?`,
    [req.user.id]
  );
  const history = await query(
    `SELECT x.status, x.created_at, x.marked_at, r.blood_group, r.hospital
       FROM blood_responses x JOIN blood_requests r ON r.id = x.request_id
      WHERE x.donor_id = ? ORDER BY x.id DESC LIMIT 30`,
    [req.user.id]
  );
  res.json({
    donor: !!me.blood_donor, blood_group: me.blood_group, donations_count: me.donations_count, gap_days: GAP_DAYS,
    last_donated_at: me.last_donated_at, next_eligible_on: me.eligible ? null : me.next_eligible_on, eligible: !!me.eligible, history,
  });
}));

/** A donor logs a donation they made outside EmCab, so they are not alerted while resting. */
router.post('/me/donation', ah(async (req, res) => {
  const me = await one('SELECT blood_donor FROM users WHERE id = ?', [req.user.id]);
  if (!me.blood_donor) throw new HttpError(403, 'Turn on "I can donate blood" in your profile first');
  const date = String(req.body.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Choose the date you gave blood');
  const check = await one(
    `SELECT STR_TO_DATE(?, '%Y-%m-%d') IS NOT NULL AS valid, ? <= ${TODAY} AS past, ? >= ${TODAY} - INTERVAL 1 YEAR AS recent`,
    [date, date, date]
  );
  if (!check.valid) throw new HttpError(400, 'Choose a valid date');
  if (!check.past) throw new HttpError(400, 'The date cannot be in the future');
  if (!check.recent) throw new HttpError(400, 'Only donations in the last year can be logged');
  await query(
    `UPDATE users SET donations_count = donations_count + 1,
            last_donated_at = IF(last_donated_at IS NULL OR last_donated_at < ?, ?, last_donated_at) WHERE id = ?`,
    [date, date, req.user.id]
  );
  res.json({ ok: true });
}));

/** Open requests this donor can help with. */
router.get('/requests', ah(async (req, res) => {
  const me = await one(
    `SELECT u.blood_donor, u.blood_group, ${RESTED} AS rested, DATE_FORMAT(u.last_donated_at + INTERVAL ${GAP_DAYS} DAY, '%Y-%m-%d') AS next_on
       FROM users u WHERE u.id = ?`,
    [req.user.id]
  );
  if (!me.blood_donor || !me.blood_group) return res.json({ donor: false, requests: [] });
  const rows = await query(
    `SELECT r.id, r.blood_group, r.hospital, r.units_needed, r.created_at, b.pickup_lat, b.pickup_lng,
            (SELECT x.status FROM blood_responses x WHERE x.request_id = r.id AND x.donor_id = ?) AS my_status
       FROM blood_requests r JOIN bookings b ON b.id = r.booking_id
      WHERE r.status = 'open' AND r.created_at >= NOW() - INTERVAL ? HOUR AND b.citizen_id <> ? AND r.requested_by <> ?
      ORDER BY r.id DESC LIMIT 20`,
    [req.user.id, WINDOW_H, req.user.id, req.user.id]
  );
  const requests = rows.filter((r) => canGive(me.blood_group, r.blood_group)).map((r) => ({
    // Only a rough area (about 1 km), never the exact pickup point.
    ...r, responded: !!r.my_status, area: { lat: Number(r.pickup_lat).toFixed(2), lng: Number(r.pickup_lng).toFixed(2) },
    pickup_lat: undefined, pickup_lng: undefined,
  }));
  res.json({ donor: true, blood_group: me.blood_group, eligible: !!me.rested, next_eligible_on: me.rested ? null : me.next_on, requests });
}));

router.post('/requests/:id/respond', ah(async (req, res) => {
  const r = await one('SELECT * FROM blood_requests WHERE id = ?', [Number(req.params.id)]);
  if (!r || r.status !== 'open') throw new HttpError(404, 'This request is closed');
  const me = await one(
    `SELECT u.blood_donor, u.blood_group, ${RESTED} AS rested, DATE_FORMAT(u.last_donated_at + INTERVAL ${GAP_DAYS} DAY, '%d %b %Y') AS next_on
       FROM users u WHERE u.id = ?`,
    [req.user.id]
  );
  if (!me.blood_donor || !me.blood_group) throw new HttpError(403, 'Turn on "I can donate blood" in your profile first');
  if (!me.rested) throw new HttpError(409, `You gave blood recently. You can donate again from ${me.next_on}`);
  if (!canGive(me.blood_group, r.blood_group)) throw new HttpError(409, `Your blood group (${me.blood_group}) cannot be given to ${r.blood_group}`);
  if ((await audience(r)).includes(req.user.id)) throw new HttpError(409, 'You cannot answer your own request');
  await query('INSERT IGNORE INTO blood_responses (request_id, donor_id) VALUES (?,?)', [r.id, req.user.id]);
  await notify(r);
  res.json({ ok: true });
}));

/** The family, crew or an admin records what happened with a donor: donated, or not needed after all. */
router.post('/requests/:id/donors/:donorId', ah(async (req, res) => {
  const r = await loadManaged(req.params.id, req.user);
  const status = req.body.status;
  if (!['donated', 'not_needed'].includes(status)) throw new HttpError(400, 'Status must be donated or not_needed');
  const x = await one('SELECT * FROM blood_responses WHERE request_id = ? AND donor_id = ?', [r.id, Number(req.params.donorId)]);
  if (!x) throw new HttpError(404, 'This donor has not answered the request');
  if (x.status === 'donated') throw new HttpError(409, 'This donation is already recorded');
  await query('UPDATE blood_responses SET status = ?, marked_at = NOW() WHERE id = ?', [status, x.id]);
  let closed = false;
  if (status === 'donated') {
    await query(`UPDATE users SET donations_count = donations_count + 1, last_donated_at = ${TODAY} WHERE id = ?`, [x.donor_id]);
    const next = await one(`SELECT DATE_FORMAT(${TODAY} + INTERVAL ${GAP_DAYS} DAY, '%Y-%m-%d') AS d`);
    emitToUser(x.donor_id, 'blood:thanks', { request_id: r.id, blood_group: r.blood_group, hospital: r.hospital, next_eligible_on: next.d });
    const given = await one(`SELECT COUNT(*) AS n FROM blood_responses WHERE request_id = ? AND status = 'donated'`, [r.id]);
    if (r.status === 'open' && given.n >= r.units_needed) {
      await query(`UPDATE blood_requests SET status = 'closed', closed_at = NOW() WHERE id = ? AND status = 'open'`, [r.id]);
      closed = true;
    }
  }
  await notify(r);
  res.json({ ok: true, request_closed: closed });
}));

router.post('/requests/:id/close', ah(async (req, res) => {
  const r = await loadManaged(req.params.id, req.user);
  await query(`UPDATE blood_requests SET status = 'closed', closed_at = NOW() WHERE id = ? AND status = 'open'`, [r.id]);
  await notify(r);
  res.json({ ok: true });
}));

module.exports = { router, GAP_DAYS, RESTED, NOT_ON_TRIP };
