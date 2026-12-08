// Monta a base de cidades (GeoNames, cidades com 1000+ habitantes) usada para dizer onde a foto foi tirada.
// Roda na montagem da imagem Docker. Saída: geo/cidades.json
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'geo');
const TMP = process.env.GEO_TMP || '/tmp/geo';
const BASE = 'https://download.geonames.org/export/dump/';

const UF = { acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'federal district': 'DF',
  'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB',
  parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO',
  roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO' };
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

async function get(name) {
  const f = path.join(TMP, name);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(TMP, { recursive: true });
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`download ${name}: ${r.status}`);
  fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  return f;
}

(async () => {
  const zip = await get('cities1000.zip');
  execFileSync('unzip', ['-o', '-q', zip, '-d', TMP]);
  const admin1 = {};
  for (const line of fs.readFileSync(await get('admin1CodesASCII.txt'), 'utf8').split('\n')) {
    const c = line.split('\t');
    if (c.length < 2) continue;
    const [cc] = c[0].split('.');
    admin1[c[0]] = cc === 'BR' ? (UF[norm(c[2] || c[1])] || c[1]) : c[1];
  }
  const rows = [];
  for (const line of fs.readFileSync(path.join(TMP, 'cities1000.txt'), 'utf8').split('\n')) {
    const c = line.split('\t');
    if (c.length < 15) continue;
    rows.push({ name: c[1], lat: +c[4], lon: +c[5], code: c[7], cc: c[8], a1: c[10], a2: c[11], pop: +c[14] || 0 });
  }
  // bairro/distrito (PPLX) é mostrado com a cidade dele: a maior do mesmo município (admin2)
  const city = new Map();
  for (const r of rows) {
    if (!r.a2 || r.code === 'PPLX') continue;
    const k = `${r.cc}|${r.a1}|${r.a2}`;
    const cur = city.get(k);
    if (!cur || r.pop > cur.pop) city.set(k, r);
  }
  const names = [], idx = new Map();
  const id = s => { if (!idx.has(s)) { idx.set(s, names.length); names.push(s); } return idx.get(s); };
  const pts = rows.map(r => {
    const c = (r.a2 && city.get(`${r.cc}|${r.a1}|${r.a2}`)) || r;
    const st = admin1[`${r.cc}.${r.a1}`] || '';
    // [lat, lon, nome, cidade, estado, país]
    return [Math.round(r.lat * 1e4) / 1e4, Math.round(r.lon * 1e4) / 1e4, id(r.name), id(c.name), id(st), id(r.cc)];
  });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'cidades.json'), JSON.stringify({ names, pts }));
  console.log(`geo: ${pts.length} lugares, ${(fs.statSync(path.join(OUT, 'cidades.json')).size / 1e6).toFixed(1)} MB`);
})().catch(e => { console.error(e); process.exit(1); });
