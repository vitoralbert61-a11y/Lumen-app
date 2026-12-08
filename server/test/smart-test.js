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
  db.exec(`CREATE TABLE media(id INTEGER PRIMARY KEY, name TEXT, owner INTEGER, trashed INTEGER, state INTEGER, taken INTEGER, added INTEGER)`);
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

  // 2) aprendendo com exemplos: marca 2 fotos de trabalho e vê o que ele acha parecido
  const vec = new Map(db.prepare('SELECT media, vec FROM emb').all().map(r => [r.media, new Float32Array(r.vec.buffer.slice(r.vec.byteOffset, r.vec.byteOffset + r.vec.byteLength))]));
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const trab = lista.map((x, i) => i + 1).filter(id => lista[id - 1].tema === 'trabalho');
  const pos = trab.slice(0, 2);
  const sims = { mesmo: [], outros: [] };
  for (const [id, v] of vec) {
    if (pos.includes(id)) continue;
    const s = Math.max(...pos.map(p => dot(vec.get(p), v)));
    (lista[id - 1].tema === 'trabalho' ? sims.mesmo : sims.outros).push(s);
  }
  const fmt = a => a.sort((x, y) => x - y).map(x => x.toFixed(2)).join(' ');
  console.log(`\nSEMELHANÇA com 2 exemplos de trabalho:\n  trabalho: ${fmt(sims.mesmo)}\n  outros:   ${fmt(sims.outros)}`);
  for (const th of [0.70, 0.75, 0.78, 0.80, 0.83, 0.86]) {
    const tp = sims.mesmo.filter(s => s >= th).length, fp = sims.outros.filter(s => s >= th).length;
    console.log(`  limiar ${th}: acha ${tp}/${sims.mesmo.length} de trabalho, ${fp}/${sims.outros.length} erradas`);
  }

  // 3) o caminho completo: ensinar e ver a categoria
  smart.teach(1, 'trabalho', pos, true);
  const map = smart.assign(1, rev);
  for (const c of smart.cats(1)) {
    const ids = map.get(c.key) || [];
    console.log(`  ${c.name}: ${ids.length} -> ${ids.map(id => lista[id - 1].tema).join(',')}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
