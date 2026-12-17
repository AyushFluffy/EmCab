const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const config = require('../config/env');
const { mailEnabled, sendMail } = require('../services/mailer');
const { query, one, transaction } = require('../config/db');
const { signToken, loadUser, requireAuth } = require('../middleware/auth');
const { HttpError, ah, requireFields } = require('../utils');
const { medicalFields } = require('../services/medical');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9]{10,15}$/;

function validateUserFields(body) {
  requireFields(body, ['full_name', 'email', 'phone', 'password']);
  const email = String(body.email).trim().toLowerCase();
  const phone = String(body.phone).replace(/[\s-]/g, '');
  const fullName = String(body.full_name).trim().slice(0, 120);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Enter a valid phone number (10-15 digits)');
  if (String(body.password).length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  return { email, phone, fullName, password: String(body.password), medical: medicalFields(body, phone) };
}

async function assertUnique(email, phone) {
  const existing = await one('SELECT email, phone FROM users WHERE email = ? OR phone = ?', [email, phone]);
  if (existing) {
    throw new HttpError(409, existing.email === email ? 'Email is already registered' : 'Phone is already registered');
  }
}

/** Driver details: which service they drive, plus vehicle and licence numbers. */
async function validateVehicle(body) {
  requireFields(body, ['category_id', 'vehicle_number', 'license_number']);
  const cat = await one('SELECT id FROM service_categories WHERE id = ? AND is_active = 1', [Number(body.category_id)]);
  if (!cat) throw new HttpError(400, 'Choose the type of vehicle you drive');
  return {
    categoryId: cat.id,
    vehicle: String(body.vehicle_number).trim().toUpperCase().slice(0, 30),
    license: String(body.license_number).trim().toUpperCase().slice(0, 40),
  };
}

async function createDriverProfile(c, userId, { categoryId, vehicle, license }) {
  await c.q('INSERT INTO drivers (user_id, category_id, vehicle_number, license_number) VALUES (?,?,?,?)', [
    userId, categoryId, vehicle, license,
  ]);
  await c.q("UPDATE users SET active_role = 'driver' WHERE id = ?", [userId]);
}

router.post('/register', ah(async (req, res) => {
  const { email, phone, fullName, password, medical } = validateUserFields(req.body);
  await assertUnique(email, phone);
  const hash = await bcrypt.hash(password, 10);
  const r = await query('INSERT INTO users SET ?', [{ full_name: fullName, email, phone, password_hash: hash, ...medical }]);
  res.status(201).json({ token: signToken(r.insertId), user: await loadUser(r.insertId) });
}));

router.post('/register-driver', ah(async (req, res) => {
  const { email, phone, fullName, password, medical } = validateUserFields(req.body);
  const details = await validateVehicle(req.body);
  await assertUnique(email, phone);
  const hash = await bcrypt.hash(password, 10);
  const userId = await transaction(async (c) => {
    const r = await c.q('INSERT INTO users SET ?', [{ full_name: fullName, email, phone, password_hash: hash, ...medical }]);
    await createDriverProfile(c, r.insertId, details);
    return r.insertId;
  });
  res.status(201).json({ token: signToken(userId), user: await loadUser(userId) });
}));

router.post('/login', ah(async (req, res) => {
  requireFields(req.body, ['identifier', 'password']);
  const id = String(req.body.identifier).trim().toLowerCase();
  const phone = id.replace(/[\s-]/g, '');
  const row = await one('SELECT id, password_hash FROM users WHERE email = ? OR phone = ?', [id, phone]);
  if (!row || !(await bcrypt.compare(String(req.body.password), row.password_hash))) {
    throw new HttpError(401, 'Incorrect email/phone or password');
  }
  res.json({ token: signToken(row.id), user: await loadUser(row.id) });
}));

// --- Forgot password: email a one-time link, then set a new password with it ---
const RESET_MINUTES = 30;
const RESETS_PER_15_MIN = 3;
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

router.post('/forgot-password', ah(async (req, res) => {
  requireFields(req.body, ['identifier']);
  const id = String(req.body.identifier).trim().toLowerCase();
  // Same answer whether or not the account exists, so nobody can test which emails are registered.
  const reply = { message: `If an account matches, we have emailed a link to reset the password. It works for ${RESET_MINUTES} minutes.` };
  const user = await one('SELECT id, full_name, email FROM users WHERE email = ? OR phone = ?', [id, id.replace(/[\s-]/g, '')]);
  if (!user || user.email.endsWith(config.demoDomain)) return res.json(reply);
  const recent = await one(
    'SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > NOW() - INTERVAL 15 MINUTE', [user.id]
  );
  if (recent.n >= RESETS_PER_15_MIN) return res.json(reply);

  const token = crypto.randomBytes(32).toString('base64url');
  await query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)', [
    user.id, hashToken(token), RESET_MINUTES,
  ]);
  // The token goes after # so it is never sent to a server or kept in its logs.
  const link = `${config.appUrl}/reset-password#${token}`;
  if (mailEnabled()) {
    const first = user.full_name.split(' ')[0];
    try {
      await sendMail({
        to: user.email,
        subject: 'Reset your EmCab password',
        text: `Hi ${first},\n\nOpen this link to choose a new EmCab password. It works once, for ${RESET_MINUTES} minutes:\n${link}\n\nIf you did not ask for this, ignore this email; your password stays the same.`,
      });
    } catch (e) {
      console.error('Password reset email failed:', e.message);
    }
  } else {
    console.log(`[password reset] Email is not set up (SMTP_HOST). Reset link for user ${user.id}: ${link}`);
    if (config.showResetLink) reply.dev_reset_url = link;
  }
  res.json(reply);
}));

