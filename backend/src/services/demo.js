/**
 * DEMO MODE (DEMO_MODE=true) — for prototypes and presentations only.
 *
 * - spawnAround(lat, lng): places several simulated drivers per service category near a point
 *   (re-using idle demo drivers, creating new ones only when needed).
 * - caseForDriver(driver): a simulated patient near a real logged-in driver books that driver's
 *   vehicle type, so the driver gets an offer. Also runs by itself for drivers who are online.
 * - A bot loop drives every simulated driver through the *real* API with its own JWT:
 *   accept offer → drive to pickup → arrived → patient on board → drive to hospital → complete.
 *   (First-Aid Bike: accept → drive → arrived → first aid on the spot → complete.)
 *
 * Simulated drivers are normal driver rows whose email ends with @demo.emcab.local,
 * so every booking, matching, tracking, invoice and report code path is the real one.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { query, one } = require('../config/db');
const { signToken } = require('../middleware/auth');
const { HttpError } = require('../utils');
const { emitToUser, isConnected } = require('./realtime');
const { pickCase, transferCase } = require('./cases');
const hospitals = require('./hospitals');
const { tripProgress, pointAt } = require('./routing');

const DEMO_DOMAIN = config.demoDomain;
const NAMES = [
  'Ravi Kumar', 'Suresh Rao', 'Imran Khan', 'Manjunath G', 'Arjun Nair', 'Vikram Singh', 'Deepak Shetty', 'Kiran Reddy',
  'Rahul Verma', 'Naveen Joshi', 'Lakshmi Devi', 'Anil Kapoor', 'Joseph Mathew', 'Priya Menon', 'Salman Sheikh', 'Harish Gowda',
  'Sunita Yadav', 'Prakash Hegde', 'Mohan Das', 'Rekha Pillai', 'Ganesh Iyer', 'Farhan Ali', 'Dinesh Patil', 'Kavya Shenoy',
];
const PATIENTS = [
  ['Asha Kulkarni', 'Female'], ['Rohan Mehta', 'Male'], ['Fatima Begum', 'Female'], ['Sanjay Gupta', 'Male'], ['Neha Bhat', 'Female'],
  ['George Thomas', 'Male'], ['Pooja Sharma', 'Female'], ['Abdul Rahman', 'Male'], ['Divya Prasad', 'Female'], ['Karthik Raman', 'Male'],
  ['Meera Nambiar', 'Female'], ['Vijay Chauhan', 'Male'],
];
const any = (list) => list[crypto.randomInt(list.length)];
/** Not a dialable number, so nobody rings a stranger from a demo screen. */
const fakePhone = () => `00000${String(crypto.randomInt(100000)).padStart(5, '0')}`;
const PLATE = () => `KA0${1 + Math.floor(Math.random() * 9)}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${1000 + Math.floor(Math.random() * 9000)}`;
// Simulated drive: one GPS fix per STEP_KM of road, within these limits per leg.
const STEP_KM = 0.15;
const MIN_STEPS = 12;
const MAX_STEPS = 40;

const tokens = new Map();
const tokenFor = (userId) => {
  if (!tokens.has(userId)) tokens.set(userId, signToken(userId));
  return tokens.get(userId);
};

async function call(userId, method, path, body) {
  const r = await fetch(`http://127.0.0.1:${config.port}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(userId)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path}: ${data.error || r.status}`);
  return data;
}

/** A point `km` away from (lat,lng) in a random direction. */
function offset(lat, lng, minKm, maxKm) {
  const d = minKm + Math.random() * (maxKm - minKm);
  const b = Math.random() * 2 * Math.PI;
  return {
    lat: lat + (d / 111.32) * Math.cos(b),
    lng: lng + (d / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(b),
  };
}

const isPet = (code) => code.startsWith('PET_');
const PET_NAMES = { dog: ['Bruno', 'Simba', 'Rocky', 'Coco'], cat: ['Kitty', 'Misty', 'Tiger', 'Luna'] };

/** A real hospital (or vet) near a simulated pickup: one of the 3 best within 15 km, else a point 2–4 km away. */
async function caseHospital(pickup, categoryCode) {
  const kind = isPet(categoryCode) ? 'vet' : 'human';
  const near = await hospitals.nearest(pickup.lat, pickup.lng, { limit: 3, maxKm: 15, kind });
  if (near.length) {
    const h = near[crypto.randomInt(near.length)];
    return { lat: h.lat, lng: h.lng, name: hospitals.label(h) };
  }
  return { ...offset(pickup.lat, pickup.lng, 2, 4), name: kind === 'vet' ? 'Nearest vet clinic' : 'Nearest hospital' };
}

const IDLE = `NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id = d.id AND b.status IN ('accepted','arrived','picked_up'))
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.offered_driver_id = d.id AND b.status = 'searching')`;

// One random, unknown password for all simulated accounts: nobody logs in to them.
let hashPromise = null;
const unusableHash = () => (hashPromise ||= bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10));

