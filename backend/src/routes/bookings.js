const router = require('express').Router();
const config = require('../config/env');
const { query, one, transaction } = require('../config/db');
const { requireAuth, requireCitizen, requireDriver } = require('../middleware/auth');
const { HttpError, ah, requireFields, lat, lng, optStr } = require('../utils');
const pricing = require('../services/pricing');
const routing = require('../services/routing');
const matching = require('../services/matching');
const { emitToUser } = require('../services/realtime');
const { getBookingDetail, loadAuthorized, BIKE } = require('../services/bookingView');
const hospitals = require('../services/hospitals');
const { PET_TYPES, ownPet } = require('../services/pets');

/** Which animal is travelling: a saved pet, or just its type and name. Ignored on services for people. */
async function petDetails(category, body, ownerId) {
  if (!category.for_pets) return {};
  if (body.pet_id) return ownPet(body.pet_id, ownerId);
  if (!PET_TYPES.includes(body.pet_type)) throw new HttpError(400, 'Choose your pet: dog, cat or other');
  return { type: body.pet_type, name: optStr(body.pet_name, 60) };
}

/** No destination given: head for the best hospital near the pickup (none if it is outside Bengaluru). */
async function defaultHospital(pickup) {
  const h = await hospitals.bestFor(pickup.lat, pickup.lng);
  return h ? { drop: { lat: h.lat, lng: h.lng }, dropAddress: hospitals.label(h) } : { drop: null, dropAddress: null };
}

router.use(requireAuth);

async function getCategory(id) {
  const c = await one('SELECT * FROM service_categories WHERE id = ? AND is_active = 1', [Number(id)]);
  if (!c) throw new HttpError(400, 'Unknown or inactive service category');
  return c;
}

function parsePoints(body) {
  const pickup = { lat: lat(body.pickup_lat, 'pickup_lat'), lng: lng(body.pickup_lng, 'pickup_lng') };
  const hasDrop = body.drop_lat !== undefined && body.drop_lat !== null && body.drop_lat !== '';
  const drop = hasDrop ? { lat: lat(body.drop_lat, 'drop_lat'), lng: lng(body.drop_lng, 'drop_lng') } : null;
  return { pickup, drop };
}

/** Nearest free, online driver of a category and how many are available nearby. */
async function nearbyDrivers(categoryId, pickup, excludeUserId) {
  const dist = pricing.SQL_DISTANCE('d.current_lat', 'd.current_lng');
  const rows = await query(
    `SELECT d.current_lat AS lat, d.current_lng AS lng, ${dist} AS distance_km
       FROM drivers d JOIN users u ON u.id = d.user_id
      WHERE d.is_online = 1 AND u.active_role = 'driver' AND d.category_id = ? AND d.user_id <> ?
        AND d.location_updated_at >= NOW() - INTERVAL ? SECOND
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id = d.id AND b.status IN ('accepted','arrived','picked_up'))
     HAVING distance_km <= ? ORDER BY distance_km`,
    [pickup.lat, pickup.lat, pickup.lng, categoryId, excludeUserId, config.locationFreshSec, config.matchRadiusKm]
  );
  return { nearest: rows[0] || null, count: rows.length };
}

/** Estimates for several categories at once, using road distances. `wait` caps the time spent on routing. */
async function estimatesFor(categories, pickup, drop, userId, wait = 3000) {
  const near = [];
  for (const c of categories) near.push(await nearbyDrivers(c.id, pickup, userId));
  const starts = near.filter((n) => n.nearest).map((n) => n.nearest);
  const [route, approaches] = await Promise.all([
    drop && categories.some((c) => c.code !== BIKE) ? routing.getRoute(pickup, drop, { wait }) : null,
    starts.length ? routing.getDistances(starts, pickup, { wait }) : [],
  ]);
  const estimates = categories.map((c, i) => {
    const { nearest, count } = near[i];
    const approach = nearest ? approaches[starts.indexOf(nearest)] : null;
    const trip = c.code === BIKE ? null : route; // the bike never drives to a hospital
    return describeEstimate(c, { nearest, count, approach, trip });
  });
  return { estimates, route };
}

