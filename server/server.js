'use strict';
// Lumen — galeria e backup de fotos para o Umbrel
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const APP_VERSION = require('./package.json').version;
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const sharp = require('sharp');
const exifr = require('exifr');
const Busboy = require('busboy');

const PORT = +process.env.PORT || 4700;
const PHOTOS = path.resolve(process.env.PHOTOS_DIR || './fotos');
const DATA = path.resolve(process.env.DATA_DIR || './data');
const TZ = process.env.TZ || 'America/Sao_Paulo';
const TRASH_DAYS = +process.env.TRASH_DAYS || 30;
const SCAN_MIN = +process.env.SCAN_INTERVAL_MIN || 30;
const PUB = path.join(__dirname, 'public');
const TRASH_DIR = path.join(PHOTOS, '.lixeira');
const TMP_DIR = path.join(PHOTOS, '.envios');
const THUMBS = path.join(DATA, 'miniaturas');
const PREVIEWS = path.join(DATA, 'previas');

sharp.cache(false);
sharp.concurrency(2);

const IMG = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.avif', '.tif', '.tiff', '.bmp']);
const VID = new Set(['.mp4', '.mov', '.m4v', '.3gp', '.webm', '.mkv', '.avi', '.mts']);
const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.heic': 'image/heic', '.heif': 'image/heif', '.avif': 'image/avif', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.3gp': 'video/3gpp', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mts': 'video/mp2t',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.map': 'application/json', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};
const BROWSER_IMG = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);

for (const d of [PHOTOS, DATA, THUMBS, PREVIEWS, TRASH_DIR, TMP_DIR]) fs.mkdirSync(d, { recursive: true });
// limpa envios que ficaram pela metade
for (const f of fs.readdirSync(TMP_DIR)) { try { fs.unlinkSync(path.join(TMP_DIR, f)); } catch { } }

