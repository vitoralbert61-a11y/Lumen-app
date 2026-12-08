'use strict';
// Separação automática das fotos por conteúdo (Trabalho, Documentos, Lugares...).
// Usa o modelo CLIP rodando no próprio Pi: nenhuma foto sai do servidor.
// Cada foto vira um "vetor" (embedding) a partir da miniatura; as categorias comparam esse vetor
// com frases-modelo (zero-shot) e com os exemplos que o usuário marcou (aprende com eles).
const fs = require('fs');
const path = require('path');

const MODEL = process.env.SMART_MODEL || 'Xenova/clip-vit-base-patch32';
const DIM = 512;

// categorias prontas: frases em inglês descrevem cada uma para o modelo
const BUILTIN = [
  ['trabalho', 'Trabalho', 'Equipamentos, aparelhos, etiquetas e coisas de serviço', [
    'a photo of medical equipment', 'a photo of a hospital device', 'a photo of an electronic device being repaired',
    'a close-up of an equipment label with a serial number', 'a photo of a machine in a hospital room',
    'a photo of cables and technical equipment', 'a photo of a control panel with buttons', 'a photo of tools on a workbench',
    'a photo of the inside of an electronic device', 'a photo of a medical monitor screen',
  ]],
  ['tv', 'TV, filmes e jogos', 'Fotos da TV, filmes, séries e videogame', [
    'a photo of a TV screen showing a video game', 'a photo of a television in a living room', 'a photo of a movie playing on a TV',
    'a photo of a video game console and controller', 'a photo of a computer screen showing a video game', 'a photo of a game title screen on a television',
    'a photo of a flat screen TV on a wall', 'a photo of a TV showing a movie scene', 'a photo of a gaming setup with a TV',
  ]],
  ['documentos', 'Documentos e papéis', 'Papéis, formulários, notas, recibos e anotações', [
    'a photo of a document', 'a photo of a paper form', 'a photo of a receipt', 'a photo of handwritten notes',
    'a photo of a printed page with text', 'a photo of an invoice', 'a photo of a whiteboard with writing',
  ]],
  ['prints', 'Prints de tela', 'Capturas de tela do celular ou do computador', [
    'a screenshot of a phone screen', 'a screenshot of a chat conversation', 'a screenshot of an app', 'a screenshot of a website',
  ]],
  ['pessoas', 'Pessoas', 'Fotos com gente, selfies e grupos', [
    'a photo of a person', 'a selfie', 'a group photo of friends', 'a photo of a family', 'a portrait of a child', 'a photo of a couple',
  ]],
  ['lugares', 'Lugares', 'Paisagens, cidades, praias, viagens', [
    'a photo of a landscape', 'a photo of a beach', 'a photo of a city street', 'a photo of a building',
    'a photo of the sky at sunset', 'a photo of a park with trees', 'a photo of mountains', 'a photo of a tourist attraction',
  ]],
  ['comida', 'Comida', 'Pratos, lanches e bebidas', [
    'a photo of food', 'a photo of a meal on a plate', 'a photo of a drink', 'a photo of a dessert', 'a photo of a hamburger',
  ]],
  ['animais', 'Animais', 'Bichos de estimação e outros animais', [
    'a photo of a dog', 'a photo of a cat', 'a photo of an animal', 'a photo of a bird',
  ]],
  ['objetos', 'Objetos', 'Coisas, produtos, carros e móveis', [
    'a photo of an object on a table', 'a photo of a product', 'a photo of a car', 'a photo of furniture',
    'a photo of clothes', 'a photo of a phone or gadget', 'a photo of a motorcycle',
  ]],
];
const BUILTIN_KEYS = new Set(BUILTIN.map(b => b[0]));
// limiares (ajustados no teste com fotos reais)
const ZS_MIN = +process.env.SMART_ZS_MIN || 0.30;     // chance mínima da categoria pronta
// aprender com exemplos (medido no teste): compara com a média dos exemplos, depois de tirar
// o que é comum a todas as fotos da biblioteca
const CEN_MIN = +process.env.SMART_CEN_MIN || 0.25;   // parecida com a média dos exemplos "sim"
const MAX_MIN = +process.env.SMART_MAX_MIN || 0.45;   // quase igual a um exemplo