const estimateFor = async (category, pickup, drop, userId, wait) =>
  (await estimatesFor([category], pickup, drop, userId, wait)).estimates[0];

function describeEstimate(category, { nearest, count, approach, trip }) {
  const est = pricing.estimate(category, { approachKm: approach?.km, tripKm: trip?.km });
  return {
    category_id: category.id,
    estimated_fare: est.total,
    km: pricing.round2(est.approachKm + est.tripKm),
    trip_km: est.tripKm,
    approach_km: est.approachKm,
    eta_min: nearest ? pricing.etaMinutes(est.approachKm, category) : null,
    drivers_available: count,
    approximate: !!(approach?.approximate || trip?.approximate), // straight line: no road route available
    breakdown: est,
  };
}

// ---------- Citizen ----------

router.post('/estimate', requireCitizen, ah(async (req, res) => {
  const { pickup, drop } = parsePoints(req.body);
  if (req.body.category_id) {
    return res.json(await estimateFor(await getCategory(req.body.category_id), pickup, drop, req.user.id));
  }
  // No category given: estimate every service for people, or for pets (used by the service picker).
  const forPets = req.body.for_pets ? 1 : 0;
  const cats = await query('SELECT * FROM service_categories WHERE is_active = 1 AND for_pets = ? ORDER BY sort_order', [forPets]);
  const { estimates, route } = await estimatesFor(cats, pickup, drop, req.user.id);
  // Positions of online drivers nearby, to draw on the map (like ride-hailing apps).
  const dist = pricing.SQL_DISTANCE('d.current_lat', 'd.current_lng');
  const nearby = await query(
    `SELECT d.current_lat AS lat, d.current_lng AS lng, c.code AS category_code, ${dist} AS distance_km
       FROM drivers d JOIN users u ON u.id = d.user_id JOIN service_categories c ON c.id = d.category_id
      WHERE d.is_online = 1 AND u.active_role = 'driver' AND d.user_id <> ?
        AND d.location_updated_at >= NOW() - INTERVAL ? SECOND AND c.for_pets = ?
     HAVING distance_km <= 10 ORDER BY distance_km LIMIT 20`,
    [pickup.lat, pickup.lat, pickup.lng, req.user.id, config.locationFreshSec, forPets]
  );
  res.json({
    estimates,
    route: route && { points: route.points, km: pricing.round2(route.km), approximate: route.approximate }, // pickup → hospital
    nearby_drivers: nearby.map(({ lat, lng, category_code }) => ({ lat, lng, category_code })),
  });
}));

/** A person's trip in progress. Pet trips are counted apart, so a pet's auto never blocks an ambulance or SOS. */
const activeBooking = (userId, forPets = false) => one(
  `SELECT b.id FROM bookings b JOIN service_categories c ON c.id = b.category_id
    WHERE b.citizen_id = ? AND c.for_pets = ? AND b.status IN ('searching','accepted','arrived','picked_up')`,
  [userId, forPets ? 1 : 0]
);

