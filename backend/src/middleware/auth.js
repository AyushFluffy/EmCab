const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { one } = require('../config/db');
const { HttpError } = require('../utils');

/** Public URL of a profile photo; the random key changes on every upload. */
const avatarUrl = (key) => (key ? `/api/avatars/${key}` : null);

function signToken(userId) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

/**
 * Check a login token and return its user id. A token issued before the account's last password
 * change (reset or change in the profile) no longer works, so other devices are signed out.
 */
async function sessionUserId(token) {
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    throw new HttpError(401, 'Invalid or expired session');
  }
  const row = await one('SELECT password_changed_at FROM users WHERE id = ?', [payload.sub]);
  if (!row) throw new HttpError(401, 'Account not found');
  if (row.password_changed_at && payload.iat < row.password_changed_at) {
    throw new HttpError(401, 'Your password was changed. Please log in again.');
  }
  return payload.sub;
}

/** Load the user + driver profile fresh from the DB so role changes apply immediately. */
async function loadUser(userId) {
  const user = await one(
    `SELECT id, full_name, email, phone, is_admin, active_role, created_at, avatar_key, blood_group, allergies,
            medical_conditions, emergency_contact_name, emergency_contact_phone, blood_donor FROM users WHERE id = ?`,
    [userId]
  );
  if (!user) return null;
  user.is_admin = !!user.is_admin;
  user.blood_donor = !!user.blood_donor;
  user.avatar_url = avatarUrl(user.avatar_key);
  delete user.avatar_key;
  user.driver = await one(
    `SELECT d.id, d.category_id, c.name AS category_name, c.code AS category_code, d.vehicle_number,
            d.license_number, d.is_online, d.current_lat, d.current_lng, d.location_updated_at
       FROM drivers d JOIN service_categories c ON c.id = d.category_id WHERE d.user_id = ?`,
    [userId]
  );
  if (user.driver) user.driver.is_online = !!user.driver.is_online;
  user.pharmacy = await one('SELECT id, name, is_open FROM pharmacies WHERE user_id = ? AND is_active = 1', [userId]);
  if (user.pharmacy) user.pharmacy.is_open = !!user.pharmacy.is_open;
  return user;
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new HttpError(401, 'Authentication required');
    const user = await loadUser(await sessionUserId(token));
    if (!user) throw new HttpError(401, 'Account not found');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user?.is_admin) return next(new HttpError(403, 'Admin access required'));
  next();
}

function requireDriver(req, res, next) {
  if (!req.user?.driver) return next(new HttpError(403, 'Driver profile required'));
  if (req.user.active_role !== 'driver') return next(new HttpError(403, 'Switch to driver mode first'));
  next();
}

function requireCitizen(req, res, next) {
  if (req.user?.active_role !== 'citizen') return next(new HttpError(403, 'Switch to citizen mode first'));
  next();
}

module.exports = { avatarUrl, signToken, verifyToken, sessionUserId, loadUser, requireAuth, requireAdmin, requireDriver, requireCitizen };