// ---------------- banco ----------------
const db = new DatabaseSync(path.join(DATA, 'lumen.db'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS media(
  id INTEGER PRIMARY KEY,
  path TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  kind INTEGER NOT NULL,          -- 0 foto, 1 vídeo
  size INTEGER, mtime INTEGER,
  taken INTEGER,                  -- data/hora da foto (relógio local, gravado como UTC "ingênuo")
  width INTEGER, height INTEGER, duration REAL,
  hash TEXT, camera TEXT, lat REAL, lon REAL,
  fav INTEGER DEFAULT 0,
  trashed INTEGER,                -- quando foi para a lixeira (ms) ou NULL
  trash_from TEXT,                -- caminho original antes da lixeira
  added INTEGER,
  state INTEGER DEFAULT 0,        -- 0 a processar, 1 ok, -1 falhou
  device TEXT,
  hint INTEGER                    -- data informada no envio (ms UTC)
);
CREATE INDEX IF NOT EXISTS media_hash ON media(hash);
CREATE INDEX IF NOT EXISTS media_taken ON media(taken);
CREATE TABLE IF NOT EXISTS albums(id INTEGER PRIMARY KEY, name TEXT NOT NULL, created INTEGER, cover INTEGER);
CREATE TABLE IF NOT EXISTS album_items(album INTEGER, media INTEGER, added INTEGER, PRIMARY KEY(album, media));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, created INTEGER, agent TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  folder TEXT UNIQUE NOT NULL COLLATE NOCASE, admin INTEGER DEFAULT 0, created INTEGER);
`);
// colunas novas em bancos antigos
function addCol(table, col, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addCol('media', 'owner', 'INTEGER');
addCol('albums', 'owner', 'INTEGER');
addCol('sessions', 'user', 'INTEGER');
addCol('media', 'place', 'TEXT');
addCol('media', 'place_area', 'TEXT');
addCol('media', 'dhash', 'TEXT');
db.exec(`CREATE INDEX IF NOT EXISTS media_owner ON media(owner, taken); DELETE FROM sessions WHERE user IS NULL;`);
// índices para as telas e para o trabalho em segundo plano
db.exec(`CREATE INDEX IF NOT EXISTS media_state ON media(state);
  CREATE INDEX IF NOT EXISTS media_place ON media(owner, place);
  CREATE INDEX IF NOT EXISTS album_items_media ON album_items(media);`);
db.exec('PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16000;');
// o SQLite revê as estatísticas dos índices para escolher o caminho mais rápido
const optimize = () => { try { db.exec('PRAGMA optimize'); } catch { } };
setTimeout(optimize, 60000);
setInterval(optimize, 24 * 3600000);
const q = {};
function st(sql) { return q[sql] || (q[sql] = db.prepare(sql)); }
let rev = Date.now();
function bump() { rev++; }
// mudanças só da análise (categorias, rostos, lugares, repetidas): não mexem na lista de fotos,
// então a linha do tempo não precisa recarregar por causa delas
let arev = Date.now();
function bumpAI() { arev++; }
const aiRev = () => rev + '.' + arev;

// ---------------- datas ----------------
const dtf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** ms UTC real → relógio local gravado como UTC */
function toWall(ms) {
  const p = {};
  for (const x of dtf.formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) + (ms % 1000);
}
function okDate(y, mo, d, h = 0, mi = 0, s = 0) {
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  return Date.UTC(y, mo - 1, d, h, mi, s);
}
/** "2024:11:03 14:22:10" → ms ingênuo */
function exifDate(v) {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v) ? null : v.getTime();
  const m = String(v).match(/(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/);
  if (!m) return null;
  return okDate(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0));
}
function nameDate(name) {
  let m = name.match(/(?:^|\D)((?:19|20)\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[-_ T.]?(\d{2})[-_.:h]?(\d{2})[-_.:m]?(\d{2})(?!\d{3,})/);
  if (m) { const t = okDate(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]); if (t) return t; }
  m = name.match(/(?:^|\D)((?:19|20)\d{2})[-_]?(\d{2})[-_]?(\d{2})(?:\D|$)/);
  if (m) { const t = okDate(+m[1], +m[2], +m[3], 12, 0, 0); if (t) return t; }
  return null;
}

// ---------------- utilidades ----------------
function rel(abs) { return path.relative(PHOTOS, abs).split(path.sep).join('/'); }
function abs(r) { return path.join(PHOTOS, ...r.split('/')); }
function kindOf(name) { const e = path.extname(name).toLowerCase(); return IMG.has(e) ? 0 : VID.has(e) ? 1 : -1; }
function thumbPath(id) { return path.join(THUMBS, String(id % 256), id + '.webp'); }
function previewPath(id) { return path.join(PREVIEWS, String(id % 256), id + '.jpg'); }
function safeName(n) {
  n = path.basename(String(n || '').replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '_').trim();
  if (!n || n === '.' || n === '..') n = 'arquivo';
  if (n.startsWith('.')) n = '_' + n.slice(1);
  return n.slice(0, 180);
}
async function uniquePath(dir, name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 1; ; i++) {
    const p = path.join(dir, i === 1 ? name : `${base} (${i})${ext}`);
    try { await fsp.access(p); } catch { return p; }
  }
}
async function moveFile(from, to) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try { await fsp.rename(from, to); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fsp.copyFile(from, to);
    await fsp.unlink(from);
  }
}
function sha1File(p) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(p).on('data', d => h.update(d)).on('error', rej).on('end', () => res(h.digest('hex')));
  });
}
function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    let killed = false;
    const t = setTimeout(() => { killed = true; p.kill('SIGKILL'); }, opts.timeout || 60000);
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => err.push(d));
    p.on('error', e => { clearTimeout(t); rej(e); });
    p.on('close', code => {
      clearTimeout(t);
      if (code === 0 && !killed) res(Buffer.concat(out));
      else rej(new Error(`${cmd} saiu com ${killed ? 'tempo esgotado' : code}: ${Buffer.concat(err).toString().slice(-300)}`));
    });
  });
}
const tmpName = () => path.join(TMP_DIR, crypto.randomBytes(8).toString('hex'));

// ---------------- leitura de metadados e miniaturas ----------------
/** Abre a imagem no sharp; HEIC que o sharp não lê é convertido antes com heif-convert. */
async function imageSource(file) {
  try {
    const m = await sharp(file, { failOn: 'none' }).metadata();
    if (m.width) return { src: file, meta: m, tmp: null };
  } catch { }
  const ext = path.extname(file).toLowerCase();
  if (ext === '.heic' || ext === '.heif') {
    const out = tmpName() + '.jpg';
    try {
      await run('heif-convert', ['-q', '90', file, out], { timeout: 120000 });
    } catch {
      await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-frames:v', '1', out], { timeout: 120000 });
    }
    const m = await sharp(out).metadata();
    return { src: out, meta: m, tmp: out };
  }
  throw new Error('formato de imagem não reconhecido');
}

async function probeVideo(file) {
  const j = JSON.parse((await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 30000 })).toString());
  const v = (j.streams || []).find(s => s.codec_type === 'video') || {};
  let w = v.width || 0, h = v.height || 0;
  let rot = +(v.tags && v.tags.rotate) || 0;
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rot = +sd.rotation;
  if (Math.abs(rot) % 180 === 90) [w, h] = [h, w];
  const tags = Object.assign({}, j.format && j.format.tags, v.tags);
  let taken = null;
  const ct = tags.creation_time || tags['com.apple.quicktime.creationdate'];
  if (ct) { const t = Date.parse(ct); if (!isNaN(t) && t > Date.UTC(1971, 0, 1)) taken = toWall(t); }
  let lat = null, lon = null;
  const loc = tags.location || tags['com.apple.quicktime.location.ISO6709'];
  if (loc) { const m = String(loc).match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/); if (m) { lat = +m[1]; lon = +m[2]; } }
  const camera = [tags['com.android.manufacturer'] || tags['com.apple.quicktime.make'], tags['com.android.model'] || tags['com.apple.quicktime.model']].filter(Boolean).join(' ') || null;
  return { width: w, height: h, duration: +(j.format && j.format.duration) || +v.duration || 0, taken, lat, lon, camera };
}

async function videoFrame(file, dur, width) {
  const at = dur > 2 ? 1 : 0;
  return run('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '3', 'pipe:1'], { timeout: 60000 });
}

async function processMedia(row) {
  const file = abs(row.path);
  const upd = { width: null, height: null, duration: null, camera: null, lat: null, lon: null, taken: null };
  let exifTaken = null;
  const tp = thumbPath(row.id);
  await fsp.mkdir(path.dirname(tp), { recursive: true });
  if (row.kind === 0) {
    try {
      const ex = await exifr.parse(file, { reviveValues: false, translateValues: false, pick: ['DateTimeOriginal', 'CreateDate', 'DateTimeDigitized', 'Make', 'Model'] });
      if (ex) {
        exifTaken = exifDate(ex.DateTimeOriginal) || exifDate(ex.CreateDate) || exifDate(ex.DateTimeDigitized);
        const cam = [ex.Make, ex.Model].filter(Boolean).map(s => String(s).trim());
        if (cam.length === 2 && cam[1].toLowerCase().startsWith(cam[0].toLowerCase())) cam.shift();
        upd.camera = cam.join(' ') || null;
      }
    } catch { }
    try {
      const g = await exifr.gps(file);
      if (g && isFinite(g.latitude) && isFinite(g.longitude) && (g.latitude || g.longitude)) { upd.lat = g.latitude; upd.lon = g.longitude; }
    } catch { }
    const s = await imageSource(file);
    try {
      const o = s.meta.autoOrient || s.meta;
      upd.width = o.width; upd.height = o.height;
      await sharp(s.src, { failOn: 'none', animated: false }).rotate()
        .resize(360, 360, { fit: 'outside', withoutEnlargement: true })
        .webp({ quality: 72 }).toFile(tp);
    } finally { if (s.tmp) fsp.unlink(s.tmp).catch(() => { }); }
  } else {
    const v = await probeVideo(file);
    Object.assign(upd, { width: v.width, height: v.height, duration: v.duration, camera: v.camera, lat: v.lat, lon: v.lon });
    exifTaken = v.taken;
    try {
      const frame = await videoFrame(file, v.duration, 720);
      await sharp(frame).resize(360, 360, { fit: 'outside', withoutEnlargement: true }).webp({ quality: 72 }).toFile(tp);
    } catch (e) {
      // vídeo sem imagem legível: miniatura neutra
      await sharp({ create: { width: 360, height: 360, channels: 3, background: '#1d2330' } }).webp().toFile(tp);
    }
  }
  upd.taken = exifTaken || (row.hint ? toWall(row.hint) : null) || nameDate(row.name) || toWall(row.mtime);
  const hash = row.hash || await sha1File(file);
  st(`UPDATE media SET width=?,height=?,duration=?,camera=?,lat=?,lon=?,taken=?,hash=?,state=1 WHERE id=?`)
    .run(upd.width, upd.height, upd.duration, upd.camera, upd.lat, upd.lon, upd.taken, hash, row.id);
  bump();
}

// fila de processamento: no máximo 2 ao mesmo tempo (o Pi agradece)
const inflight = new Map();
let running = 0;
const waiters = [];
async function slot() { if (running < 2) { running++; return; } await new Promise(r => waiters.push(r)); running++; }
function release() { running--; const w = waiters.shift(); if (w) w(); }
function ensure(id) {
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const row = st('SELECT * FROM media WHERE id=?').get(id);
    if (!row || row.state !== 0) return row;
    await slot();
    try { await processMedia(row); }
    catch (e) {
      console.log('falhou ao processar', row.path, '-', e.message);
      st('UPDATE media SET state=-1, taken=COALESCE(taken,?) WHERE id=?').run(nameDate(row.name) || toWall(row.mtime), id);
      bump();
    } finally { release(); }
    return st('SELECT * FROM media WHERE id=?').get(id);
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}
let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (; ;) {
      const rows = st('SELECT id FROM media WHERE state=0 ORDER BY added DESC LIMIT 20').all();
      if (!rows.length) break;
      await Promise.all(rows.map(r => ensure(r.id)));
    }
  } finally { pumping = false; }
  if (typeof smart !== 'undefined') { fillPlaces(); dupes.work(); smart.work(); faces.work(); }
}

// ---------------- varredura da pasta ----------------
let scanning = false, lastScan = 0;
function insertFile(r, statInfo, extra = {}) {
  const name = path.basename(r);
  const res = st(`INSERT INTO media(path,name,kind,size,mtime,taken,added,state,device,hint,hash,owner) VALUES(?,?,?,?,?,?,?,0,?,?,?,?)`)
    .run(r, name, kindOf(name), statInfo.size, Math.round(statInfo.mtimeMs), extra.taken || nameDate(name) || toWall(statInfo.mtimeMs), Date.now(), extra.device || null, extra.hint || null, extra.hash || null, extra.owner || ownerOf(r));
  bump();
  return Number(res.lastInsertRowid);
}
async function scan() {
  if (scanning) return;
  scanning = true;
  const t0 = Date.now();
  let added = 0, removed = 0, changed = 0;
  try {
    const known = new Map();
    for (const r of st('SELECT id,path,size,mtime,trashed FROM media').all()) known.set(r.path, r);
    const seen = new Set();
    const walk = async (dir) => {
      let ents;
      try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.name.startsWith('.') || e.name.startsWith('@')) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { await walk(p); continue; }
        if (!e.isFile() || kindOf(e.name) < 0) continue;
        const r = rel(p);
        seen.add(r);
        let s;
        try { s = await fsp.stat(p); } catch { continue; }
        if (s.size === 0) continue;
        const k = known.get(r);
        if (!k) { insertFile(r, s); added++; }
        else if (k.size !== s.size || Math.abs(k.mtime - s.mtimeMs) > 2000) {
          st('UPDATE media SET size=?,mtime=?,hash=NULL,dhash=NULL,state=0 WHERE id=?').run(s.size, Math.round(s.mtimeMs), k.id);
          fsp.unlink(previewPath(k.id)).catch(() => { });
          changed++;
        }
      }
    };
    await walk(PHOTOS);
    for (const [r, k] of known) {
      if (seen.has(r)) continue;
      if (k.trashed) continue; // está na lixeira (o caminho aponta para .lixeira)
      removeRow(k.id);
      removed++;
    }
    if (added || removed || changed) bump();
  } finally {
    scanning = false;
    lastScan = Date.now();
    console.log(`varredura: +${added} -${removed} ~${changed} em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    pump();
  }
}
function removeRow(id) {
  st('DELETE FROM media WHERE id=?').run(id);
  if (typeof smart !== 'undefined') { smart.forgetMedia(id); faces.forgetMedia(id); }
  st('DELETE FROM album_items WHERE media=?').run(id);
  st('UPDATE albums SET cover=NULL WHERE cover=?').run(id);
  fsp.unlink(thumbPath(id)).catch(() => { });
  fsp.unlink(previewPath(id)).catch(() => { });
  bump();
}

