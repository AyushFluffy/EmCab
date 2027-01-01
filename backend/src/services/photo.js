const crypto = require('crypto');
const { HttpError } = require('../utils');

const MAX_PHOTO = 300 * 1024;

/** A photo sent as a data URL. Only real JPEG, PNG or WebP files are accepted. Returns { buf, type, key }. */
function parsePhoto(image, max = MAX_PHOTO) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(image || ''));
  if (!m) throw new HttpError(400, 'Choose a JPEG, PNG or WebP photo');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > max) throw new HttpError(413, `Photo is too large (max ${max >= 1024 * 1024 ? `${max / 1024 / 1024} MB` : `${max / 1024} KB`})`);
  const type = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'image/jpeg'
    : buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
      : buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
  if (!type) throw new HttpError(400, 'That file is not a photo');
  return { buf, type, key: crypto.randomBytes(12).toString('hex') };
}

module.exports = { parsePhoto };
