/**
 * Create an admin account, or promote an existing user to admin.
 *
 *   npm run create-admin -- --name "Ops Desk" --email ops@example.com --phone 9876543210 --password 'S3cure-pass'
 *   npm run create-admin -- --promote ops@example.com
 *
 * Values can also come from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PHONE / ADMIN_PASSWORD env vars.
 */
const bcrypt = require('bcryptjs');
const { query, one, pool } = require('../config/db');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

(async () => {
  const promote = arg('promote');
  if (promote) {
    const r = await query('UPDATE users SET is_admin = 1 WHERE email = ? OR phone = ?', [promote.toLowerCase(), promote]);
    console.log(r.affectedRows ? `✓ ${promote} is now an admin` : `No user found for ${promote}`);
    return;
  }
  const name = arg('name') || process.env.ADMIN_NAME;
  const email = (arg('email') || process.env.ADMIN_EMAIL || '').toLowerCase();
  const phone = arg('phone') || process.env.ADMIN_PHONE;
  const password = arg('password') || process.env.ADMIN_PASSWORD;
  if (!name || !email || !phone || !password) {
    console.error('Missing values. Provide --name --email --phone --password (or ADMIN_* env vars).');
    process.exitCode = 1;
    return;
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exitCode = 1;
    return;
  }
  const existing = await one('SELECT id FROM users WHERE email = ? OR phone = ?', [email, phone]);
  if (existing) {
    console.error('A user with that email/phone exists. Use --promote <email> instead.');
    process.exitCode = 1;
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  await query('INSERT INTO users (full_name, email, phone, password_hash, is_admin) VALUES (?,?,?,?,1)', [name, email, phone, hash]);
  console.log(`✓ Admin ${email} created. Log in at /login.`);
})()
  .catch((e) => {
    console.error('Failed:', e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
