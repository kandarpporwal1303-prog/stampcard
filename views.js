const { ICONS, icon, inkOn, stampGrid } = require('./art');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const page = (title, body, { cls = '', head = '' } = {}) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/style.css">${head}</head><body class="${cls}">${body}</body></html>`;
const money = n => '$' + (Number.isInteger(n) ? n : n.toFixed(2));
const err = m => m ? `<p class="err" role="alert">${esc(m)}</p>` : '';
const themed = shop => `<style>body{background:${shop.accent};color:${inkOn(shop.accent)}}</style>`;

const login = (title, action, field, label, msg, numeric) => page(title, `<main class="narrow"><h1>${esc(title)}</h1>${err(msg)}<form method="post" action="${action}"><label>${label}<input name="${field}" type="password" ${numeric ? 'inputmode="numeric" autocomplete="off"' : 'autocomplete="current-password"'} required autofocus></label><button>Log in</button></form></main>`);

const cardInner = (shop, card) => `<header><span>${icon(shop.icon, shop.accent, 30)}<b>${esc(shop.name)}</b></span><span class="n">${card.stamps}/${shop.goal}</span></header>
${stampGrid(shop, card.stamps)}<p class="rw">${card.rewards ? `<strong>${card.rewards} ticket${card.rewards > 1 ? 's' : ''} ready.</strong> ${shop.goal - card.stamps} more for the next one` : `${shop.goal - card.stamps} more for: ${esc(shop.reward)}`}</p>`;
// What the customer sees: the card, plus a link to each ticket they have earned.
const live = (shop, card, tickets) => cardInner(shop, card) + tickets.map(t => `<a class="tk" style="background:${shop.accent};color:${inkOn(shop.accent)}" href="/t/${t.id}"><b>${esc(t.reward)}</b><span>Tap to open your ticket</span></a>`).join('');
const ticket = (shop, t, qr, apple) => page(`${shop.name} ticket`, `<main class="narrow"><section class="ticket ${t.used ? 'used' : ''}">${icon(shop.icon, shop.accent, 56)}
<h1>${esc(t.reward[0].toUpperCase() + t.reward.slice(1))}</h1><p>${esc(shop.name)}. Worth up to ${money(t.max)}. One use only.</p>
${t.used ? '<p class="stampd">Used</p>' : `<div class="qr">${qr}</div><p class="code">${t.code}</p>`}</section>
${t.used ? '' : `${apple ? `<a class="btn" href="/t/${t.id}/pass.pkpass">Add ticket to Apple Wallet</a>` : ''}<p>Let staff scan this at the counter. Don't share it: the first person to use it gets the reward.</p>`}
<p><a href="/c/${t.card}">Back to my card</a></p></main>
${t.used ? '' : `<script>setInterval(async()=>{if(document.hidden)return;try{const r=await fetch(location.pathname+'/live');if(r.ok&&await r.text()==='used')location.reload()}catch{}},3000)</script>`}`, { head: themed(shop), cls: 'shop' });
const cardBox = (shop, card, qr = '', tickets = []) => `<section class="card" style="background:${shop.color};color:${inkOn(shop.color)}"><div id="live">${live(shop, card, tickets)}</div>${qr ? `<div class="qr">${qr}</div><p class="code">${esc(card.name)} · ${card.code}</p>` : ''}</section>`;

const join = (shop, msg) => page(`${shop.name} stamp card`, `<main class="narrow">${cardBox(shop, { stamps: Math.min(3, shop.goal - 1), rewards: 0 })}
<h1>Get your ${esc(shop.name)} stamp card</h1><p>Collect ${shop.goal} stamps and get ${esc(shop.reward)}, worth up to ${money(shop.max)}. No app to download.</p>${err(msg)}
<form method="post"><label>First name<input name="name" maxlength="30" autocomplete="given-name" required></label><button>Get my card</button></form><p class="small">We keep your first name, your stamps and when you got them.</p></main>`, { head: themed(shop), cls: 'shop' });

const customer = (shop, card, tickets, qr, apple) => page(`${shop.name} card`, `<main class="narrow">${cardBox(shop, card, qr, tickets)}
${shop.active ? '' : '<p class="err">This card is paused. Ask the shop for details.</p>'}
${apple ? `<a class="btn" href="/c/${card.id}/pass.pkpass">Add to Apple Wallet</a>` : ''}
<p>Show this code when you pay. Save this page so you can find it again: tap Share, then Add to Home Screen.</p></main>
<script>let last='';setInterval(async()=>{if(document.hidden)return;try{const r=await fetch(location.pathname+'/live');if(!r.ok)return;const t=await r.text();if(last&&t!==last)document.getElementById('live').innerHTML=t;last=t}catch{}},3000)</script>`, { head: themed(shop), cls: 'shop' });

const staff = shop => page(`${shop.name} scanner`, `<main class="narrow"><header class="bar"><h1>${esc(shop.name)}</h1><form method="post" action="/staff/${shop.slug}/logout"><button class="quiet">Log out</button></form></header>
<div id="scan"><div class="cam"><video id="v" playsinline muted></video><button id="start">Start camera</button></div>
<form id="manual"><label>Or type the code under the QR<input id="code" autocapitalize="characters" autocomplete="off" maxlength="8"></label><button class="quiet">Use code</button></form></div>
<p id="msg" role="status"></p><div id="found" hidden></div></main><script src="/jsQR.js"></script><script src="/staff.js"></script>`);

const shopForm = (s, action, label) => `<form method="post" action="${action}" class="two">
<label>Shop name<input name="name" maxlength="40" required value="${esc(s.name)}"></label>
<label>Reward<input name="reward" maxlength="60" required value="${esc(s.reward)}"></label>
<label>Most a reward can be worth ($)<input name="max" type="number" min="1" max="500" step="0.01" required value="${s.max}"></label>
<label>Stamps needed<input name="goal" type="number" min="3" max="12" required value="${s.goal}"></label>
<label>Stamp picture<select name="icon">${Object.keys(ICONS).map(k => `<option ${k === s.icon ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
<label>Card color<input name="color" type="color" value="${s.color}"></label>
<label>Stamp color<input name="accent" type="color" value="${s.accent}"></label>
<label>Staff PIN (6 digits)<input name="pin" inputmode="numeric" pattern="[0-9]{6}" ${s.id ? 'placeholder="Leave blank to keep"' : 'required'} autocomplete="off"></label>
<label>Monthly price ($)<input name="price" type="number" min="0" max="9999" value="${s.price}"></label>
<button>${label}</button></form>`;
const blank = { name: '', reward: 'a free coffee', goal: 10, icon: 'cup', color: '#fff1d6', accent: '#d9381e', price: 29, max: 4 };

const admin = (shops, wallet) => page('My shops', `<main><header class="bar"><h1>My shops</h1><form method="post" action="/admin/logout"><button class="quiet">Log out</button></form></header>
<p>${shops.filter(s => s.active).length} active, $${shops.filter(s => s.active).reduce((a, s) => a + s.price, 0)} a month. Apple Wallet is ${wallet ? 'on' : 'off (see README)'}.</p>
<ul class="shops">${shops.map(s => `<li><a href="/admin/${s.id}" style="background:${s.color};color:${inkOn(s.color)}">${icon(s.icon, s.accent, 34)}<b>${esc(s.name)}</b><span>${s.members} customers${s.active ? '' : ', paused'}</span></a></li>`).join('') || '<li>No shops yet. Add your first one below.</li>'}</ul>
<h2>Add a shop</h2>${shopForm(blank, '/admin/new', 'Create shop')}</main>`);

const adminShop = (s, st, base, msg) => page(s.name, `<main><p><a href="/admin">All shops</a></p><h1>${esc(s.name)}${s.active ? '' : ' (paused)'}</h1>${err(msg)}
<dl class="stats"><div><dt>Customers</dt><dd>${st.members}</dd></div><div><dt>Stamps, last 30 days</dt><dd>${st.stamps}</dd></div><div><dt>Came back, last 30 days</dt><dd>${st.back}</dd></div><div><dt>Rewards used, last 30 days</dt><dd>${st.redeemed}</dd></div></dl>
<h2>Links</h2><p>Customers join: <a href="/s/${s.slug}">${base}/s/${s.slug}</a><br>Staff scanner: <a href="/staff/${s.slug}">${base}/staff/${s.slug}</a></p><p><a class="btn" href="/admin/${s.id}/poster">Counter sign to print</a></p>
<h2>Edit</h2>${shopForm(s, `/admin/${s.id}`, 'Save changes')}
<h2>${s.active ? 'Pause' : 'Turn back on'}</h2><p>${s.active ? 'Stops new customers and new stamps. Nothing is deleted.' : 'Everyone keeps the stamps they had.'}</p><form method="post" action="/admin/${s.id}/active"><button class="quiet">${s.active ? 'Pause this shop' : 'Turn on'}</button></form></main>`);

const poster = (s, qr) => page(`${s.name} counter sign`, `<main class="poster">${icon(s.icon, inkOn(s.accent), 90)}<h1>${esc(s.reward[0].toUpperCase() + s.reward.slice(1))} after ${s.goal} stamps</h1><div class="qr">${qr}</div><p>Scan with your phone camera to get your ${esc(s.name)} card. No app needed. Reward worth up to ${money(s.max)}.</p><button onclick="print()">Print</button></main>`, { head: themed(s), cls: 'print' });

const message = (t, p) => page(t, `<main class="narrow"><h1>${esc(t)}</h1><p>${esc(p)}</p></main>`);
module.exports = { money, live, ticket, login, join, customer, cardInner, staff, admin, adminShop, poster, message };