// ---------------- lixeira ----------------
async function trash(ids) {
  let n = 0;
  for (const id of ids) {
    const row = st('SELECT * FROM media WHERE id=? AND trashed IS NULL').get(id);
    if (!row) continue;
    const dest = await uniquePath(path.join(TRASH_DIR, path.dirname(row.path)), row.name);
    try { await moveFile(abs(row.path), dest); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    st('UPDATE media SET trashed=?, trash_from=?, path=? WHERE id=?').run(Date.now(), row.path, rel(dest), id);
    n++;
  }
  bump();
  return n;
}
async function restore(ids) {
  let n = 0;
  for (const id of ids) {
    const row = st('SELECT * FROM media WHERE id=? AND trashed IS NOT NULL').get(id);
    if (!row) continue;
    const orig = abs(row.trash_from || row.name);
    const dest = await uniquePath(path.dirname(orig), path.basename(orig));
    await moveFile(abs(row.path), dest);
    st('UPDATE media SET trashed=NULL, trash_from=NULL, path=? WHERE id=?').run(rel(dest), id);
    n++;
  }
  bump();
  return n;
}
async function purge(ids) {
  let n = 0;
  for (const id of ids) {
    const row = st('SELECT * FROM media WHERE id=? AND trashed IS NOT NULL').get(id);
    if (!row) continue;
    await fsp.unlink(abs(row.path)).catch(() => { });
    removeRow(id);
    n++;
  }
  return n;
}
async function autoEmptyTrash() {
  const old = st('SELECT id FROM media WHERE trashed IS NOT NULL AND trashed < ?').all(Date.now() - TRASH_DAYS * 86400000);
  if (old.length) { await purge(old.map(r => r.id)); console.log(`lixeira: ${old.length} apagados de vez`); }
}

// ---------------- recebimento de arquivos ----------------
function monthDir(base, wall) {
  const d = new Date(wall);
  return path.join(PHOTOS, ...base, String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0'));
}
/**
 * Grava um arquivo recebido. Se já existe uma foto igual (mesmo hash), descarta e devolve a existente.
 * opts: { name, hint (ms UTC), device, folder: [...] }
 */
async function acceptFile(tmp, hash, size, opts) {
  const dup = st('SELECT id, trashed FROM media WHERE hash=? AND owner=? LIMIT 1').get(hash, opts.user.id);
  if (dup) { await fsp.unlink(tmp).catch(() => { }); return { id: dup.id, dup: true }; }
  const name = safeName(opts.name);
  if (kindOf(name) < 0) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(415, 'Esse tipo de arquivo não é foto nem vídeo'); }
  const wall = opts.hint ? toWall(opts.hint) : (nameDate(name) || toWall(Date.now()));
  const dest = await uniquePath(monthDir([opts.user.folder, ...opts.folder], wall), name);
  await moveFile(tmp, dest);
  if (opts.hint) { const t = new Date(opts.hint); await fsp.utimes(dest, t, t).catch(() => { }); }
  const s = await fsp.stat(dest);
  const id = insertFile(rel(dest), s, { hint: opts.hint, device: opts.device, hash, taken: wall, owner: opts.user.id });
  ensure(id).then(() => bump());
  return { id, dup: false };
}

/** Recebe o corpo cru (app Android) já calculando o hash. */
function receiveRaw(req) {
  return new Promise((res, rej) => {
    const tmp = tmpName();
    const out = fs.createWriteStream(tmp);
    const h = crypto.createHash('sha1');
    let size = 0, failed = false;
    const fail = (e) => { if (failed) return; failed = true; out.destroy(); fsp.unlink(tmp).catch(() => { }); rej(e); };
    req.on('data', d => { h.update(d); size += d.length; });
    req.on('aborted', () => fail(new Error('envio interrompido')));
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => { if (!failed) res({ tmp, hash: h.digest('hex'), size }); });
    req.pipe(out);
  });
}

// ---------------- usuários e sessão ----------------
// Cada usuário tem uma pasta própria dentro de Fotos (Fotos/<Nome>) e só vê o que é dele.
// Arquivos fora das pastas de usuário ficam com o administrador.
let usersByFolder = new Map(), adminId = null;
function loadUsers() {
  const us = st('SELECT * FROM users').all();
  usersByFolder = new Map(us.map(u => [u.folder.toLowerCase(), u]));
  const a = us.find(u => u.admin);
  adminId = a ? a.id : null;
  if (adminId) {
    st('UPDATE media SET owner=? WHERE owner IS NULL').run(adminId);
    st('UPDATE albums SET owner=? WHERE owner IS NULL').run(adminId);
  }
}
function ownerOf(r) {
  let p = r.startsWith('.lixeira/') ? r.slice(9) : r;
  const i = p.indexOf('/');
  const u = i > 0 ? usersByFolder.get(p.slice(0, i).toLowerCase()) : null;
  return u ? u.id : adminId;
}
function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function checkPass(pw, stored) {
  const [s, h] = String(stored || '').split(':');
  if (!s || !h) return false;
  const x = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32), y = Buffer.from(h, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function cookies(req) {
  const o = {};
  for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return o;
}
function tokenOf(req, url) {
  const a = req.headers.authorization || '';
  if (a.startsWith('Bearer ')) return a.slice(7).trim();
  return cookies(req).lumen || url.searchParams.get('k') || '';
}
function userOf(req, url) {
  const t = tokenOf(req, url);
  if (!t) return null;
  return st('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=?').get(t) || null;
}
function publicUser(u) { return u && { id: u.id, name: u.name, login: u.login, admin: !!u.admin, folder: u.folder }; }
function newSession(res, req, user) {
  const t = crypto.randomBytes(24).toString('base64url');
  st('INSERT INTO sessions(token,created,agent,user) VALUES(?,?,?,?)').run(t, Date.now(), String(req.headers['user-agent'] || '').slice(0, 200), user.id);
  send(res, 200, { ok: true, token: t, user: publicUser(user) }, { 'Set-Cookie': `lumen=${t}; Path=/; Max-Age=315360000; HttpOnly; SameSite=Lax` });
}
function cleanLogin(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').slice(0, 40); }
function folderFor(name) {
  let f = safeName(String(name || '').trim()).replace(/[\/\\]/g, '_').slice(0, 60) || 'Usuario';
  let k = f, i = 2;
  while (st('SELECT 1 FROM users WHERE folder=? COLLATE NOCASE').get(k)) k = `${f} ${i++}`;
  return k;
}
function createUser({ name, login, password }, admin) {
  name = String(name || '').trim().slice(0, 60);
  login = cleanLogin(login || name);
  if (!name) throw httpErr(400, 'Escreva o nome');
  if (!login) throw httpErr(400, 'Escreva o usuário');
  if (String(password || '').length < 4) throw httpErr(400, 'A senha precisa ter pelo menos 4 caracteres');
  if (st('SELECT 1 FROM users WHERE login=?').get(login)) throw httpErr(409, 'Já existe alguém com esse usuário');
  const folder = folderFor(name);
  const id = Number(st('INSERT INTO users(name,login,pass,folder,admin,created) VALUES(?,?,?,?,?,?)').run(name, login, hashPass(password), folder, admin ? 1 : 0, Date.now()).lastInsertRowid);
  fs.mkdirSync(path.join(PHOTOS, folder), { recursive: true });
  loadUsers();
  // fotos que já estavam numa pasta com esse nome passam a ser dele
  const like = folder.replace(/[\\%_]/g, '\\$&');
  st(`UPDATE media SET owner=? WHERE path LIKE ? ESCAPE '\\' OR trash_from LIKE ? ESCAPE '\\'`).run(id, like + '/%', like + '/%');
  bump();
  return st('SELECT * FROM users WHERE id=?').get(id);
}

// ---------------- HTTP ----------------
function httpErr(code, msg) { const e = new Error(msg); e.status = code; return e; }
/** Resposta JSON. Em GET: ETag (o navegador recebe "nada mudou" sem baixar de novo) e gzip quando compensa. */
function send(res, code, body, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const req = res.req;
  const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers);
  if (req && req.method === 'GET' && code === 200 && !h['Cache-Control']) {
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 20) + '"';
    h.ETag = etag;
    h['Cache-Control'] = 'private, no-cache';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  }
  if (req && buf.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    h['Content-Encoding'] = 'gzip';
    h.Vary = 'Accept-Encoding';
    zlib.gzip(buf, { level: 5 }, (err, gz) => {
      if (err) { delete h['Content-Encoding']; gz = buf; }
      h['Content-Length'] = gz.length;
      res.writeHead(code, h);
      res.end(gz);
    });
    return;
  }
  h['Content-Length'] = buf.length;
  res.writeHead(code, h);
  res.end(buf);
}
async function readJson(req, limit = 4 << 20) {
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw httpErr(413, 'corpo grande demais'); chunks.push(c); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw httpErr(400, 'JSON inválido'); }
}
function ids(body) { return (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger); }

