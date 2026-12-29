const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const QR = require('qrcode');
const V = require('./views'), wallet = require('./wallet'), { ICONS, inkOn } = require('./art');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const env = process.env, BASE = (env.BASE_URL || env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/+$/, '');
if (!env.ADMIN_PASSWORD || (env.SECRET || '').length < 20 || env.ADMIN_PASSWORD.startsWith('change-me') || env.SECRET.startsWith('paste-')) {
  console.error('Set ADMIN_PASSWORD and SECRET (20+ characters) in .env first. See README.md.'); process.exit(1);
}
const apple = wallet.load(env), dir = env.DATA_DIR || './data';
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'stampcard.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, reward TEXT, goal INT, icon TEXT, color TEXT, accent TEXT, pin TEXT, price INT, active INT DEFAULT 1);
CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, shop INT REFERENCES shops, code TEXT, name TEXT, token TEXT, stamps INT DEFAULT 0, rewards INT DEFAULT 0, updated INT, UNIQUE(shop,code));
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, card TEXT REFERENCES cards, kind TEXT, at INT, stamps INT, rewards INT, undoable INT DEFAULT 1);
CREATE INDEX IF NOT EXISTS ev ON events(card,at);
CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, card TEXT REFERENCES cards, shop INT REFERENCES shops, code TEXT, token TEXT, reward TEXT, max REAL, used INT, updated INT, UNIQUE(shop,code));
CREATE INDEX IF NOT EXISTS tk ON tickets(card,used);
CREATE TABLE IF NOT EXISTS regs(device TEXT, serial TEXT, push TEXT, PRIMARY KEY(device,serial));`);
// Upgrades a database made by an earlier version.
const hasCol = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c);
if (!hasCol('shops', 'max')) db.exec('ALTER TABLE shops ADD COLUMN max REAL DEFAULT 4');
if (!hasCol('events', 'ticket')) db.exec('ALTER TABLE events ADD COLUMN ticket TEXT');
if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='devices'").get()) db.exec('INSERT OR IGNORE INTO regs SELECT device,card,push FROM devices; DROP TABLE devices');
const one = (q, ...a) => db.prepare(q).get(...a), all = (q, ...a) => db.prepare(q).all(...a), run = (q, ...a) => db.prepare(q).run(...a);

const mac = s => crypto.createHmac('sha256', env.SECRET).update(s).digest('base64url');
const same = (a, b) => { const h = x => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const rid = n => crypto.randomBytes(n).toString('hex');
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const shortCode = () => Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).map(c => c.split('=')).filter(c => c.length === 2));
const cookie = (k, v, age) => `${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${BASE.startsWith('https') ? '; Secure' : ''}`;
// Logins are tied to the password or PIN, so changing it logs everyone out.
const adminTok = () => mac('admin|' + env.ADMIN_PASSWORD), staffTok = s => mac(`staff|${s.id}|${s.pin}`);
const isAdmin = req => same(cookies(req).admin || '', adminTok()), isStaff = (req, s) => same(cookies(req)['staff' + s.id] || '', staffTok(s));

const hits = new Map();
const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); hits.set(key, a); return a.length >= max; };
const hit = key => hits.set(key, [...(hits.get(key) || []), Date.now()]);

class Oops extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const body = req => new Promise((ok, no) => {
  let b = ''; req.setEncoding('utf8');
  req.on('data', d => { b += d; if (b.length > 20000) { no(new Oops(413, 'Too much data')); req.destroy(); } });
  req.on('error', no);
  req.on('end', () => { try { ok(/json/.test(req.headers['content-type']) ? JSON.parse(b || '{}') : Object.fromEntries(new URLSearchParams(b))); } catch { no(new Oops(400, 'Bad request')); } });
});
const qr = t => QR.toString(t, { type: 'svg', margin: 0 });
const slugify = n => n.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'shop';

function shopInput(b, old) {
  const s = { name: (b.name || '').trim().slice(0, 40), reward: (b.reward || '').trim().slice(0, 60), goal: +b.goal, icon: b.icon, color: b.color, accent: b.accent, price: Math.round(+b.price || 0), max: Math.round(+b.max * 100) / 100 };
  const hex = /^#[0-9a-f]{6}$/i;
  if (!s.name || !s.reward) throw new Oops(400, 'Add a shop name and a reward.');
  if (!Number.isInteger(s.goal) || s.goal < 3 || s.goal > 12) throw new Oops(400, 'Stamps needed must be 3 to 12.');
  if (!(s.max >= 1 && s.max <= 500)) throw new Oops(400, 'The most a reward can be worth must be $1 to $500.');
  if (!Object.hasOwn(ICONS, s.icon) || !hex.test(s.color) || !hex.test(s.accent)) throw new Oops(400, 'Pick a picture and two colors.');
  if (b.pin ? !/^\d{6}$/.test(b.pin) : !old) throw new Oops(400, 'The staff PIN must be 6 digits.');
  s.pin = b.pin ? mac('pin|' + b.pin) : old.pin;
  return s;
}
function touched(serials) {
  if (!apple) return;
  const t = serials.flatMap(id => all('SELECT push FROM regs WHERE serial=?', id).map(d => d.push));
  wallet.push(apple, [...new Set(t)], gone => run('DELETE FROM regs WHERE push=?', gone));
}
const touchAll = shop => { run('UPDATE cards SET updated=? WHERE shop=?', Date.now(), shop.id); run('UPDATE tickets SET updated=? WHERE shop=?', Date.now(), shop.id); touched(all('SELECT id FROM cards WHERE shop=?1 UNION SELECT id FROM tickets WHERE shop=?1', shop.id).map(c => c.id)); };
const unused = cardId => all('SELECT * FROM tickets WHERE card=? AND used IS NULL ORDER BY rowid', cardId);
// Makes one single-use ticket per reward earned. The ticket keeps the reward and limit it was earned under.
function mint(shop, cardId) {
  const want = one('SELECT rewards FROM cards WHERE id=?', cardId).rewards; let last = null;
  for (let n = unused(cardId).length; n < want; n++) {
    let code; do code = shortCode() + LETTERS[crypto.randomInt(LETTERS.length)]; while (one('SELECT 1 FROM tickets WHERE shop=? AND code=?', shop.id, code));
    last = rid(12); run('INSERT INTO tickets(id,card,shop,code,token,reward,max,updated) VALUES(?,?,?,?,?,?,?,?)', last, cardId, shop.id, code, rid(16), shop.reward, shop.max, Date.now());
  }
  return last;
}
for (const c of all('SELECT c.id card, s.* FROM cards c JOIN shops s ON s.id=c.shop WHERE c.rewards>(SELECT count(*) FROM tickets WHERE card=c.id AND used IS NULL)')) mint(c, c.card);
const UNDO_MS = 10 * 60e3;
const lastEvent = id => one("SELECT * FROM events WHERE card=? AND kind IN('stamp','redeem') ORDER BY id DESC LIMIT 1", id);
const staffView = (shop, id, extra = {}) => {
  const c = one('SELECT * FROM cards WHERE id=?', id), e = lastEvent(id);
  return { id: c.id, name: c.name, stamps: c.stamps, rewards: c.rewards, reward: shop.reward, color: shop.color, ink: inkOn(shop.color), html: V.cardInner(shop, c), canUndo: !!e?.undoable && Date.now() - e.at < UNDO_MS, ...extra };
};
function act(shop, c, kind, ticket = null) {
  let { stamps, rewards } = c; const e = lastEvent(c.id), now = Date.now(), serials = [c.id];
  if (kind === 'stamp') {
    if (e?.kind === 'stamp' && now - e.at < 1500) throw new Oops(409, 'That was a double tap. One stamp was added.');
    stamps++; if (stamps >= shop.goal) { stamps -= shop.goal; rewards++; }
  } else if (kind === 'redeem') { rewards--; run('UPDATE tickets SET used=?,updated=? WHERE id=?', now, now, ticket.id); serials.push(ticket.id); }
  else if (kind === 'undo') {
    if (!e?.undoable || now - e.at > UNDO_MS) throw new Oops(409, 'Nothing to undo.');
    ({ stamps, rewards } = e); run('DELETE FROM events WHERE id=?', e.id); // events hold the card as it was before
    if (e.ticket && e.kind === 'redeem') { run('UPDATE tickets SET used=NULL,updated=? WHERE id=?', now, e.ticket); serials.push(e.ticket); }
    if (e.ticket && e.kind === 'stamp') run('DELETE FROM tickets WHERE id=?', e.ticket);
  } else throw new Oops(400, 'Bad request');
  run('UPDATE cards SET stamps=?,rewards=?,updated=? WHERE id=?', stamps, rewards, now, c.id);
  const made = kind === 'stamp' ? mint(shop, c.id) : null;
  if (kind !== 'undo') run('INSERT INTO events(card,kind,at,stamps,rewards,ticket) VALUES(?,?,?,?,?,?)', c.id, kind, now, c.stamps, c.rewards, made || ticket?.id || null);
  touched(serials);
  return made;
}
const RESCAN_MS = 60e3;
// One scan does the job: a card gets a stamp, a ticket gets used up.
function scan(shop, q) {
  const url = q.match(/\/(c|t)\/([0-9a-f]{24})$/), code = q.toUpperCase().trim();
  const t = url ? url[1] === 't' && one('SELECT * FROM tickets WHERE id=? AND shop=?', url[2], shop.id) : one('SELECT * FROM tickets WHERE code=? AND shop=?', code, shop.id);
  if (t) {
    if (t.used) throw new Oops(409, 'This ticket was already used. Do not give another reward.');
    act(shop, one('SELECT * FROM cards WHERE id=?', t.card), 'redeem', t);
    return staffView(shop, t.card, { ticket: { reward: t.reward, max: V.money(t.max) }, note: 'Ticket used' });
  }
  const c = url ? url[1] === 'c' && one('SELECT * FROM cards WHERE id=? AND shop=?', url[2], shop.id) : one('SELECT * FROM cards WHERE code=? AND shop=?', code, shop.id);
  if (!c) throw new Oops(404, `That isn't a ${shop.name} card or ticket.`);
  const e = lastEvent(c.id);
  if (e?.kind === 'stamp' && Date.now() - e.at < RESCAN_MS) return staffView(shop, c.id, { note: 'Already stamped in the last minute. Tap Add another stamp if they bought more.' });
  return staffView(shop, c.id, { note: act(shop, c, 'stamp') ? 'Card full! They got a ticket.' : 'Stamp added' });
}
const STATIC = { '/style.css': ['public/style.css', 'text/css'], '/staff.js': ['public/staff.js', 'text/javascript'], '/jsQR.js': ['node_modules/jsqr/dist/jsQR.js', 'text/javascript'] };

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method, get = m === 'GET', postReq = m === 'POST';
  const send = (s, b, type = 'text/html', h = {}) => { res.writeHead(s, { 'content-type': type + (/text|json/.test(type) ? '; charset=utf-8' : ''), 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'cache-control': 'no-store', ...h }); res.end(b); };
  const json = (o, s = 200) => send(s, JSON.stringify(o), 'application/json');
  const go = (to, h = {}) => { res.writeHead(303, { location: to, ...h }); res.end(); };
  let r;
  if (get && STATIC[p]) return send(200, fs.readFileSync(path.join(__dirname, STATIC[p][0])), STATIC[p][1], { 'cache-control': 'max-age=3600' });
  if (p === '/') return go('/admin');
  if (p === '/health') return send(200, 'ok', 'text/plain');

  // Customers
  if (r = p.match(/^\/s\/([a-z0-9-]+)$/)) {
    const shop = one('SELECT * FROM shops WHERE slug=?', r[1]); if (!shop) throw new Oops(404, 'We can\'t find that shop.');
    if (!shop.active) throw new Oops(403, 'This stamp card is paused right now.');
    if (get) return send(200, V.join(shop));
    if (postReq) {
      const name = ((await body(req)).name || '').trim().slice(0, 30); if (!name) return send(400, V.join(shop, 'Add your first name.'));
      if (limited('join' + shop.id, 40, 60e3)) return send(429, V.join(shop, 'Lots of people are joining. Try again in a minute.')); hit('join' + shop.id);
      let code; do code = shortCode(); while (one('SELECT 1 FROM cards WHERE shop=? AND code=?', shop.id, code));
      const id = rid(12); run('INSERT INTO cards(id,shop,code,name,token,updated) VALUES(?,?,?,?,?,?)', id, shop.id, code, name, rid(16), Date.now());
      return go('/c/' + id);
    }
  }
  if (get && (r = p.match(/^\/c\/([0-9a-f]{24})(\/live|\/pass\.pkpass)?$/))) {
    const card = one('SELECT * FROM cards WHERE id=?', r[1]); if (!card) throw new Oops(404, 'We can\'t find that card.');
    const shop = one('SELECT * FROM shops WHERE id=?', card.shop);
    if (r[2] === '/live') return send(200, V.live(shop, card, unused(card.id)));
    if (r[2]) { if (!apple) throw new Oops(404, 'Apple Wallet is not set up yet.'); return send(200, await wallet.build(apple, BASE, shop, card), 'application/vnd.apple.pkpass'); }
    return send(200, V.customer(shop, card, unused(card.id), await qr(`${BASE}/c/${card.id}`), !!apple));
  }
  if (get && (r = p.match(/^\/t\/([0-9a-f]{24})(\/live|\/pass\.pkpass)?$/))) {
    const t = one('SELECT * FROM tickets WHERE id=?', r[1]); if (!t) throw new Oops(404, 'We can\'t find that ticket.');
    const shop = one('SELECT * FROM shops WHERE id=?', t.shop);
    if (r[2] === '/live') return send(200, t.used ? 'used' : 'ready', 'text/plain');
    if (r[2]) { if (!apple) throw new Oops(404, 'Apple Wallet is not set up yet.'); return send(200, await wallet.buildTicket(apple, BASE, shop, t), 'application/vnd.apple.pkpass'); }
    return send(200, V.ticket(shop, t, await qr(`${BASE}/t/${t.id}`), !!apple));
  }

  // Shop staff
  if (r = p.match(/^\/staff\/([a-z0-9-]+)(\/scan|\/act|\/logout)?$/)) {
    const shop = one('SELECT * FROM shops WHERE slug=?', r[1]); if (!shop) throw new Oops(404, 'We can\'t find that shop.');
    const ck = 'staff' + shop.id, title = `${shop.name} staff`;
    if (r[2] === '/logout' && postReq) return go('/staff/' + shop.slug, { 'set-cookie': cookie(ck, '', 0) });
    if (!isStaff(req, shop)) {
      if (r[2]) return json({ error: 'Log in again' }, 401);
      if (get) return send(200, V.login(title, p, 'pin', 'Staff PIN', '', true));
      if (limited('pin' + shop.id, 10, 15 * 60e3)) return send(429, V.login(title, p, 'pin', 'Staff PIN', 'Too many tries. Wait 15 minutes.', true));
      if (!same(mac('pin|' + ((await body(req)).pin || '')), shop.pin)) { hit('pin' + shop.id); return send(401, V.login(title, p, 'pin', 'Staff PIN', 'Wrong PIN.', true)); }
      return go(p, { 'set-cookie': cookie(ck, staffTok(shop), 90 * 86400) });
    }
    if (!r[2]) return get ? send(200, V.staff(shop)) : go(p);
    if (postReq) try {
      if (!shop.active) throw new Oops(403, 'This stamp card is paused.');
      const b = await body(req);
      if (r[2] === '/scan') return json(scan(shop, String(b.code || '')));
      if (!['stamp', 'undo'].includes(b.kind)) throw new Oops(400, 'Bad request'); // rewards need a ticket scan
      const c = one('SELECT * FROM cards WHERE id=? AND shop=?', String(b.id || ''), shop.id); if (!c) throw new Oops(404, 'We can\'t find that card.');
      const made = act(shop, c, b.kind); return json(staffView(shop, c.id, { note: made ? 'Card full! They got a ticket.' : b.kind === 'undo' ? 'Undone' : 'Stamp added' }));
    } catch (e) { if (e instanceof Oops) return json({ error: e.message }, e.status); throw e; }
  }

  // You
  if (p === '/admin/logout' && postReq) return go('/admin', { 'set-cookie': cookie('admin', '', 0) });
  if (p === '/admin' || p.startsWith('/admin/')) {
    if (!isAdmin(req)) {
      if (p !== '/admin') return go('/admin');
      if (get) return send(200, V.login('Stamp card admin', '/admin', 'password', 'Password'));
      if (limited('admin', 10, 15 * 60e3)) return send(429, V.login('Stamp card admin', '/admin', 'password', 'Password', 'Too many tries. Wait 15 minutes.'));
      if (!same((await body(req)).password || '', env.ADMIN_PASSWORD)) { hit('admin'); return send(401, V.login('Stamp card admin', '/admin', 'password', 'Password', 'Wrong password.')); }
      return go('/admin', { 'set-cookie': cookie('admin', adminTok(), 30 * 86400) });
    }
    if (p === '/admin') return get ? send(200, V.admin(all('SELECT s.*,(SELECT count(*) FROM cards WHERE shop=s.id) members FROM shops s ORDER BY id'), !!apple)) : go('/admin');
    if (p === '/admin/new' && postReq) {
      const s = shopInput(await body(req)); let slug = slugify(s.name), n = 1; while (one('SELECT 1 FROM shops WHERE slug=?', slug)) slug = `${slugify(s.name)}-${++n}`;
      const { lastInsertRowid: id } = run('INSERT INTO shops(slug,name,reward,goal,icon,color,accent,pin,price,max) VALUES(?,?,?,?,?,?,?,?,?,?)', slug, s.name, s.reward, s.goal, s.icon, s.color, s.accent, s.pin, s.price, s.max);
      return go('/admin/' + id);
    }
    if (r = p.match(/^\/admin\/(\d+)(\/poster|\/active)?$/)) {
      const shop = one('SELECT * FROM shops WHERE id=?', +r[1]); if (!shop) throw new Oops(404, 'We can\'t find that shop.');
      if (r[2] === '/poster' && get) return send(200, V.poster(shop, await qr(`${BASE}/s/${shop.slug}`)));
      if (r[2] === '/active' && postReq) { run('UPDATE shops SET active=1-active WHERE id=?', shop.id); touchAll(shop); return go('/admin/' + shop.id); }
      const show = (code, msg) => {
        const since = Date.now() - 30 * 86400e3, q = "FROM events e JOIN cards c ON c.id=e.card WHERE c.shop=? AND e.at>? AND e.kind=";
        send(code, V.adminShop(shop, {
          members: one('SELECT count(*) n FROM cards WHERE shop=?', shop.id).n, stamps: one(`SELECT count(*) n ${q}'stamp'`, shop.id, since).n, redeemed: one(`SELECT count(*) n ${q}'redeem'`, shop.id, since).n,
          back: one(`SELECT count(*) n FROM (SELECT e.card ${q}'stamp' GROUP BY e.card HAVING count(DISTINCT date(e.at/1000,'unixepoch'))>1)`, shop.id, since).n,
        }, BASE, msg));
      };
      if (!r[2] && get) return show(200);
      if (!r[2] && postReq) {
        let s; try { s = shopInput(await body(req), shop); } catch (e) { return show(400, e.message); }
        // Lowering the goal could leave a card over the line, so turn those stamps into rewards.
        run('UPDATE shops SET name=?,reward=?,goal=?,icon=?,color=?,accent=?,pin=?,price=?,max=? WHERE id=?', s.name, s.reward, s.goal, s.icon, s.color, s.accent, s.pin, s.price, s.max, shop.id);
        run('UPDATE cards SET rewards=rewards+stamps/?, stamps=stamps%? WHERE shop=? AND stamps>=?', s.goal, s.goal, shop.id, s.goal);
        // Undo restores an old count, which could be wrong under a new goal.
        if (s.goal !== shop.goal) run('UPDATE events SET undoable=0 WHERE card IN (SELECT id FROM cards WHERE shop=?)', shop.id);
        for (const c of all('SELECT id FROM cards WHERE shop=?', shop.id)) mint({ ...s, id: shop.id }, c.id);
        touchAll(shop); return go('/admin/' + shop.id);
      }
    }
  }

  // Apple Wallet calls these itself
  if (apple && p.startsWith('/v1/')) {
    if (p === '/v1/log' && postReq) { console.error('Wallet log:', JSON.stringify(await body(req)).slice(0, 1000)); return send(200, ''); }
    const find = id => one('SELECT * FROM cards WHERE id=?', id) || one('SELECT * FROM tickets WHERE id=?', id);
    const authed = id => { const c = find(id); if (!c || !same(req.headers.authorization || '', 'ApplePass ' + c.token)) throw new Oops(401, 'Unauthorized'); return c; };
    if (r = p.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)(?:\/([^/]+))?$/)) {
      if (r[2] !== apple.passType) throw new Oops(404, 'Not found');
      if (r[3]) {
        const c = authed(r[3]);
        if (m === 'DELETE') { run('DELETE FROM regs WHERE device=? AND serial=?', r[1], c.id); return send(200, ''); }
        if (postReq) {
          const t = String((await body(req)).pushToken || ''); if (!/^[0-9a-f]{32,200}$/i.test(t)) throw new Oops(400, 'Bad request');
          const had = one('SELECT 1 FROM regs WHERE device=? AND serial=?', r[1], c.id);
          run('INSERT INTO regs VALUES(?,?,?) ON CONFLICT DO UPDATE SET push=excluded.push', r[1], c.id, t); return send(had ? 200 : 201, '');
        }
      } else if (get) {
        const a = all('SELECT serial FROM regs WHERE device=?', r[1]).map(d => find(d.serial)).filter(c => c && c.updated > (+url.searchParams.get('passesUpdatedSince') || 0));
        return a.length ? json({ serialNumbers: a.map(c => c.id), lastUpdated: String(Math.max(...a.map(c => c.updated))) }) : send(204);
      }
    }
    if (get && (r = p.match(/^\/v1\/passes\/([^/]+)\/([^/]+)$/)) && r[1] === apple.passType) {
      const c = authed(r[2]), make = c.card ? wallet.buildTicket : wallet.build; return send(200, await make(apple, BASE, one('SELECT * FROM shops WHERE id=?', c.shop), c), 'application/vnd.apple.pkpass', { 'last-modified': new Date(c.updated).toUTCString() });
    }
  }
  throw new Oops(404, 'That page doesn\'t exist.');
}
const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Oops)) console.error(e);
  if (res.headersSent) return res.end();
  res.writeHead(e.status || 500, { 'content-type': 'text/html; charset=utf-8' });
  res.end(V.message('Something\'s not right', e instanceof Oops ? e.message : 'Please try again.'));
}));
server.listen(+env.PORT || 3000, () => console.log(`Running at ${BASE}`));