/** Save a booking and offer it to the nearest driver. */
async function createBooking(user, { category, mode, pickup, drop, pickupAddress, dropAddress, notes, pet = {}, sos = false }) {
  // SOS: don't hold the call up for routing; the price uses road distance again when a driver accepts.
  const est = await estimateFor(category, pickup, drop, user.id, sos ? 1000 : undefined);
  const r = await query(
    `INSERT INTO bookings (citizen_id, category_id, location_mode, pickup_lat, pickup_lng, pickup_address,
                           drop_lat, drop_lng, drop_address, patient_notes, pet_type, pet_name, pet_id, estimated_km, estimated_fare, is_sos)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      user.id, category.id, mode, pickup.lat, pickup.lng, optStr(pickupAddress),
      drop?.lat ?? null, drop?.lng ?? null, optStr(dropAddress), optStr(notes, 500), pet.type ?? null, pet.name ?? null, pet.id ?? null,
      est.km, est.estimated_fare, sos ? 1 : 0,
    ]
  );
  await matching.offerNext(r.insertId);
  return getBookingDetail(r.insertId);
}

const checkMode = (m) => {
  if (!['gps', 'manual'].includes(m)) throw new HttpError(400, 'location_mode must be gps or manual');
  return m;
};

router.post('/', requireCitizen, ah(async (req, res) => {
  requireFields(req.body, ['category_id', 'location_mode']);
  const mode = checkMode(req.body.location_mode);
  const category = await getCategory(req.body.category_id);
  const { pickup, drop } = parsePoints(req.body);
  const pet = await petDetails(category, req.body, req.user.id);
  const active = await activeBooking(req.user.id, category.for_pets);
  if (active) throw new HttpError(409, `You already have an active booking (#${active.id})`);

  const onSite = category.code === BIKE; // first aid on the spot: no destination
  const booking = await createBooking(req.user, {
    category, mode, pickup, drop: onSite ? null : drop, pickupAddress: req.body.pickup_address,
    dropAddress: onSite ? null : req.body.drop_address, notes: req.body.patient_notes, pet,
  });
  res.status(201).json({ booking });
}));

/**
 * SOS: one tap, location only. The situation is unknown, so send the closest equipped ambulance
 * (Full-Scale or Mid-Size), or a Mini Van when neither is nearby. Never the bike: it cannot transport.
 */
router.post('/sos', requireCitizen, ah(async (req, res) => {
  const mode = checkMode(req.body.location_mode || 'gps');
  const { pickup } = parsePoints({ pickup_lat: req.body.pickup_lat, pickup_lng: req.body.pickup_lng });
  const active = await activeBooking(req.user.id);
  if (active) return res.json({ booking: await getBookingDetail(active.id), existing: true });

  if (config.demoMode) {
    await require('../services/demo').spawnAround(pickup.lat, pickup.lng).catch((e) => console.error('demo spawn:', e.message));
  }
  const cats = await query(`SELECT * FROM service_categories WHERE is_active = 1 AND code IN ('FULL_SCALE','MID_SIZE','MINI_VAN')`);
  if (!cats.length) throw new HttpError(409, 'No ambulance service is available. Call 108 now');
  const order = ['FULL_SCALE', 'MID_SIZE', 'MINI_VAN'];
  const options = [];
  for (const c of cats) {
    const { nearest } = await nearbyDrivers(c.id, pickup, req.user.id);
    options.push({ c, rank: order.indexOf(c.code), eta: nearest ? pricing.etaMinutes(nearest.distance_km, c) : Infinity });
  }
  options.sort((a, b) => a.rank - b.rank);
  const closest = (list) => list.filter((o) => o.eta < Infinity).sort((a, b) => a.eta - b.eta || a.rank - b.rank)[0];
  const pick = closest(options.filter((o) => o.c.code !== 'MINI_VAN')) || closest(options) || options[0];

  const { drop, dropAddress } = await defaultHospital(pickup);
  const booking = await createBooking(req.user, { category: pick.c, mode, pickup, drop, dropAddress, notes: req.body.patient_notes, sos: true });
  res.status(201).json({ booking, existing: false });
}));

router.get('/', ah(async (req, res) => {
  const rows = await query(
    `SELECT b.id, b.status, b.created_at, b.completed_at, b.pickup_address, b.drop_address, b.estimated_fare,
            b.final_fare, b.change_fee, b.parent_booking_id, c.name AS category_name, c.code AS category_code, u.full_name AS driver_name,
            sc.title AS case_title, sc.severity AS case_severity,
            CASE WHEN EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.status = 'paid') THEN 'paid'
                 WHEN EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.status = 'verifying') THEN 'verifying'
                 WHEN b.status = 'completed' THEN 'due' END AS payment_status
       FROM bookings b JOIN service_categories c ON c.id = b.category_id LEFT JOIN simulated_cases sc ON sc.booking_id = b.id
       LEFT JOIN drivers d ON d.id = b.driver_id LEFT JOIN users u ON u.id = d.user_id
      WHERE b.citizen_id = ? ORDER BY b.created_at DESC, b.id DESC LIMIT 100`,
    [req.user.id]
  );
  res.json({ bookings: rows });
}));