async function sendFile(req, res, file, type, extra = {}) {
  let s;
  try { s = await fsp.stat(file); } catch { return send(res, 404, { error: 'arquivo não encontrado' }); }
  const etag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`;
  const h = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'ETag': etag, 'Last-Modified': s.mtime.toUTCString() }, extra);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  const range = req.headers.range;
  let start = 0, end = s.size - 1, code = 200;
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      if (m[1] === '' && m[2] !== '') { start = Math.max(0, s.size - +m[2]); }
      else { start = +m[1] || 0; if (m[2] !== '') end = Math.min(+m[2], s.size - 1); }
      if (start > end || start >= s.size) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); }
      code = 206;
      h['Content-Range'] = `bytes ${start}-${end}/${s.size}`;
    }
  }
  h['Content-Length'] = end - start + 1;
  res.writeHead(code, h);
  if (req.method === 'HEAD') return res.end();
  const rs = fs.createReadStream(file, { start, end });
  rs.on('error', () => res.destroy());
  res.on('close', () => rs.destroy());
  rs.pipe(res);
}

async function makePreview(row) {
  const pp = previewPath(row.id);
  try { await fsp.access(pp); return pp; } catch { }
  await fsp.mkdir(path.dirname(pp), { recursive: true });
  const tmp = pp + '.' + crypto.randomBytes(3).toString('hex');
  await slot();
  try {
    if (row.kind === 1) {
      const frame = await videoFrame(abs(row.path), row.duration || 0, 1600);
      await sharp(frame).jpeg({ quality: 82 }).toFile(tmp);
    } else {
      const s = await imageSource(abs(row.path));
      try {
        await sharp(s.src, { failOn: 'none', animated: false }).rotate()
          .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 84, mozjpeg: true }).toFile(tmp);
      } finally { if (s.tmp) fsp.unlink(s.tmp).catch(() => { }); }
    }
    await fsp.rename(tmp, pp);
  } finally { release(); fsp.unlink(tmp).catch(() => { }); }
  return pp;
}

const listCols = 'id,taken,kind,width,height,duration,fav';
function compact(rows) { return rows.map(r => [r.id, r.taken || 0, r.kind, r.width || 0, r.height || 0, r.duration ? Math.round(r.duration) : 0, r.fav ? 1 : 0]); }

function diskInfo() {
  try {
    const s = fs.statfsSync(PHOTOS);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch { return { free: 0, total: 0 }; }
}

const geo = require('./geo');
const memories = require('./memories');
/** descobre a cidade das fotos com GPS que ainda não têm lugar */
function fillPlaces() {
  if (!geo.ready()) return;
  const rows = st('SELECT id, lat, lon FROM media WHERE lat IS NOT NULL AND place IS NULL LIMIT 5000').all();
  for (const r of rows) {
    const p = geo.placeOf(r.lat, r.lon);
    st('UPDATE media SET place=?, place_area=? WHERE id=?').run(p ? p.key : '', p ? p.area : '', r.id);
  }
  if (rows.length) bumpAI();
}
const smart = require('./smart').init({
  db, st, DATA, thumbPath, bump: () => bumpAI(), log: (...a) => console.log(...a),
  mediaWithFaces: owner => faces.mediaWithFaces(owner),
  busy: () => !!st('SELECT 1 FROM media WHERE state=0 LIMIT 1').get(),
});

const dupes = require('./dupes').init({ st, thumbPath, sharp, bump: () => bumpAI(), log: (...a) => console.log(...a) });
const faces = require('./faces').init({
  db, st, DATA, bump: () => bumpAI(), log: (...a) => console.log(...a),
  busy: () => !!st('SELECT 1 FROM media WHERE state=0 LIMIT 1').get(),
  sourceFor: async (row) => { const s = await imageSource(abs(row.path)); return { path: s.src, tmp: !!s.tmp }; },
});

const routes = [];
function route(method, pattern, fn, open = false) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, fn, open });
}

function rowById(id, user) {
  const r = st('SELECT * FROM media WHERE id=? AND owner=?').get(+id, user.id);
  if (!r) throw httpErr(404, 'não encontrado');
  return r;
}
function own(user, list) { return list.filter(id => st('SELECT 1 FROM media WHERE id=? AND owner=?').get(id, user.id)); }
function ownAlbum(user, id) {
  const a = st('SELECT * FROM albums WHERE id=? AND owner=?').get(+id, user.id);
  if (!a) throw httpErr(404, 'álbum não existe');
  return a;
}
/** caminho mostrado ao usuário: sem a pasta dele na frente */
function showPath(user, p) { return p.startsWith(user.folder + '/') ? p.slice(user.folder.length + 1) : p; }
function adminOnly(user) { if (!user.admin) throw httpErr(403, 'Só o administrador pode fazer isso'); }
let loginFails = 0;

route('GET', '/api/auth', (req, res, p, url) => {
  const u = userOf(req, url);
  send(res, 200, { need: true, setup: !st('SELECT 1 FROM users LIMIT 1').get(), ok: !!u, user: publicUser(u) });
}, true);
// primeira vez: cria o administrador
route('POST', '/api/setup', async (req, res) => {
  if (st('SELECT 1 FROM users LIMIT 1').get()) throw httpErr(409, 'O administrador já foi criado');
  const u = createUser(await readJson(req), true);
  newSession(res, req, u);
}, true);
route('POST', '/api/login', async (req, res) => {
  const b = await readJson(req);
  const u = st('SELECT * FROM users WHERE login=?').get(cleanLogin(b.login));
  if (!u || !checkPass(b.password || '', u.pass)) {
    loginFails++;
    await new Promise(r => setTimeout(r, Math.min(5000, 600 + loginFails * 200)));
    throw httpErr(401, 'Usuário ou senha errados');
  }
  loginFails = 0;
  newSession(res, req, u);
}, true);
route('POST', '/api/logout', (req, res, p, url) => {
  st('DELETE FROM sessions WHERE token=?').run(tokenOf(req, url));
  send(res, 200, { ok: true }, { 'Set-Cookie': 'lumen=; Path=/; Max-Age=0' });
});
route('POST', '/api/me/password', async (req, res) => {
  const b = await readJson(req);
  if (!checkPass(b.current || '', req.user.pass)) throw httpErr(401, 'A senha atual está errada');
  if (String(b.password || '').length < 4) throw httpErr(400, 'A senha nova precisa ter pelo menos 4 caracteres');
  st('UPDATE users SET pass=? WHERE id=?').run(hashPass(b.password), req.user.id);
  send(res, 200, { ok: true });
});

// administração de usuários
route('GET', '/api/users', (req, res) => {
  adminOnly(req.user);
  const us = st(`SELECT u.id,u.name,u.login,u.folder,u.admin,u.created,
     (SELECT COUNT(*) FROM media m WHERE m.owner=u.id AND m.trashed IS NULL) n,
     (SELECT IFNULL(SUM(size),0) FROM media m WHERE m.owner=u.id) bytes,
     (SELECT MAX(created) FROM sessions s WHERE s.user=u.id) seen
     FROM users u ORDER BY u.admin DESC, u.name`).all();
  send(res, 200, { users: us.map(u => Object.assign(u, { admin: !!u.admin })) });
});
route('POST', '/api/users', async (req, res) => {
  adminOnly(req.user);
  const u = createUser(await readJson(req), false);
  send(res, 200, { ok: true, user: publicUser(u) });
});
route('PATCH', '/api/users/:id', async (req, res, p) => {
  adminOnly(req.user);
  const b = await readJson(req);
  const u = st('SELECT * FROM users WHERE id=?').get(+p.id);
  if (!u) throw httpErr(404, 'usuário não existe');
  if (b.name != null && String(b.name).trim()) st('UPDATE users SET name=? WHERE id=?').run(String(b.name).trim().slice(0, 60), u.id);
  if (b.password != null) {
    if (String(b.password).length < 4) throw httpErr(400, 'A senha precisa ter pelo menos 4 caracteres');
    st('UPDATE users SET pass=? WHERE id=?').run(hashPass(b.password), u.id);
    st('DELETE FROM sessions WHERE user=? AND token<>?').run(u.id, tokenOf(req, new URL(req.url, 'http://x')));
  }
  loadUsers();
  send(res, 200, { ok: true });
});
route('DELETE', '/api/users/:id', async (req, res, p, url) => {
  adminOnly(req.user);
  const u = st('SELECT * FROM users WHERE id=?').get(+p.id);
  if (!u) throw httpErr(404, 'usuário não existe');
  if (u.admin) throw httpErr(400, 'O administrador não pode ser apagado');
  const withFiles = url.searchParams.get('files') === '1';
  if (withFiles) {
    for (const r of st('SELECT id FROM media WHERE owner=?').all(u.id)) removeRow(r.id);
    await fsp.rm(path.join(PHOTOS, u.folder), { recursive: true, force: true });
    await fsp.rm(path.join(TRASH_DIR, u.folder), { recursive: true, force: true });
  } else {
    st('UPDATE media SET owner=? WHERE owner=?').run(adminId, u.id);
  }
  for (const a of st('SELECT id FROM albums WHERE owner=?').all(u.id)) st('DELETE FROM album_items WHERE album=?').run(a.id);
  st('DELETE FROM albums WHERE owner=?').run(u.id);
  st('DELETE FROM smart_cats WHERE owner=?').run(u.id);
  st('DELETE FROM smart_ex WHERE owner=?').run(u.id);
  faces.forgetOwner(u.id);
  st('DELETE FROM sessions WHERE user=?').run(u.id);
  st('DELETE FROM users WHERE id=?').run(u.id);
  loadUsers();
  bump();
  send(res, 200, { ok: true });
});

route('GET', '/api/media', (req, res, p, url) => {
  const sp = url.searchParams, U = req.user.id;
  let rows;
  if (sp.get('trash') === '1') rows = st(`SELECT ${listCols},trashed FROM media WHERE owner=? AND trashed IS NOT NULL ORDER BY trashed DESC`).all(U);
  else if (sp.get('album')) {
    ownAlbum(req.user, sp.get('album'));
    rows = st(`SELECT ${listCols.split(',').map(c => 'm.' + c).join(',')} FROM album_items a JOIN media m ON m.id=a.media WHERE a.album=? AND m.owner=? AND m.trashed IS NULL ORDER BY m.taken DESC`).all(+sp.get('album'), U);
  }
  else if (sp.get('smart')) {
    const list = smart.assign(U, aiRev()).get(sp.get('smart')) || [];
    const set = new Set(list);
    rows = st(`SELECT ${listCols} FROM media WHERE owner=? AND trashed IS NULL ORDER BY taken DESC, id DESC`).all(U).filter(r => set.has(r.id));
  }
  else if (sp.get('place')) {
    rows = st(`SELECT ${listCols} FROM media WHERE owner=? AND trashed IS NULL AND place=? ORDER BY taken DESC`).all(U, sp.get('place'));
  }
  else if (sp.get('ids')) {
    const want = sp.get('ids').split(',').map(Number).filter(Number.isInteger).slice(0, 500);
    const byId = new Map(want.length ? db.prepare(`SELECT ${listCols} FROM media WHERE owner=? AND trashed IS NULL AND id IN (${want.map(() => '?').join(',')})`).all(U, ...want).map(r => [r.id, r]) : []);
    rows = want.map(id => byId.get(id)).filter(Boolean);
  }
  else if (sp.get('person')) {
    rows = st(`SELECT DISTINCT ${listCols.split(',').map(c => 'm.' + c).join(',')} FROM faces f JOIN media m ON m.id=f.media
      WHERE f.person=? AND m.owner=? AND m.trashed IS NULL ORDER BY m.taken DESC`).all(+sp.get('person'), U);
  }
  else if (sp.get('folder') != null) {
    const f = sp.get('folder');
    rows = st(`SELECT ${listCols},path FROM media WHERE owner=? AND trashed IS NULL AND path LIKE ? ESCAPE '\\' ORDER BY taken DESC`).all(U, f.replace(/[\\%_]/g, '\\$&') + '/%')
      .filter(r => r.path.slice(f.length + 1).indexOf('/') < 0);
    if (f === '') rows = st(`SELECT ${listCols},path FROM media WHERE owner=? AND trashed IS NULL AND instr(path,'/')=0 ORDER BY taken DESC`).all(U);
  }
  else rows = st(`SELECT ${listCols} FROM media WHERE owner=? AND trashed IS NULL ORDER BY taken DESC, id DESC`).all(U);
  const items = compact(rows);
  if (sp.get('trash') === '1') rows.forEach((r, i) => items[i].push(r.trashed));
  send(res, 200, { rev, items });
});
route('GET', '/api/media/:id', (req, res, p) => {
  const r = rowById(p.id, req.user);
  const albums = st('SELECT a.id,a.name FROM album_items i JOIN albums a ON a.id=i.album WHERE i.media=? AND a.owner=?').all(r.id, req.user.id);
  const people = st('SELECT f.id face, p.id, p.name FROM faces f JOIN people p ON p.id=f.person WHERE f.media=? AND f.owner=?').all(r.id, req.user.id);
  send(res, 200, {
    id: r.id, name: r.name, path: showPath(req.user, r.trash_from || r.path), kind: r.kind, size: r.size, taken: r.taken, width: r.width, height: r.height,
    duration: r.duration, camera: r.camera, lat: r.lat, lon: r.lon, fav: !!r.fav, trashed: r.trashed, device: r.device, added: r.added,
    state: r.state, albums, people, place: r.place ? geo.labelOf(r.place) : null, placeKey: r.place || null, area: r.place_area || null, browser: BROWSER_IMG.has(path.extname(r.name).toLowerCase()),
  });
});
route('GET', '/api/thumb/:id', async (req, res, p) => {
  let r = rowById(p.id, req.user);
  if (r.state === 0) r = await ensure(r.id);
  const tp = thumbPath(r.id);
  // miniatura sumiu (ex.: backup restaurado sem as miniaturas): faz de novo
  if (r.state === 1 && !fs.existsSync(tp)) { st('UPDATE media SET state=0 WHERE id=?').run(r.id); r = await ensure(r.id); }
  if (!fs.existsSync(tp)) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#222833"/><text x="5" y="6.4" font-size="4" text-anchor="middle" fill="#7a8599">?</text></svg>`);
  }
  return sendFile(req, res, tp, 'image/webp', { 'Cache-Control': 'private, max-age=31536000, immutable' });
});
route('GET', '/api/preview/:id', async (req, res, p) => {
  const r = rowById(p.id, req.user);
  if (r.kind === 0 && r.name.toLowerCase().endsWith('.gif')) return sendFile(req, res, abs(r.path), 'image/gif', { 'Cache-Control': 'private, max-age=86400' });
  const pp = await makePreview(r);
  return sendFile(req, res, pp, 'image/jpeg', { 'Cache-Control': 'private, max-age=31536000, immutable' });
});
route('GET', '/api/original/:id', (req, res, p, url) => {
  const r = rowById(p.id, req.user);
  const ext = path.extname(r.name).toLowerCase();
  const h = { 'Cache-Control': 'private, max-age=86400' };
  if (url.searchParams.get('dl')) h['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`;
  return sendFile(req, res, abs(r.path), MIME[ext] || 'application/octet-stream', h);
});
route('POST', '/api/fav', async (req, res) => {
  const b = await readJson(req);
  const list = own(req.user, ids(b));
  for (const id of list) st('UPDATE media SET fav=? WHERE id=?').run(b.fav ? 1 : 0, id);
  bump();
  send(res, 200, { ok: true, n: list.length });
});
route('POST', '/api/trash', async (req, res) => send(res, 200, { ok: true, n: await trash(own(req.user, ids(await readJson(req)))) }));
route('POST', '/api/restore', async (req, res) => send(res, 200, { ok: true, n: await restore(own(req.user, ids(await readJson(req)))) }));
route('POST', '/api/purge', async (req, res) => send(res, 200, { ok: true, n: await purge(own(req.user, ids(await readJson(req)))) }));
route('POST', '/api/empty-trash', async (req, res) => {
  const all = st('SELECT id FROM media WHERE owner=? AND trashed IS NOT NULL').all(req.user.id).map(r => r.id);
  send(res, 200, { ok: true, n: await purge(all) });
});

route('GET', '/api/search', (req, res, p, url) => {
  const raw = (url.searchParams.get('q') || '').trim();
  if (!raw) return send(res, 200, { items: [] });
  const words = raw.split(/\s+/).slice(0, 5);
  const where = words.map(() => `(path LIKE ? ESCAPE '\\' OR IFNULL(camera,'') LIKE ? ESCAPE '\\' OR IFNULL(device,'') LIKE ? ESCAPE '\\' OR IFNULL(place,'') LIKE ? ESCAPE '\\' OR IFNULL(place_area,'') LIKE ? ESCAPE '\\')`).join(' AND ');
  const args = [];
  for (const w of words) { const x = '%' + w.replace(/[\\%_]/g, '\\$&') + '%'; args.push(x, x, x, x, x); }
  const rows = db.prepare(`SELECT ${listCols} FROM media WHERE owner=? AND trashed IS NULL AND ${where} ORDER BY taken DESC LIMIT 5000`).all(req.user.id, ...args);
  send(res, 200, { items: compact(rows) });
});

route('GET', '/api/folders', (req, res) => {
  const rows = st('SELECT id, path, taken FROM media WHERE owner=? AND trashed IS NULL ORDER BY taken DESC').all(req.user.id);
  const map = new Map();
  for (const r of rows) {
    const i = r.path.lastIndexOf('/');
    const f = i < 0 ? '' : r.path.slice(0, i);
    let o = map.get(f);
    if (!o) map.set(f, o = { path: f, label: f === req.user.folder ? '' : showPath(req.user, f), count: 0, cover: r.id, latest: r.taken });
    o.count++;
  }
  send(res, 200, { folders: [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true })) });
});