function init(ctx) {
  const { db, st, DATA, thumbPath, bump, log } = ctx;
  db.exec(`
CREATE TABLE IF NOT EXISTS emb(media INTEGER PRIMARY KEY, vec BLOB NOT NULL, grp TEXT, grp_p REAL, at INTEGER);
CREATE TABLE IF NOT EXISTS smart_cats(id INTEGER PRIMARY KEY, owner INTEGER NOT NULL, name TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS smart_ex(owner INTEGER NOT NULL, cat TEXT NOT NULL, media INTEGER NOT NULL, pos INTEGER NOT NULL, at INTEGER, PRIMARY KEY(owner, cat, media));
`);
  const S = { status: process.env.SMART === '0' ? 'desligado' : 'parado', error: '', model: null, textVecs: null, promptGroup: [], running: false, cache: new Map() };

  // ---------- modelo ----------
  async function load() {
    if (S.model) return S.model;
    S.status = 'baixando';
    const T = await import('@huggingface/transformers');
    T.env.cacheDir = path.join(DATA, 'modelos');
    T.env.allowLocalModels = false;
    fs.mkdirSync(T.env.cacheDir, { recursive: true });
    const opts = { dtype: 'q8', session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } };
    const [processor, vision, tokenizer, text] = await Promise.all([
      T.AutoProcessor.from_pretrained(MODEL),
      T.CLIPVisionModelWithProjection.from_pretrained(MODEL, opts),
      T.AutoTokenizer.from_pretrained(MODEL),
      T.CLIPTextModelWithProjection.from_pretrained(MODEL, opts),
    ]);
    // frases das categorias prontas viram vetores uma vez só
    const prompts = [];
    S.promptGroup = [];
    for (const [key, , , ps] of BUILTIN) for (const p of ps) { prompts.push(p); S.promptGroup.push(key); }
    const tin = tokenizer(prompts, { padding: true, truncation: true });
    const { text_embeds } = await text(tin);
    S.textVecs = rows(text_embeds);
    S.model = { T, processor, vision };
    // categorias prontas mudaram (versão nova): reclassifica o que já foi analisado, sem reprocessar as fotos
    const sig = require('crypto').createHash('sha1').update(prompts.join('|')).digest('hex');
    const kv = st('SELECT v FROM kv WHERE k=?').get('smart_prompts');
    if (!kv || kv.v !== sig) {
      for (const r of st('SELECT e.media, e.vec, m.name FROM emb e JOIN media m ON m.id=e.media WHERE e.grp IS NOT NULL').all()) {
        let { grp, p } = zeroShot(fromBlob(r.vec));
        if (/screenshot|captura|screen_?shot/i.test(r.name)) { grp = 'prints'; p = 1; }
        st('UPDATE emb SET grp=?, grp_p=? WHERE media=?').run(grp, p, r.media);
      }
      st('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)').run('smart_prompts', sig);
      S.cache.clear();
      bump();
    }
    return S.model;
  }
  function rows(t) {
    const [n, d] = t.dims, out = [];
    for (let i = 0; i < n; i++) out.push(norm(Float32Array.from(t.data.subarray(i * d, (i + 1) * d))));
    return out;
  }
  function norm(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; }
  function dot(a, b) { let s = 0; for (let i = 0; i < DIM; i++) s += a[i] * b[i]; return s; }
  const toBlob = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  const fromBlob = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

  /** categoria pronta mais provável (zero-shot) */
  function zeroShot(v) {
    const logits = S.textVecs.map(t => 100 * dot(v, t));
    const m = Math.max(...logits);
    const ex = logits.map(l => Math.exp(l - m));
    const tot = ex.reduce((a, b) => a + b, 0);
    const g = new Map();
    ex.forEach((e, i) => g.set(S.promptGroup[i], (g.get(S.promptGroup[i]) || 0) + e / tot));
    let best = null, bp = 0;
    for (const [k, p] of g) if (p > bp) { best = k; bp = p; }
    return { grp: best, p: bp };
  }

  async function embedOne(row) {
    const { T, processor, vision } = await load();
    const img = await T.RawImage.read(thumbPath(row.id));
    const { image_embeds } = await vision(await processor(img));
    const v = rows(image_embeds)[0];
    let { grp, p } = zeroShot(v);
    if (/screenshot|captura|screen_?shot/i.test(row.name)) { grp = 'prints'; p = 1; }
    st('INSERT OR REPLACE INTO emb(media,vec,grp,grp_p,at) VALUES(?,?,?,?,?)').run(row.id, toBlob(v), grp, p, Date.now());
  }

  // ---------- análise em segundo plano ----------
  async function work() {
    if (S.running || process.env.SMART === '0') return;
    S.running = true;
    try {
      await load();
      for (; ;) {
        // espera as miniaturas ficarem prontas antes (o Pi não aguenta tudo junto)
        if (ctx.busy()) { await new Promise(r => setTimeout(r, 5000)); continue; }
        const batch = st(`SELECT m.id, m.name FROM media m LEFT JOIN emb e ON e.media=m.id
          WHERE e.media IS NULL AND m.state=1 AND m.trashed IS NULL ORDER BY m.added DESC LIMIT 20`).all();
        if (!batch.length) break;
        for (const r of batch) {
          try { await embedOne(r); }
          catch (e) {
            if (!S.model) throw e; // modelo não carregou
            st('INSERT OR REPLACE INTO emb(media,vec,grp,grp_p,at) VALUES(?,?,NULL,0,?)').run(r.id, toBlob(new Float32Array(DIM)), Date.now());
          }
          S.status = 'analisando';
        }
        S.cache.clear();
        bump();
      }
      S.status = 'pronto';
      S.error = '';
    } catch (e) {
      S.status = 'erro';
      S.error = String(e && e.message || e).slice(0, 300);
      log('análise de fotos falhou:', S.error);
      setTimeout(() => work(), 10 * 60000); // tenta de novo daqui a 10 min (ex.: sem internet para baixar o modelo)
    } finally { S.running = false; }
  }

  // ---------- categorias de cada usuário ----------
  function cats(owner) {
    const own = st('SELECT id,name FROM smart_cats WHERE owner=? ORDER BY created').all(owner);
    return [
      ...BUILTIN.map(([key, name, desc]) => ({ key, name, desc, builtin: true })),
      ...own.map(c => ({ key: 'c' + c.id, name: c.name, desc: 'Categoria sua: o Lumen procura fotos parecidas com as que você marcou', builtin: false })),
    ];
  }
  /** quais fotos (do usuário) caem em cada categoria. Cacheado até algo mudar. */
  function assign(owner, rev) {
    const c = S.cache.get(owner);
    if (c && c.rev === rev) return c.map;
    const list = st(`SELECT e.media, e.vec, e.grp, e.grp_p, m.taken FROM emb e JOIN media m ON m.id=e.media
      WHERE m.owner=? AND m.trashed IS NULL AND e.grp IS NOT NULL ORDER BY m.taken DESC`).all(owner);
    const vec = new Map(list.map(r => [r.media, fromBlob(r.vec)]));
    // tira o "jeito comum" de todas as fotos para comparar só o que diferencia uma da outra
    const mean = new Float32Array(DIM);
    for (const v of vec.values()) for (let i = 0; i < DIM; i++) mean[i] += v[i] / vec.size;
    const cen = new Map();
    for (const [id, v] of vec) cen.set(id, norm(v.map((x, i) => x - mean[i])));
    const ex = st('SELECT cat, media, pos FROM smart_ex WHERE owner=?').all(owner);
    const map = new Map(cats(owner).map(k => [k.key, []]));
    const withFaces = ctx.mediaWithFaces ? ctx.mediaWithFaces(owner) : new Set();
    const P = new Map(), Nn = new Map(), forced = new Map();
    for (const e of ex) {
      if (!map.has(e.cat)) continue;
      forced.set(e.cat + ':' + e.media, !!e.pos);
      const c = cen.get(e.media);
      if (!c) continue;
      const M = e.pos ? P : Nn;
      if (!M.has(e.cat)) M.set(e.cat, []);
      M.get(e.cat).push(c);
    }
    const centroid = arr => { if (!arr || !arr.length) return null; const s = new Float32Array(DIM); for (const a of arr) for (let i = 0; i < DIM; i++) s[i] += a[i]; return norm(s); };
    const PC = new Map([...P].map(([k, a]) => [k, centroid(a)])), NC = new Map([...Nn].map(([k, a]) => [k, centroid(a)]));
    const maxSim = (arr, v) => { let b = -1; if (arr) for (const a of arr) { const d = dot(a, v); if (d > b) b = d; } return b; };
    for (const r of list) {
      const c = cen.get(r.media);
      for (const key of map.keys()) {
        const f = forced.get(key + ':' + r.media);
        let inCat;
        if (f !== undefined) inCat = f;
        else {
          const pc = PC.get(key), nc = NC.get(key);
          const sp = pc ? dot(pc, c) : -1, sn = nc ? dot(nc, c) : -1;
          const learned = !!pc && (sp >= CEN_MIN || maxSim(P.get(key), c) >= MAX_MIN) && sp > sn;
          const blocked = !!nc && sn >= CEN_MIN && sn > sp;
          const zs = BUILTIN_KEYS.has(key) && r.grp === key && r.grp_p >= ZS_MIN && !blocked;
          const face = key === 'pessoas' && withFaces.has(r.media) && !blocked;
          inCat = learned || zs || face;
        }
        if (inCat) map.get(key).push(r.media);
      }
    }
    // fotos marcadas como "sim" aparecem mesmo antes de serem analisadas
    for (const e of ex) {
      if (!e.pos || !map.has(e.cat) || vec.has(e.media)) continue;
      if (st('SELECT 1 FROM media WHERE id=? AND owner=? AND trashed IS NULL').get(e.media, owner)) map.get(e.cat).push(e.media);
    }
    S.cache.set(owner, { rev, map });
    return map;
  }
  function counts(owner) {
    const total = st(`SELECT COUNT(*) n FROM media WHERE owner=? AND trashed IS NULL AND state<>-1`).get(owner).n;
    const done = st(`SELECT COUNT(*) n FROM emb e JOIN media m ON m.id=e.media WHERE m.owner=? AND m.trashed IS NULL`).get(owner).n;
    return { total, done };
  }
  function teach(owner, key, ids, pos) {
    for (const id of ids) st('INSERT OR REPLACE INTO smart_ex(owner,cat,media,pos,at) VALUES(?,?,?,?,?)').run(owner, key, id, pos ? 1 : 0, Date.now());
    S.cache.delete(owner);
    bump();
  }
  function forgetMedia(id) { st('DELETE FROM emb WHERE media=?').run(id); st('DELETE FROM smart_ex WHERE media=?').run(id); }

  function rescan() {
    // fotos que falharam na análise (vetor zerado) são analisadas de novo
    const r = st('DELETE FROM emb WHERE grp IS NULL').run();
    if (S.status === 'erro') { S.status = 'parado'; S.error = ''; }
    S.cache.clear();
    work();
    return Number(r.changes || 0);
  }
  return { S, rescan, work, cats, assign, counts, teach, forgetMedia, isKey: (owner, key) => cats(owner).some(c => c.key === key) };
}

module.exports = { init, BUILTIN };
