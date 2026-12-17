/**
 * Encrypts small private values (drivers' bank account numbers) before they are saved.
 * AES-256-GCM with a key from DATA_KEY, or derived from JWT_SECRET when DATA_KEY is not set.
 * Changing that key makes saved values unreadable: drivers then enter their account again.
 */
const crypto = require('crypto');
const config = require('../config/env');

const key = Buffer.from(crypto.hkdfSync('sha256', config.dataKey || config.jwtSecret, 'emcab', 'bank-account-v1', 32));

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

/** The original text, or null if it can't be read (for example after the key changed). */
function decrypt(stored) {
  try {
    const [v, iv, tag, data] = String(stored).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

module.exports = { encrypt, decrypt };
