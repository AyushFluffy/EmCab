/**
 * Medicine delivery test against a running server + real MySQL. Needs ADMIN_EMAIL / ADMIN_PASSWORD, and a server
 * started with short waits:  MED_RESPONSE_SEC=4 MED_QUOTE_SEC=6 npm start
 */
const assert = require('assert/strict');
const { io } = require('socket.io-client');

const BASE = process.env.API_URL || 'http://localhost:4000';
const RUN = Date.now().toString().slice(-7);
// A random spot far from other data, so pharmacies left by earlier runs are out of reach.
const HOME = { lat: 10 + Math.random() * 8, lng: 60 + Math.random() * 8 };
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(600000, 7)]).toString('base64')}`;
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body, token, expect = 200) {
  const res = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  assert.equal(res.status, expect, `${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const signUp = async (name, n) => (await api('POST', '/auth/register', { full_name: name, email: `med${n}${RUN}@test.local`, phone: `8${n}${RUN}0`, password: 'password123' }, null, 201)).token;
const photo = (id, token) => fetch(`${BASE}/api/medicines/${id}/prescription`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

(async () => {
  console.log(`EmCab medicines (run ${RUN}) against ${BASE}`);
  const admin = (await api('POST', '/auth/login', { identifier: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).token;
  const [cit, other, near, far] = [await signUp('Patient', 1), await signUp('Stranger', 2), await signUp('Near Owner', 3), await signUp('Far Owner', 4)];
  const order = { ...HOME, image: PNG, patient_name: 'Asha', address: '12 Test Street', allergies: 'Penicillin' };
  const items = [{ name: 'Paracetamol 500 mg', qty: 10, price: 20.5 }, { name: 'ORS', qty: 2, price: 40 }];

  // ---- admin adds pharmacies ----
  const shop = (n, km) => ({
    email: `med${n}${RUN}@test.local`, name: `Shop ${n}`, licence_number: `KA-TEST-${n}`, pharmacist_name: 'Test Pharmacist', phone: `7${n}${RUN}0`,
    address: 'Test Road', lat: HOME.lat + km / 111.2, lng: HOME.lng, licence_checked: true,
  });
  await api('POST', '/admin/pharmacies', shop(3, 1), cit, 403);
  await api('POST', '/admin/pharmacies', { ...shop(3, 1), licence_checked: false }, admin, 400);
  await api('POST', '/admin/pharmacies', { ...shop(3, 1), email: 'nobody@test.local' }, admin, 404);
  const { id: nearId } = await api('POST', '/admin/pharmacies', shop(3, 1), admin, 201);
  const { id: farId } = await api('POST', '/admin/pharmacies', shop(4, 2), admin, 201);
  await api('POST', '/admin/pharmacies', shop(3, 1), admin, 409);
  assert.equal((await api('GET', '/auth/me', null, near)).user.pharmacy.id, nearId);
  ok('only an admin can add a pharmacy, and only after checking its licence');

  await api('GET', '/pharmacy/orders', null, cit, 403);
  await api('POST', '/medicines', order, cit, 409); // both counters closed
  for (const t of [near, far]) await api('PATCH', '/pharmacy/status', { is_open: true }, t);
  const where = `/medicines/availability?lat=${HOME.lat}&lng=${HOME.lng}`;
  const a = await api('GET', where, null, cit);
  assert.equal(a.pharmacies, 2);
  assert.equal(a.nearest_km, 1);
  await api('POST', '/medicines', { ...order, lat: HOME.lat + 0.2 }, cit, 409);
  ok('orders need an open pharmacy within reach');

  // ---- validation ----
  await api('POST', '/medicines', order, null, 401);
  await api('POST', '/medicines', { ...order, image: `data:image/png;base64,${Buffer.from('not a photo').toString('base64')}` }, cit, 400);
  await api('POST', '/medicines', { ...order, image: `data:image/png;base64,${Buffer.alloc(1.6 * 1024 * 1024, 1).toString('base64')}` }, cit, 413);
  await api('POST', '/medicines', { ...order, address: ' ' }, cit, 400);
  const bell = io(BASE, { auth: { token: near }, transports: ['websocket'] });
  await new Promise((r) => bell.on('connect', r));
  const rang = new Promise((r, x) => { bell.once('medicine:updated', r); setTimeout(() => x(new Error('pharmacy was not told')), 5000).unref(); });
  const sent = await Promise.all([1, 2].map(() => fetch(`${BASE}/api/medicines`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cit}` }, body: JSON.stringify(order) })));
  assert.deepEqual(sent.map((r) => r.status).sort(), [201, 409]);
  const o1 = (await sent.find((r) => r.status === 201).json()).order;
  assert.equal(o1.pharmacy_id, nearId);
  assert.equal(o1.delivery_code, null);
  assert.equal((await rang).order_id, o1.id);
  ok('prescription goes to the nearest pharmacy at once; a double tap makes one order');

  // ---- privacy ----
  assert.equal((await photo(o1.id, cit)).status, 200);
  const seen = await photo(o1.id, near);
  assert.equal(seen.headers.get('content-type'), 'image/png');
  assert.equal(seen.headers.get('cache-control'), 'private, no-store');
  for (const t of [null, other, far, admin]) assert.ok([401, 404].includes((await photo(o1.id, t)).status));
  const view = (await api('GET', '/pharmacy/orders', null, near)).orders[0];
  assert.equal(view.allergies, 'Penicillin');
  assert.equal(view.citizen_phone, null);
  assert.ok(!('delivery_code' in view));
  await api('POST', `/pharmacy/orders/${o1.id}/quote`, { items, checked: true }, far, 404);
  await api('POST', `/medicines/${o1.id}/cancel`, {}, other, 404);
  ok('only the patient and the current pharmacy can open the prescription');

  // ---- pass on ----
  await api('POST', `/pharmacy/orders/${o1.id}/pass`, {}, near);
  assert.equal((await photo(o1.id, near)).status, 404);
  assert.equal((await api('GET', '/pharmacy/orders', null, far)).orders[0].id, o1.id);
  ok('not in stock: the next pharmacy gets it and the first loses access');

  // ---- price ----
  await api('POST', `/pharmacy/orders/${o1.id}/quote`, { items }, far, 400); // pharmacist has not checked
  await api('POST', `/pharmacy/orders/${o1.id}/quote`, { items: [{ name: 'X', qty: 1, price: -5 }], checked: true }, far, 400);
  await api('POST', `/medicines/${o1.id}/confirm`, { total: 0 }, cit, 409);
  const q = (await api('POST', `/pharmacy/orders/${o1.id}/quote`, { items, checked: true }, far)).order;
  assert.equal(q.medicines_total, 60.5);
  assert.equal(q.total, 60.5 + q.delivery_fee);
  await api('POST', `/pharmacy/orders/${o1.id}/dispatch`, { rider_name: 'Ravi', rider_phone: '9876543210' }, far, 409); // not accepted yet
  await api('POST', `/medicines/${o1.id}/confirm`, { total: 1 }, cit, 409);
  const c = (await api('POST', `/medicines/${o1.id}/confirm`, { total: q.total }, cit)).order;
  const mins = (new Date(c.due_at) - new Date(c.confirmed_at)) / 60000;
  assert.equal(mins, (await api('GET', '/medicines', null, cit)).target_min);
  ok(`patient accepts the exact price, then the ${mins}-minute clock starts`);

  // ---- delivery ----
  await api('POST', `/pharmacy/orders/${o1.id}/dispatch`, { rider_name: 'Ravi' }, far, 400);
  const d = (await api('POST', `/pharmacy/orders/${o1.id}/dispatch`, { rider_name: 'Ravi', rider_phone: '9876543210' }, far)).order;
  assert.ok(!('delivery_code' in d));
  const { delivery_code: code } = (await api('GET', '/medicines', null, cit)).orders[0];
  assert.match(code, /^\d{4}$/);
  await api('POST', `/medicines/${o1.id}/cancel`, {}, cit, 409);
  await api('POST', `/pharmacy/orders/${o1.id}/deliver`, { code: code === '0000' ? '1111' : '0000' }, far, 400);
  await api('POST', `/pharmacy/orders/${o1.id}/deliver`, { code }, far);
  await api('POST', `/pharmacy/orders/${o1.id}/deliver`, { code }, far, 409);
  ok('rider needs the code from the patient to finish the delivery');

  // ---- wrong codes, patient confirms instead ----
  const place = async () => (await api('POST', '/medicines', order, cit, 201)).order;
  const ready = async (id, t) => {
    const x = (await api('POST', `/pharmacy/orders/${id}/quote`, { items, checked: true }, t)).order;
    await api('POST', `/medicines/${id}/confirm`, { total: x.total }, cit);
    await api('POST', `/pharmacy/orders/${id}/dispatch`, { rider_name: 'Ravi', rider_phone: '9876543210' }, t);
  };
  const o2 = await place();
  await ready(o2.id, near);
  const real = (await api('GET', '/medicines', null, cit)).orders[0].delivery_code;
  const wrong = real === '0000' ? '1111' : '0000';
  for (let i = 0; i < 5; i++) await api('POST', `/pharmacy/orders/${o2.id}/deliver`, { code: wrong }, near, 400);
  await api('POST', `/pharmacy/orders/${o2.id}/deliver`, { code: real }, near, 429);
  await api('PATCH', `/admin/pharmacies/${nearId}`, { is_active: false }, admin, 409);
  assert.equal((await api('POST', `/medicines/${o2.id}/received`, {}, cit)).order.status, 'delivered');
  ok('code guessing stops after 5 tries; the patient can confirm instead');

  // ---- refused, cancelled ----
  const o3 = await place();
  await api('POST', `/pharmacy/orders/${o3.id}/reject`, {}, near, 400);
  await api('POST', `/pharmacy/orders/${o3.id}/reject`, { reason: 'No doctor signature' }, near);
  const o4 = await place();
  await api('POST', `/medicines/${o4.id}/cancel`, {}, cit);
  await api('POST', `/pharmacy/orders/${o4.id}/quote`, { items, checked: true }, near, 409);
  const hist = (await api('GET', '/medicines', null, cit)).orders;
  assert.equal(hist.find((x) => x.id === o3.id).reason, 'No doctor signature');
  ok('invalid prescriptions are refused with a reason; patients can cancel before dispatch');

  // ---- nobody answers ----
  const o5 = await place();
  let last;
  const until = async (status, secs) => {
    for (let i = 0; i < secs * 2; i++) {
      last = (await api('GET', '/medicines', null, cit)).orders[0];
      if (last.status === status) return;
      await sleep(500);
    }
    assert.fail(`order stayed ${last.status}, expected ${status}`);
  };
  await until('no_pharmacy', 30);
  assert.equal(last.id, o5.id);
  ok('unanswered prescriptions move on, then the patient is told nobody is free');
  const o6 = await place();
  await api('POST', `/pharmacy/orders/${o6.id}/quote`, { items, checked: true }, near);
  await until('cancelled', 20);
  assert.equal(last.cancelled_by, 'system');
  ok('a price that is not accepted expires');

  // ---- admin ----
  const row = (await api('GET', '/admin/pharmacies', null, admin)).pharmacies.find((p) => p.id === nearId);
  assert.equal(row.delivered, 1);
  assert.equal(row.on_time, 1);
  for (const id of [nearId, farId]) await api('PATCH', `/admin/pharmacies/${id}`, { is_active: false }, admin);
  await api('PATCH', '/pharmacy/status', { is_open: true }, near, 403);
  assert.equal((await api('GET', where, null, cit)).pharmacies, 0);
  ok('admin sees on-time deliveries and can block a pharmacy');

  bell.close();
  console.log(`\nAll ${passed} checks passed.`);
  process.exit(0);
})().catch((e) => {
  console.error('\n✗ FAILED:', e.message);
  process.exit(1);
});