route('GET', '/api/albums', (req, res) => {
  const rows = st(`SELECT a.id,a.name,a.created,a.cover,
     (SELECT COUNT(*) FROM album_items i JOIN media m ON m.id=i.media WHERE i.album=a.id AND m.trashed IS NULL) AS count,
     (SELECT m.id FROM album_items i JOIN media m ON m.id=i.media WHERE i.album=a.id AND m.trashed IS NULL ORDER BY m.taken DESC LIMIT 1) AS latest
     FROM albums a WHERE a.owner=? ORDER BY a.created DESC`).all(req.user.id);
  send(res, 200, { albums: rows.map(r => ({ id: r.id, name: r.name, count: r.count, cover: r.cover || r.latest || null })) });
});
route('POST', '/api/albums', async (req, res) => {
  const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 120) || 'Álbum sem nome';
  const id = Number(st('INSERT INTO albums(name,created,owner) VALUES(?,?,?)').run(name, Date.now(), req.user.id).lastInsertRowid);
  for (const m of own(req.user, ids(b))) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(id, m, Date.now());
  bump();
  send(res, 200, { ok: true, id });
});
route('PATCH', '/api/albums/:id', async (req, res, p) => {
  const a = ownAlbum(req.user, p.id);
  const b = await readJson(req);
  if (b.name != null) st('UPDATE albums SET name=? WHERE id=?').run(String(b.name).trim().slice(0, 120) || 'Álbum sem nome', a.id);
  if (b.cover !== undefined) st('UPDATE albums SET cover=? WHERE id=?').run(b.cover == null ? null : (own(req.user, [+b.cover])[0] || null), a.id);
  bump();
  send(res, 200, { ok: true });
});
route('DELETE', '/api/albums/:id', (req, res, p) => {
  const a = ownAlbum(req.user, p.id);
  st('DELETE FROM album_items WHERE album=?').run(a.id);
  st('DELETE FROM albums WHERE id=?').run(a.id);
  bump();
  send(res, 200, { ok: true });
});
route('POST', '/api/albums/:id/add', async (req, res, p) => {
  const a = ownAlbum(req.user, p.id);
  const list = own(req.user, ids(await readJson(req)));
  for (const m of list) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(a.id, m, Date.now());
  bump();
  send(res, 200, { ok: true, n: list.length });
});
route('POST', '/api/albums/:id/remove', async (req, res, p) => {
  const a = ownAlbum(req.user, p.id);
  const list = ids(await readJson(req));
  for (const m of list) st('DELETE FROM album_items WHERE album=? AND media=?').run(a.id, m);
  bump();
  send(res, 200, { ok: true, n: list.length });
});

