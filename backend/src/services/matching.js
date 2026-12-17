/**
 * Matching engine: offers a searching booking to the nearest free, online driver of the
 * right category, handles rejections/timeouts and gives up after SEARCH_TIMEOUT_SEC.
 */
const config = require('../config/env');
const { query, one, transaction } = require('../config/db');
const { SQL_DISTANCE, round2 } = require('./pricing');
const { emitToUser } = require('./realtime');

const ACTIVE_STATUSES = ['accepted', 'arrived', 'picked_up'];

/** Find the nearest eligible driver for a booking (or null). */
async function findNearestDriver(booking) {
  const dist = SQL_DISTANCE('d.current_lat', 'd.current_lng');
  return one(
    `SELECT d.id, d.user_id, ${dist} AS distance_km
       FROM drivers d
       JOIN users u ON u.id = d.user_id
      WHERE d.is_online = 1
        AND u.active_role = 'driver'
        AND d.category_id = ?
        AND d.current_lat IS NOT NULL
        AND d.location_updated_at >= NOW() - INTERVAL ? SECOND
        AND d.user_id <> ?
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id = d.id AND b.status IN ('accepted','arrived','picked_up'))
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.offered_driver_id = d.id AND b.status = 'searching' AND b.id <> ?)
        AND NOT EXISTS (SELECT 1 FROM booking_rejections r WHERE r.booking_id = ? AND r.driver_id = d.id)
        -- Simulated patients exist for real drivers to practise on, so simulated drivers skip them.
        AND NOT (u.email LIKE ? AND EXISTS (SELECT 1 FROM users p WHERE p.id = ? AND p.email LIKE ?))
     HAVING distance_km <= ?
      ORDER BY (u.email LIKE '%@demo.emcab.local') ASC, distance_km ASC
      LIMIT 1`,
    [
      booking.pickup_lat, booking.pickup_lat, booking.pickup_lng,
      booking.category_id, config.locationFreshSec, booking.citizen_id,
      booking.id, booking.id, `%${config.demoDomain}`, booking.citizen_id, `%${config.demoDomain}`, config.matchRadiusKm,
    ]
  );
}

async function bookingOfferPayload(bookingId) {
  const b = await one(
    `SELECT b.id, b.pickup_lat, b.pickup_lng, b.pickup_address, b.drop_lat, b.drop_lng, b.drop_address,
            b.patient_notes, b.estimated_fare, b.estimated_km, b.change_fee, c.name AS category_name,
            u.full_name AS citizen_name
       FROM bookings b JOIN service_categories c ON c.id = b.category_id JOIN users u ON u.id = b.citizen_id
      WHERE b.id = ?`,
    [bookingId]
  );
  return { ...b, expires_in_sec: config.offerTimeoutSec };
}

/**
 * Offer the booking to the next nearest driver. Safe to call repeatedly:
 * it only acts on bookings that are still `searching` with no pending offer.
 */
async function offerNext(bookingId) {
  const booking = await one(`SELECT * FROM bookings WHERE id = ? AND status = 'searching'`, [bookingId]);
  if (!booking || booking.offered_driver_id) return null;

  const driver = await findNearestDriver(booking);
  if (!driver) return null;

  // Conditional update: only one caller can place the offer.
  const res = await query(
    `UPDATE bookings SET offered_driver_id = ?, offered_at = NOW()
      WHERE id = ? AND status = 'searching' AND offered_driver_id IS NULL`,
    [driver.id, bookingId]
  );
  if (res.affectedRows !== 1) return null;

  const payload = await bookingOfferPayload(bookingId);
  payload.driver_distance_km = round2(driver.distance_km);
  emitToUser(driver.user_id, 'booking:offer', payload);
  emitToUser(booking.citizen_id, 'booking:updated', { booking_id: bookingId, status: 'searching' });
  return driver;
}

/** Record that the currently offered driver passed on the booking, then try the next one. */
async function declineOffer(bookingId, driverId, reason) {
  const released = await transaction(async (c) => {
    const r = await c.q(
      `UPDATE bookings SET offered_driver_id = NULL, offered_at = NULL
        WHERE id = ? AND status = 'searching' AND offered_driver_id = ?`,
      [bookingId, driverId]
    );
    if (r.affectedRows !== 1) return false;
    await c.q('INSERT INTO booking_rejections (booking_id, driver_id, reason) VALUES (?,?,?)', [bookingId, driverId, reason]);
    return true;
  });
  if (released && reason === 'timeout') {
    const d = await one('SELECT user_id FROM drivers WHERE id = ?', [driverId]);
    if (d) emitToUser(d.user_id, 'booking:offer_revoked', { booking_id: bookingId, reason });
  }
  if (released) await offerNext(bookingId);
  return released;
}

/** Periodic housekeeping: expire stale offers, retry unoffered bookings, give up on old searches. */
async function sweep() {
  const expired = await query(
    `SELECT id, offered_driver_id FROM bookings
      WHERE status = 'searching' AND offered_driver_id IS NOT NULL
        AND offered_at < NOW() - INTERVAL ? SECOND`,
    [config.offerTimeoutSec]
  );
  for (const b of expired) await declineOffer(b.id, b.offered_driver_id, 'timeout');

  const giveUp = await query(
    `SELECT id, citizen_id FROM bookings
      WHERE status = 'searching' AND offered_driver_id IS NULL
        AND search_started_at < NOW() - INTERVAL ? SECOND`,
    [config.searchTimeoutSec]
  );
  for (const b of giveUp) {
    const r = await query(
      `UPDATE bookings SET status = 'no_driver' WHERE id = ? AND status = 'searching' AND offered_driver_id IS NULL`,
      [b.id]
    );
    if (r.affectedRows) emitToUser(b.citizen_id, 'booking:updated', { booking_id: b.id, status: 'no_driver' });
  }

  const waiting = await query(`SELECT id FROM bookings WHERE status = 'searching' AND offered_driver_id IS NULL`);
  for (const b of waiting) await offerNext(b.id);
}

let timer = null;
function startSweeper(intervalMs = 5000) {
  if (timer) return;
  timer = setInterval(() => sweep().catch((e) => console.error('sweeper error:', e.message)), intervalMs);
}
function stopSweeper() {
  clearInterval(timer);
  timer = null;
}

module.exports = { offerNext, declineOffer, sweep, startSweeper, stopSweeper, findNearestDriver, ACTIVE_STATUSES };
