/**
 * Road routes and road distances from an OSRM server (OpenStreetMap roads).
 *
 * - getRoute / getDistances: cached. If the server is slow or down they fall back to a straight
 *   line marked `approximate`, so a booking never fails because of routing.
 * - tripProgress: the route of a trip's current leg (driver → patient, then patient → hospital),
 *   how far along it the driver is, and a new route when the driver leaves it.
 *
 * Only coordinates are sent to the server, never names or booking details.
 */
const config = require('../config/env');
const { haversineKm, round2 } = require('./pricing');

const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 1000;
const OFF_ROUTE_KM = 0.08; // further than this from the line = the driver took another road
const RETRY_MS = 15000; // pause between new routes for one trip
const UPGRADE_MS = 3000; // sooner while there is only a straight line

const point = (p) => ({ lat: Number(p.lat), lng: Number(p.lng) });
const dist = (a, b) => haversineKm(a[0], a[1], b[0], b[1]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lngLat = (p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
const keyOf = (from, to) => `${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;

// ---------- OSRM client ----------
let nextAt = 0; // the public server allows about one request per second
let downUntil = 0; // after a failure, use the fallback for a while instead of waiting every time

async function request(path) {
  const now = Date.now();
  if (!config.routingUrl || now < downUntil) throw new Error('Routing is not available');
  const slot = Math.max(now, nextAt);
  if (slot - now > 5000) throw new Error('Routing is busy');
  nextAt = slot + config.routingGapMs;
  await sleep(slot - now);
  try {
    const r = await fetch(`${config.routingUrl}${path}`, { signal: AbortSignal.timeout(6000) });
    const data = await r.json();
    if (data.code === 'Ok') return data;
    if (['NoRoute', 'NoSegment', 'NoTable'].includes(data.code)) return null; // no road between these points
    throw new Error(`${r.status} ${data.code || ''}`);
  } catch (e) {
    downUntil = Date.now() + 10000;
    console.error('routing:', e.message);
    throw e;
  }
}

const cache = new Map(); // key -> { at, value }
const inflight = new Map(); // key -> promise of a value, or null when it failed

function remember(key, value) {
  cache.delete(key);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
const recall = (key) => {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < CACHE_MS ? hit.value : null;
};

/** Wait at most `wait` ms. A late answer still lands in the cache for next time. */
async function within(key, wait, load) {
  if (!inflight.has(key)) inflight.set(key, load().catch(() => null).finally(() => inflight.delete(key)));
  let timer;
  const late = new Promise((r) => { timer = setTimeout(r, wait, null); });
  const value = await Promise.race([inflight.get(key), late]);
  clearTimeout(timer);
  return value;
}

function straight(from, to) {
  return { points: [[from.lat, from.lng], [to.lat, to.lng]], km: haversineKm(from.lat, from.lng, to.lat, to.lng), approximate: true };
}

const lengthOf = (points) => points.reduce((km, p, i) => (i ? km + dist(points[i - 1], p) : 0), 0);

/** Road route between two points: { points: [[lat, lng], …], km, approximate }. */
async function getRoute(from, to, { wait = 3000 } = {}) {
  from = point(from);
  to = point(to);
  const key = `route ${keyOf(from, to)}`;
  return recall(key) || (await within(key, wait, async () => {
    const data = await request(`/route/v1/driving/${lngLat(from)};${lngLat(to)}?overview=full&geometries=geojson`);
    let route = straight(from, to);
    if (data) {
      // The road starts and ends at the nearest street; join it to the exact points.
      const road = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const points = [[from.lat, from.lng], ...road, [to.lat, to.lng]].filter((p, i, all) => !i || dist(all[i - 1], p) > 0.0005 || i === all.length - 1);
      route = { points, km: lengthOf(points), approximate: false };
    }
    remember(key, route);
    return route;
  })) || straight(from, to);
}

/** Road distance from each start to one destination, in a single request: [{ km, approximate }]. */
async function getDistances(froms, to, { wait = 3000 } = {}) {
  froms = froms.map(point);
  to = point(to);
  const known = (f) => recall(`route ${keyOf(f, to)}`) || recall(`km ${keyOf(f, to)}`);
  const missing = froms.filter((f) => !known(f));
  if (missing.length) {
    await within(`table ${missing.map((f) => keyOf(f, to)).join(' ')}`, wait, async () => {
      const n = missing.length;
      const data = await request(`/table/v1/driving/${[...missing, to].map(lngLat).join(';')}?sources=${missing.map((_, i) => i).join(';')}&destinations=${n}&annotations=distance`);
      missing.forEach((f, i) => {
        const metres = data?.distances?.[i]?.[0];
        const value = metres == null
          ? { km: straight(f, to).km, approximate: true }
          : { km: (metres + data.sources[i].distance + data.destinations[0].distance) / 1000, approximate: false };
        remember(`km ${keyOf(f, to)}`, value);
      });
      return true;
    });
  }
  return froms.map((f) => {
    const { km, approximate } = known(f) || straight(f, to);
    return { km, approximate };
  });
}

// ---------- Position on a route ----------

/** The point `km` from the start of the line. */
function pointAt(points, km) {
  let left = km;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const len = dist(a, b);
    if (left <= len) {
      const f = len ? Math.max(0, left) / len : 1;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    left -= len;
  }
  return points[points.length - 1];
}

/**
 * Closest place on the line to `pos`: { along, off } in km. Where the route passes the same spot
 * twice, the place nearest to the last known progress wins.
 */
function locate(points, pos, last = 0) {
  if (dist(pointAt(points, last), pos) < 0.015) return { along: last, off: dist(pointAt(points, last), pos) };
  const kx = Math.cos((pos[0] * Math.PI) / 180);
  let best = null;
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const len = dist(a, b);
    const dx = (b[1] - a[1]) * kx;
    const dy = b[0] - a[0];
    const d2 = dx * dx + dy * dy;
    const f = d2 ? Math.min(1, Math.max(0, ((pos[1] - a[1]) * kx * dx + (pos[0] - a[0]) * dy) / d2)) : 0;
    const off = dist([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], pos);
    const along = start + len * f;
    const score = off + 0.02 * Math.abs(along - last);
    if (!best || score < best.score) best = { along, off, score };
    start += len;
  }
  return { along: best.along, off: best.off };
}

// ---------- Trips ----------
const trips = new Map(); // booking id -> { key, leg, ready, checkedAt, refreshing }
let legId = Date.now(); // new for every route, so clients know when to fetch the line again

const newLeg = (route) => ({ id: ++legId, ...route, along: 0 });

/**
 * Current leg of a trip and the driver's progress on it. `target` is where the driver is heading.
 * Returns { leg, along, remaining_km }; `along` is null while the driver is off the route, so maps
 * show the real GPS position instead of a place on the line.
 */
async function tripProgress(booking, pos, target, { wait = 3000 } = {}) {
  const here = point(pos);
  const at = [here.lat, here.lng];
  const key = `${booking.driver_id}>${Number(target.lat).toFixed(5)},${Number(target.lng).toFixed(5)}`;
  let t = trips.get(booking.id);
  if (!t || t.key !== key) {
    const fresh = { key, leg: null, checkedAt: Date.now(), refreshing: false };
    fresh.ready = getRoute(here, target, { wait }).then((r) => { fresh.leg = newLeg(r); });
    t = fresh;
    trips.delete(booking.id);
    trips.set(booking.id, t);
    if (trips.size > 500) trips.delete(trips.keys().next().value);
  }
  await t.ready;
  const { along, off } = locate(t.leg.points, at, t.leg.along);
  t.leg.along = along;

  // Left the route, or only have a straight line so far: get a road route in the background.
  if ((off > OFF_ROUTE_KM || t.leg.approximate) && !t.refreshing && Date.now() - t.checkedAt > (t.leg.approximate ? UPGRADE_MS : RETRY_MS)) {
    t.refreshing = true;
    t.checkedAt = Date.now();
    getRoute(here, target, { wait: 8000 })
      .then((r) => { if (!r.approximate) t.leg = newLeg(r); })
      .finally(() => { t.refreshing = false; });
  }
  return { leg: t.leg, along: off > OFF_ROUTE_KM ? null : along, remaining_km: round2(Math.max(0, t.leg.km - along) + off) };
}

const endTrip = (bookingId) => trips.delete(bookingId);

/** The part of a leg that clients draw. */
const legView = (leg) => ({ id: leg.id, points: leg.points, km: round2(leg.km), approximate: leg.approximate });

module.exports = { getRoute, getDistances, tripProgress, endTrip, legView, pointAt, locate };
