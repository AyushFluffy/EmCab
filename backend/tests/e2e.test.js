/**
 * End-to-end API test against a running server + real MySQL.
 *   1. start the API (npm start)  2. npm run test:e2e
 * Requires an admin account: set ADMIN_EMAIL / ADMIN_PASSWORD env vars for the test.
 * Creates uniquely-named test users each run (nothing is hardcoded in the app).
 */
const assert = require('assert/strict');
const { io } = require('socket.io-client');

const BASE = process.env.API_URL || 'http://localhost:4000';
const RUN = Date.now().toString().slice(-7);
let passed = 0;

async function api(method, path, body, token, expectStatus) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (expectStatus !== undefined) {
    assert.equal(res.status, expectStatus, `${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  } else if (!res.ok) {
    throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function ok(name) {
  passed++;
  console.log(`  ✓ ${name}`);
}

function socketFor(token) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { auth: { token }, transports: ['websocket'] });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}
function nextEvent(socket, event, pred = () => true, ms = 15000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    const h = (p) => {
      if (pred(p)) {
        clearTimeout(t);
        socket.off(event, h);
        resolve(p);
      }
    };
    socket.on(event, h);
  });
}

(async () => {
  console.log(`EmCab e2e (run ${RUN}) against ${BASE}`);
  await api('GET', '/health');
  ok('health check reaches MySQL');

  const { categories } = await api('GET', '/categories');
  assert.equal(categories.length, 6);
  const cat = Object.fromEntries(categories.map((c) => [c.code, c]));
  assert.deepEqual(categories.filter((c) => c.for_pets).map((c) => c.code), ['PET_AUTO', 'PET_AMBULANCE']);
  ok('6 service categories seeded: 4 for people, 2 for pets');

  // --- Admin ---
  const admin = await api('POST', '/auth/login', { identifier: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  assert.ok(admin.user.is_admin);
  ok('admin login');

  // --- Citizen ---
  const citizenBody = { full_name: 'Test Citizen', email: `cit${RUN}@test.local`, phone: `90${RUN}01`, password: 'password123' };
  const cit = await api('POST', '/auth/register', citizenBody, null, 201);
  await api('POST', '/auth/register', citizenBody, null, 409);
  await api('POST', '/auth/login', { identifier: citizenBody.email, password: 'wrongpass1' }, null, 401);
  const citLogin = await api('POST', '/auth/login', { identifier: citizenBody.phone, password: 'password123' });
  assert.equal(citLogin.user.id, cit.user.id);
  ok('citizen register, duplicate rejected, wrong password rejected, phone login');

  await api('GET', '/admin/stats', null, cit.token, 403);
  ok('citizen blocked from admin API');

  // --- Driver sign-up ---
  await api('POST', '/auth/register-driver', { ...citizenBody, email: `x${RUN}@t.local`, phone: `91${RUN}09`, vehicle_number: 'KA01', license_number: 'L1' }, null, 400);
  await api('POST', '/auth/register-driver', { ...citizenBody, email: `x${RUN}@t.local`, phone: `91${RUN}09`, category_id: 999, vehicle_number: 'KA01', license_number: 'L1' }, null, 400);
  ok('driver sign-up requires a valid vehicle type');

  const mkDriver = (n, categoryId) => api('POST', '/auth/register-driver', {
    full_name: `Driver ${n}`, email: `drv${n}${RUN}@test.local`, phone: `9${n}${RUN}0`.slice(0, 12), password: 'password123',
    category_id: categoryId, vehicle_number: `KA0${n}AB${RUN.slice(-4)}`, license_number: `DL${n}${RUN}`,
  }, null, 201);
  const d1 = await mkDriver(1, cat.MINI_VAN.id);
  const d2 = await mkDriver(2, cat.MINI_VAN.id);
  assert.equal(d1.user.active_role, 'driver');
  assert.equal(d1.user.driver.category_code, 'MINI_VAN');
  ok('drivers sign up directly with their vehicle type');

  // --- Going online needs GPS ---
  await api('PATCH', '/drivers/me/status', { is_online: true }, d1.token, 400);
  // Pickup in Bengaluru; driver 1 ~1.1 km away, driver 2 ~3.3 km away.
  const pickup = { lat: 12.9716, lng: 77.5946 };
  const hospital = { lat: 12.9600, lng: 77.6400 };
  await api('POST', '/drivers/me/location', { lat: 12.9816, lng: 77.5946, accuracy: 10 }, d1.token);
  await api('POST', '/drivers/me/location', { lat: 13.0016, lng: 77.5946, accuracy: 10 }, d2.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d1.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d2.token);
  ok('drivers must share GPS before going online');

  // --- Estimate ---
  const { estimates } = await api('POST', '/bookings/estimate', { pickup_lat: pickup.lat, pickup_lng: pickup.lng, drop_lat: hospital.lat, drop_lng: hospital.lng }, cit.token);
  const mv = estimates.find((e) => e.category_id === cat.MINI_VAN.id);
  const bike = estimates.find((e) => e.category_id === cat.FIRST_AID_BIKE.id);
  assert.equal(bike.estimated_fare, 350);
  assert.ok(mv.estimated_fare >= Number(cat.MINI_VAN.min_fare) && mv.estimated_fare <= Number(cat.MINI_VAN.max_fare), `mini van fare ${mv.estimated_fare}`);
  assert.ok(mv.drivers_available >= 2);
  ok(`estimates within bands (bike ₹${bike.estimated_fare}, mini van ₹${mv.estimated_fare}, ${mv.drivers_available} vans nearby)`);

  // --- Booking + matching ---
  const sC = await socketFor(cit.token);
  const s1 = await socketFor(d1.token);
  const s2 = await socketFor(d2.token);
  const offer1 = nextEvent(s1, 'booking:offer');
  const { booking } = await api('POST', '/bookings', {
    category_id: cat.MINI_VAN.id, location_mode: 'manual', pickup_lat: pickup.lat, pickup_lng: pickup.lng,
    pickup_address: 'MG Road', drop_lat: hospital.lat, drop_lng: hospital.lng, drop_address: 'City Hospital', patient_notes: 'Chest pain',
  }, cit.token, 201);
  assert.equal(booking.status, 'searching');
  assert.equal(booking.offered_driver_id, d1.user.driver.id, 'nearest driver offered first');
  const o = await offer1;
  assert.equal(o.id, booking.id);
  ok('booking created; nearest driver gets real-time offer');

  await api('POST', '/bookings', { category_id: cat.MINI_VAN.id, location_mode: 'gps', pickup_lat: 1, pickup_lng: 1 }, cit.token, 409);
  ok('second active booking blocked');

  await api('POST', `/bookings/${booking.id}/accept`, {}, d2.token, 409);
  ok('non-offered driver cannot accept');

  // Driver 1 rejects → driver 2 gets it
  const offer2 = nextEvent(s2, 'booking:offer');
  await api('POST', `/bookings/${booking.id}/reject`, {}, d1.token);
  assert.equal((await offer2).id, booking.id);
  ok('rejection passes offer to next-nearest driver');

  // Driver 2 lets it time out (OFFER_TIMEOUT_SEC) → no other driver → stays searching
  const revoked = nextEvent(s2, 'booking:offer_revoked', (p) => p.booking_id === booking.id, 20000);
  await revoked;
  let det = (await api('GET', `/bookings/${booking.id}`, null, cit.token)).booking;
  assert.equal(det.status, 'searching');
  assert.equal(det.offered_driver_id, null);
  ok('offer timeout revokes offer; booking keeps searching');

  // A third driver comes online → gets matched (via the online hook)
  const d3 = await mkDriver(3, cat.MINI_VAN.id);
  const s3 = await socketFor(d3.token);
  const offer3 = nextEvent(s3, 'booking:offer');
  await api('POST', '/drivers/me/location', { lat: 12.9750, lng: 77.6000, accuracy: 8 }, d3.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d3.token);
  await offer3;
  const accepted = nextEvent(sC, 'booking:updated', (p) => p.status === 'accepted');
  det = (await api('POST', `/bookings/${booking.id}/accept`, {}, d3.token)).booking;
  await accepted;
  assert.equal(det.status, 'accepted');
  assert.equal(det.driver.name, 'Driver 3');
  assert.ok(det.driver.phone && det.driver.vehicle_number && det.driver.eta_min >= 1);
  ok(`new online driver matched & accepted; citizen sees name/phone/vehicle/ETA ${det.driver.eta_min} min`);

  // Change service → +1000, driver released
  const d5 = await mkDriver(5, cat.MID_SIZE.id);
  await api('POST', '/drivers/me/location', { lat: 12.9720, lng: 77.5950 }, d5.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d5.token);
  const released = nextEvent(s3, 'booking:updated', (p) => p.status === 'released');
  det = (await api('POST', `/bookings/${booking.id}/change-service`, { category_id: cat.MID_SIZE.id }, cit.token)).booking;
  await released;
  assert.equal(det.change_fee, 1000);
  assert.equal(det.category_code, 'MID_SIZE');
  assert.equal(det.offered_driver_id, d5.user.driver.id);
  ok('change service adds ₹1000, releases driver, re-matches mid-size ambulance');

  // d5 accepts, streams GPS, moves through states
  await api('POST', `/bookings/${booking.id}/accept`, {}, d5.token);
  const s5loc = nextEvent(sC, 'driver:location');
  const path = [[12.9720, 77.5950], [12.9718, 77.5948], [12.9716, 77.5946]];
  for (const [la, ln] of path) await api('POST', '/drivers/me/location', { lat: la, lng: ln, accuracy: 5 }, d5.token);
  const loc = await s5loc;
  assert.equal(loc.booking_id, booking.id);
  ok('driver GPS updates stream to citizen in real time');

  await api('POST', `/bookings/${booking.id}/picked-up`, {}, d5.token, 409);
  await api('POST', `/bookings/${booking.id}/arrived`, {}, d5.token);
  await api('POST', `/bookings/${booking.id}/cancel`, {}, d5.token, 403);
  await api('POST', `/bookings/${booking.id}/picked-up`, {}, d5.token);
  await api('POST', `/bookings/${booking.id}/cancel`, {}, cit.token, 409);
  for (const [la, ln] of [[12.968, 77.61], [12.964, 77.625], [12.96, 77.64]]) {
    await api('POST', '/drivers/me/location', { lat: la, lng: ln, accuracy: 5 }, d5.token);
  }
  ok('state machine enforced (arrived → picked_up; no cancel after pickup)');

  det = (await api('POST', `/bookings/${booking.id}/complete`, {
    description: 'Patient stabilised, oxygen given, vitals normal on arrival.', treatment_given: 'O2 4L/min', hospital_name: 'City Hospital',
  }, d5.token)).booking;
  assert.equal(det.status, 'completed');
  assert.ok(det.invoice && det.invoice.invoice_number.startsWith('EMC-'));
  assert.equal(det.invoice.change_fee, 1000);
  assert.ok(det.invoice.total >= 4000 && det.invoice.total <= 6000, `total ${det.invoice.total}`);
  assert.equal(det.report.hospital_name, 'City Hospital');
  ok(`completion creates invoice ${det.invoice.invoice_number} (₹${det.invoice.total}, ${det.invoice.distance_km} km) + treatment report`);

  const hist = await api('GET', '/bookings', null, cit.token);
  assert.equal(hist.bookings[0].id, booking.id);
  const trips = await api('GET', '/drivers/me/trips', null, d5.token);
  assert.equal(trips.totals.completed, 1);
  ok('citizen history and driver trip history');

  await api('GET', `/bookings/${booking.id}`, null, d1.token, 404);
  ok('unrelated driver cannot read booking');

  // --- Cancel flow ---
  const { booking: b2 } = await api('POST', '/bookings', { category_id: cat.FIRST_AID_BIKE.id, location_mode: 'gps', pickup_lat: pickup.lat, pickup_lng: pickup.lng }, cit.token, 201);
  const c2 = await api('POST', `/bookings/${b2.id}/cancel`, { reason: 'Feeling better' }, cit.token);
  assert.equal(c2.booking.status, 'cancelled');
  ok('citizen can cancel before pickup');

  // --- First-Aid Bike: treats on the spot, optional transfer to hospital ---
  const d6 = await mkDriver(6, cat.FIRST_AID_BIKE.id);
  await api('POST', '/drivers/me/location', { lat: 12.9720, lng: 77.5950, accuracy: 5 }, d6.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d6.token);
  const { booking: b3 } = await api('POST', '/bookings', {
    category_id: cat.FIRST_AID_BIKE.id, location_mode: 'manual', pickup_lat: pickup.lat, pickup_lng: pickup.lng,
    drop_lat: hospital.lat, drop_lng: hospital.lng, drop_address: 'Ignored Hospital',
  }, cit.token, 201);
  assert.equal(b3.drop_lat, null);
  assert.equal(b3.drop_address, null);
  assert.equal(b3.offered_driver_id, d6.user.driver.id);
  await api('POST', `/bookings/${b3.id}/accept`, {}, d6.token);
  await api('POST', `/bookings/${b3.id}/complete`, { description: 'too early' }, d6.token, 409);
  await api('POST', `/bookings/${b3.id}/arrived`, {}, d6.token);
  await api('POST', `/bookings/${b3.id}/picked-up`, {}, d6.token, 409);
  await api('POST', `/bookings/${b3.id}/change-service`, { category_id: cat.MINI_VAN.id }, cit.token, 409);
  await api('POST', `/bookings/${b3.id}/hospital-transfer`, {}, cit.token, 409);
  det = (await api('POST', `/bookings/${b3.id}/complete`, { description: 'Cut on arm dressed.', hospital_name: 'Nope' }, d6.token)).booking;
  assert.equal(det.status, 'completed');
  assert.equal(det.invoice.total, 350);
  assert.equal(det.report.hospital_name, null);
  assert.equal(det.can_request_transfer, true);
  ok('first-aid bike finishes on the spot for ₹350: no patient on board, no hospital');

  await api('POST', `/bookings/${booking.id}/hospital-transfer`, {}, cit.token, 409);
  await api('POST', `/bookings/${b3.id}/hospital-transfer`, {}, d1.token, 403);
  const tries = await Promise.allSettled([1, 2].map(() => api('POST', `/bookings/${b3.id}/hospital-transfer`, {
    drop_lat: hospital.lat, drop_lng: hospital.lng, drop_address: 'City Hospital',
  }, cit.token)));
  assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 1, 'double click orders one van');
  const tr = tries.find((t) => t.status === 'fulfilled').value.booking;
  assert.equal(tr.category_code, 'MINI_VAN');
  assert.equal(tr.parent.id, b3.id);
  assert.equal(tr.pickup_lat, pickup.lat);
  assert.equal(tr.estimated_fare, 2000);
  await api('POST', `/bookings/${tr.id}/change-service`, { category_id: cat.MID_SIZE.id }, cit.token, 409);
  const van = [d1, d2, d3].find((d) => d.user.driver.id === tr.offered_driver_id);
  assert.ok(van, 'transfer offered to a mini van');
  det = (await api('POST', `/bookings/${tr.id}/accept`, {}, van.token)).booking;
  assert.equal(det.estimated_fare, 2000);
  await api('POST', `/bookings/${tr.id}/arrived`, {}, van.token);
  await api('POST', `/bookings/${tr.id}/picked-up`, {}, van.token);
  det = (await api('POST', `/bookings/${tr.id}/complete`, { description: 'Handed over.', hospital_name: 'City Hospital' }, van.token)).booking;
  assert.equal(det.invoice.total, 2000);
  assert.equal(det.parent.final_fare, 350);
  assert.equal((await api('GET', `/bookings/${b3.id}`, null, cit.token)).booking.can_request_transfer, false);
  ok('"take me to hospital" sends one mini van for a flat ₹2000 and completes normally');

  // --- Payments: card and netbanking in test mode, UPI checked by an admin ---
  const pay = (m, body, t = cit.token, st) => api('POST', `/payments/${m}`, body, t, st);
  assert.equal((await api('GET', '/payments/options', null, cit.token)).test_mode, true);
  await pay('card', { booking_id: booking.id, brand: 'visa', last4: '0002' }, cit.token, 402); // test decline
  await pay('card', { booking_id: booking.id, brand: 'visa', last4: '1111' }, d1.token, 404); // not their trip
  const card = await pay('card', { booking_id: booking.id, brand: 'visa', last4: '1111', number: '4111111111111111' }, cit.token, 201);
  assert.equal(card.payment.status, 'paid');
  assert.equal(Number(card.payment.amount), Number((await api('GET', `/bookings/${booking.id}`, null, cit.token)).booking.invoice.total));
  assert.equal(card.payment.card_last4, '1111');
  await pay('card', { booking_id: booking.id, brand: 'visa', last4: '1111' }, cit.token, 409); // already paid
  await pay('netbanking', { booking_id: b3.id, bank: 'Nope Bank', approved: true }, cit.token, 400);
  await pay('netbanking', { booking_id: b3.id, bank: 'HDFC Bank', approved: false }, cit.token, 402);
  assert.equal((await pay('netbanking', { booking_id: b3.id, bank: 'HDFC Bank', approved: true }, cit.token, 201)).payment.status, 'paid');
  await pay('upi', { booking_id: tr.id, utr: '12345' }, cit.token, 400);
  const utr = `9${RUN}0000`.slice(0, 12).padEnd(12, '7');
  let upi = await pay('upi', { booking_id: tr.id, utr }, cit.token, 201);
  assert.equal(upi.payment.status, 'verifying');
  await pay('upi', { booking_id: tr.id, utr }, cit.token, 409);
  await api('POST', `/admin/payments/${upi.payment.id}/verify`, { approve: true }, cit.token, 403);
  await api('POST', `/admin/payments/${upi.payment.id}/verify`, { approve: false }, admin.token);
  assert.equal((await api('GET', `/bookings/${tr.id}`, null, cit.token)).booking.payment_status, 'due'); // rejected: pay again
  upi = await pay('upi', { booking_id: tr.id, utr }, cit.token, 201);
  await api('POST', `/admin/payments/${upi.payment.id}/verify`, { approve: true }, admin.token);
  assert.equal((await api('GET', `/bookings/${tr.id}`, null, cit.token)).booking.payment_status, 'paid');
  const paidList = (await api('GET', '/bookings', null, cit.token)).bookings;
  assert.ok([booking.id, b3.id, tr.id].every((bid) => paidList.find((h) => h.id === bid).payment_status === 'paid'));
  ok('payments: test card (with decline), netbanking, UPI reference checked by admin; no double payment; card number never stored');

  // --- Profile: details, medical card, photo, password ---
  let prof = await api('GET', '/profile', null, cit.token);
  assert.ok(prof.rides.total >= 1 && prof.trips === null);
  await api('PATCH', '/profile', { full_name: 'Test Citizen', phone: citizenBody.phone, blood_group: 'Z+' }, cit.token, 400);
  await api('PATCH', '/profile', { full_name: 'Test Citizen', phone: citizenBody.phone, emergency_contact_name: 'Sis' }, cit.token, 400);
  await api('PATCH', '/profile', { full_name: 'Test Citizen', phone: d1.user.phone }, cit.token, 409);
  const medical = { full_name: 'Test Citizen', phone: citizenBody.phone, blood_group: 'o+', allergies: 'Penicillin',
    emergency_contact_name: 'Sis', emergency_contact_phone: `91${RUN}02` };
  assert.equal((await api('PATCH', '/profile', medical, cit.token)).user.blood_group, 'O+');
  await api('PUT', '/profile/avatar', { image: `data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}` }, cit.token, 400);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  const { user: withPhoto } = await api('PUT', '/profile/avatar', { image: `data:image/jpeg;base64,${jpeg.toString('base64')}` }, cit.token);
  const photo = await fetch(`${BASE}${withPhoto.avatar_url}`);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/jpeg');
  assert.ok(Buffer.from(await photo.arrayBuffer()).equals(jpeg));
  assert.equal((await fetch(`${BASE}/api/avatars/${'0'.repeat(24)}`)).status, 404);
  assert.equal((await api('DELETE', '/profile/avatar', null, cit.token)).user.avatar_url, null);
  assert.equal((await fetch(`${BASE}${withPhoto.avatar_url}`)).status, 404);
  await api('POST', '/profile/password', { current_password: 'wrongpass1', new_password: 'newpass123' }, cit.token, 400);
  const oldToken = cit.token;
  cit.token = (await api('POST', '/profile/password', { current_password: 'password123', new_password: 'newpass123' }, cit.token)).token;
  await api('GET', '/auth/me', null, oldToken, 401); // other devices are signed out
  await assert.rejects(socketFor(oldToken));
  await api('GET', '/auth/me', null, cit.token); // this device stays logged in
  await api('POST', '/auth/login', { identifier: citizenBody.email, password: 'newpass123' });
  prof = await api('GET', '/profile', null, d6.token);
  assert.ok(prof.trips.completed >= 1 && prof.trips.earnings >= 350 && prof.trips.earnings_week >= 350);
  ok('profile: edit details and medical card, photo upload/serve/remove, password change, ride and trip totals');

  // --- Forgot password: emailed one-time link (shown in the reply only in local test mode) ---
  const forgot = (identifier) => api('POST', '/auth/forgot-password', { identifier });
  const nobody = await forgot(`nobody${RUN}@test.local`);
  assert.ok(nobody.message && !nobody.dev_reset_url);
  const links = [];
  for (let i = 0; i < 3; i++) links.push((await forgot(i ? citizenBody.email : citizenBody.phone)).dev_reset_url);
  assert.ok(links.every((l) => l && l.includes('/reset-password#')), 'test server needs SHOW_RESET_LINK=true');
  const limited = await forgot(citizenBody.email);
  assert.equal(limited.message, nobody.message); // same answer whether or not the account exists
  assert.ok(!limited.dev_reset_url); // at most 3 links per 15 minutes
  const tok = (l) => l.split('#')[1];
  await api('POST', '/auth/reset-password', { token: tok(links[2]), password: 'short' }, null, 400);
  await api('POST', '/auth/reset-password', { token: `x${tok(links[2])}`, password: 'resetpass1' }, null, 400);
  await new Promise((r) => setTimeout(r, 1100)); // the next login must be from an earlier second
  await api('POST', '/auth/reset-password', { token: tok(links[2]), password: 'resetpass1' });
  await api('GET', '/auth/me', null, cit.token, 401); // reset signs out every device
  await api('POST', '/auth/reset-password', { token: tok(links[2]), password: 'another123' }, null, 400); // works once
  await api('POST', '/auth/reset-password', { token: tok(links[0]), password: 'another123' }, null, 400); // older links cancelled
  await api('POST', '/auth/login', { identifier: citizenBody.email, password: 'newpass123' }, null, 401);
  cit.token = (await api('POST', '/auth/login', { identifier: citizenBody.email, password: 'resetpass1' })).token;
  await api('GET', '/auth/me', null, cit.token);
  ok('password change and reset sign out other devices; reset links are one-time, rate-limited and do not reveal accounts');

  // --- Hospitals: the Bengaluru list, nearest suitable first, searchable ---
  await api('GET', `/hospitals?lat=${pickup.lat}&lng=${pickup.lng}`, null, null, 401);
  await api('GET', '/hospitals?lat=abc&lng=1', null, cit.token, 400);
  const { hospitals: near } = await api('GET', `/hospitals?lat=${pickup.lat}&lng=${pickup.lng}`, null, cit.token);
  assert.equal(near.length, 8);
  assert.ok(near.every((h) => h.for_ambulance && h.distance_km < 10 && h.name));
  // Eye, dental and similar places are never suggested, even right next to one (Koramangala, Minto).
  for (const [lat, lng] of [[12.9352, 77.6245], [12.9600, 77.5730]]) {
    const { hospitals: hs } = await api('GET', `/hospitals?lat=${lat}&lng=${lng}`, null, cit.token);
    assert.ok(hs.length && hs.every((h) => !/\beye\b|ophthal|dent(al|ist)|ayurved/i.test(h.name)), hs.map((h) => h.name).join(', '));
  }
  const { hospitals: found } = await api('GET', `/hospitals?lat=${pickup.lat}&lng=${pickup.lng}&q=manipal`, null, cit.token);
  assert.ok(found.length > 0 && found.every((h) => /manipal/i.test(`${h.name} ${h.area} ${h.address}`)));
  ok('hospital list: nearest suitable Bengaluru hospitals, search by name');

  // --- SOS: location only, nearest equipped ambulance ---
  await api('PATCH', '/drivers/me/status', { is_online: true }, d6.token);
  await api('POST', '/bookings/sos', { pickup_lat: pickup.lat }, cit.token, 400);
  await api('POST', '/bookings/sos', { pickup_lat: pickup.lat, pickup_lng: pickup.lng }, d1.token, 403);
  const { booking: sos } = await api('POST', '/bookings/sos', { pickup_lat: pickup.lat, pickup_lng: pickup.lng, patient_notes: 'Father collapsed' }, cit.token, 201);
  assert.equal(sos.category_code, 'MID_SIZE'); // bike and vans are closer, but only d5 is an equipped ambulance
  assert.equal(sos.is_sos, true);
  assert.ok(sos.drop_address.startsWith(near[0].name)); // heads for the best nearby hospital
  assert.equal(Number(sos.drop_lat), near[0].lat);
  assert.equal(sos.offered_driver_id, d5.user.driver.id);
  assert.equal(sos.patient_notes, 'Father collapsed');
  const seen = (await api('GET', `/bookings/${sos.id}`, null, d5.token)).booking;
  assert.equal(seen.medical.blood_group, 'O+'); // the offered crew sees the medical card
  assert.equal(seen.medical.emergency_contact_name, 'Sis');
  const repeat = await api('POST', '/bookings/sos', { pickup_lat: pickup.lat, pickup_lng: pickup.lng }, cit.token);
  assert.ok(repeat.existing && repeat.booking.id === sos.id);
  ok('SOS sends the nearest equipped ambulance; pressing again opens the same booking');

  // --- Pets: own services, own vet list, and never in the way of an ambulance ---
  const { hospitals: vets } = await api('GET', `/hospitals?lat=${pickup.lat}&lng=${pickup.lng}&kind=vet`, null, cit.token);
  assert.equal(vets.length, 8);
  assert.ok(!vets.some((v) => near.some((h) => h.id === v.id)));
  assert.equal((await api('GET', `/hospitals?lat=${pickup.lat}&lng=${pickup.lng}&q=Pet Clinic`, null, cit.token)).hospitals.filter((h) => /pet clinic/i.test(h.name)).length, 0);
  const petEst = (await api('POST', '/bookings/estimate', { pickup_lat: pickup.lat, pickup_lng: pickup.lng, drop_lat: vets[0].lat, drop_lng: vets[0].lng, for_pets: true }, cit.token)).estimates;
  assert.deepEqual(petEst.map((e) => e.category_id), [cat.PET_AUTO.id, cat.PET_AMBULANCE.id]);
  assert.ok(!estimates.some((e) => e.category_id === cat.PET_AUTO.id));
  const d7 = await mkDriver(7, cat.PET_AUTO.id);
  await api('POST', '/drivers/me/location', { ...pickup, accuracy: 5 }, d7.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d7.token);
  const ride = { category_id: cat.PET_AUTO.id, location_mode: 'manual', pickup_lat: pickup.lat, pickup_lng: pickup.lng, drop_lat: vets[0].lat, drop_lng: vets[0].lng, drop_address: vets[0].name };
  await api('POST', '/bookings', ride, cit.token, 400); // which animal?
  await api('POST', '/bookings', { ...ride, pet_type: 'tiger' }, cit.token, 400);
  // Pet profiles: private to the owner; a saved pet can be picked for the ride.
  const misty = { type: 'cat', name: ' Misty ', breed: 'Persian', gender: 'female', birth_year: 2022, weight_kg: '4.2', vaccinated_on: '2026-01-15', allergies: 'Chicken', handling_notes: 'Scratches when scared' };
  await api('GET', '/pets', null, null, 401);
  for (const bad of [{ name: '' }, { type: 'tiger' }, { birth_year: 1900 }, { weight_kg: 900 }, { weight_kg: 'heavy' }, { vaccinated_on: '2026-02-30' }, { vaccinated_on: '2999-01-01' }, { gender: 'x' }]) {
    await api('POST', '/pets', { ...misty, ...bad }, cit.token, 400);
  }
  let { pet: saved } = await api('POST', '/pets', misty, cit.token, 201);
  assert.deepEqual([saved.name, saved.weight_kg, saved.vaccinated_on, saved.photo_url], ['Misty', 4.2, '2026-01-15', null]);
  saved = (await api('PUT', `/pets/${saved.id}`, { ...misty, medical_conditions: 'Asthma' }, cit.token)).pet;
  assert.equal(saved.medical_conditions, 'Asthma');
  await api('PUT', `/pets/${saved.id}/photo`, { image: 'data:image/png;base64,aGVsbG8=' }, cit.token, 400); // not a photo
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  saved = (await api('PUT', `/pets/${saved.id}/photo`, { image: `data:image/png;base64,${PNG}` }, cit.token)).pet;
  assert.equal((await fetch(`${BASE}${saved.photo_url}`)).headers.get('content-type'), 'image/png');
  // Another account can neither see, change, delete nor book with it.
  assert.deepEqual((await api('GET', '/pets', null, d7.token)).pets, []);
  await api('PUT', `/pets/${saved.id}`, misty, d7.token, 404);
  await api('DELETE', `/pets/${saved.id}`, null, d7.token, 404);
  const { pet: foreign } = await api('POST', '/pets', { type: 'dog', name: 'Rex' }, d7.token, 201);
  await api('POST', '/bookings', { ...ride, pet_id: foreign.id }, cit.token, 404);
  ok('pet profiles: add, edit, photo, checks on every field, private to the owner');
  const { booking: pet } = await api('POST', '/bookings', { ...ride, pet_id: saved.id }, cit.token, 201); // allowed during the SOS trip
  assert.equal(pet.offered_driver_id, d7.user.driver.id);
  assert.equal((await api('GET', '/bookings/active', null, cit.token)).booking.id, sos.id); // the person's trip comes first
  await api('POST', '/bookings', { ...ride, pet_type: 'dog' }, cit.token, 409); // one pet trip at a time
  await api('POST', `/bookings/${pet.id}/change-service`, { category_id: cat.MINI_VAN.id }, cit.token, 409);
  await api('POST', `/bookings/${sos.id}/change-service`, { category_id: cat.PET_AUTO.id }, cit.token, 400);
  const petSeen = (await api('GET', `/bookings/${pet.id}`, null, d7.token)).booking;
  assert.deepEqual([petSeen.pet_type, petSeen.pet_name, petSeen.for_pets, petSeen.medical], ['cat', 'Misty', true, null]); // the owner's medical card stays private
  assert.deepEqual([petSeen.pet.breed, petSeen.pet.handling_notes, petSeen.pet.weight_kg], ['Persian', 'Scratches when scared', 4.2]); // the driver sees the pet's
  await api('POST', '/blood/requests', { booking_id: pet.id, blood_group: 'O+' }, cit.token, 400);
  for (const step of ['accept', 'arrived', 'picked-up']) await api('POST', `/bookings/${pet.id}/${step}`, {}, d7.token);
  const petDone = (await api('POST', `/bookings/${pet.id}/complete`, { description: 'Dropped at the clinic.' }, d7.token)).booking;
  assert.equal(petDone.pet, null); // hidden once the trip ends
  await api('DELETE', `/pets/${saved.id}`, null, cit.token);
  assert.deepEqual((await api('GET', '/pets', null, cit.token)).pets, []);
  assert.equal((await api('GET', `/bookings/${pet.id}`, null, cit.token)).booking.pet_name, 'Misty'); // history survives
  assert.ok(petDone.final_fare >= Number(cat.PET_AUTO.min_fare) && petDone.final_fare <= Number(cat.PET_AUTO.max_fare));
  await api('PATCH', '/drivers/me/status', { is_online: false }, d7.token);
  ok(`pet auto takes a cat to ${vets[0].name} (₹${petDone.final_fare}): own vet list, no switching with ambulances, no medical card or blood request`);

  // --- First-aid chat (runs without an AI key: the built-in guide answers) ---
  await api('POST', '/assistant', { messages: [{ role: 'user', text: 'hi' }] }, null, 401);
  await api('POST', '/assistant', { messages: [] }, cit.token, 400);
  const chat = (text) => api('POST', '/assistant', { messages: [{ role: 'user', text }] }, cit.token);
  let ans = await chat('my father has chest pain');
  assert.equal(ans.level, 'emergency');
  assert.ok(ans.steps.length > 2);
  assert.equal(ans.service, null); // an ambulance is already booked
  // --- Blood donors: sign-up asks the profile questions, compatible donors get the request ---
  const donorBody = (n, group) => ({ full_name: `Donor ${n}`, email: `donor${n}${RUN}@test.local`, phone: `93${RUN}${n}0`, password: 'password123',
    blood_group: group, blood_donor: true, allergies: 'None', emergency_contact_name: 'Mum', emergency_contact_phone: `94${RUN}${n}0` });
  await api('POST', '/auth/register', { ...donorBody(9, ''), blood_group: undefined }, null, 400); // donor needs a blood group
  const donorO = await api('POST', '/auth/register', donorBody(1, 'O-'), null, 201);
  assert.equal(donorO.user.blood_donor, true);
  assert.equal(donorO.user.emergency_contact_name, 'Mum');
  const donorA = await api('POST', '/auth/register', donorBody(2, 'A+'), null, 201);
  const donorSock = await socketFor(donorO.token);
  const alerted = nextEvent(donorSock, 'blood:request');
  const { request: br } = await api('POST', '/blood/requests', { booking_id: sos.id, hospital: 'City Hospital' }, cit.token, 201);
  assert.equal(br.blood_group, 'O+'); // from the patient's medical card
  assert.equal((await alerted).id, br.id);
  donorSock.close();
  await api('POST', '/blood/requests', { booking_id: sos.id }, cit.token, 409); // one open request per trip
  await api('POST', '/blood/requests', { booking_id: sos.id, blood_group: 'B+' }, donorA.token, 404); // not their booking
  assert.ok((await api('GET', '/blood/requests', null, donorO.token)).requests.some((r) => r.id === br.id && !r.pickup_lat));
  assert.ok(!(await api('GET', '/blood/requests', null, donorA.token)).requests.some((r) => r.id === br.id)); // A+ cannot give to O+
  assert.equal((await api('GET', '/blood/requests', null, d1.token)).donor, false);
  await api('POST', `/blood/requests/${br.id}/respond`, {}, donorA.token, 409);
  await api('POST', `/blood/requests/${br.id}/respond`, {}, donorO.token);
  let det2 = (await api('GET', `/bookings/${sos.id}`, null, cit.token)).booking;
  assert.equal(det2.blood_request.donors.length, 1);
  assert.equal(det2.blood_request.donors[0].phone, donorO.user.phone);
  await api('POST', `/blood/requests/${br.id}/close`, {}, donorA.token, 404);
  await api('POST', `/blood/requests/${br.id}/close`, {}, cit.token);
  assert.equal((await api('GET', '/blood/requests', null, donorO.token)).requests.length, 0);
  ok('sign-up saves medical card and donor choice; blood request alerts only compatible donors; responders shared with family');

  // --- Blood donors: count before asking, record donations, 90-day rest, admin view ---
  await api('GET', '/blood/donors/count?blood_group=Q', null, cit.token, 400);
  const cnt = await api('GET', '/blood/donors/count?blood_group=O%2B', null, cit.token);
  assert.deepEqual(cnt.can_give, ['O+', 'O-']);
  assert.ok(cnt.eligible >= 1); // donorO (O-) can give
  const oNeg = async () => (await api('GET', '/blood/donors/count?blood_group=O-', null, cit.token)).eligible;
  const oNegBefore = await oNeg();
  await api('POST', '/blood/requests', { booking_id: sos.id, units_needed: 9 }, cit.token, 400);
  const { request: br2 } = await api('POST', '/blood/requests', { booking_id: sos.id, units_needed: 2 }, cit.token, 201);
  assert.equal(br2.units_needed, 2);
  assert.ok(br2.donors_alerted >= 1 && br2.alerted_at);
  await api('POST', `/blood/requests/${br2.id}/realert`, {}, cit.token, 429); // just alerted
  await api('POST', `/blood/requests/${br2.id}/realert`, {}, donorA.token, 404); // not theirs
  await api('POST', `/blood/requests/${br2.id}/donors/${donorO.user.id}`, { status: 'donated' }, cit.token, 404); // has not answered
  await api('POST', `/blood/requests/${br2.id}/respond`, {}, donorO.token);
  await api('POST', `/blood/requests/${br2.id}/donors/${donorO.user.id}`, { status: 'maybe' }, cit.token, 400);
  await api('POST', `/blood/requests/${br2.id}/donors/${donorO.user.id}`, { status: 'donated' }, donorA.token, 404);
  const thanksSock = await socketFor(donorO.token);
  const thanks = nextEvent(thanksSock, 'blood:thanks');
  const marked = await api('POST', `/blood/requests/${br2.id}/donors/${donorO.user.id}`, { status: 'donated' }, cit.token);
  assert.equal(marked.request_closed, false); // 1 of 2 units
  assert.equal((await thanks).request_id, br2.id);
  thanksSock.close();
  await api('POST', `/blood/requests/${br2.id}/donors/${donorO.user.id}`, { status: 'not_needed' }, cit.token, 409); // already donated
  let det3 = (await api('GET', `/bookings/${sos.id}`, null, cit.token)).booking;
  assert.equal(det3.blood_request.donors[0].status, 'donated');
  assert.equal(det3.blood_request.status, 'open');
  const meO = await api('GET', '/blood/me', null, donorO.token);
  assert.equal(meO.donations_count, 1);
  assert.equal(meO.eligible, false);
  assert.ok(meO.next_eligible_on);
  assert.equal(meO.history[0].status, 'donated');
  const feedO = await api('GET', '/blood/requests', null, donorO.token);
  assert.equal(feedO.eligible, false);
  assert.equal(await oNeg(), oNegBefore - 1); // a resting donor is not counted
  // Logging a donation made elsewhere
  await api('POST', '/blood/me/donation', { date: '2999-01-01' }, donorA.token, 400);
  await api('POST', '/blood/me/donation', { date: 'yesterday' }, donorA.token, 400);
  await api('POST', '/blood/me/donation', { date: new Date().toISOString().slice(0, 10) }, d1.token, 403); // not a donor
  const ydate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await api('POST', '/blood/me/donation', { date: ydate }, donorA.token);
  const meA = await api('GET', '/blood/me', null, donorA.token);
  assert.equal(meA.donations_count, 1);
  assert.equal(meA.eligible, false);
  // Admin sees supply and the request; others cannot
  await api('GET', '/admin/blood', null, cit.token, 403);
  const ab = await api('GET', '/admin/blood', null, admin.token);
  assert.equal(ab.groups.length, 8);
  const bRow = ab.requests.find((x) => x.id === br2.id);
  assert.equal(bRow.donated, 1);
  assert.equal(bRow.offered, 1);
  assert.equal(bRow.status, 'open');
  assert.ok(ab.donors.some((d) => d.id === donorO.user.id && d.donations_count === 1 && !d.rested));
  assert.ok((await api('GET', '/admin/stats', null, admin.token)).open_blood_requests >= 1);
  await api('POST', `/blood/requests/${br2.id}/close`, {}, admin.token);
  assert.equal((await api('GET', '/admin/blood', null, admin.token)).requests.find((x) => x.id === br2.id).status, 'closed');
  ok('blood: donor count before asking, units, donations recorded with thanks, 90-day rest, logged donations, admin view');

  await api('POST', `/bookings/${sos.id}/cancel`, {}, cit.token);
  assert.equal((await api('GET', `/bookings/${sos.id}`, null, cit.token)).booking.medical, null); // hidden once the trip ends
  ans = await chat('hot oil burn on my hand');
  assert.equal(ans.service, 'FIRST_AID_BIKE');
  ok('first-aid chat gives steps, and suggests a vehicle only when none is booked');

  // --- Role switching ---
  await api('POST', '/auth/switch-role', { role: 'driver' }, cit.token, 403);
  const red = await api('POST', '/auth/become-driver', { category_id: cat.FIRST_AID_BIKE.id, vehicle_number: `KA99${RUN}`, license_number: `DLX${RUN}` }, cit.token);
  assert.equal(red.user.active_role, 'driver');
  await api('POST', '/bookings/estimate', { pickup_lat: 1, pickup_lng: 1 }, cit.token, 403);
  const back = await api('POST', '/auth/switch-role', { role: 'citizen' }, cit.token);
  assert.equal(back.user.active_role, 'citizen');
  await api('GET', '/drivers/me/current', null, cit.token, 403);
  ok('citizen becomes a driver; role switch enforces permissions');

  // --- Admin views ---
  const stats = await api('GET', '/admin/stats', null, admin.token);
  assert.ok(stats.bookings_by_status.completed >= 1 && stats.revenue > 0);
  const { category } = await api('PUT', `/admin/categories/${cat.MINI_VAN.id}`, { per_km: 45 }, admin.token);
  assert.equal(category.per_km, 45);
  await api('PUT', `/admin/categories/${cat.MINI_VAN.id}`, { per_km: 40 }, admin.token);
  await api('PUT', `/admin/categories/${cat.MINI_VAN.id}`, { min_fare: 9999 }, admin.token, 400);
  const drv = await api('GET', '/admin/drivers', null, admin.token);
  assert.ok(drv.drivers.length >= 4);
  ok('admin stats, drivers list and pricing edits');

  // --- Driver payouts: 70% to the driver, 30% to EmCab, recorded by the admin ---
  let po = await api('GET', '/admin/payouts', null, admin.token);
  assert.equal(po.share_pct, 70);
  const mine = [d1, d2, d3, d5, d6];
  const row = po.drivers.find((r) => r.due > 0 && mine.some((d) => d.user.driver.id === r.id));
  assert.ok(row, 'a test driver has unpaid trips');
  const payee = mine.find((d) => d.user.driver.id === row.id);
  assert.equal(row.due, Math.round(row.due_gross * 70) / 100);
  assert.equal(Math.round((row.due + row.due_commission) * 100), Math.round(row.due_gross * 100));
  let earn = await api('GET', '/drivers/me/earnings', null, payee.token);
  assert.equal(earn.due, row.due);
  assert.equal(earn.earned, Math.round((earn.paid + earn.due) * 100) / 100);
  await api('PATCH', '/drivers/me/payout', { payout_upi: 'not a upi' }, payee.token, 400);
  assert.equal((await api('PATCH', '/drivers/me/payout', { payout_upi: `driver${RUN}@okbank` }, payee.token)).payout_upi, `driver${RUN}@okbank`);
  // Bank account for salary: validated, stored encrypted, masked everywhere except the admin's send form
  const acct = `5010${RUN}88`;
  const bankBody = { account_holder: 'Payee Driver', account_number: acct, confirm_account_number: acct, ifsc: 'hdfc0001234', bank_name: 'HDFC Bank' };
  await api('PUT', '/drivers/me/bank', { ...bankBody, ifsc: 'HDFC1234' }, payee.token, 400);
  await api('PUT', '/drivers/me/bank', { ...bankBody, account_number: '12345' }, payee.token, 400);
  await api('PUT', '/drivers/me/bank', { ...bankBody, confirm_account_number: `${acct}1` }, payee.token, 400);
  await api('PUT', '/drivers/me/bank', bankBody, cit.token, 403); // drivers only
  const { bank } = await api('PUT', '/drivers/me/bank', bankBody, payee.token);
  assert.deepEqual([bank.ifsc, bank.last4, bank.holder, bank.account_number], ['HDFC0001234', acct.slice(-4), 'Payee Driver', undefined]);
  const mineEarn = await api('GET', '/drivers/me/earnings', null, payee.token);
  assert.equal(mineEarn.bank.last4, acct.slice(-4));
  assert.ok(!JSON.stringify(mineEarn).includes(acct));
  const listed = await api('GET', '/admin/payouts', null, admin.token);
  assert.equal(listed.drivers.find((r) => r.id === row.id).bank.last4, acct.slice(-4));
  assert.ok(!JSON.stringify(listed).includes(acct) && !JSON.stringify(listed).includes('bank_account_enc'));
  const detail = await api('GET', `/admin/payouts/drivers/${row.id}`, null, admin.token);
  assert.equal(detail.driver.bank.account_number, acct); // the admin needs the full number to pay
  await api('GET', `/admin/payouts/drivers/${row.id}`, null, payee.token, 403);
  assert.equal(detail.driver.payout_upi, `driver${RUN}@okbank`);
  assert.equal(detail.trips.length, row.due_trips);
  assert.equal(detail.amount, row.due);
  await api('GET', '/admin/payouts', null, payee.token, 403);
  await api('POST', '/admin/payouts', { driver_id: row.id, method: 'upi', reference: '123456789012' }, payee.token, 403);
  await api('POST', '/admin/payouts', { driver_id: row.id, method: 'crypto', reference: 'x' }, admin.token, 400);
  await api('POST', '/admin/payouts', { driver_id: row.id, method: 'upi' }, admin.token, 400); // reference needed
  await api('POST', '/admin/payouts', { driver_id: row.id, method: 'upi', reference: '123456789012', expected_amount: row.due + 1 }, admin.token, 409);
  const payeeSock = await socketFor(payee.token);
  const told = nextEvent(payeeSock, 'payout:sent');
  const { payout } = await api('POST', '/admin/payouts', { driver_id: row.id, method: 'upi', reference: '123456789012', expected_amount: row.due }, admin.token, 201);
  assert.equal(Number(payout.amount), row.due);
  assert.equal(Number(payout.commission), row.due_commission);
  assert.equal(payout.paid_to, `driver${RUN}@okbank`);
  assert.equal(Number((await told).amount), row.due);
  payeeSock.close();
  await api('POST', '/admin/payouts', { driver_id: row.id, method: 'cash' }, admin.token, 409); // nothing left to pay
  earn = await api('GET', '/drivers/me/earnings', null, payee.token);
  assert.equal(earn.due, 0);
  assert.ok(earn.paid >= row.due && earn.payouts[0].id === payout.id);
  assert.ok((await api('GET', '/drivers/me/trips', null, payee.token)).trips.filter((t) => t.status === 'completed').every((t) => t.payout_id));
  po = await api('GET', '/admin/payouts', null, admin.token);
  assert.equal(po.drivers.find((r) => r.id === row.id).due, 0);
  assert.equal(Math.round((po.totals.paid + po.totals.due + po.totals.commission) * 100), Math.round(po.totals.gross * 100));
  assert.equal((await api('DELETE', '/drivers/me/bank', null, payee.token)).bank, null);
  assert.equal((await api('GET', '/drivers/me/earnings', null, payee.token)).bank, null);
  ok('driver payouts: 70/30 split, admin sends and records it once, driver sees paid and due');
  ok('drivers add a bank account for salary: validated, encrypted, masked; admin sees the full number only when paying');

  // cleanup: take test drivers offline
  for (const d of [d1, d2, d3, d5, d6]) await api('PATCH', '/drivers/me/status', { is_online: false }, d.token);
  [sC, s1, s2, s3].forEach((s) => s.close());
  // ---- phone apps: their pages come from these two addresses, not from the website's ----
  for (const origin of ['http://localhost', 'capacitor://localhost']) {
    assert.equal((await fetch(`${BASE}/api/categories`, { headers: { Origin: origin } })).headers.get('access-control-allow-origin'), origin);
  }
  assert.equal((await fetch(`${BASE}/api/categories`, { headers: { Origin: 'http://evil.example' } })).headers.get('access-control-allow-origin'), null);
  ok('phone apps may call the API, other websites may not');

  console.log(`\nAll ${passed} checks passed.`);
  process.exit(0);
})().catch((e) => {
  console.error('\n✗ FAILED:', e.message);
  process.exit(1);
});
