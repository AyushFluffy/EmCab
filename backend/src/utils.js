class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wrap async route handlers so thrown errors reach the error middleware. */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireFields(body, fields) {
  for (const f of fields) {
    const v = body[f];
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      throw new HttpError(400, `${f} is required`);
    }
  }
}

function toCoord(v, name, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name} is invalid`);
  return n;
}

const lat = (v, name = 'lat') => toCoord(v, name, -90, 90);
const lng = (v, name = 'lng') => toCoord(v, name, -180, 180);

const optStr = (v, max = 255) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

module.exports = { HttpError, ah, requireFields, lat, lng, optStr };
