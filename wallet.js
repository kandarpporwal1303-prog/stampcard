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

async function build(cfg, base, shop, card) {
  const png = (svg, w) => sharp(Buffer.from(svg)).resize(w).png().toBuffer();
  const strip = stripSvg(shop, card.stamps), ic = iconSvg(shop), ink = rgb(inkOn(shop.color));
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
        { key: 'rewards', label: 'REWARDS READY', value: card.rewards, textAlignment: 'PKTextAlignmentRight' },
      ],
      backFields: [
        { key: 'how', label: 'How it works', value: `Collect ${shop.goal} stamps to get: ${shop.reward}. Show this card when you pay.` },
        { key: 'web', label: 'Your card online', value: `${base}/c/${card.id}` },
      ],
    },
  };
  const [s1, s2, s3, i1, i2, i3] = await Promise.all([png(strip, 375), png(strip, 750), png(strip, 1125), png(ic, 29), png(ic, 58), png(ic, 87)]);
  return new PKPass({
    'pass.json': Buffer.from(JSON.stringify(json)), 'strip.png': s1, 'strip@2x.png': s2, 'strip@3x.png': s3,
    'icon.png': i1, 'icon@2x.png': i2, 'icon@3x.png': i3, 'logo.png': i2, 'logo@2x.png': i3,
  }, { wwdr: cfg.wwdr, signerCert: cfg.cert, signerKey: cfg.key, signerKeyPassphrase: cfg.pass }).getAsBuffer();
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
module.exports = { load, build, push };