async function createDemoDriver(categoryId) {
  const hash = await unusableHash();
  for (let attempt = 0; attempt < 5; attempt++) {
    const tag = crypto.randomBytes(4).toString('hex');
    try {
      const u = await query(
        `INSERT INTO users (full_name, email, phone, password_hash, active_role) VALUES (?,?,?,?, 'driver')`,
        [NAMES[Math.floor(Math.random() * NAMES.length)], `driver-${tag}${DEMO_DOMAIN}`, fakePhone(), hash]
      );
      await query('INSERT INTO drivers (user_id, category_id, vehicle_number, license_number) VALUES (?,?,?,?)', [
        u.insertId, categoryId, PLATE(), `DEMO-${tag.toUpperCase()}`,
      ]);
      return u.insertId;
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY') throw e;
    }
  }
  throw new Error('Could not create demo driver');
}

const NEAR = 'ABS(d.current_lat - ?) < 0.03 AND ABS(d.current_lng - ?) < 0.03';

/** Make sure every active category has enough idle simulated drivers 0.5–2.6 km from the point. */
async function fillCategory(categoryId, lat, lng) {
  const [{ n }] = await query(
    `SELECT COUNT(*) AS n FROM drivers d JOIN users u ON u.id = d.user_id
      WHERE u.email LIKE ? AND d.category_id = ? AND d.is_online = 1 AND ${NEAR} AND ${IDLE}`,
    [`%${DEMO_DOMAIN}`, categoryId, lat, lng]
  );
  const missing = config.demoDriversPerService - n;
  if (missing <= 0) return;
  const idle = await query(
    `SELECT d.user_id FROM drivers d JOIN users u ON u.id = d.user_id
      WHERE u.email LIKE ? AND d.category_id = ? AND ${IDLE}
        AND NOT (d.is_online = 1 AND d.current_lat IS NOT NULL AND ${NEAR})`,
    [`%${DEMO_DOMAIN}`, categoryId, lat, lng]
  );
  for (let i = 0; i < missing; i++) {
    const userId = idle[i] ? idle[i].user_id : await createDemoDriver(categoryId);
    await query(`UPDATE users SET active_role = 'driver' WHERE id = ?`, [userId]);
    const p = offset(lat, lng, 0.5, 2.6);
    await call(userId, 'POST', '/drivers/me/location', { lat: p.lat, lng: p.lng, accuracy: 5 });
    await call(userId, 'PATCH', '/drivers/me/status', { is_online: true });
  }
}

// One spawn at a time, so quick pin moves do not each create their own set of drivers.
let spawning = Promise.resolve();
function spawnAround(lat, lng) {
  const run = spawning.then(async () => {
    const cats = await query('SELECT id FROM service_categories WHERE is_active = 1');
    await Promise.all(cats.map((c) => fillCategory(c.id, lat, lng)));
  });
  spawning = run.catch(() => {});
  return run;
}

