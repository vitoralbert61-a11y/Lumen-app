// Teste dos rostos com fotos reais (roda no GitHub Actions).
// Pega fotos de grupos e retratos do Wikimedia Commons, cria cópias alteradas (cortada, espelhada,
// mais clara, menor) e confere se cada rosto da cópia cai na MESMA pessoa do original.
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { DatabaseSync } = require('node:sqlite');

const BUSCAS = ['group photograph people smiling', 'portrait photograph woman', 'portrait photograph man', 'family photograph outdoors', 'team photograph sport', 'graduation photograph students'];
const OUT = path.join(__dirname, 'rostos-imgs');
const UA = { 'User-Agent': 'LumenTest/1.0 (https://github.com/vitoralbert61-a11y)' };

async function baixar() {
  fs.mkdirSync(OUT, { recursive: true });
  const lista = [];
  for (const q of BUSCAS) {
    const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1280`;
    let j;
    try { j = await (await fetch(u, { headers: UA })).json(); } catch { continue; }
    const pages = Object.values((j.query || {}).pages || {}).filter(p => p.imageinfo && /jpeg/.test(p.imageinfo[0].mime)).slice(0, 3);
    for (const p of pages) {
      try {
        const buf = Buffer.from(await (await fetch(p.imageinfo[0].thumburl, { headers: UA })).arrayBuffer());
        const base = path.join(OUT, `o${lista.length}`);
        await sharp(buf).rotate().jpeg().toFile(base + '.jpg');
        const m = await sharp(base + '.jpg').metadata();
        // cópia alterada: espelhada, cortada nas bordas, mais clara e menor
        await sharp(base + '.jpg').flop().extract({ left: Math.round(m.width * 0.04), top: Math.round(m.height * 0.03), width: Math.round(m.width * 0.92), height: Math.round(m.height * 0.94) })
          .modulate({ brightness: 1.15 }).resize(Math.round(m.width * 0.8)).jpeg({ quality: 80 }).toFile(base + 'b.jpg');
        lista.push(base);
      } catch { }
    }
  }
  return lista;
}

(async () => {
  const lista = await baixar();
  console.log(`${lista.length} fotos (+ ${lista.length} cópias alteradas)`);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE media(id INTEGER PRIMARY KEY, name TEXT, owner INTEGER, trashed INTEGER, state INTEGER, kind INTEGER, path TEXT, added INTEGER, taken INTEGER)`);
  const files = lista.flatMap(b => [b + '.jpg', b + 'b.jpg']);
  files.forEach((f, i) => db.prepare('INSERT INTO media VALUES(?,?,1,NULL,1,0,?,?,0)').run(i + 1, path.basename(f), f, i));
  const q = {}; const st = s => q[s] || (q[s] = db.prepare(s));
  const faces = require('../faces').init({
    db, st, DATA: path.join(__dirname, 'dados'), bump: () => { }, log: console.log, busy: () => false,
    sourceFor: async row => ({ path: row.path, tmp: false }),
  });
  const t0 = Date.now();
  await faces.work();
  console.log(`status: ${faces.F.status} ${faces.F.error} — ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (faces.F.status !== 'pronto') process.exit(1);

  const all = db.prepare('SELECT id, media, person, vec, w FROM faces').all();
  const vec = r => new Float32Array(r.vec.buffer.slice(r.vec.byteOffset, r.vec.byteOffset + r.vec.byteLength));
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  console.log(`rostos achados: ${all.length}; por foto: ${files.map((f, i) => all.filter(r => r.media === i + 1).length).join(' ')}`);

  // mesma pessoa = rosto do original x rosto mais parecido da cópia; outra pessoa = rostos de fotos diferentes
  const same = [], diff = [];
  let ok = 0, tot = 0;
  for (let k = 0; k < lista.length; k++) {
    const A = all.filter(r => r.media === 2 * k + 1), B = all.filter(r => r.media === 2 * k + 2);
    for (const a of A) {
      if (!B.length) continue;
      const best = B.map(b => [dot(vec(a), vec(b)), b]).sort((x, y) => y[0] - x[0])[0];
      same.push(best[0]);
      tot++; if (best[1].person === a.person) ok++;
    }
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (Math.ceil(a.media / 2) === Math.ceil(b.media / 2)) continue;
    diff.push(dot(vec(a), vec(b)));
  }
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2) : '-'; };
  console.log(`\nSEMELHANÇA mesma pessoa (cópia): min ${pct(same, 0)} p10 ${pct(same, 0.1)} mediana ${pct(same, 0.5)}  (n=${same.length})`);
  console.log(`SEMELHANÇA pessoas diferentes:   mediana ${pct(diff, 0.5)} p99 ${pct(diff, 0.99)} max ${pct(diff, 1)}  (n=${diff.length})`);
  for (const th of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55]) console.log(`  limiar ${th}: ${same.filter(s => s >= th).length}/${same.length} juntas certo, ${diff.filter(s => s >= th).length}/${diff.length} misturadas`);
  const people = db.prepare('SELECT COUNT(DISTINCT person) n FROM faces').get().n;
  console.log(`\nAGRUPAMENTO: ${ok}/${tot} rostos da cópia caíram na mesma pessoa do original; ${people} pessoas para ${all.length} rostos`);
})().catch(e => { console.error(e); process.exit(1); });