router.get('/active', ah(async (req, res) => {
  const b = await one(
    `SELECT b.id FROM bookings b JOIN service_categories c ON c.id = b.category_id
      WHERE b.citizen_id = ? AND b.status IN ('searching','accepted','arrived','picked_up')
      ORDER BY c.for_pets, b.id DESC LIMIT 1`, // a person's trip first
    [req.user.id]
  );
  res.json({ booking: b ? await getBookingDetail(b.id) : null });
}));

router.get('/:id', ah(async (req, res) => {
  const { booking } = await loadAuthorized(req.params.id, req.user);
  res.json({ booking });
}));

router.post('/:id/change-service', ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.params.id, req.user);
  if (as !== 'citizen') throw new HttpError(403, 'Only the patient/citizen can change the service');
  if (!['searching', 'accepted', 'arrived'].includes(booking.status)) {
    throw new HttpError(409, 'Service can only be changed before the patient is picked up');
  }
  if (booking.for_pets) throw new HttpError(409, 'Pet trips cannot change service. Cancel for free before pickup and book the other one');
  if (booking.parent_booking_id) throw new HttpError(409, 'A hospital transfer always uses a Mini Van Ambulance');
  if (booking.on_site_only && booking.status === 'arrived') {
    throw new HttpError(409, 'First aid is in progress. You can ask to be taken to hospital once it is done');
  }
  const category = await getCategory(req.body.category_id);
  if (category.for_pets) throw new HttpError(400, 'Pet services carry dogs and cats, not people');
  if (category.id === booking.category_id) throw new HttpError(400, 'That is already your service');

  const pickup = { lat: booking.pickup_lat, lng: booking.pickup_lng };
  const drop = booking.drop_lat != null ? { lat: booking.drop_lat, lng: booking.drop_lng } : null;
  const est = await estimateFor(category, pickup, drop, req.user.id);
  const fee = config.serviceChangeFee;

  const notify = await transaction(async (c) => {
    const [cur] = await c.q('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [booking.id]);
    const changeable = booking.on_site_only ? ['searching', 'accepted'] : ['searching', 'accepted', 'arrived'];
    if (!changeable.includes(cur.status)) throw new HttpError(409, 'Booking can no longer be changed');
    const prevDriverId = cur.driver_id || cur.offered_driver_id;
    if (cur.driver_id) {
      await c.q("INSERT INTO booking_rejections (booking_id, driver_id, reason) VALUES (?,?,'released')", [cur.id, cur.driver_id]);
    }
    await c.q(
      `UPDATE bookings SET category_id = ?, change_fee = change_fee + ?, status = 'searching', driver_id = NULL,
              offered_driver_id = NULL, offered_at = NULL, accepted_at = NULL, arrived_at = NULL,
              search_started_at = NOW(), estimated_km = ?, estimated_fare = ?
        WHERE id = ?`,
      [category.id, fee, est.km, pricing.round2(est.estimated_fare + Number(cur.change_fee) + fee), cur.id]
    );
    if (category.code === BIKE) {
      await c.q('UPDATE bookings SET drop_lat = NULL, drop_lng = NULL, drop_address = NULL WHERE id = ?', [cur.id]);
    }
    await c.q('INSERT INTO service_changes (booking_id, from_category_id, to_category_id, fee) VALUES (?,?,?,?)', [
      cur.id, cur.category_id, category.id, fee,
    ]);
    return prevDriverId;
  });

  if (notify) {
    const d = await one('SELECT user_id FROM drivers WHERE id = ?', [notify]);
    if (d) {
      emitToUser(d.user_id, 'booking:offer_revoked', { booking_id: booking.id, reason: 'service_changed' });
      emitToUser(d.user_id, 'booking:updated', { booking_id: booking.id, status: 'released' });
    }
  }
  await matching.offerNext(booking.id);
  res.json({ booking: await getBookingDetail(booking.id) });
}));

