// Runs the real server with throwaway certificates (Apple won't accept these, but the pass structure and signing are exercised).
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stampcard-')), B = 'http://localhost:3999';
let proc;
const form = (u, o, cookie = '') => fetch(B + u, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams(o) });
const api = (u, o, cookie) => fetch(B + u, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(o) });
const ck = r => r.headers.get('set-cookie').split(';')[0];
const wait = ms => new Promise(r => setTimeout(r, ms));
test.before(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
  proc = spawn('node', ['server.js'], { cwd: __dirname, stdio: 'inherit', env: { ...process.env, PORT: 3999, BASE_URL: B, DATA_DIR: dir, ADMIN_PASSWORD: 'pw-for-test', SECRET: 'x'.repeat(40), APPLE_PASS_TYPE_ID: 'pass.test', APPLE_TEAM_ID: 'TEAM', APPLE_CERT: `${dir}/c.pem`, APPLE_KEY: `${dir}/k.pem`, APPLE_WWDR: `${dir}/c.pem` } });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/health'); return; } catch { await wait(100); } }
});
test.after(() => { proc.kill(); fs.rmSync(dir, { recursive: true }); });
const shop = { name: 'Bean <b>Bar', reward: 'a free latte', goal: 3, icon: 'cup', color: '#fff1d6', accent: '#d9381e', pin: '123456', price: 29, max: 4 };

test('whole flow', async () => {
  assert.equal((await form('/admin', { password: 'nope' })).status, 401);
  assert.equal((await form('/admin/new', shop)).headers.get('location'), '/admin');
  const admin = ck(await form('/admin', { password: 'pw-for-test' }));
  assert.equal((await form('/admin/new', { ...shop, color: 'red;}' }, admin)).status, 400);
  assert.equal((await form('/admin/new', shop, admin)).headers.get('location'), '/admin/1');
  await form('/admin/new', { ...shop, name: 'Other', pin: '999999' }, admin);
  assert.ok(!(await (await fetch(B + '/s/bean-b-bar')).text()).includes('<b>Bar'));
  const url = (await form('/s/bean-b-bar', { name: '<script>x' })).headers.get('location'), id = url.slice(3);
  assert.ok(!(await (await fetch(B + url)).text()).includes('<script>x'));
  const S = '/staff/bean-b-bar';
  assert.equal((await api(S + '/act', { id, kind: 'stamp' }, '')).status, 401);
  assert.equal((await form(S, { pin: '000000' })).status, 401);
  const staff = ck(await form(S, { pin: '123456' })), other = ck(await form('/staff/other', { pin: '999999' }));
  assert.equal((await api(S + '/act', { id, kind: 'stamp' }, other)).status, 401);
  const scan = async (code, S2 = S, k = staff) => { const r = await api(S2 + '/scan', { code }, k); return [r.status, await r.json()]; };
  assert.equal((await scan(B + url, '/staff/other', other))[0], 404);
  const act = async kind => { const r = await api(S + '/act', { id, kind }, staff); return [r.status, await r.json()]; };
  assert.equal((await act('redeem'))[0], 400, 'a reward needs its ticket');
  assert.equal((await scan(B + url))[1].stamps, 1, 'one scan adds the stamp');
  assert.equal((await scan(B + url))[1].stamps, 1, 'scanning again right away does not');
  assert.equal((await act('stamp'))[0], 409, 'double tap');
  await wait(1600); await act('stamp'); await wait(1600);
  const tickets = async () => [...(await (await fetch(B + url + '/live')).text()).matchAll(/\/t\/[0-9a-f]{24}/g)].map(x => x[0]);
  let c = (await act('stamp'))[1]; assert.deepEqual([c.stamps, c.rewards], [0, 1]); assert.equal((await tickets()).length, 1);
  c = (await act('undo'))[1]; assert.deepEqual([c.stamps, c.rewards], [2, 0]); assert.equal((await tickets()).length, 0);
  await wait(1600); await act('stamp');
  const [tk] = await tickets(); assert.match(await (await fetch(B + tk)).text(), /Worth up to \$4/);
  assert.equal((await scan(B + tk, '/staff/other', other))[0], 404);
  // The ticket keeps its $4 limit even if the shop changes it later
  await form('/admin/1', { ...shop, max: 9, pin: '' }, admin);
  let u = await scan(B + tk); assert.equal(u[1].ticket.max, '$4'); assert.equal(u[1].rewards, 0);
  assert.equal((await scan(B + tk))[0], 409, 'one use only'); assert.equal(await (await fetch(B + tk + '/live')).text(), 'used');
  await act('undo'); assert.equal(await (await fetch(B + tk + '/live')).text(), 'ready');
  const both = await Promise.all([scan(B + tk), scan(B + tk)]); assert.deepEqual(both.map(x => x[0]).sort(), [200, 409], 'two scans at once');
  const tp = await fetch(B + tk + '/pass.pkpass'); assert.equal(tp.status, 200); fs.writeFileSync(`${dir}/t.pkpass`, Buffer.from(await tp.arrayBuffer()));
  const tj = JSON.parse(execFileSync('unzip', ['-p', `${dir}/t.pkpass`, 'pass.json'])); assert.equal(tj.voided, true); assert.equal(tj.barcodes[0].message, B + tk);

  // Apple Wallet pass and update service
  const pk = await fetch(`${B}${url}/pass.pkpass`); assert.equal(pk.headers.get('content-type'), 'application/vnd.apple.pkpass');
  fs.writeFileSync(`${dir}/a.pkpass`, Buffer.from(await pk.arrayBuffer()));
  const list = execFileSync('unzip', ['-Z1', `${dir}/a.pkpass`]).toString();
  for (const f of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'strip@3x.png']) assert.ok(list.includes(f), f);
  const pass = JSON.parse(execFileSync('unzip', ['-p', `${dir}/a.pkpass`, 'pass.json']));
  assert.equal(pass.serialNumber, id); assert.equal(pass.barcodes[0].message, B + url); assert.equal(pass.storeCard.headerFields[0].value, '0/3');
  const reg = `${B}/v1/devices/dev1/registrations/pass.test`, authorization = 'ApplePass ' + pass.authenticationToken;
  const put = a => fetch(`${reg}/${id}`, { method: 'POST', headers: { authorization: a, 'content-type': 'application/json' }, body: JSON.stringify({ pushToken: 'a'.repeat(64) }) });
  assert.equal((await put('ApplePass no')).status, 401); assert.equal((await put(authorization)).status, 201); assert.equal((await put(authorization)).status, 200);
  const l = await (await fetch(reg)).json(); assert.deepEqual(l.serialNumbers, [id]);
  assert.equal((await fetch(`${reg}?passesUpdatedSince=${l.lastUpdated}`)).status, 204);
  assert.equal((await fetch(`${B}/v1/passes/pass.test/${id}`, { headers: { authorization } })).status, 200);
  assert.equal((await fetch(`${reg}/${id}`, { method: 'DELETE', headers: { authorization } })).status, 200);

  // Changing the PIN logs staff out; pausing stops new cards
  await form('/admin/1', { ...shop, pin: '654321' }, admin);
  assert.equal((await api(S + '/scan', { code: B + url }, staff)).status, 401);
  await form('/admin/1/active', {}, admin); assert.equal((await fetch(B + '/s/bean-b-bar')).status, 403);
});