// envio pelo navegador (vários arquivos, multipart)
route('POST', '/api/upload', (req, res) => new Promise((resolve, reject) => {
  let bb;
  try { bb = Busboy({ headers: req.headers, limits: { fileSize: 20 * 1024 ** 3 } }); } catch { return reject(httpErr(400, 'envio inválido')); }
  const fields = {};
  const jobs = [];
  bb.on('field', (k, v) => { fields[k] = v; });
  bb.on('file', (field, stream, info) => {
    const tmp = tmpName();
    const h = crypto.createHash('sha1');
    let size = 0;
    const out = fs.createWriteStream(tmp);
    stream.on('data', d => { h.update(d); size += d.length; });
    const done = new Promise((ok, bad) => { out.on('finish', ok); out.on('error', bad); stream.on('error', bad); });
    stream.pipe(out);
    const name = info.filename;
    jobs.push(done.then(async () => {
      const lm = +fields['lm:' + name] || +fields.lastModified || 0;
      try { return Object.assign({ name }, await acceptFile(tmp, h.digest('hex'), size, { user: req.user, name, hint: lm > 0 ? lm : null, folder: ['Enviadas'] })); }
      catch (e) { return { name, error: e.message }; }
    }, (e) => { fsp.unlink(tmp).catch(() => { }); return { name, error: e.message }; }));
  });
  bb.on('error', e => reject(httpErr(400, e.message)));
  bb.on('close', async () => {
    try { const results = await Promise.all(jobs); send(res, 200, { ok: true, results }); resolve(); }
    catch (e) { reject(e); }
  });
  req.pipe(bb);
}));