router.post('/reset-password', ah(async (req, res) => {
  requireFields(req.body, ['token', 'password']);
  const password = String(req.body.password);
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  const row = await one(
    'SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()',
    [hashToken(req.body.token)]
  );
  const expired = new HttpError(400, 'This reset link is invalid, used or expired. Ask for a new one.');
  if (!row) throw expired;
  const hash = await bcrypt.hash(password, 10);
  await transaction(async (c) => {
    const used = await c.q('UPDATE password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL', [row.id]);
    if (!used.affectedRows) throw expired;
    await c.q('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [row.user_id]);
    // Signs out every device that was logged in with the old password.
    await c.q('UPDATE users SET password_hash = ?, password_changed_at = UNIX_TIMESTAMP() WHERE id = ?', [hash, row.user_id]);
  });
  res.json({ message: 'Your password has been reset. Log in with the new password.' });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

/** An existing (citizen) account adds a driver profile. */
router.post('/become-driver', requireAuth, ah(async (req, res) => {
  if (req.user.driver) throw new HttpError(409, 'You already have a driver profile');
  const details = await validateVehicle(req.body);
  const active = await one(
    `SELECT id FROM bookings WHERE citizen_id = ? AND status IN ('searching','accepted','arrived','picked_up')`,
    [req.user.id]
  );
  if (active) throw new HttpError(409, 'Finish your active booking before becoming a driver');
  await transaction((c) => createDriverProfile(c, req.user.id, details));
  res.json({ user: await loadUser(req.user.id) });
}));

router.post('/switch-role', requireAuth, ah(async (req, res) => {
  const role = req.body.role;
  if (!['citizen', 'driver'].includes(role)) throw new HttpError(400, 'role must be citizen or driver');
  if (role === 'driver' && !req.user.driver) throw new HttpError(403, 'Register as a driver first');
  if (role === req.user.active_role) return res.json({ user: req.user });

  if (req.user.active_role === 'driver') {
    const busy = await one(
      `SELECT id FROM bookings WHERE (driver_id = ? AND status IN ('accepted','arrived','picked_up'))
          OR (offered_driver_id = ? AND status = 'searching')`,
      [req.user.driver.id, req.user.driver.id]
    );
    if (busy) throw new HttpError(409, 'Finish or decline your current trip before switching');
    await query('UPDATE drivers SET is_online = 0 WHERE id = ?', [req.user.driver.id]);
  } else {
    const active = await one(
      `SELECT id FROM bookings WHERE citizen_id = ? AND status IN ('searching','accepted','arrived','picked_up')`,
      [req.user.id]
    );
    if (active) throw new HttpError(409, 'Finish or cancel your active booking before switching');
  }
  await query('UPDATE users SET active_role = ? WHERE id = ?', [role, req.user.id]);
  res.json({ user: await loadUser(req.user.id) });
}));

module.exports = router;
