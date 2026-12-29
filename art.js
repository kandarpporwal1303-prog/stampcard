// Stamp icons and the stamp grid, shared by the web card and the Apple Wallet pass.
const ICONS = {
  cup: '<path d="M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 9h1.5a3 3 0 0 1 0 6H17v-2h1.3a1 1 0 0 0 0-2H17z"/><path d="M7 2.5c1.6 1.3-.6 2.2.8 3.8M11.5 2.5c1.6 1.3-.6 2.2.8 3.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  scissors: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M8 8l12 10M8 16L20 6"/><circle cx="6" cy="6.5" r="2.7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6" cy="17.5" r="2.7" fill="none" stroke="currentColor" stroke-width="2"/>',
  pizza: '<path fill-rule="evenodd" d="M2.5 6.5C8 2.500 16 2.500 21.500 6.500L20.300 8.600C15 5.200 9 5.200 3.700 8.600zM4.800 10C9.500 7.200 14.500 7.200 19.200 10L12 22zM10 11a1.500 1.500 0 1 0 .01 0zM14 13.500a1.300 1.300 0 1 0 .01 0z"/>',
  star: '<path d="M12 2.500l2.900 6.200 6.700.8-5 4.600 1.300 6.700L12 17.500l-5.900 3.300 1.300-6.700-5-4.600 6.700-.8z"/>',
  heart: '<path d="M12 20.500C5 15.500 2.500 12 2.500 8.500a4.800 4.800 0 0 1 9.500-1.200 4.800 4.800 0 0 1 9.500 1.200c0 3.500-2.500 7-9.500 12z"/>',
  donut: '<path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 0 .01 0zM12 8.700a3.300 3.300 0 1 1-.01 0z"/>',
};
const icon = (name, color, size = 24) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="color:${color}" fill="${color}" aria-hidden="true">${(ICONS[name] || ICONS.star).replaceAll('currentColor', color)}</svg>`;

// Black or white, whichever reads better on the given colour.
function lum(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
}
const inkOn = hex => lum(hex) > .3 ? '#17120e' : '#ffffff';

function layout(goal) { const cols = goal <= 5 ? goal : Math.ceil(goal / 2); return { cols, rows: Math.ceil(goal / cols) }; }

function stampsInner(shop, stamps, cell) {
  const { cols } = layout(shop.goal), ink = inkOn(shop.color), r = cell * .42;
  return Array.from({ length: shop.goal }, (_, i) => {
    const x = (i % cols + .5) * cell, y = (Math.floor(i / cols) + .5) * cell, on = i < stamps, s = r * 1.25 / 24;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${on ? shop.accent : ink}" fill-opacity="${on ? 1 : .12}"/>` + (on
      ? `<g transform="translate(${x - 12 * s} ${y - 12 * s}) scale(${s})" fill="${inkOn(shop.accent)}">${(ICONS[shop.icon] || ICONS.star).replaceAll('currentColor', inkOn(shop.accent))}</g>` : '');
  }).join('');
}
function stampGrid(shop, stamps) {
  const { cols, rows } = layout(shop.goal);
  return `<svg class="grid" viewBox="0 0 ${cols * 60} ${rows * 60}" role="img" aria-label="${stamps} of ${shop.goal} stamps">${stampsInner(shop, stamps, 60)}</svg>`;
}
// 1125x432 is the Wallet store card strip at 3x.
function stripSvg(shop, stamps) {
  const { cols, rows } = layout(shop.goal), W = 1125, H = 432, cell = Math.min((W - 60) / cols, (H - 30) / rows);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${shop.color}"/><g transform="translate(${(W - cols * cell) / 2} ${(H - rows * cell) / 2})">${stampsInner(shop, stamps, cell)}</g></svg>`;
}
function iconSvg(shop) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="174" height="174"><rect width="174" height="174" fill="${shop.accent}"/><g transform="translate(33 33) scale(4.5)" fill="${inkOn(shop.accent)}">${(ICONS[shop.icon] || ICONS.star).replaceAll('currentColor', inkOn(shop.accent))}</g></svg>`;
}
module.exports = { ICONS, icon, inkOn, stampGrid, stripSvg, iconSvg };
