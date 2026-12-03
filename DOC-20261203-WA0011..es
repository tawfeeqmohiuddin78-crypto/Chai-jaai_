// End-to-end test: node test.js
const { spawn } = require('child_process'), os = require('os'), fs = require('fs'), path = require('path'), assert = require('assert');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-')), port = 3900 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + port;
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT: port, DATA_DIR: dir, ADMIN_PASSWORD: 'secret123' }, stdio: 'ignore' });
const j = async (u, m = 'GET', b, t) => { const r = await fetch(B + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  await new Promise(r => setTimeout(r, 800));
  for (const p of ['/', '/t/5', '/staff', '/kitchen', '/healthz']) assert.strictEqual((await fetch(B + p)).status, 200, p);
  assert.strictEqual((await fetch(B + '/server.js')).status, 404, 'source must not be served');
  assert.strictEqual((await fetch(B + '/../server.js')).status, 404);
  const pub = await j('/api/public'); assert(pub.j.menu.length >= 14);
  assert.strictEqual((await j('/api/orders')).s, 401);
  assert.strictEqual((await j('/api/login', 'POST', { user: 'admin', password: 'bad' })).s, 401);
  const a = (await j('/api/login', 'POST', { user: 'admin', password: 'secret123' })).j.token; assert(a);
  // staff events stream
  const ev = await fetch(B + '/api/events?token=' + a), rd = ev.body.getReader(); let seen = '';
  (async () => { const d = new TextDecoder(); for (;;) { const { value, done } = await rd.read(); if (done) break; seen += d.decode(value); } })();
  // customer order with forged price must be ignored
  const bad = await j('/api/orders', 'POST', { table: 999, items: [{ id: 1, q: 1 }] }); assert.strictEqual(bad.s, 400);
  const o = await j('/api/orders', 'POST', { table: 5, name: '<b>Ali</b>', note: 'less sugar', items: [{ id: 1, q: 2, p: 1 }, { id: 5, q: 1 }] }); assert.strictEqual(o.s, 200);
  assert.strictEqual(o.j.sub, 140); assert.strictEqual(o.j.gst, 7); assert.strictEqual(o.j.total, 147);
  await new Promise(r => setTimeout(r, 300)); assert(seen.includes('event: order') && seen.includes('"table":5'), 'kitchen got live order');
  // customer live tracking
  const tr = await fetch(B + '/api/track/' + o.j.code), trr = tr.body.getReader(); let tseen = ''; (async () => { const d = new TextDecoder(); for (;;) { const { value, done } = await trr.read(); if (done) break; tseen += d.decode(value); } })();
  // roles
  await j('/api/staff', 'POST', { name: 'Kitchen', user: 'kit', password: 'kitchen1', role: 'kitchen' }, a);
  await j('/api/staff', 'POST', { name: 'Cash', user: 'cash', password: 'cashier1', role: 'cashier' }, a);
  const k = (await j('/api/login', 'POST', { user: 'kit', password: 'kitchen1' })).j.token, c = (await j('/api/login', 'POST', { user: 'cash', password: 'cashier1' })).j.token;
  assert.strictEqual((await j('/api/staff', 'GET', null, k)).s, 403); assert.strictEqual((await j('/api/menu', 'POST', { name: 'x', price: 5 }, k)).s, 403);
  assert.strictEqual((await j('/api/orders/' + o.j.id, 'PATCH', { status: 'preparing' }, k)).s, 200);
  assert.strictEqual((await j('/api/orders/' + o.j.id, 'PATCH', { pay: 'paid' }, k)).s, 403);
  assert.strictEqual((await j('/api/orders/' + o.j.id, 'PATCH', { status: 'ready' }, k)).s, 200);
  await new Promise(r => setTimeout(r, 300)); assert(tseen.includes('"status":"ready"'), 'customer got live status');
  const p = await j('/api/orders/' + o.j.id, 'PATCH', { pay: 'paid', method: 'UPI' }, c); assert.strictEqual(p.j.pay, 'paid');
  assert.strictEqual((await j('/api/menu', 'POST', { name: 'Samosa', cat: 'Snacks', price: 20, veg: true }, a)).s, 200);
  assert((await j('/api/public')).j.menu.some(m => m.name === 'Samosa'));
  assert.strictEqual((await j('/api/settings', 'PUT', { name: 'Chai Jaai', wa: '7006722939', gst: 5, upi: 'x@y', tables: 12 }, a)).j.tables, 12);
  const list = (await j('/api/orders', 'GET', null, a)).j; assert(!JSON.stringify(list).includes('<b>'), 'html stripped');
  const stf = (await j('/api/staff', 'GET', null, a)).j; assert(!JSON.stringify(stf).includes('hash'));
  console.log('ALL TESTS PASSED'); srv.kill(); process.exit(0);
})().catch(e => { console.error('FAILED:', e.message); srv.kill(); process.exit(1); });
