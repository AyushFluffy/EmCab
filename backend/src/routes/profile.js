/**
 * The logged-in person's own profile: details, photo, medical card, emergency contact, password, ride stats.
 */
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, one } = require('../config/db');
const { requireAuth, loadUser, signToken } = require('../middleware/auth');
const { HttpError, ah, optStr } = require('../utils');

const { medicalFields, phoneOrNull } = require('../services/medical');
const { parsePhoto } = require('../services/photo');

router.use(requireAuth);

/** Ride and trip totals for the profile page. */
router.get('/', ah(async (req, res) => {
  const u = req.user;
  const rides = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'completed'),0) AS completed, COALESCE(SUM(is_sos),0) AS sos,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN final_fare END),0) AS spent
       FROM bookings WHERE citizen_id = ?`,
    [u.id]
  );
  let trips = null;
  if (u.driver) {
    trips = await one(
      `SELECT COALESCE(SUM(b.status = 'completed'),0) AS completed, COALESCE(SUM(b.status = 'completed' AND b.is_sos),0) AS sos,
              COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.final_fare END),0) AS earnings,
              COALESCE(SUM(CASE WHEN b.status = 'completed' AND b.completed_at >= NOW() - INTERVAL 7 DAY THEN b.final_fare END),0) AS earnings_week,
              COALESCE(SUM(CASE WHEN b.status = 'completed' THEN i.distance_km END),0) AS km
         FROM bookings b LEFT JOIN invoices i ON i.booking_id = b.id WHERE b.driver_id = ?`,
      [u.driver.id]
    );
  }
  const num = (o) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
  res.json({ user: u, rides: num(rides), trips: num(trips) });
}));

router.patch('/', ah(async (req, res) => {
  const b = req.body;
  const fullName = optStr(b.full_name, 120);
  if (!fullName) throw new HttpError(400, 'Enter your name');
  const phone = phoneOrNull(b.phone, 'phone number');
  if (!phone) throw new HttpError(400, 'Enter your phone number');
  if (await one('SELECT id FROM users WHERE phone = ? AND id <> ?', [phone, req.user.id])) {
    throw new HttpError(409, 'Phone is already registered');
  }
  const m = medicalFields(b, phone);
  await query('UPDATE users SET full_name = ?, phone = ?, ? WHERE id = ?', [fullName, phone, m, req.user.id]);
  res.json({ user: await loadUser(req.user.id) });
}));

router.put('/avatar', ah(async (req, res) => {
  const { buf, type, key } = parsePhoto(req.body.image);
  await query('UPDATE users SET avatar = ?, avatar_type = ?, avatar_key = ? WHERE id = ?', [buf, type, key, req.user.id]);
  res.json({ user: await loadUser(req.user.id) });
}));

router.delete('/avatar', ah(async (req, res) => {
  await query('UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_key = NULL WHERE id = ?', [req.user.id]);
  res.json({ user: await loadUser(req.user.id) });
}));

router.post('/password', ah(async (req, res) => {
  const { current_password: current, new_password: next } = req.body;
  const row = await one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!current || !(await bcrypt.compare(String(current), row.password_hash))) {
    throw new HttpError(400, 'Your current password is wrong');
  }
  if (String(next || '').length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
  await query('UPDATE users SET password_hash = ?, password_changed_at = UNIX_TIMESTAMP() WHERE id = ?', [
    await bcrypt.hash(String(next), 10), req.user.id,
  ]);
  // Other devices are signed out; this one gets a fresh login.
  res.json({ ok: true, token: signToken(req.user.id) });
}));

/** People's and pets' photos. Served without login so <img> tags work; the URL is an unguessable random key. */
const photos = require('express').Router();
photos.get('/:key', ah(async (req, res) => {
  const row = /^[0-9a-f]{24}$/.test(req.params.key)
    && ((await one('SELECT avatar, avatar_type FROM users WHERE avatar_key = ?', [req.params.key]))
      || (await one('SELECT photo AS avatar, photo_type AS avatar_type FROM pets WHERE photo_key = ?', [req.params.key])));
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.set({ 'Content-Type': row.avatar_type, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.send(row.avatar);
}));

module.exports = { profile: router, photos };