// backup do app Android: corpo cru, dados nos cabeçalhos
route('PUT', '/api/backup', async (req, res) => {
  const name = decodeURIComponent(String(req.headers['x-name'] || 'foto.jpg'));
  const device = decodeURIComponent(String(req.headers['x-device'] || 'Celular')).replace(/[\/\\]/g, '-').slice(0, 60) || 'Celular';
  const hint = +req.headers['x-taken'] || 0;
  const want = String(req.headers['x-hash'] || '').toLowerCase();
  if (want) {
    const dup = st('SELECT id FROM media WHERE hash=? AND owner=? LIMIT 1').get(want, req.user.id);
    if (dup) { req.resume(); return send(res, 200, { ok: true, id: dup.id, dup: true }); }
  }
  const { tmp, hash, size } = await receiveRaw(req);
  const expect = +req.headers['x-size'] || 0;
  if (expect && expect !== size) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(400, 'arquivo chegou incompleto'); }
  if (want && want !== hash) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(400, 'arquivo chegou diferente (hash não confere)'); }
  const r = await acceptFile(tmp, hash, size, { user: req.user, name, hint: hint > 0 ? hint : null, device, folder: ['Celular', safeName(device)] });
  send(res, 200, Object.assign({ ok: true, hash }, r));
});
route('POST', '/api/check', async (req, res) => {
  const b = await readJson(req);
  const list = (Array.isArray(b.hashes) ? b.hashes : []).map(h => String(h).toLowerCase()).slice(0, 5000);
  const have = list.filter(h => st('SELECT 1 FROM media WHERE hash=? AND owner=? LIMIT 1').get(h, req.user.id));
  send(res, 200, { have });
});

/** Para o celular liberar espaço: só confirma o que está mesmo guardado (fora da lixeira, arquivo inteiro no disco). */
route('POST', '/api/verify', async (req, res) => {
  const b = await readJson(req);
  const list = (Array.isArray(b.hashes) ? b.hashes : []).map(h => String(h).toLowerCase()).slice(0, 2000);
  const safe = [];
  for (const h of list) {
    const r = st('SELECT path, size FROM media WHERE hash=? AND owner=? AND trashed IS NULL ORDER BY id LIMIT 1').get(h, req.user.id);
    if (!r) continue;
    try { const f = fs.statSync(abs(r.path)); if (f.isFile() && f.size > 0 && f.size === r.size) safe.push(h); } catch { }
  }
  send(res, 200, { safe });
});

route('GET', '/api/stats', (req, res) => {
  const U = req.user.id;
  const c = st(`SELECT
     SUM(CASE WHEN kind=0 AND trashed IS NULL THEN 1 ELSE 0 END) photos,
     SUM(CASE WHEN kind=1 AND trashed IS NULL THEN 1 ELSE 0 END) videos,
     SUM(CASE WHEN trashed IS NULL THEN size ELSE 0 END) bytes,
     SUM(CASE WHEN trashed IS NOT NULL THEN 1 ELSE 0 END) trash,
     SUM(CASE WHEN state=0 THEN 1 ELSE 0 END) pending,
     SUM(CASE WHEN state=-1 THEN 1 ELSE 0 END) failed
     FROM media WHERE owner=?`).get(U);
  const devices = st(`SELECT device, COUNT(*) n, MAX(added) last FROM media WHERE owner=? AND device IS NOT NULL GROUP BY device ORDER BY last DESC`).all(U);
  send(res, 200, Object.assign({ rev, arev, scanning, lastScan, trashDays: TRASH_DAYS, disk: diskInfo(), devices, user: publicUser(req.user) }, c));
});
route('POST', '/api/rescan', (req, res) => { scan(); send(res, 200, { ok: true }); });

// ---------------- rostos e pessoas ----------------
route('GET', '/api/people', (req, res, p, url) => {
  const U = req.user.id;
  const people = faces.list(U, url.searchParams.get('all') === '1');
  send(res, 200, Object.assign({ status: faces.F.status, error: faces.F.error, people }, faces.counts(U)));
});
route('GET', '/api/places', (req, res) => {
  const rows = st(`SELECT place, COUNT(*) n, MAX(id) cover, AVG(lat) lat, AVG(lon) lon, MAX(taken) last FROM media
    WHERE owner=? AND trashed IS NULL AND place IS NOT NULL AND place<>'' GROUP BY place ORDER BY n DESC`).all(req.user.id);
  const total = st(`SELECT COUNT(*) n FROM media WHERE owner=? AND trashed IS NULL AND lat IS NOT NULL`).get(req.user.id).n;
  send(res, 200, { ready: geo.ready(), total, places: rows.map(r => {
    const [cc, state, city] = r.place.split('|');
    return { key: r.place, label: geo.labelOf(r.place), city, state, cc, n: r.n, cover: r.cover, lat: r.lat, lon: r.lon, last: r.last };
  }) });
});
// ---------------- fotos repetidas ----------------
route('GET', '/api/dupes', (req, res) => {
  const g = dupes.groups(req.user.id);
  send(res, 200, { groups: g, extra: g.reduce((n, x) => n + x.items.length - 1, 0), waiting: dupes.waiting(req.user.id) });
});
/** apaga (manda para a lixeira) as repetidas, deixando uma. A que fica herda os álbuns e o favorito. */
route('POST', '/api/dupes/clean', async (req, res) => {
  const b = await readJson(req);
  const list = dupes.validate(req.user.id, Array.isArray(b.groups) ? b.groups : []);
  let n = 0;
  for (const { keep, remove } of list) {
    for (const id of remove) {
      for (const a of st('SELECT album FROM album_items WHERE media=?').all(id)) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(a.album, keep, Date.now());
      st('UPDATE albums SET cover=? WHERE cover=?').run(keep, id);
      if (st('SELECT fav FROM media WHERE id=?').get(id).fav) st('UPDATE media SET fav=1 WHERE id=?').run(keep);
    }
    n += await trash(remove);
  }
  send(res, 200, { ok: true, n });
});
route('GET', '/api/memories', (req, res, p, url) => {
  const U = req.user.id;
  // trabalho, documentos e prints não entram nas lembranças
  const cats = smart.assign(U, aiRev());
  const exclude = new Set([...(cats.get('trabalho') || []), ...(cats.get('documentos') || []), ...(cats.get('prints') || [])]);
  const nowWall = Date.now() - new Date().getTimezoneOffset() * 60000;
  send(res, 200, { memories: memories.build({ st, owner: U, exclude, nowWall: toWall(Date.now()) || nowWall, lang: url.searchParams.get('lang') }) });
});
route('POST', '/api/people/rescan', (req, res) => send(res, 200, { ok: true, n: faces.rescan(req.user.id) }));
route('POST', '/api/smart/rescan', (req, res) => send(res, 200, { ok: true, n: smart.rescan() }));
route('GET', '/api/face/:id', (req, res, p) => {
  const f = st('SELECT id FROM faces WHERE id=? AND owner=?').get(+p.id, req.user.id);
  if (!f) throw httpErr(404, 'não encontrado');
  return sendFile(req, res, faces.cropPath(f.id), 'image/webp', { 'Cache-Control': 'private, max-age=31536000, immutable' });
});
route('PATCH', '/api/people/:id', async (req, res, p) => {
  const b = await readJson(req);
  const pe = st('SELECT * FROM people WHERE id=? AND owner=?').get(+p.id, req.user.id);
  if (!pe) throw httpErr(404, 'pessoa não existe');
  if (b.name !== undefined) {
    const name = String(b.name || '').trim().slice(0, 60) || null;
    // já existe alguém com esse nome? junta as duas
    const same = name && st('SELECT id FROM people WHERE owner=? AND name=? COLLATE NOCASE AND id<>?').get(req.user.id, name, pe.id);
    if (same) faces.merge(req.user.id, [same.id, pe.id]);
    else st('UPDATE people SET name=? WHERE id=?').run(name, pe.id);
    bump();
    return send(res, 200, { ok: true, id: same ? same.id : pe.id, merged: !!same });
  }
  if (b.hidden !== undefined) st('UPDATE people SET hidden=? WHERE id=?').run(b.hidden ? 1 : 0, pe.id);
  if (b.cover !== undefined) {
    const f = st('SELECT id FROM faces WHERE media=? AND person=?').get(+b.cover, pe.id);
    if (f) st('UPDATE people SET cover=? WHERE id=?').run(f.id, pe.id);
  }
  bump();
  send(res, 200, { ok: true, id: pe.id });
});
route('POST', '/api/people/merge', async (req, res) => {
  const list = ids(await readJson(req));
  if (list.length < 2) throw httpErr(400, 'escolha duas pessoas');
  faces.merge(req.user.id, list);
  send(res, 200, { ok: true, id: list[0] });
});
// "não é esta pessoa": tira os rostos dela dessas fotos
route('POST', '/api/people/:id/remove', async (req, res, p) => {
  const media = ids(await readJson(req));
  const fl = media.flatMap(m => st('SELECT id FROM faces WHERE media=? AND person=? AND owner=?').all(m, +p.id, req.user.id).map(r => r.id));
  faces.detach(req.user.id, fl);
  send(res, 200, { ok: true, n: fl.length });
});

