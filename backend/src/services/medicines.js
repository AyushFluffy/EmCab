/**
 * Medicine orders: which pharmacy gets a prescription, and what happens when nobody answers.
 * A prescription is shown to one pharmacy at a time, nearest first. The delivery clock starts when the
 * patient accepts the price, so pharmacies must be close enough to pack and deliver in time.
 */
const config = require('../config/env');
const { query, one } = require('../config/db');
const { SQL_DISTANCE } = require('./pricing');
const { emitToUser } = require('./realtime');

const ACTIVE = ['requested', 'quoted', 'confirmed', 'on_the_way'];

/** Everything except the photo, which has its own login-protected address. */
const COLS = `o.id, o.citizen_id, o.pharmacy_id, o.status, o.patient_name, o.allergies, o.notes, o.address, o.lat, o.lng, o.distance_km,
  o.items, o.medicines_total, o.delivery_fee, o.total, o.rider_name, o.rider_phone, o.delivery_code, o.code_tries, o.reason, o.cancelled_by,
  o.assigned_at, o.quoted_at, o.confirmed_at, o.due_at, o.dispatched_at, o.delivered_at, o.created_at,
  p.name AS pharmacy_name, p.phone AS pharmacy_phone, p.address AS pharmacy_address, p.pharmacist_name, p.licence_number,
  p.user_id AS pharmacy_user_id, u.full_name AS citizen_name, u.phone AS citizen_phone`;
const FROM = `FROM medicine_orders o JOIN users u ON u.id = o.citizen_id LEFT JOIN pharmacies p ON p.id = o.pharmacy_id`;

const getOrder = (id) => one(`SELECT ${COLS} ${FROM} WHERE o.id = ?`, [Number(id)]);

/** What the patient may see. */
function forCitizen({ pharmacy_user_id, code_tries, citizen_name, citizen_phone, ...o }) {
  return { ...o, delivery_code: o.status === 'on_the_way' ? o.delivery_code : null };
}
/** What the pharmacy may see: never the delivery code; the phone number only once the patient has accepted. */
function forPharmacy({ pharmacy_user_id, code_tries, delivery_code, citizen_phone, ...o }) {
  return {
    ...o,
    citizen_phone: ['confirmed', 'on_the_way'].includes(o.status) ? citizen_phone : null,
    respond_by: o.status === 'requested' && o.assigned_at ? new Date(new Date(o.assigned_at).getTime() + config.medResponseSec * 1000) : null,
  };
}

function notify(o) {
  const payload = { order_id: o.id, status: o.status };
  emitToUser(o.citizen_id, 'medicine:updated', payload);
  emitToUser(o.pharmacy_user_id, 'medicine:updated', payload);
}
async function notifyId(id) {
  const o = await getOrder(id);
  notify(o);
  return o;
}

/** Open pharmacies within reach of a point, nearest first. */
const nearby = (lat, lng, orderId = 0) => query(
  `SELECT * FROM (SELECT id, user_id, ${SQL_DISTANCE('lat', 'lng')} AS km FROM pharmacies
     WHERE is_open = 1 AND is_active = 1 AND id NOT IN (SELECT pharmacy_id FROM medicine_passes WHERE order_id = ?)) x
   WHERE km <= ? ORDER BY km LIMIT 5`,
  [lat, lat, lng, orderId, config.medRadiusKm]
);

/** Give a waiting order to the nearest pharmacy that hasn't passed on it, or close it if there is none. */
async function assignNext(id) {
  const o = await one(`SELECT id, lat, lng FROM medicine_orders WHERE id = ? AND status = 'requested' AND pharmacy_id IS NULL`, [id]);
  if (!o) return;
  const [p] = await nearby(o.lat, o.lng, id);
  const r = p
    ? await query(`UPDATE medicine_orders SET pharmacy_id = ?, distance_km = ?, assigned_at = NOW() WHERE id = ? AND status = 'requested' AND pharmacy_id IS NULL`, [p.id, p.km, id])
    : await query(`UPDATE medicine_orders SET status = 'no_pharmacy' WHERE id = ? AND status = 'requested' AND pharmacy_id IS NULL`, [id]);
  if (r.affectedRows) await notifyId(id);
}

/** A pharmacy can't take the order, or didn't answer in time: take it back and try the next one. */
async function passOn(id, pharmacyId, reason) {
  const r = await query(
    `UPDATE medicine_orders SET pharmacy_id = NULL, distance_km = NULL, assigned_at = NULL WHERE id = ? AND pharmacy_id = ? AND status = 'requested'`,
    [id, pharmacyId]
  );
  if (!r.affectedRows) return false;
  await query('INSERT IGNORE INTO medicine_passes (order_id, pharmacy_id, reason) VALUES (?, ?, ?)', [id, pharmacyId, reason]);
  const p = await one('SELECT user_id FROM pharmacies WHERE id = ?', [pharmacyId]);
  emitToUser(p.user_id, 'medicine:updated', { order_id: id, status: 'passed' });
  await assignNext(id);
  return true;
}

async function sweep() {
  const silent = await query(
    `SELECT id, pharmacy_id FROM medicine_orders WHERE status = 'requested' AND pharmacy_id IS NOT NULL AND assigned_at < NOW() - INTERVAL ? SECOND`,
    [config.medResponseSec]
  );
  for (const o of silent) await passOn(o.id, o.pharmacy_id, 'timeout');
  // Orders left without a pharmacy, e.g. by a restart halfway through passing one on.
  for (const o of await query(`SELECT id FROM medicine_orders WHERE status = 'requested' AND pharmacy_id IS NULL`)) await assignNext(o.id);
  const unanswered = await query(`SELECT id FROM medicine_orders WHERE status = 'quoted' AND quoted_at < NOW() - INTERVAL ? SECOND`, [config.medQuoteSec]);
  for (const o of unanswered) {
    const r = await query(
      `UPDATE medicine_orders SET status = 'cancelled', cancelled_by = 'system', reason = 'The price was not accepted in time' WHERE id = ? AND status = 'quoted'`,
      [o.id]
    );
    if (r.affectedRows) await notifyId(o.id);
  }
}

let timer = null;
function startSweeper(intervalMs = 5000) {
  if (!timer) timer = setInterval(() => sweep().catch((e) => console.error('medicine sweeper:', e.message)), intervalMs);
}
function stopSweeper() {
  clearInterval(timer);
  timer = null;
}

module.exports = { ACTIVE, COLS, FROM, getOrder, forCitizen, forPharmacy, notifyId, nearby, assignNext, passOn, startSweeper, stopSweeper };
