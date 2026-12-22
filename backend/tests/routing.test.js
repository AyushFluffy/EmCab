/**
 * Road routing test: needs no database or internet. A small local server plays the part of OSRM.
 *   npm run test:routing
 */
const assert = require('node:assert');
const http = require('node:http');

const ok = (m) => console.log('  ✓', m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// An L-shaped road: east along one street, then north.
const A = { lat: 12.97, lng: 77.59 };
const CORNER = { lat: 12.97, lng: 77.61 };
const B = { lat: 12.99, lng: 77.61 };
let mode = 'ok';
const calls = [];

const server = http.createServer(async (req, res) => {
  calls.push(req.url);
  if (mode === 'slow') await sleep(1500);
  if (mode === 'down') { res.statusCode = 503; return res.end('{}'); }
  if (mode === 'noroad') return res.end(JSON.stringify({ code: 'NoRoute' }));
  const pts = req.url.split('/driving/')[1].split('?')[0].split(';').map((p) => p.split(',').map(Number));
  if (req.url.startsWith('/table')) {
    const n = pts.length - 1;
    return res.end(JSON.stringify({
      code: 'Ok', distances: pts.slice(0, n).map((_, i) => [5000 + i * 1000]), sources: pts.slice(0, n).map(() => ({ distance: 10 })), destinations: [{ distance: 20 }],
    }));
  }
  const [from, to] = pts;
  return res.end(JSON.stringify({ code: 'Ok', routes: [{ geometry: { coordinates: [from, [to[0], from[1]], to] } }] }));
});

server.listen(0, async () => {
  process.env.ROUTING_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.JWT_SECRET ||= 'routing-test-secret-0123456789';
  const { getRoute, getDistances, tripProgress, endTrip, pointAt, locate } = require('../src/services/routing');
  const { haversineKm } = require('../src/services/pricing');
  const direct = haversineKm(A.lat, A.lng, B.lat, B.lng);
  try {
    const r = await getRoute(A, B);
    assert.equal(r.approximate, false);
    assert.ok(r.km > direct * 1.3, `${r.km} vs ${direct}`);
    ok(`route follows the road: ${r.km.toFixed(2)} km, not ${direct.toFixed(2)} km straight`);
    await getRoute(A, B);
    assert.equal(calls.length, 1);
    ok('the same route is not requested twice');

    const d = await getDistances([CORNER, { lat: 12.95, lng: 77.6 }], B);
    assert.deepEqual(d.map((x) => x.km), [5.03, 6.03]);
    assert.equal(calls.length, 2);
    ok('several road distances come from one request');

    // Drive it: always on the road, always forward.
    const trip = { id: 1, driver_id: 7 };
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const [lat, lng] = pointAt(r.points, (r.km * i) / 20);
      const p = await tripProgress(trip, { lat, lng }, B);
      assert.ok(p.along > last && Math.abs(p.remaining_km - (r.km - (r.km * i) / 20)) < 0.02);
      last = p.along;
    }
    const mid = locate(r.points, [CORNER.lat, CORNER.lng], 0);
    assert.ok(Math.abs(mid.along - r.km / 2) < 0.05 && mid.off < 0.01);
    ok('distance left counts down along the road');

    // Out and back on one street: the first pass is not mistaken for the second.
    const loop = [[12.97, 77.59], [12.97, 77.6], [12.97, 77.59]];
    assert.ok(locate(loop, [12.97, 77.593], 0.2).along < 0.5);
    assert.ok(locate(loop, [12.97, 77.593], 1.6).along > 1.5);
    ok('a road used twice keeps the right progress');

    mode = 'slow';
    const C = { lat: 12.9, lng: 77.5 };
    const t0 = Date.now();
    assert.equal((await getRoute(C, B, { wait: 200 })).approximate, true);
    assert.ok(Date.now() - t0 < 600);
    await sleep(1600);
    assert.equal((await getRoute(C, B)).approximate, false);
    ok('a slow server does not hold up a booking, and its answer is used next time');

    mode = 'noroad';
    assert.equal((await getRoute({ lat: 1, lng: 1 }, B)).approximate, true);
    mode = 'down';
    const t4 = { id: 4, driver_id: 7 };
    const line = await tripProgress(t4, { lat: 12.8, lng: 77.5 }, B);
    assert.ok(line.leg.approximate && line.remaining_km > 20);
    const n = calls.length;
    await getRoute({ lat: 12.7, lng: 77.5 }, B);
    assert.equal(calls.length, n);
    ok('server down or no road: marked straight line, without hammering the server');
    endTrip(4);

    mode = 'ok';
    // The driver takes another road: real position is shown, then a new route appears.
    const t2 = { id: 2, driver_id: 7 };
    const now = Date.now;
    const first = await tripProgress(t2, A, B);
    const off = { lat: 12.96, lng: 77.6 };
    Date.now = () => now() + 20000;
    assert.equal((await tripProgress(t2, off, B)).along, null);
    await sleep(100);
    const re = await tripProgress(t2, off, B);
    assert.notEqual(re.leg.id, first.leg.id);
    assert.equal(re.along, 0);
    Date.now = now;
    ok('leaving the route gives a new route from the driver’s position');
    console.log('\nAll routing checks passed.');
    process.exit(0);
  } catch (e) {
    console.error('\n✗ FAILED:', e);
    process.exit(1);
  }
});
