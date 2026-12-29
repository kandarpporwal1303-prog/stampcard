// Apple Wallet: builds signed passes and tells phones when a card changed.
const fs = require('node:fs');
const http2 = require('node:http2');
const sharp = require('sharp');
const { PKPass } = require('passkit-generator');
const { stripSvg, iconSvg, inkOn } = require('./art');

function load(env) {
  if (!env.APPLE_PASS_TYPE_ID || !env.APPLE_TEAM_ID) return null;
  const read = (k, d) => fs.readFileSync(env[k] || d);
  return {
    passType: env.APPLE_PASS_TYPE_ID, team: env.APPLE_TEAM_ID,
    cert: read('APPLE_CERT', './certs/pass.pem'), key: read('APPLE_KEY', './certs/pass.key'),
    wwdr: read('APPLE_WWDR', './certs/wwdr.pem'), pass: env.APPLE_KEY_PASSWORD || undefined,
  };
}
const rgb = h => `rgb(${[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',')})`;

const png = (svg, w) => sharp(Buffer.from(svg)).resize(w).png().toBuffer();
const sign = (cfg, json, files) => new PKPass({ 'pass.json': Buffer.from(JSON.stringify(json)), ...files },
  { wwdr: cfg.wwdr, signerCert: cfg.cert, signerKey: cfg.key, signerKeyPassphrase: cfg.pass }).getAsBuffer();
async function icons(shop) {
  const s = iconSvg(shop), [a, b, c] = await Promise.all([29, 58, 87].map(w => png(s, w)));
  return { 'icon.png': a, 'icon@2x.png': b, 'icon@3x.png': c, 'logo.png': b, 'logo@2x.png': c };
}

// The free-reward ticket: its own pass with its own single-use code. Wallet greys it out once used.
async function buildTicket(cfg, base, shop, t) {
  const ink = rgb(inkOn(shop.accent));
  return sign(cfg, {
    formatVersion: 1, passTypeIdentifier: cfg.passType, teamIdentifier: cfg.team, serialNumber: t.id,
    organizationName: shop.name, description: `${shop.name} reward ticket`, logoText: shop.name,
    backgroundColor: rgb(shop.accent), foregroundColor: ink, labelColor: ink,
    webServiceURL: base, authenticationToken: t.token, voided: !!t.used || !shop.active,
    barcodes: [{ format: 'PKBarcodeFormatQR', message: `${base}/t/${t.id}`, messageEncoding: 'iso-8859-1', altText: t.code }],
    coupon: {
      primaryFields: [{ key: 'reward', label: t.used ? 'USED' : 'YOUR TICKET', value: t.reward }],
      secondaryFields: [{ key: 'max', label: 'WORTH UP TO', value: `$${t.max.toFixed(2)}` }, { key: 'uses', label: 'GOOD FOR', value: 'One use' }],
    },
  }, await icons(shop));
}

async function build(cfg, base, shop, card) {
  const strip = stripSvg(shop, card.stamps), ink = rgb(inkOn(shop.color));
  const json = {
    formatVersion: 1, passTypeIdentifier: cfg.passType, teamIdentifier: cfg.team,
    serialNumber: card.id, organizationName: shop.name, description: `${shop.name} stamp card`, logoText: shop.name,
    backgroundColor: rgb(shop.color), foregroundColor: ink, labelColor: ink,
    webServiceURL: base, authenticationToken: card.token, voided: !shop.active,
    barcodes: [{ format: 'PKBarcodeFormatQR', message: `${base}/c/${card.id}`, messageEncoding: 'iso-8859-1', altText: card.code }],
    storeCard: {
      headerFields: [{ key: 'stamps', label: 'STAMPS', value: `${card.stamps}/${shop.goal}`, changeMessage: 'You now have %@ stamps' }],
      secondaryFields: [
        { key: 'name', label: 'NAME', value: card.name },
        { key: 'rewards', label: 'TICKETS READY', value: card.rewards, changeMessage: 'Reward tickets ready: %@. Open your card to use one.', textAlignment: 'PKTextAlignmentRight' },
      ],
      backFields: [
        { key: 'how', label: 'How it works', value: `Collect ${shop.goal} stamps to get: ${shop.reward}. Each reward is worth up to $${shop.max.toFixed(2)}. Show this card when you pay.` },
        { key: 'web', label: 'Your card and tickets online', value: `${base}/c/${card.id}` },
      ],
    },
  };
  const [s1, s2, s3] = await Promise.all([375, 750, 1125].map(w => png(strip, w)));
  return sign(cfg, json, { ...await icons(shop), 'strip.png': s1, 'strip@2x.png': s2, 'strip@3x.png': s3 });
}

// An empty push makes the phone ask us for the new pass. onGone(token) is called for phones that removed it.
function push(cfg, tokens, onGone, host = 'https://api.push.apple.com') {
  if (!tokens.length) return;
  const c = http2.connect(host, { cert: cfg.cert, key: cfg.key, passphrase: cfg.pass });
  c.on('error', e => console.error('Apple push failed:', e.message));
  c.setTimeout(15000, () => c.destroy());
  let left = tokens.length;
  for (const t of tokens) {
    const r = c.request({ ':method': 'POST', ':path': `/3/device/${t}`, 'apns-topic': cfg.passType });
    r.on('response', h => { if (h[':status'] === 410) onGone(t); else if (h[':status'] !== 200) console.error('Apple push status', h[':status']); });
    r.on('error', () => {}); r.on('close', () => { if (!--left) c.close(); });
    r.resume(); r.end('{}');
  }
}
module.exports = { load, build, buildTicket, push };