// ---------------- simulated cases ----------------
async function saveCase(bookingId, k) {
  await query(
    `REPLACE INTO simulated_cases (booking_id, title, severity, patient_age, patient_gender, situation, vitals, equipment, care_steps, outcome)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [bookingId, k.title, k.severity, k.age, k.gender, k.situation, k.vitals ? JSON.stringify(k.vitals) : null,
      JSON.stringify(k.equipment || []), JSON.stringify(k.steps), k.outcome]
  );
}

const recentTitles = async () => (await query('SELECT title FROM simulated_cases ORDER BY created_at DESC, booking_id DESC LIMIT 4')).map((r) => r.title);

/** Case for a booking treated by a simulated driver; fits the vehicle and the patient's own notes. */
async function assignCase(b) {
  const parent = b.parent_booking_id ? await one('SELECT * FROM simulated_cases WHERE booking_id = ?', [b.parent_booking_id]) : null;
  const k = parent ? transferCase(parent) : pickCase(b.category_code, { notes: b.patient_notes, pet: b.pet_type, avoid: await recentTitles() });
  await saveCase(b.id, k);
  return k;
}

/** A simulated patient who is not in a booking right now. */
async function freePatient() {
  const idle = await query(
    `SELECT u.id, u.full_name FROM users u WHERE u.email LIKE ?
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.citizen_id = u.id AND b.status IN ('searching','accepted','arrived','picked_up'))
      ORDER BY (SELECT MAX(b2.id) FROM bookings b2 WHERE b2.citizen_id = u.id) ASC`,
    [`patient-%${DEMO_DOMAIN}`]
  );
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM users WHERE email LIKE ?', [`patient-%${DEMO_DOMAIN}`]);
  if (idle.length && n >= PATIENTS.length) {
    return { id: idle[0].id, gender: PATIENTS.find(([name]) => name === idle[0].full_name)?.[1] || null };
  }
  const [name, gender] = PATIENTS[n % PATIENTS.length];
  for (let attempt = 0; ; attempt++) {
    try {
      const u = await query(
        `INSERT INTO users (full_name, email, phone, password_hash, active_role) VALUES (?,?,?,?, 'citizen')`,
        [name, `patient-${crypto.randomBytes(4).toString('hex')}${DEMO_DOMAIN}`, fakePhone(), await unusableHash()]
      );
      return { id: u.insertId, gender };
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY' || attempt >= 5) throw e;
    }
  }
}

const auto = new Map(); // driver id -> { nextAt, missed }: pacing of automatic cases
const busy = new Set(); // driver ids a case is being created for

/** A simulated patient near this driver books their vehicle type. Returns the booking id. */
async function caseForDriver(d, { automatic = false } = {}) {
  if (!d.is_online) throw new HttpError(409, 'Go online first to receive a case');
  if (busy.has(d.id)) throw new HttpError(409, 'A case is already on its way to you');
  busy.add(d.id);
  try {
    const open = await one(
      `SELECT id FROM bookings WHERE (driver_id = ? AND status IN ('accepted','arrived','picked_up'))
          OR (offered_driver_id = ? AND status = 'searching') LIMIT 1`,
      [d.id, d.id]
    );
    if (open) throw new HttpError(409, 'You already have a case');
    if (!automatic) auto.delete(d.id); // asking for a case also restarts the automatic ones

    const patient = await freePatient();
    const k = pickCase(d.category_code, {
      invent: true, gender: isPet(d.category_code) ? any(['Male', 'Female']) : patient.gender, avoid: await recentTitles(),
    });
    const pickup = offset(Number(d.current_lat), Number(d.current_lng), 0.8, 2.5);
    const drop = d.category_code === 'FIRST_AID_BIKE' ? null : await caseHospital(pickup, d.category_code);
    const { booking } = await call(patient.id, 'POST', '/bookings', {
      category_id: d.category_id, location_mode: 'gps', pickup_lat: pickup.lat, pickup_lng: pickup.lng, pickup_address: k.place,
      ...(k.pet && { pet_type: k.pet, pet_name: any(PET_NAMES[k.pet]) }),
      ...(drop && { drop_lat: drop.lat, drop_lng: drop.lng, drop_address: drop.name }),
    });
    await saveCase(booking.id, k);
    if (!booking.offered_driver_id) {
      await call(patient.id, 'POST', `/bookings/${booking.id}/cancel`, { reason: 'Simulated case not assigned' });
      throw new HttpError(409, 'Your location is out of date. Set your position on the map and try again');
    }
    // The offer went out before the case was stored: refresh the driver's screen.
    const to = await one('SELECT user_id FROM drivers WHERE id = ?', [booking.offered_driver_id]);
    if (to) emitToUser(to.user_id, 'booking:offer', { id: booking.id });
    return booking.id;
  } finally {
    busy.delete(d.id);
  }
}

/** Send cases to real drivers who are online with the app open; clear the ones nobody took. */
async function feedRealDrivers() {
  const stale = await query(
    `SELECT b.id, b.citizen_id FROM bookings b JOIN users u ON u.id = b.citizen_id
      WHERE u.email LIKE ? AND b.status = 'searching' AND b.offered_driver_id IS NULL AND b.created_at < NOW() - INTERVAL 3 SECOND`,
    [`patient-%${DEMO_DOMAIN}`]
  );
  for (const b of stale) await call(b.citizen_id, 'POST', `/bookings/${b.id}/cancel`, { reason: 'Simulated case not taken' });

  const drivers = await query(
    `SELECT d.id, d.user_id, d.category_id, c.code AS category_code, d.is_online, d.current_lat, d.current_lng, ${IDLE} AS idle,
            EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id = d.id AND b.status IN ('accepted','arrived','picked_up')) AS on_trip,
            EXISTS (SELECT 1 FROM bookings b JOIN users p ON p.id = b.citizen_id
                     WHERE b.category_id = d.category_id AND b.status = 'searching' AND p.email NOT LIKE ?) AS real_waiting
       FROM drivers d JOIN users u ON u.id = d.user_id JOIN service_categories c ON c.id = d.category_id
      WHERE u.email NOT LIKE ? AND u.active_role = 'driver' AND d.is_online = 1 AND d.current_lat IS NOT NULL
        AND d.location_updated_at >= NOW() - INTERVAL ? SECOND`,
    [`%${DEMO_DOMAIN}`, `%${DEMO_DOMAIN}`, config.locationFreshSec]
  );
  const online = new Set();
  const gap = config.demoCaseGapSec * 1000;
  for (const d of drivers) {
    if (!isConnected(d.user_id)) continue;
    online.add(d.id);
    if (!auto.has(d.id)) auto.set(d.id, { nextAt: Date.now() + Math.min(gap, 6000), missed: 0 });
    const st = auto.get(d.id);
    if (d.on_trip) st.missed = 0;
    if (!d.idle) {
      st.nextAt = Date.now() + gap;
      continue;
    }
    // Real patients come first; stop after 3 cases in a row nobody accepted.
    if (d.real_waiting || st.missed >= 3 || Date.now() < st.nextAt) continue;
    st.missed += 1;
    st.nextAt = Date.now() + gap;
    await caseForDriver(d, { automatic: true }).catch((e) => console.error('demo case:', e.message));
  }
  for (const id of auto.keys()) if (!online.has(id)) auto.delete(id);
}

// ---------------- bot loop ----------------
const waits = new Map(); // bookingId -> ticks waited at pickup
const chosen = new Map(); // bookingId -> hospital picked by the simulated driver when the patient gave none
const roadless = new Map(); // bookingId -> ticks spent waiting for a road route

/**
 * One GPS fix further along the road to the target. Every step covers the same road distance, so a
 * longer route takes longer. Returns true once there.
 */
async function stepAlongRoad(userId, booking, here, target) {
  const { leg } = await tripProgress(booking, here, target);
  // Give the router a moment before settling for a straight line.
  const waited = roadless.get(booking.id) || 0;
  if (leg.approximate && config.routingUrl && waited < 4) {
    roadless.set(booking.id, waited + 1);
    return false;
  }
  const steps = Math.min(MAX_STEPS, Math.max(MIN_STEPS, Math.ceil(leg.km / STEP_KM)));
  leg.along = Math.min(leg.km, leg.along + leg.km / steps);
  const there = leg.km - leg.along < 0.001;
  const [lat, lng] = there ? [target.lat, target.lng] : pointAt(leg.points, leg.along);
  await call(userId, 'POST', '/drivers/me/location', { lat, lng, accuracy: 5 });
  if (there) roadless.delete(booking.id);
  return there;
}

async function driveOne(d) {
  const offer = await one(
    `SELECT id, TIMESTAMPDIFF(SECOND, offered_at, NOW()) AS age FROM bookings WHERE offered_driver_id = ? AND status = 'searching'`,
    [d.id]
  );
  if (offer) {
    if (offer.age >= 3) await call(d.user_id, 'POST', `/bookings/${offer.id}/accept`);
    return;
  }
  const b = await one(
    `SELECT b.*, c.code AS category_code FROM bookings b JOIN service_categories c ON c.id = b.category_id
      WHERE b.driver_id = ? AND b.status IN ('accepted','arrived','picked_up') LIMIT 1`,
    [d.id]
  );
  const here = { lat: Number(d.lat), lng: Number(d.lng) };
  if (!b) {
    // Idle: keep GPS fresh so the driver stays matchable.
    if (d.stale_sec > 60 && d.lat != null) await call(d.user_id, 'POST', '/drivers/me/location', { ...here, accuracy: 5 });
    return;
  }
  const pickup = { lat: Number(b.pickup_lat), lng: Number(b.pickup_lng) };
  if (b.status === 'accepted') {
    if (await stepAlongRoad(d.user_id, b, here, pickup)) await call(d.user_id, 'POST', `/bookings/${b.id}/arrived`);
  } else if (b.status === 'arrived') {
    const w = (waits.get(b.id) || 0) + 1;
    waits.set(b.id, w);
    if (w >= 4) {
      waits.delete(b.id);
      if (b.category_code === 'FIRST_AID_BIKE') {
        const k = await assignCase(b);
        await call(d.user_id, 'POST', `/bookings/${b.id}/complete`, { description: k.outcome, treatment_given: k.steps.join('. ') });
      } else {
        await assignCase(b);
        await call(d.user_id, 'POST', `/bookings/${b.id}/picked-up`);
      }
    }
  } else if (b.status === 'picked_up') {
    // No hospital chosen → drive to a real hospital near the pickup.
    if (b.drop_lat == null && !chosen.has(b.id)) chosen.set(b.id, await caseHospital(pickup, b.category_code));
    const own = chosen.get(b.id);
    const target = own || { lat: Number(b.drop_lat), lng: Number(b.drop_lng) };
    if (await stepAlongRoad(d.user_id, b, here, target)) {
      chosen.delete(b.id);
      const k = (await one('SELECT outcome, care_steps FROM simulated_cases WHERE booking_id = ?', [b.id])) || {};
      await call(d.user_id, 'POST', `/bookings/${b.id}/complete`, {
        description: k.outcome || (isPet(b.category_code) ? 'Pet reached the vet clinic with its owner.' : 'Patient taken to hospital in a stable condition.'),
        treatment_given: (k.care_steps || []).join('. '),
        hospital_name: b.drop_address || own?.name || (isPet(b.category_code) ? 'Nearest vet clinic' : 'Nearest hospital'),
      });
    }
  }
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    const drivers = await query(
      `SELECT d.id, d.user_id, d.current_lat AS lat, d.current_lng AS lng,
              TIMESTAMPDIFF(SECOND, d.location_updated_at, NOW()) AS stale_sec
         FROM drivers d JOIN users u ON u.id = d.user_id
        WHERE u.email LIKE ? AND d.is_online = 1`,
      [`%${DEMO_DOMAIN}`]
    );
    for (const d of drivers) {
      try {
        await driveOne(d);
      } catch (e) {
        console.error('demo driver', d.id, e.message);
      }
    }
    await feedRealDrivers();
  } finally {
    running = false;
  }
}

let timer = null;
function startDemoBots() {
  if (timer) return;
  timer = setInterval(() => tick().catch((e) => console.error('demo tick:', e.message)), config.demoStepMs);
  console.log(`Demo mode ON: simulated drivers will appear around booking locations (step ${config.demoStepMs} ms)`);
}
function stopDemoBots() {
  clearInterval(timer);
  timer = null;
}

/** Demo only: two simulated donors with a compatible group answer a blood request a few seconds apart. */
async function simulateDonors(request) {
  const { CAN_RECEIVE_FROM } = require('./medical');
  const groups = CAN_RECEIVE_FROM[request.blood_group];
  for (const [i, wait] of [4000, 9000].entries()) {
    await new Promise((r) => setTimeout(r, i ? wait - 4000 : wait));
    const still = await query(`SELECT b.citizen_id, d.user_id AS driver_user_id FROM blood_requests r JOIN bookings b ON b.id = r.booking_id
      LEFT JOIN drivers d ON d.id = b.driver_id WHERE r.id = ? AND r.status = 'open'`, [request.id]);
    if (!still.length) return;
    const u = await query(
      `INSERT INTO users (full_name, email, phone, password_hash, active_role, blood_group, blood_donor) VALUES (?,?,?,?, 'citizen', ?, 1)`,
      [NAMES[crypto.randomInt(NAMES.length)], `donor-${crypto.randomBytes(4).toString('hex')}${DEMO_DOMAIN}`, fakePhone(), await unusableHash(), groups[crypto.randomInt(groups.length)]]
    );
    await query('INSERT INTO blood_responses (request_id, donor_id) VALUES (?,?)', [request.id, u.insertId]);
    const notify = [...new Set([request.requested_by, still[0].citizen_id, still[0].driver_user_id].filter(Boolean))];
    for (const id of notify) emitToUser(id, 'blood:response', { request_id: request.id, booking_id: request.booking_id });
  }
}

module.exports = { simulateDonors, spawnAround, caseForDriver, startDemoBots, stopDemoBots, DEMO_DOMAIN };
