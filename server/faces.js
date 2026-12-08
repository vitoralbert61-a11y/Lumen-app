'use strict';
// Rostos: acha os rostos nas fotos (SCRFD) e transforma cada um num "vetor" (ArcFace).
// Rostos parecidos viram a mesma pessoa, sem duplicar. Tudo roda no próprio Pi.
// Modelos: InsightFace buffalo_s (os mesmos que o Immich usa), baixados na primeira vez.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const REPO = process.env.FACES_MODEL || 'immich-app/buffalo_s';
const FILES = { det: 'detection/model.onnx', rec: 'recognition/model.onnx' };
const DET_SIZE = 640;
const DET_MIN = 0.6;          // confiança mínima de que é um rosto
const MIN_PX = 36;            // rosto menor que isso (na foto de trabalho) é pequeno demais para reconhecer
const SAME = +process.env.FACES_SAME || 0.42; // mesma pessoa (no teste: mesma pessoa ~0,9; pessoas diferentes no máximo 0,31)
const WORK_MAX = 1600;        // tamanho da imagem usada para recortar o rosto
// posição dos olhos, nariz e boca num rosto "padrão" 112x112 (ArcFace)
const DST = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

function init(ctx) {
  const { db, st, DATA, bump, log, sourceFor } = ctx;
  db.exec(`
CREATE TABLE IF NOT EXISTS faces(id INTEGER PRIMARY KEY, media INTEGER NOT NULL, owner INTEGER, x REAL, y REAL, w REAL, h REAL,
  score REAL, vec BLOB NOT NULL, person INTEGER, manual INTEGER DEFAULT 0, at INTEGER);
CREATE INDEX IF NOT EXISTS faces_media ON faces(media);
CREATE INDEX IF NOT EXISTS faces_person ON faces(person);
CREATE TABLE IF NOT EXISTS people(id INTEGER PRIMARY KEY, owner INTEGER NOT NULL, name TEXT, cover INTEGER, hidden INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS faces_done(media INTEGER PRIMARY KEY, n INTEGER, at INTEGER);
`);
  const F = { status: process.env.FACES === '0' ? 'desligado' : 'parado', error: '', ort: null, det: null, rec: null, running: false, fails: 0, lastFail: '' };
  const DIR = path.join(DATA, 'modelos', 'rostos');
  const CROPS = path.join(DATA, 'rostos');
  fs.mkdirSync(CROPS, { recursive: true });

  // ---------- modelos ----------
  async function download(rel) {
    const dest = path.join(DIR, REPO.replace('/', '_'), rel);
    if (fs.existsSync(dest)) return dest;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const url = `https://huggingface.co/${REPO}/resolve/main/${rel}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`não consegui baixar ${rel} (${r.status})`);
    const tmp = dest + '.part';
    fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    fs.renameSync(tmp, dest);
    return dest;
  }
  async function load() {
    if (F.det) return;
    F.status = 'baixando';
    const ort = require('onnxruntime-node');
    const opt = { intraOpNumThreads: 2, interOpNumThreads: 1 };
    F.det = await ort.InferenceSession.create(await download(FILES.det), opt);
    F.rec = await ort.InferenceSession.create(await download(FILES.rec), opt);
    F.ort = ort;
  }

  // ---------- detecção (SCRFD) ----------
  async function detect(raw, W, H) {
    const { ort, det } = F;
    const sc = DET_SIZE / Math.max(W, H);
    const nw = Math.round(W * sc), nh = Math.round(H * sc);
    const img = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).resize(nw, nh).extend({ right: DET_SIZE - nw, bottom: DET_SIZE - nh, background: '#000' }).raw().toBuffer();
    const N = DET_SIZE * DET_SIZE, input = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) input[c * N + i] = (img[i * 3 + c] - 127.5) / 128;
    const out = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, DET_SIZE, DET_SIZE]) });
    // separa as saídas por tipo (1 = nota, 4 = caixa, 10 = pontos) e por tamanho (= passo da grade)
    const groups = { 1: {}, 4: {}, 10: {} };
    for (const name of det.outputNames) {
      const t = out[name], d = t.dims[t.dims.length - 1], n = t.data.length / d;
      if (groups[d]) groups[d][n] = t.data;
    }
    const faces = [];
    for (const stride of [8, 16, 32]) {
      const g = DET_SIZE / stride, n = g * g * 2;
      const scores = groups[1][n], boxes = groups[4][n], kps = groups[10][n];
      if (!scores || !boxes) continue;
      for (let i = 0; i < n; i++) {
        if (scores[i] < DET_MIN) continue;
        const cell = i >> 1, cx = (cell % g) * stride, cy = Math.floor(cell / g) * stride;
        const b = [cx - boxes[i * 4] * stride, cy - boxes[i * 4 + 1] * stride, cx + boxes[i * 4 + 2] * stride, cy + boxes[i * 4 + 3] * stride].map(v => v / sc);
        const k = [];
        if (kps) for (let j = 0; j < 5; j++) k.push([(cx + kps[i * 10 + j * 2] * stride) / sc, (cy + kps[i * 10 + j * 2 + 1] * stride) / sc]);
        faces.push({ score: scores[i], box: b, kps: k });
      }
    }
    // tira as caixas repetidas (NMS)
    faces.sort((a, b) => b.score - a.score);
    const keep = [];
    const iou = (a, b) => {
      const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
      const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
    };
    for (const f of faces) if (!keep.some(k => iou(k.box, f.box) > 0.4)) keep.push(f);
    return keep;
  }

  // ---------- alinhamento e reconhecimento (ArcFace) ----------
  /** transformação de semelhança (escala+giro+deslocamento) que leva os pontos do rosto ao rosto padrão */
  function similarity(src) {
    const n = src.length;
    let mx = 0, my = 0, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) { mx += src[i][0] / n; my += src[i][1] / n; dx += DST[i][0] / n; dy += DST[i][1] / n; }
    let a = 0, b = 0, ss = 0;
    for (let i = 0; i < n; i++) {
      const sx = src[i][0] - mx, sy = src[i][1] - my, tx = DST[i][0] - dx, ty = DST[i][1] - dy;
      a += sx * tx + sy * ty; b += sx * ty - sy * tx; ss += sx * sx + sy * sy;
    }
    a /= ss; b /= ss; // [a -b; b a] = escala*rotação
    return { a, b, tx: dx - (a * mx - b * my), ty: dy - (b * mx + a * my) };
  }
  function warp(raw, W, H, M) {
    // para cada pixel do rosto 112x112, busca o ponto na foto (transformação inversa) com interpolação
    const det = M.a * M.a + M.b * M.b;
    const ia = M.a / det, ib = -M.b / det;
    const out = new Float32Array(3 * 112 * 112), N = 112 * 112;
    for (let y = 0; y < 112; y++) for (let x = 0; x < 112; x++) {
      const u = x - M.tx, v = y - M.ty;
      const sx = ia * u - ib * v, sy = ib * u + ia * v;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      for (let c = 0; c < 3; c++) {
        const px = (xx, yy) => (xx < 0 || yy < 0 || xx >= W || yy >= H) ? 0 : raw[(yy * W + xx) * 3 + c];
        const val = px(x0, y0) * (1 - fx) * (1 - fy) + px(x0 + 1, y0) * fx * (1 - fy) + px(x0, y0 + 1) * (1 - fx) * fy + px(x0 + 1, y0 + 1) * fx * fy;
        out[c * N + y * 112 + x] = (val - 127.5) / 127.5;
      }
    }
    return out;
  }
  async function embed(raw, W, H, kps) {
    const { ort, rec } = F;
    const input = warp(raw, W, H, similarity(kps));
    const out = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, 112, 112]) });
    const v = Float32Array.from(out[rec.outputNames[0]].data);
    let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= s;
    return v;
  }

  /** acha e reconhece os rostos de um arquivo de imagem */
  async function analyze(file) {
    await load();
    const { data, info } = await sharp(file, { failOn: 'none' }).rotate().resize(WORK_MAX, WORK_MAX, { fit: 'inside', withoutEnlargement: true }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    const found = await detect(data, W, H);
    const out = [];
    for (const f of found) {
      const [x1, y1, x2, y2] = f.box;
      if (x2 - x1 < MIN_PX || y2 - y1 < MIN_PX || f.kps.length < 5) continue;
      out.push({ score: f.score, x: x1 / W, y: y1 / H, w: (x2 - x1) / W, h: (y2 - y1) / H, vec: await embed(data, W, H, f.kps), raw: data, W, H });
    }
    return out;
  }

  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const toBlob = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  const fromBlob = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

  // pessoas de cada dono, com a média dos rostos (para comparar rápido)
  const centers = new Map(); // owner -> Map(person -> {sum, n, vecs:[]})
  function peopleOf(owner) {
    if (centers.has(owner)) return centers.get(owner);
    const m = new Map();
    for (const r of st('SELECT person, vec FROM faces WHERE owner=? AND person IS NOT NULL').all(owner)) {
      const v = fromBlob(r.vec);
      let p = m.get(r.person);
      if (!p) m.set(r.person, p = { sum: new Float32Array(v.length), n: 0, vecs: [] });
      for (let i = 0; i < v.length; i++) p.sum[i] += v[i];
      p.n++;
      if (p.vecs.length < 30) p.vecs.push(v);
    }
    centers.set(owner, m);
    return m;
  }
  function addTo(owner, person, v) {
    const m = peopleOf(owner);
    let p = m.get(person);
    if (!p) m.set(person, p = { sum: new Float32Array(v.length), n: 0, vecs: [] });
    for (let i = 0; i < v.length; i++) p.sum[i] += v[i];
    p.n++;
    if (p.vecs.length < 30) p.vecs.push(v);
  }
  /** a pessoa mais parecida com este rosto (ou null) */
  function match(owner, v, exclude) {
    let best = null, bs = SAME;
    for (const [id, p] of peopleOf(owner)) {
      if (exclude && exclude.has(id)) continue;
      const n = Math.sqrt(dot(p.sum, p.sum)) || 1;
      let s = dot(p.sum, v) / n;               // parecido com a média da pessoa
      for (const x of p.vecs) s = Math.max(s, dot(x, v) - 0.05); // ou muito parecido com um rosto dela
      if (s > bs) { bs = s; best = id; }
    }
    return best;
  }

  async function saveCrop(faceId, f) {
    const pad = 0.35;
    const x = Math.max(0, Math.round((f.x - f.w * pad) * f.W)), y = Math.max(0, Math.round((f.y - f.h * pad) * f.H));
    const w = Math.min(f.W - x, Math.round(f.w * (1 + 2 * pad) * f.W)), h = Math.min(f.H - y, Math.round(f.h * (1 + 2 * pad) * f.H));
    const s = Math.min(w, h);
    await sharp(f.raw, { raw: { width: f.W, height: f.H, channels: 3 } })
      .extract({ left: x + Math.floor((w - s) / 2), top: y + Math.floor((h - s) / 2), width: s, height: s })
      .resize(160, 160).webp({ quality: 80 }).toFile(path.join(CROPS, faceId + '.webp'));
  }

  async function processMedia(row) {
    const file = await sourceFor(row);
    const found = file ? await analyze(file.path) : [];
    if (file && file.tmp) fs.promises.unlink(file.path).catch(() => { });
    for (const f of found) {
      let person = match(row.owner, f.vec);
      if (!person) person = Number(st('INSERT INTO people(owner,created) VALUES(?,?)').run(row.owner, Date.now()).lastInsertRowid);
      const id = Number(st('INSERT INTO faces(media,owner,x,y,w,h,score,vec,person,at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(row.id, row.owner, f.x, f.y, f.w, f.h, f.score, toBlob(f.vec), person, Date.now()).lastInsertRowid);
      addTo(row.owner, person, f.vec);
      await saveCrop(id, f).catch(() => { });
      st('UPDATE people SET cover=COALESCE(cover,?) WHERE id=?').run(id, person);
    }
    st('INSERT OR REPLACE INTO faces_done(media,n,at) VALUES(?,?,?)').run(row.id, found.length, Date.now());
  }

  async function work() {
    if (F.running || process.env.FACES === '0') return;
    F.running = true;
    try {
      await load();
      for (; ;) {
        if (ctx.busy()) { await new Promise(r => setTimeout(r, 5000)); continue; }
        const batch = st(`SELECT m.id, m.owner, m.path, m.name, m.kind FROM media m LEFT JOIN faces_done d ON d.media=m.id
          WHERE d.media IS NULL AND m.state=1 AND m.kind=0 AND m.trashed IS NULL AND m.owner IS NOT NULL ORDER BY m.added DESC LIMIT 10`).all();
        if (!batch.length) break;
        for (const r of batch) {
          F.status = 'analisando';
          try { await processMedia(r); }
          catch (e) {
            F.fails++; F.lastFail = String(e && e.message || e).slice(0, 200);
            log('rostos: erro em', r.name, '-', F.lastFail);
            st('INSERT OR REPLACE INTO faces_done(media,n,at) VALUES(?,?,?)').run(r.id, -1, Date.now());
          }
        }
        bump();
      }
      F.status = 'pronto'; F.error = '';
    } catch (e) {
      F.status = 'erro'; F.error = String(e && e.message || e).slice(0, 300);
      log('rostos: falhou:', F.error);
      setTimeout(() => work(), 10 * 60000);
    } finally { F.running = false; }
  }

  // ---------- consultas e correções ----------
  function list(owner, all) {
    return st(`SELECT p.id, p.name, p.cover, p.hidden, COUNT(DISTINCT f.media) n FROM people p
      JOIN faces f ON f.person=p.id JOIN media m ON m.id=f.media AND m.trashed IS NULL
      WHERE p.owner=? GROUP BY p.id ORDER BY (p.name IS NULL), n DESC`).all(owner)
      .filter(p => all || !p.hidden);
  }
  function counts(owner) {
    const fails = st(`SELECT COUNT(*) n FROM faces_done d JOIN media m ON m.id=d.media WHERE m.owner=? AND d.n<0`).get(owner).n;
    const faces = st(`SELECT COUNT(*) n FROM faces WHERE owner=?`).get(owner).n;
    const total = st(`SELECT COUNT(*) n FROM media WHERE owner=? AND kind=0 AND trashed IS NULL AND state<>-1`).get(owner).n;
    const done = st(`SELECT COUNT(*) n FROM faces_done d JOIN media m ON m.id=d.media WHERE m.owner=? AND m.trashed IS NULL`).get(owner).n;
    return { total, done, fails, faces, lastFail: F.lastFail, waiting: F.status === 'parado' && done < total };
  }
  /** junta pessoas: todas viram a primeira */
  function merge(owner, ids) {
    const [keep, ...rest] = ids.filter(id => st('SELECT 1 FROM people WHERE id=? AND owner=?').get(id, owner));
    if (!keep) return;
    for (const id of rest) {
      st('UPDATE faces SET person=? WHERE person=?').run(keep, id);
      const p = st('SELECT name FROM people WHERE id=?').get(id);
      if (p && p.name) st('UPDATE people SET name=COALESCE(name,?) WHERE id=?').run(p.name, keep);
      st('DELETE FROM people WHERE id=?').run(id);
    }
    centers.delete(owner);
    bump();
  }
  /** tira um rosto da pessoa (era outra pessoa) */
  function detach(owner, faceIds) {
    for (const fid of faceIds) {
      const f = st('SELECT * FROM faces WHERE id=? AND owner=?').get(fid, owner);
      if (!f) continue;
      centers.delete(owner);
      const other = match(owner, fromBlob(f.vec), new Set([f.person]));
      const np = other || Number(st('INSERT INTO people(owner,created) VALUES(?,?)').run(owner, Date.now()).lastInsertRowid);
      st('UPDATE faces SET person=?, manual=1 WHERE id=?').run(np, fid);
      st('UPDATE people SET cover=COALESCE(cover,?) WHERE id=?').run(fid, np);
      const old = st('SELECT cover FROM people WHERE id=?').get(f.person);
      if (old && old.cover === fid) st('UPDATE people SET cover=(SELECT id FROM faces WHERE person=? LIMIT 1) WHERE id=?').run(f.person, f.person);
    }
    centers.delete(owner);
    bump();
  }
  function forgetMedia(id) {
    for (const f of st('SELECT id FROM faces WHERE media=?').all(id)) fs.promises.unlink(path.join(CROPS, f.id + '.webp')).catch(() => { });
    st('DELETE FROM faces WHERE media=?').run(id);
    st('DELETE FROM faces_done WHERE media=?').run(id);
    centers.clear();
  }
  function forgetOwner(owner) {
    st('DELETE FROM faces WHERE owner=?').run(owner);
    st('DELETE FROM people WHERE owner=?').run(owner);
    centers.delete(owner);
  }
  const cropPath = id => path.join(CROPS, id + '.webp');
  function rescan(owner) {
    const r = st(`DELETE FROM faces_done WHERE n<=0 AND media IN (SELECT id FROM media WHERE owner=?)`).run(owner);
    F.fails = 0; F.lastFail = '';
    if (F.status === 'erro') { F.status = 'parado'; F.error = ''; }
    work();
    return Number(r.changes || 0);
  }
  function mediaWithFaces(owner) { return new Set(st('SELECT DISTINCT media FROM faces WHERE owner=?').all(owner).map(r => r.media)); }

  return { F, rescan, mediaWithFaces, work, list, counts, merge, detach, forgetMedia, forgetOwner, cropPath, analyze, SAME };
}

module.exports = { init };
