/**
 * Demo mode test: simulated drivers, simulated cases for a real driver, and case details on invoices.
 * Server: DEMO_MODE=true DEMO_STEP_MS=300 DEMO_CASE_GAP_SEC=3 npm start
 */
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { CASES } = require('../src/services/cases');

const BASE = process.env.API_URL || 'http://localhost:4000';
const RUN = Date.now().toString().slice(-7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, body, token, expect = [200, 201]) {
  const r = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  assert.ok([].concat(expect).includes(r.status), `${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
async function until(fn, what, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`Timed out: ${what}`);
}
const ok = (m) => console.log('  ✓', m);
const SEV = { FIRST_AID_BIKE: 'minor', MINI_VAN: 'minor', MID_SIZE: 'serious', FULL_SCALE: 'critical', PET_AUTO: 'minor', PET_AMBULANCE: 'serious' };
const pos = { lat: 12.9 + Number(RUN) / 1e8, lng: 77.6 };

(async () => {
  console.log(`EmCab demo mode (run ${RUN}) against ${BASE}`);
  const cats = (await api('GET', '/categories')).categories;
  const person = (i, extra) => ({ full_name: `Demo Test ${i}`, email: `dt${i}${RUN}@test.local`, phone: `95${RUN}${i}`, password: 'password123', ...extra });
  const cit = await api('POST', '/auth/register', person(9));

  await Promise.all([1, 2, 3].map(() => api('POST', '/demo/spawn', pos, cit.token)));
  const est = await api('POST', '/bookings/estimate', { pickup_lat: pos.lat, pickup_lng: pos.lng }, cit.token);
  for (const e of est.estimates) assert.ok(e.drivers_available >= 3, `category ${e.category_id}: ${e.drivers_available}`);
  const petEst = await api('POST', '/bookings/estimate', { pickup_lat: pos.lat, pickup_lng: pos.lng, for_pets: true }, cit.token);
  assert.equal(petEst.estimates.length, 2);
  for (const e of petEst.estimates) assert.ok(e.drivers_available >= 3, `pet category ${e.category_id}: ${e.drivers_available}`);
  ok(`several drivers per service (${est.estimates.map((e) => e.drivers_available).join(', ')})`);

  for (const [i, c] of cats.entries()) {
    const d = await api('POST', '/auth/register-driver', person(i, { category_id: c.id, vehicle_number: `KA5${i}${RUN}`, license_number: `DT${i}${RUN}` }));
    await api('POST', '/demo/case', {}, d.token, 409); // offline
    await api('POST', '/drivers/me/location', { ...pos, accuracy: 5 }, d.token);
    await api('PATCH', '/drivers/me/status', { is_online: true }, d.token);
    const { booking_id: id } = await api('POST', '/demo/case', {}, d.token);
    const { offer } = await api('GET', '/drivers/me/current', null, d.token);
    assert.equal(offer.id, id);
    assert.equal(offer.case.severity, SEV[c.code]);
    assert.ok(CASES[c.code].some((k) => k.title === offer.case.title));
    assert.ok(offer.is_simulated_patient && offer.case.patient_age && (c.code === 'PET_AUTO' || offer.case.vitals.pulse !== undefined));
    assert.equal(!!offer.pet_type, !!c.for_pets); // pet cases say which animal, people's never do
    await api('POST', '/demo/case', {}, d.token, 409); // already has one

    await api('POST', `/bookings/${id}/accept`, {}, d.token);
    await api('POST', `/bookings/${id}/arrived`, {}, d.token);
    if (c.code !== 'FIRST_AID_BIKE') await api('POST', `/bookings/${id}/picked-up`, {}, d.token);
    const { booking } = await api('POST', `/bookings/${id}/complete`, { description: offer.case.outcome, treatment_given: offer.case.care_steps[0] }, d.token);
    assert.equal(booking.status, 'completed');
    assert.equal((await api('GET', '/drivers/me/trips', null, d.token)).trips[0].case_title, offer.case.title);
    await api('PATCH', '/drivers/me/status', { is_online: false }, d.token);
    ok(`${c.name}: accepted and closed a ${offer.case.severity} case "${offer.case.title}" (₹${booking.final_fare})`);
  }

  // Cases arrive without asking while the driver has the app open; a rejected one is not given to a simulated driver.
  const van = cats.find((c) => c.code === 'MINI_VAN');
  const d = await api('POST', '/auth/register-driver', person(7, { category_id: van.id, vehicle_number: `KA57${RUN}`, license_number: `DT7${RUN}` }));
  const s = io(BASE, { auth: { token: d.token }, transports: ['websocket'] });
  await api('POST', '/drivers/me/location', { ...pos, accuracy: 5 }, d.token);
  await api('PATCH', '/drivers/me/status', { is_online: true }, d.token);
  const current = async () => (await api('GET', '/drivers/me/current', null, d.token)).offer;
  const seen = [];
  for (let n = 0; n < 3; n++) {
    const o = await until(async () => { const x = await current(); return x?.case && x; }, `automatic case ${n + 1}`);
    seen.push(o.id);
    await api('POST', `/bookings/${o.id}/reject`, {}, d.token);
  }
  await sleep(6000);
  assert.equal(await current(), null);
  ok('cases arrive automatically and pause after three are not accepted');
  const again = await api('POST', '/demo/case', {}, d.token);
  assert.ok(!seen.includes(again.booking_id));
  await api('PATCH', '/drivers/me/status', { is_online: false }, d.token);
  s.close();
  ok('asking for a case works again after the pause');

  // A citizen's booking served by a simulated driver gets a fitting case on the invoice.
  const serve = async (code, notes) => {
    const { booking } = await api('POST', '/bookings', { category_id: cats.find((c) => c.code === code).id, location_mode: 'manual', pickup_lat: pos.lat, pickup_lng: pos.lng, patient_notes: notes }, cit.token);
    return until(async () => { const { booking: b } = await api('GET', `/bookings/${booking.id}`, null, cit.token); return b.status === 'completed' && b; }, `${code} trip`, 60000);
  };
  const full = await serve('FULL_SCALE', 'father has slurred speech');
  assert.equal(full.case.title, 'Stroke symptoms');
  assert.equal(full.case.severity, 'critical');
  assert.equal(full.case.patient_age, null);
  assert.equal(full.report.description, full.case.outcome);
  const bike = await serve('FIRST_AID_BIKE');
  assert.equal(bike.case.severity, 'minor');
  const { booking: tr } = await api('POST', `/bookings/${bike.id}/hospital-transfer`, {}, cit.token);
  const van2 = await until(async () => { const { booking: b } = await api('GET', `/bookings/${tr.id}`, null, cit.token); return b.status === 'completed' && b; }, 'transfer', 60000);
  assert.ok(van2.case.title.endsWith(bike.case.title));
  ok(`citizen invoices carry the case: "${full.case.title}", "${bike.case.title}", "${van2.case.title}"`);
  const { hospitals: vets } = await api('GET', `/hospitals?lat=${pos.lat}&lng=${pos.lng}&kind=vet`, null, cit.token);
  const { booking: pb } = await api('POST', '/bookings', {
    category_id: cats.find((c) => c.code === 'PET_AMBULANCE').id, location_mode: 'manual', pickup_lat: pos.lat, pickup_lng: pos.lng,
    drop_lat: vets[0].lat, drop_lng: vets[0].lng, drop_address: vets[0].name, pet_type: 'dog', pet_name: 'Bruno', patient_notes: 'ate chocolate',
  }, cit.token);
  const pet = await until(async () => { const { booking: b } = await api('GET', `/bookings/${pb.id}`, null, cit.token); return b.status === 'completed' && b; }, 'pet trip', 60000);
  assert.equal(pet.case.title, 'Dog ate chocolate');
  assert.equal(pet.report.hospital_name, vets[0].name);
  ok(`a simulated Pet Ambulance takes Bruno to ${vets[0].name} (₹${pet.final_fare})`);
  console.log('\nAll demo checks passed.');
  process.exit(0);
})().catch((e) => { console.error('\n✗ FAILED:', e.message); process.exit(1); });