// ---------------- separação automática (IA) ----------------
route('GET', '/api/smart', (req, res) => {
  const U = req.user.id;
  const map = smart.assign(U, aiRev());
  const cats = smart.cats(U).map(c => {
    const ids = map.get(c.key) || [];
    return Object.assign(c, { count: ids.length, cover: ids[0] || null });
  });
  send(res, 200, Object.assign({ status: smart.S.status, error: smart.S.error, cats }, smart.counts(U)));
});
route('POST', '/api/smart/teach', async (req, res) => {
  const b = await readJson(req);
  if (!smart.isKey(req.user.id, String(b.key))) throw httpErr(404, 'categoria não existe');
  const list = own(req.user, ids(b));
  smart.teach(req.user.id, String(b.key), list, b.pos !== false);
  send(res, 200, { ok: true, n: list.length });
});
route('POST', '/api/smart/cats', async (req, res) => {
  const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) throw httpErr(400, 'Escreva o nome da categoria');
  const id = Number(st('INSERT INTO smart_cats(owner,name,created) VALUES(?,?,?)').run(req.user.id, name, Date.now()).lastInsertRowid);
  smart.teach(req.user.id, 'c' + id, own(req.user, ids(b)), true);
  send(res, 200, { ok: true, key: 'c' + id });
});
route('PATCH', '/api/smart/cats/:id', async (req, res, p) => {
  const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 60);
  if (name) st('UPDATE smart_cats SET name=? WHERE id=? AND owner=?').run(name, +p.id, req.user.id);
  bump();
  send(res, 200, { ok: true });
});
route('DELETE', '/api/smart/cats/:id', (req, res, p) => {
  st('DELETE FROM smart_cats WHERE id=? AND owner=?').run(+p.id, req.user.id);
  st('DELETE FROM smart_ex WHERE owner=? AND cat=?').run(req.user.id, 'c' + (+p.id));
  smart.S.cache.delete(req.user.id);
  bump();
  send(res, 200, { ok: true });
});
// transforma a categoria num álbum comum
route('POST', '/api/smart/album', async (req, res) => {
  const b = await readJson(req);
  const key = String(b.key);
  if (!smart.isKey(req.user.id, key)) throw httpErr(404, 'categoria não existe');
  const list = smart.assign(req.user.id, aiRev()).get(key) || [];
  const cat = smart.cats(req.user.id).find(c => c.key === key);
  const name = String(b.name || cat.name).trim().slice(0, 120);
  const id = Number(st('INSERT INTO albums(name,created,owner) VALUES(?,?,?)').run(name, Date.now(), req.user.id).lastInsertRowid);
  for (const m of list) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(id, m, Date.now());
  bump();
  send(res, 200, { ok: true, id, n: list.length });
});


// arquivos de texto (site e mapa) comprimidos uma vez e guardados na memória
const TEXT_EXT = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest']);
const textCache = new Map();
async function sendText(req, res, f, type, cache, transform) {
  const stt = await fsp.stat(f);
  let c = textCache.get(f);
  if (!c || c.mtime !== stt.mtimeMs) {
    let raw = await fsp.readFile(f);
    if (transform) raw = Buffer.from(transform(raw.toString('utf8')));
    c = { mtime: stt.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"' };
    textCache.set(f, c);
  }
  const h = { 'Content-Type': type, 'Cache-Control': cache, ETag: c.etag, Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, h); return res.end(); }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = gz ? c.gz : c.raw;
  if (gz) h['Content-Encoding'] = 'gzip';
  h['Content-Length'] = body.length;
  res.writeHead(200, h);
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function staticFile(req, res, pathname, url) {
  let p = decodeURIComponent(pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(PUB, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(PUB)) return send(res, 403, { error: 'proibido' });
  try { if (!(await fsp.stat(f)).isFile()) throw 0; } catch { return staticFile(req, res, '/index.html'); }
  const ext = path.extname(f);
  const type = MIME[ext] || 'application/octet-stream';
  if (ext === '.html') // a versão do Lumen vai no endereço do app.js e do style.css: atualizou, o navegador baixa na hora
    return sendText(req, res, f, type, 'no-cache', t => t.replace(/(app\.js|style\.css)\?v=[^"']*/g, `$1?v=${APP_VERSION}`));
  // com a versão certa no endereço, pode guardar por um ano sem perguntar de novo
  const cache = url && url.searchParams.get('v') === APP_VERSION ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
  if (TEXT_EXT.has(ext)) return sendText(req, res, f, type, cache);
  return sendFile(req, res, f, type, { 'Cache-Control': cache });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        if (!r.open) {
          req.user = userOf(req, url);
          if (!req.user) { req.resume(); return send(res, 401, { error: 'login necessário' }); }
        }
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        return await r.fn(req, res, params, url);
      }
      return send(res, 404, { error: 'rota não existe' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'método não permitido' });
    if (url.pathname.startsWith('/vendor/leaflet/')) {
      // mapa (Leaflet) servido daqui mesmo
      const dir = path.dirname(require.resolve('leaflet/dist/leaflet.js'));
      const f = path.join(dir, path.normalize(url.pathname.slice('/vendor/leaflet/'.length)).replace(/^(\.\.[\/\\])+/, ''));
      if (!f.startsWith(dir)) return send(res, 403, { error: 'proibido' });
      const ext = path.extname(f);
      try { if (TEXT_EXT.has(ext)) return await sendText(req, res, f, MIME[ext] || 'text/plain', 'public, max-age=604800'); } catch { return send(res, 404, { error: 'não existe' }); }
      return sendFile(req, res, f, MIME[ext] || 'application/octet-stream', { 'Cache-Control': 'public, max-age=604800' });
    }
    return await staticFile(req, res, url.pathname, url);
  } catch (e) {
    if (!e.status) console.log('erro em', req.method, url.pathname, '-', e.message);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message || 'erro' });
    else res.destroy();
  }
});
server.requestTimeout = 0; // vídeos grandes demoram para subir
server.headersTimeout = 60000;
server.keepAliveTimeout = 65000;

loadUsers();
server.listen(PORT, () => {
  console.log(`Lumen rodando na porta ${PORT} — fotos em ${PHOTOS}, dados em ${DATA}`);
  scan();
  autoEmptyTrash();
  setInterval(scan, SCAN_MIN * 60000);
  setInterval(() => { fillPlaces(); dupes.work(); smart.work(); faces.work(); }, 5 * 60000);
  setTimeout(() => { fillPlaces(); dupes.work(); smart.work(); faces.work(); }, 15000);
  setInterval(autoEmptyTrash, 6 * 3600000);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); try { db.close(); } catch { } process.exit(0); });
