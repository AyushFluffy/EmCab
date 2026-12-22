/**
 * Bengaluru hospitals (database/hospitals.json) and vet clinics (database/vets.json): nearest ones for a
 * booking, search by name or area. kind is 'human' or 'vet'; the two are never mixed.
 */
const { query } = require('../config/db');

const FIELDS = 'id, kind, name, type, speciality, emergency, phone, address, area, pincode, lat, lng, priority';
const DIST = `6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(lat - ?) / 2), 2)
              + COS(RADIANS(?)) * COS(RADIANS(lat)) * POWER(SIN(RADIANS(lng - ?) / 2), 2)))`;

function shape(h) {
  return {
    ...h,
    lat: Number(h.lat), lng: Number(h.lng), emergency: h.emergency == null ? null : !!h.emergency,
    distance_km: h.distance_km == null ? undefined : Math.round(h.distance_km * 10) / 10,
    for_ambulance: h.priority < 3,
  };
}

/**
 * Nearest hospitals to a point. By default only ones suited to an ambulance trip, those listing
 * emergency care first when they are about as close (each priority step counts as 2 km).
 */
async function nearest(lat, lng, { limit = 8, q = '', all = false, maxKm = null, kind = 'human' } = {}) {
  const where = ['kind = ?'];
  const params = [lat, lat, lng, kind];
  if (!all) where.push('priority < 3');
  if (q) {
    where.push('(name LIKE ? OR area LIKE ? OR address LIKE ? OR pincode = ?)');
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    params.push(like, like, like, q);
  }
  const rows = await query(
    `SELECT * FROM (SELECT ${FIELDS}, ${DIST} AS distance_km FROM hospitals
       WHERE ${where.join(' AND ')}) h
      ${maxKm ? 'WHERE distance_km <= ?' : ''}
      ORDER BY ${q ? 'distance_km' : 'distance_km + priority * 2'} LIMIT ?`,
    [...params, ...(maxKm ? [maxKm] : []), Math.min(Number(limit) || 8, 50)]
  );
  return rows.map(shape);
}

/** Where an ambulance should take the patient when nobody chose: the best nearby hospital. */
async function bestFor(lat, lng, kind = 'human') {
  const [h] = await nearest(lat, lng, { limit: 1, maxKm: 30, kind });
  return h || null;
}

/** A label to store on a booking: name and area. */
const label = (h) => (h.area && !h.name.toLowerCase().includes(h.area.toLowerCase()) ? `${h.name}, ${h.area}` : h.name);

module.exports = { nearest, bestFor, label };
