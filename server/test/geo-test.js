// Confere a base de cidades: monta com o GeoNames e testa alguns pontos conhecidos.
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');
execFileSync('node', [path.join(__dirname, '..', 'tools', 'geo-build.js')], { stdio: 'inherit' });
const geo = require('../geo');
const casos = [
  [-23.5505, -46.6333, 'São Paulo, SP'], [-23.6011, -46.6639, 'São Paulo, SP'], [-22.9056, -47.0608, 'Campinas, SP'],
  [-22.9068, -43.1729, 'Rio de Janeiro, RJ'], [-27.5954, -48.548, 'Florianópolis, SC'], [-15.7939, -47.8828, 'Brasília, DF'],
  [-30.0346, -51.2177, 'Porto Alegre, RS'], [48.8566, 2.3522, 'Paris, França'], [40.7128, -74.006, 'New York'], [0, -30, null],
];
let ok = 0;
for (const [la, lo, want] of casos) {
  const p = geo.placeOf(la, lo);
  const got = p ? p.label : null;
  const hit = want === null ? got === null : !!got && got.startsWith(want);
  ok += hit;
  console.log(`${hit ? 'ok ' : 'ERRO'} ${la},${lo} -> ${got}${p && p.area ? ' (' + p.area + ')' : ''}  [esperado ${want}]`);
}
console.log(`GEO: ${ok}/${casos.length}`);
if (ok < casos.length - 1) process.exit(1);
