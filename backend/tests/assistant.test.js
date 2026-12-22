/**
 * First-aid chat against a stand-in for the Claude API (no key, network or database needed).
 * Checks the request we send and that every failure still gives first-aid steps.
 */
const http = require('http');
const assert = require('node:assert');

const ok = (m) => console.log('  ✓', m);
let reply;
const seen = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    seen.push({ url: req.url, beta: req.headers['anthropic-beta'], body: JSON.parse(body) });
    const { status = 200, json } = reply;
    res.writeHead(status, { 'Content-Type': 'application/json', 'x-should-retry': 'false' });
    res.end(JSON.stringify(json));
  });
});
const message = (text, stop = 'end_turn') => ({
  json: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    content: text === null ? [] : [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }] },
});

server.listen(0, async () => {
  try {
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const { ask, fromGuide } = require('../src/services/firstAid');
    for (const t of ['my dog was hit by a scooter and is bleeding', 'cat is not breathing well', 'my puppy ate chocolate', 'injured dog on the road']) {
      assert.equal(fromGuide(t).service, 'PET_AMBULANCE', t);
    }
    for (const t of ['a dog bit my son', 'dog bite wound', 'I fell while walking my dog and broke my leg', 'my dog is fine but my father has chest pain', 'chest pain']) {
      assert.notEqual(fromGuide(t).service, 'PET_AMBULANCE', t);
    }
    ok('a hurt pet gets a Pet Ambulance; a person hurt by or near a pet still gets human first aid');
    const q = [{ role: 'user', text: 'my father has chest pain' }];

    reply = message(JSON.stringify({ reply: 'Sit him down.', steps: ['Tap SOS.'], level: 'emergency', service: 'FULL_SCALE' }));
    let a = await ask([...q, { role: 'assistant', text: 'Is he awake?' }, { role: 'user', text: 'yes' }], 'Already booked.');
    assert.deepEqual(a, { reply: 'Sit him down.', steps: ['Tap SOS.'], level: 'emergency', service: 'FULL_SCALE', source: 'ai' });
    const { body, beta, url } = seen[0];
    assert.ok(url.startsWith('/v1/messages'));
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.messages.length, 3);
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.equal(body.fallbacks, 'default');
    assert.ok(beta.includes('server-side-fallback-2026-07-01'));
    assert.equal(body.system[1].text, 'Already booked.');
    ok('AI answer is returned; request has the conversation, answer format and booking context');

    reply = message(JSON.stringify({ reply: 'Hello', steps: [], level: 'info', service: 'NONE' }));
    assert.equal((await ask(q)).service, null);
    ok('"NONE" means no vehicle is suggested');

    const quiet = console.error;
    const logged = [];
    console.error = (...x) => logged.push(x.join(' '));
    for (const [name, r] of [
      ['refusal', message(null, 'refusal')], ['cut-off answer', message('{"reply":"Si', 'max_tokens')], ['broken JSON', message('oops')],
      ['overloaded', { status: 529, json: { type: 'error', error: { type: 'overloaded_error', message: 'x' } } }],
      ['bad key', { status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'x' } } }],
    ]) {
      reply = r;
      a = await ask(q);
      assert.equal(a.source, 'guide', name);
      assert.equal(a.level, 'emergency', name);
      assert.ok(a.steps.length > 2, name);
    }
    const calls = seen.length;
    await ask(q);
    assert.equal(seen.length, calls);
    console.error = quiet;
    assert.ok(!logged.join().includes('chest pain'));
    ok('refusal, cut-off, broken, overloaded and bad key all fall back to the guide; nothing personal is logged');
    console.log('\nAll assistant checks passed.');
    process.exit(0);
  } catch (e) {
    console.log('\n✗ FAILED:', e.message);
    process.exit(1);
  }
});
