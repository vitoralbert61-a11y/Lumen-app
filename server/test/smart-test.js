// Teste da separação automática com fotos reais (roda no GitHub Actions).
// Baixa fotos do Wikimedia Commons por tema, roda o smart.js de verdade e mostra os acertos.
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { DatabaseSync } = require('node:sqlite');

const TEMAS = {
  trabalho: ['patient monitor hospital', 'infusion pump', 'defibrillator', 'electrocardiograph machine', 'anesthesia machine', 'oscilloscope repair'],
  documentos: ['receipt paper', 'handwritten notes paper', 'printed form document', 'invoice paper'],
  lugares: ['beach landscape', 'city street photograph', 'mountain landscape'],
  comida: ['plate of food', 'hamburger meal'],
  animais: ['dog photograph', 'cat photograph'],
  pessoas: ['group of friends photograph', 'family portrait photograph'],
  objetos: ['chair furniture photograph', 'car photograph'],
  tv: ['video game on television screen', 'television living room photograph'],
};
const OUT = path.join(__dirname, 'imgs');
const UA = { 'User-Agent': 'LumenTest/1.0 (https://github.com/vitoralbert61-a11y)' };

async function baixar() {
  fs.mkdirSync(OUT, { recursive: true });
  const lista = [];
  for (const [tema, buscas] of Object.entries(TEMAS)) {
    for (const q of buscas) {
      const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|mime&iiurlwidth=480`;
      let j;
      try { j = await (await fetch(u, { headers: UA })).json(); } catch (e) { console.log('busca falhou', q, e.message); continue; }
      const pages = Object.values((j.query || {}).pages || {}).filter(p => p.imageinfo && /jpeg|png/.test(p.imageinfo[0].mime)).slice(0, 3);
      for (const p of pages) {
        const file = path.join(OUT, `${tema}__${lista.length}.jpg`);
        try {
          const buf = Buffer.from(await (await fetch(p.imageinfo[0].thumburl, { headers: UA })).arrayBuffer());
          await sharp(buf).rotate().resize(360, 360, { fit: 'outside' }).webp().toFile(file);
          lista.push({ tema, file, title: p.title });
        } catch (e) { console.log('download falhou', p.title); }
      }
    }
  }
  // prints de tela e documentos "fabricados"
  const linhas = Array.from({ length: 22 }, (_, i) => `<text x="60" y="${120 + i * 38}" font-size="22" font-family="sans-serif" fill="#222">Item ${i + 1} ........ quantidade ${i * 3} ........ R$ ${(i * 7.5).toFixed(2)}</text>`).join('');
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#f4f1ea"/><text x="60" y="70" font-size="34" font-family="sans-serif" font-weight="bold">NOTA FISCAL</text>${linhas}</svg>`;
  const chat = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="1170"><rect width="540" height="1170" fill="#ece5dd"/><rect width="540" height="110" fill="#075e54"/><text x="90" y="70" font-size="30" fill="#fff" font-family="sans-serif">Maria</text>${Array.from({ length: 9 }, (_, i) => `<rect x="${i % 2 ? 160 : 20}" y="${150 + i * 105}" width="360" height="80" rx="14" fill="${i % 2 ? '#dcf8c6' : '#fff'}"/><text x="${i % 2 ? 180 : 40}" y="${198 + i * 105}" font-size="22" font-family="sans-serif">Mensagem numero ${i + 1} tudo bem?</text>`).join('')}<rect y="1080" width="540" height="90" fill="#fff"/></svg>`;
  for (const [tema, svg, n] of [['documentos', doc, 'nota'], ['prints', chat, 'Screenshot_20251101-101010']]) {
    const file = path.join(OUT, `${tema}__${n}.jpg`);
    await sharp(Buffer.from(svg)).resize(360, 360, { fit: 'outside' }).webp().toFile(file);
    lista.push({ tema, file, title: n });
  }
  return lista;
}

(async () => {
  const lista = await baixar();
  console.log(`${lista.length} fotos baixadas`);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE media(id INTEGER PRIMARY KEY, name TEXT, owner INTEGER, trashed INTEGER, state INTEGER, taken INTEGER, added INTEGER); CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT)`);
  lista.forEach((x, i) => db.prepare('INSERT INTO media VALUES(?,?,1,NULL,1,?,?)').run(i + 1, path.basename(x.file), i, i));
  const q = {}; const st = s => q[s] || (q[s] = db.prepare(s));
  let rev = 1;
  const smart = require('../smart').init({
    db, st, DATA: path.join(__dirname, 'dados'), thumbPath: id => lista[id - 1].file,
    bump: () => rev++, log: console.log, busy: () => false,
  });
  const t0 = Date.now();
  await smart.work();
  console.log(`status: ${smart.S.status} ${smart.S.error} — ${((Date.now() - t0) / 1000).toFixed(1)}s para ${lista.length} fotos`);
  if (smart.S.status !== 'pronto') process.exit(1);

  // 1) categorias prontas (zero-shot)
  const rowsE = db.prepare('SELECT media, grp, grp_p FROM emb').all();
  let ok = 0;
  const conf = {};
  for (const r of rowsE) {
    const x = lista[r.media - 1];
    const hit = x.tema === r.grp;
    ok += hit;
    conf[x.tema] = conf[x.tema] || { ok: 0, n: 0, erros: [] };
    conf[x.tema].n++;
    if (hit) conf[x.tema].ok++; else conf[x.tema].erros.push(`${r.grp}(${r.grp_p.toFixed(2)}) ${x.title.slice(5, 45)}`);
  }
  console.log(`\nZERO-SHOT: ${ok}/${rowsE.length} certas`);
  for (const [t, c] of Object.entries(conf)) console.log(`  ${t}: ${c.ok}/${c.n}${c.erros.length ? '  erros: ' + c.erros.join(' | ') : ''}`);

  // 2) aprendendo com exemplos: compara jeitos de medir "parecida", tema por tema
  const vec = new Map(db.prepare('SELECT media, vec FROM emb').all().map(r => [r.media, new Float32Array(r.vec.buffer.slice(r.vec.byteOffset, r.vec.byteOffset + r.vec.byteLength))]));
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const nrm = v => { const n = Math.sqrt(dot(v, v)) || 1; return v.map(x => x / n); };
  const ids = [...vec.keys()];
  const mean = new Float32Array(512); for (const id of ids) vec.get(id).forEach((x, i) => { mean[i] += x / ids.length; });
  const cen = new Map(ids.map(id => [id, nrm(vec.get(id).map((x, i) => x - mean[i]))]));
  const estrategias = {
    'max cru': (pos, v, id) => Math.max(...pos.map(p => dot(vec.get(p), vec.get(id)))),
    'max centrado': (pos, v, id) => Math.max(...pos.map(p => dot(cen.get(p), cen.get(id)))),
    'centroide centrado': (pos, v, id) => { const c = nrm(pos.map(p => cen.get(p)).reduce((a, b) => a.map((x, i) => x + b[i]))); return dot(c, cen.get(id)); },
  };
  const temas = [...new Set(lista.map(x => x.tema))].filter(t => lista.filter(x => x.tema === t).length >= 5);
  for (const npos of [2, 4]) {
    console.log(`\nAPRENDER com ${npos} exemplos:`);
    for (const [nome, f] of Object.entries(estrategias)) {
      const ths = [-0.2, -0.1, 0, 0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7];
      const agg = ths.map(() => ({ tp: 0, fp: 0, fn: 0 }));
      for (const t of temas) {
        const mine = ids.filter(id => lista[id - 1].tema === t);
        const pos = mine.slice(0, npos);
        for (const id of ids) {
          if (pos.includes(id)) continue;
          const sc = f(pos, null, id), yes = lista[id - 1].tema === t;
          ths.forEach((th, k) => { if (sc >= th) yes ? agg[k].tp++ : agg[k].fp++; else if (yes) agg[k].fn++; });
        }
      }
      const linha = ths.map((th, k) => { const a = agg[k]; const p = a.tp / Math.max(1, a.tp + a.fp), r = a.tp / Math.max(1, a.tp + a.fn); return `${th}: p${p.toFixed(2)} r${r.toFixed(2)}`; }).join(' | ');
      console.log(`  ${nome}: ${linha}`);
    }
  }

  // 3) o caminho completo: ensinar e ver a categoria
  // ensina uma categoria nova ("Bichos") com 2 fotos de animais e tira 1 documento de Trabalho
  const animais = lista.map((x, i) => i + 1).filter(id => lista[id - 1].tema === 'animais');
  db.exec(`INSERT INTO smart_cats(id,owner,name,created) VALUES(1,1,'Bichos',0)`);
  smart.teach(1, 'c1', animais.slice(0, 2), true);
  console.log('\nCATEGORIAS FINAIS (Bichos = categoria nova com 2 exemplos):');
  const map = smart.assign(1, rev);
  for (const c of smart.cats(1)) {
    const ids = map.get(c.key) || [];
    console.log(`  ${c.name}: ${ids.length} -> ${ids.map(id => lista[id - 1].tema).join(',')}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
