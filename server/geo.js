'use strict';
// Onde a foto foi tirada: acha a cidade mais próxima do GPS da foto (base offline do GeoNames).
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'geo', 'cidades.json');
const MAX_KM = 40;
let data = null, grid = null;
const countryName = (() => {
  try { const d = new Intl.DisplayNames(['pt-BR'], { type: 'region' }); return cc => { try { return d.of(cc); } catch { return cc; } }; }
  catch { return cc => cc; }
})();

function load() {
  if (data !== null) return data;
  try {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    grid = new Map();
    data.pts.forEach((p, i) => {
      const k = Math.floor(p[0]) + '|' + Math.floor(p[1]);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });
  } catch { data = false; }
  return data;
}
function km(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
/**
 * { key, city, area, state, cc, country, label } ou null
 * Cidade: a mais "provável" por perto, pesando distância e tamanho (bairros de São Paulo ficam em São Paulo,
 * e uma cidade vizinha pequena ainda ganha quando a foto é no centro dela). Bairro: o lugar mais perto, se for outro.
 */
function placeOf(lat, lon) {
  const d = load();
  if (!d || lat == null || lon == null) return null;
  let city = -1, cs = Infinity, near = -1, nd = Infinity;
  const la = Math.floor(lat), lo = Math.floor(lon);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const k of grid.get((la + i) + '|' + (lo + j)) || []) {
      const p = d.pts[k], dist = km(lat, lon, p[0], p[1]);
      if (dist > MAX_KM) continue;
      if (dist < nd) { nd = dist; near = k; }
      if (p[4]) continue; // bairro não vira cidade
      const score = (dist + 0.5) / (1 + Math.log10(Math.max(1000, p[3]) / 1000));
      if (score < cs) { cs = score; city = k; }
    }
  }
  if (city < 0) city = near;
  if (city < 0) return null;
  const p = d.pts[city], n = d.names;
  let name = n[p[2]], state = n[p[5]], cc = n[p[6]];
  let area = near >= 0 && near !== city && nd <= 3 ? n[d.pts[near][2]] : '';
  // o Distrito Federal inteiro é Brasília: Plano Piloto, Taguatinga etc. viram o bairro
  if (cc === 'BR' && state === 'DF' && name !== 'Brasília') { area = name; name = 'Brasília'; }
  const country = countryName(cc);
  const label = cc === 'BR' ? `${name}${state ? ', ' + state : ''}` : `${name}, ${country}`;
  return { key: `${cc}|${state}|${name}`, city: name, area: area !== name ? area : '', state, cc, country, label };
}
function labelOf(key) {
  const [cc, state, city] = String(key).split('|');
  return cc === 'BR' ? `${city}${state ? ', ' + state : ''}` : `${city}, ${countryName(cc)}`;
}
module.exports = { placeOf, labelOf, km, ready: () => !!load() };