router.post('/:id/cancel', ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.params.id, req.user);
  if (as === 'driver') throw new HttpError(403, 'Drivers cannot cancel; use reject before accepting');
  if (!['searching', 'accepted', 'arrived', 'no_driver'].includes(booking.status)) {
    throw new HttpError(409, 'This booking can no longer be cancelled');
  }
  const r = await query(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ?,
            offered_driver_id = NULL, offered_at = NULL
      WHERE id = ? AND status IN ('searching','accepted','arrived','no_driver')`,
    [as === 'admin' ? 'admin' : 'citizen', optStr(req.body.reason), booking.id]
  );
  if (!r.affectedRows) throw new HttpError(409, 'This booking can no longer be cancelled');
  const driverId = booking.driver_id || booking.offered_driver_id;
  if (driverId) {
    const d = await one('SELECT user_id FROM drivers WHERE id = ?', [driverId]);
    if (d) {
      emitToUser(d.user_id, 'booking:offer_revoked', { booking_id: booking.id, reason: 'cancelled' });
      emitToUser(d.user_id, 'booking:updated', { booking_id: booking.id, status: 'cancelled' });
    }
  }
  emitToUser(booking.citizen_id, 'booking:updated', { booking_id: booking.id, status: 'cancelled' });
  res.json({ booking: await getBookingDetail(booking.id) });
}));

/**
 * "Take me to hospital": after First-Aid Bike care is finished, send a Mini Van Ambulance to the
 * same place for a flat fee. It is a booking of its own (driver, tracking, report, invoice).
 */
router.post('/:id/hospital-transfer', requireCitizen, ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.params.id, req.user);
  if (as !== 'citizen') throw new HttpError(403, 'Only the patient/citizen can request this');
  if (!booking.on_site_only) throw new HttpError(409, 'Hospital transfer is only for First-Aid Bike bookings');
  if (booking.status !== 'completed') throw new HttpError(409, 'You can request this once first aid is finished');
  if (booking.transfer) throw new HttpError(409, 'A hospital transfer was already requested');
  if (!booking.can_request_transfer) throw new HttpError(409, 'This booking is too old for a transfer. Please make a new booking');

  const van = await one(`SELECT * FROM service_categories WHERE code = 'MINI_VAN' AND is_active = 1`);
  if (!van) throw new HttpError(409, 'Mini Van Ambulances are not available right now');
  const points = parsePoints({ ...req.body, pickup_lat: booking.pickup_lat, pickup_lng: booking.pickup_lng });
  const { pickup } = points;
  let { drop } = points;
  let dropAddress = optStr(req.body.drop_address);
  if (!drop) ({ drop, dropAddress } = await defaultHospital(pickup));

  if (config.demoMode) {
    await require('../services/demo').spawnAround(pickup.lat, pickup.lng).catch((e) => console.error('demo spawn:', e.message));
  }
  const est = await estimateFor(van, pickup, drop, req.user.id);

  const newId = await transaction(async (c) => {
    // Lock the first-aid booking so a double click cannot order two vans.
    await c.q('SELECT id FROM bookings WHERE id = ? FOR UPDATE', [booking.id]);
    const [dup] = await c.q(`SELECT id FROM bookings WHERE parent_booking_id = ? AND status <> 'cancelled'`, [booking.id]);
    if (dup) throw new HttpError(409, 'A hospital transfer was already requested');
    const [active] = await c.q(
      `SELECT b.id FROM bookings b JOIN service_categories c ON c.id = b.category_id
        WHERE b.citizen_id = ? AND c.for_pets = 0 AND b.status IN ('searching','accepted','arrived','picked_up')`,
      [req.user.id]
    );
    if (active) throw new HttpError(409, `You already have an active booking (#${active.id})`);
    const r = await c.q(
      `INSERT INTO bookings (citizen_id, category_id, parent_booking_id, flat_fare, location_mode, pickup_lat, pickup_lng, pickup_address,
                             drop_lat, drop_lng, drop_address, patient_notes, estimated_km, estimated_fare)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        req.user.id, van.id, booking.id, config.hospitalTransferFee, booking.location_mode, pickup.lat, pickup.lng, booking.pickup_address,
        drop?.lat ?? null, drop?.lng ?? null, dropAddress, booking.patient_notes, est.km, config.hospitalTransferFee,
      ]
    );
    return r.insertId;
  });
  await matching.offerNext(newId);
  res.status(201).json({ booking: await getBookingDetail(newId) });
}));

/** Retry search after no_driver. */
router.post('/:id/retry', ah(async (req, res) => {
  const { booking, as } = await loadAuthorized(req.params.id, req.user);
  if (as !== 'citizen') throw new HttpError(403, 'Not allowed');
  const r = await query(
    `UPDATE bookings SET status = 'searching', search_started_at = NOW() WHERE id = ? AND status = 'no_driver'`,
    [booking.id]
  );
  if (!r.affectedRows) throw new HttpError(409, 'Only bookings with no driver found can be retried');
  await query('DELETE FROM booking_rejections WHERE booking_id = ? AND reason = ?', [booking.id, 'timeout']);
  await matching.offerNext(booking.id);
  res.json({ booking: await getBookingDetail(booking.id) });
}));

// ---------- Driver ----------

function notifyStatus(b, status) {
  emitToUser(b.citizen_id, 'booking:updated', { booking_id: b.id, status });
}

router.post('/:id/accept', requireDriver, ah(async (req, res) => {
  const id = Number(req.params.id);
  const me = req.user.driver;
  const b = await one('SELECT * FROM bookings WHERE id = ?', [id]);
  if (!b || b.offered_driver_id !== me.id || b.status !== 'searching') throw new HttpError(409, 'This offer is no longer available');

  // Re-price with the road distance from where this driver really is.
  const category = await getCategory(b.category_id);
  const pickup = { lat: b.pickup_lat, lng: b.pickup_lng };
  const drop = b.drop_lat != null ? { lat: b.drop_lat, lng: b.drop_lng } : null;
  const driverPos = me.current_lat != null ? { lat: me.current_lat, lng: me.current_lng } : null;
  const [approach, trip] = await Promise.all([
    driverPos && routing.getRoute(driverPos, pickup, { wait: 2500 }),
    drop && routing.getRoute(pickup, drop, { wait: 2500 }),
  ]);
  const est = pricing.estimate(category, { approachKm: approach?.km, tripKm: trip?.km });
  const fare = b.flat_fare != null ? Number(b.flat_fare) : pricing.round2(est.total + Number(b.change_fee));

  const r = await query(
    `UPDATE bookings SET status = 'accepted', driver_id = ?, offered_driver_id = NULL, offered_at = NULL,
            accepted_at = NOW(), estimated_km = ?, estimated_fare = ?
      WHERE id = ? AND status = 'searching' AND offered_driver_id = ?`,
    [me.id, pricing.round2(est.approachKm + est.tripKm), fare, id, me.id]
  );
  if (!r.affectedRows) throw new HttpError(409, 'This offer is no longer available');
  notifyStatus(b, 'accepted');
  res.json({ booking: await getBookingDetail(id) });
}));

router.post('/:id/reject', requireDriver, ah(async (req, res) => {
  const ok = await matching.declineOffer(Number(req.params.id), req.user.driver.id, 'rejected');
  if (!ok) throw new HttpError(409, 'This offer is no longer available');
  res.json({ ok: true });
}));

async function transition(req, from, to, stampCol) {
  const id = Number(req.params.id);
  const b = await one('SELECT * FROM bookings WHERE id = ? AND driver_id = ?', [id, req.user.driver.id]);
  if (!b) throw new HttpError(404, 'Booking not found');
  const r = await query(`UPDATE bookings SET status = ?, ${stampCol} = NOW() WHERE id = ? AND status = ?`, [to, id, from]);
  if (!r.affectedRows) throw new HttpError(409, `Booking must be '${from}' to do this (currently '${b.status}')`);
  notifyStatus(b, to);
  return getBookingDetail(id);
}

router.post('/:id/arrived', requireDriver, ah(async (req, res) => {
  res.json({ booking: await transition(req, 'accepted', 'arrived', 'arrived_at') });
}));

router.post('/:id/picked-up', requireDriver, ah(async (req, res) => {
  if (req.user.driver.category_code === BIKE) throw new HttpError(409, 'The First-Aid Bike gives first aid on the spot and does not carry patients');
  res.json({ booking: await transition(req, 'arrived', 'picked_up', 'picked_up_at') });
}));

/** Sum of the driver's real GPS path for this booking (ignores low-accuracy fixes). */
async function trackedKm(bookingId) {
  const pts = await query(
    `SELECT lat, lng FROM driver_locations WHERE booking_id = ? AND (accuracy_m IS NULL OR accuracy_m <= 100)
      ORDER BY recorded_at, id`,
    [bookingId]
  );
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += pricing.haversineKm(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
  return km;
}

router.post('/:id/complete', requireDriver, ah(async (req, res) => {
  requireFields(req.body, ['description']);
  const id = Number(req.params.id);
  const b = await one(
    `SELECT b.*, TIMESTAMPDIFF(SECOND, b.accepted_at, NOW()) AS elapsed_sec FROM bookings b WHERE id = ? AND driver_id = ?`,
    [id, req.user.driver.id]
  );
  if (!b) throw new HttpError(404, 'Booking not found');
  const category = await one('SELECT * FROM service_categories WHERE id = ?', [b.category_id]);
  const onSite = category.code === BIKE;
  // The bike finishes where it arrived; every ambulance must have the patient on board first.
  const finishFrom = onSite ? ['arrived', 'picked_up'] : ['picked_up'];
  if (!finishFrom.includes(b.status)) {
    throw new HttpError(409, `${onSite ? 'You must arrive before finishing first aid' : `${category.for_pets ? 'The pet' : 'Patient'} must be on board to complete`} (currently '${b.status}')`);
  }
  const gpsKm = await trackedKm(id);
  // Bill the real GPS distance, but never less than the road-distance estimate (covers sparse GPS).
  const km = Math.max(gpsKm, Number(b.estimated_km) || 0);
  const minutes = Math.max(1, (Number(b.elapsed_sec) || 0) / 60);
  const fare = b.flat_fare != null
    ? pricing.flatFare(Number(b.flat_fare), km, minutes)
    : pricing.computeFare(category, km, minutes, { changeFee: Number(b.change_fee) });

  await transaction(async (c) => {
    const r = await c.q(
      `UPDATE bookings SET status = 'completed', completed_at = NOW(), final_fare = ? WHERE id = ? AND status IN (?)`,
      [fare.total, id, finishFrom]
    );
    if (!r.affectedRows) throw new HttpError(409, 'Booking already completed');
    await c.q('INSERT INTO treatment_reports (booking_id, driver_id, description, treatment_given, hospital_name) VALUES (?,?,?,?,?)', [
      id, req.user.driver.id, String(req.body.description).trim().slice(0, 5000),
      optStr(req.body.treatment_given, 5000), onSite ? null : optStr(req.body.hospital_name, 160),
    ]);
    const d = new Date();
    const invoiceNo = `EMC-${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}-${String(id).padStart(6, '0')}`;
    await c.q(
      `INSERT INTO invoices (booking_id, invoice_number, distance_km, duration_min, base_fare, distance_charge, time_charge,
                             night_multiplier, subtotal, band_adjustment, change_fee, total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, invoiceNo, fare.distance_km, fare.duration_min, fare.base_fare, fare.distance_charge, fare.time_charge,
        fare.night_multiplier, fare.subtotal, fare.band_adjustment, fare.change_fee, fare.total]
    );
  });
  routing.endTrip(id);
  notifyStatus(b, 'completed');
  res.json({ booking: await getBookingDetail(id) });
}));

module.exports = router;
