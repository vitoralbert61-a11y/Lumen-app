'use strict';
// Lumen — galeria e backup de fotos para o Umbrel
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const sharp = require('sharp');
const exifr = require('exifr');
const Busboy = require('busboy');

const PORT = +process.env.PORT || 4700;
const PHOTOS = path.resolve(process.env.PHOTOS_DIR || './fotos');
const DATA = path.resolve(process.env.DATA_DIR || './data');
const PASSWORD = process.env.APP_PASSWORD || '';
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
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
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
`);
const q = {};
function st(sql) { return q[sql] || (q[sql] = db.prepare(sql)); }
let rev = Date.now();
function bump() { rev++; }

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
}

// ---------------- varredura da pasta ----------------
let scanning = false, lastScan = 0;
function insertFile(r, statInfo, extra = {}) {
  const name = path.basename(r);
  const res = st(`INSERT INTO media(path,name,kind,size,mtime,taken,added,state,device,hint,hash) VALUES(?,?,?,?,?,?,?,0,?,?,?)`)
    .run(r, name, kindOf(name), statInfo.size, Math.round(statInfo.mtimeMs), extra.taken || nameDate(name) || toWall(statInfo.mtimeMs), Date.now(), extra.device || null, extra.hint || null, extra.hash || null);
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
          st('UPDATE media SET size=?,mtime=?,hash=NULL,state=0 WHERE id=?').run(s.size, Math.round(s.mtimeMs), k.id);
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
  const dup = st('SELECT id, trashed FROM media WHERE hash=? LIMIT 1').get(hash);
  if (dup) { await fsp.unlink(tmp).catch(() => { }); return { id: dup.id, dup: true }; }
  const name = safeName(opts.name);
  if (kindOf(name) < 0) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(415, 'Esse tipo de arquivo não é foto nem vídeo'); }
  const wall = opts.hint ? toWall(opts.hint) : (nameDate(name) || toWall(Date.now()));
  const dest = await uniquePath(monthDir(opts.folder, wall), name);
  await moveFile(tmp, dest);
  if (opts.hint) { const t = new Date(opts.hint); await fsp.utimes(dest, t, t).catch(() => { }); }
  const s = await fsp.stat(dest);
  const id = insertFile(rel(dest), s, { hint: opts.hint, device: opts.device, hash, taken: wall });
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

// ---------------- sessão ----------------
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
function authed(req, url) {
  if (!PASSWORD) return true;
  const t = tokenOf(req, url);
  return !!(t && st('SELECT 1 FROM sessions WHERE token=?').get(t));
}
function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------- HTTP ----------------
function httpErr(code, msg) { const e = new Error(msg); e.status = code; return e; }
function send(res, code, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length }, headers));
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

function rowById(id) {
  const r = st('SELECT * FROM media WHERE id=?').get(+id);
  if (!r) throw httpErr(404, 'não encontrado');
  return r;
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

const routes = [];
function route(method, pattern, fn, open = false) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, fn, open });
}

route('GET', '/api/auth', (req, res, p, url) => send(res, 200, { need: !!PASSWORD, ok: authed(req, url) }), true);
route('POST', '/api/login', async (req, res) => {
  const b = await readJson(req);
  if (PASSWORD && !safeEq(b.password || '', PASSWORD)) { await new Promise(r => setTimeout(r, 700)); throw httpErr(401, 'Senha errada'); }
  const t = crypto.randomBytes(24).toString('base64url');
  st('INSERT INTO sessions(token,created,agent) VALUES(?,?,?)').run(t, Date.now(), String(req.headers['user-agent'] || '').slice(0, 200));
  send(res, 200, { ok: true, token: t }, { 'Set-Cookie': `lumen=${t}; Path=/; Max-Age=315360000; HttpOnly; SameSite=Lax` });
}, true);
route('POST', '/api/logout', (req, res, p, url) => {
  st('DELETE FROM sessions WHERE token=?').run(tokenOf(req, url));
  send(res, 200, { ok: true }, { 'Set-Cookie': 'lumen=; Path=/; Max-Age=0' });
});

route('GET', '/api/media', (req, res, p, url) => {
  const sp = url.searchParams;
  let rows;
  if (sp.get('trash') === '1') rows = st(`SELECT ${listCols},trashed FROM media WHERE trashed IS NOT NULL ORDER BY trashed DESC`).all();
  else if (sp.get('album')) rows = st(`SELECT ${listCols.split(',').map(c => 'm.' + c).join(',')} FROM album_items a JOIN media m ON m.id=a.media WHERE a.album=? AND m.trashed IS NULL ORDER BY m.taken DESC`).all(+sp.get('album'));
  else if (sp.get('folder') != null) {
    const f = sp.get('folder');
    rows = st(`SELECT ${listCols},path FROM media WHERE trashed IS NULL AND path LIKE ? ESCAPE '\\' ORDER BY taken DESC`).all(f.replace(/[\\%_]/g, '\\$&') + '/%')
      .filter(r => r.path.slice(f.length + 1).indexOf('/') < 0);
  }
  else rows = st(`SELECT ${listCols} FROM media WHERE trashed IS NULL ORDER BY taken DESC, id DESC`).all();
  const items = compact(rows);
  if (sp.get('trash') === '1') rows.forEach((r, i) => items[i].push(r.trashed));
  send(res, 200, { rev, items });
});
route('GET', '/api/media/:id', (req, res, p) => {
  const r = rowById(p.id);
  const albums = st('SELECT a.id,a.name FROM album_items i JOIN albums a ON a.id=i.album WHERE i.media=?').all(r.id);
  send(res, 200, {
    id: r.id, name: r.name, path: r.trash_from || r.path, kind: r.kind, size: r.size, taken: r.taken, width: r.width, height: r.height,
    duration: r.duration, camera: r.camera, lat: r.lat, lon: r.lon, fav: !!r.fav, trashed: r.trashed, device: r.device, added: r.added,
    state: r.state, albums, browser: BROWSER_IMG.has(path.extname(r.name).toLowerCase()),
  });
});
route('GET', '/api/thumb/:id', async (req, res, p) => {
  let r = rowById(p.id);
  if (r.state === 0) r = await ensure(r.id);
  const tp = thumbPath(r.id);
  if (!fs.existsSync(tp)) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#222833"/><text x="5" y="6.4" font-size="4" text-anchor="middle" fill="#7a8599">?</text></svg>`);
  }
  return sendFile(req, res, tp, 'image/webp', { 'Cache-Control': 'private, max-age=31536000, immutable' });
});
route('GET', '/api/preview/:id', async (req, res, p) => {
  let r = rowById(p.id);
  if (r.kind === 0 && r.name.toLowerCase().endsWith('.gif')) return sendFile(req, res, abs(r.path), 'image/gif', { 'Cache-Control': 'private, max-age=86400' });
  const pp = await makePreview(r);
  return sendFile(req, res, pp, 'image/jpeg', { 'Cache-Control': 'private, max-age=31536000, immutable' });
});
route('GET', '/api/original/:id', (req, res, p, url) => {
  const r = rowById(p.id);
  const ext = path.extname(r.name).toLowerCase();
  const h = { 'Cache-Control': 'private, max-age=86400' };
  if (url.searchParams.get('dl')) h['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`;
  return sendFile(req, res, abs(r.path), MIME[ext] || 'application/octet-stream', h);
});
route('POST', '/api/fav', async (req, res) => {
  const b = await readJson(req);
  const list = ids(b);
  for (const id of list) st('UPDATE media SET fav=? WHERE id=?').run(b.fav ? 1 : 0, id);
  bump();
  send(res, 200, { ok: true, n: list.length });
});
route('POST', '/api/trash', async (req, res) => send(res, 200, { ok: true, n: await trash(ids(await readJson(req))) }));
route('POST', '/api/restore', async (req, res) => send(res, 200, { ok: true, n: await restore(ids(await readJson(req))) }));
route('POST', '/api/purge', async (req, res) => send(res, 200, { ok: true, n: await purge(ids(await readJson(req))) }));
route('POST', '/api/empty-trash', async (req, res) => {
  const all = st('SELECT id FROM media WHERE trashed IS NOT NULL').all().map(r => r.id);
  send(res, 200, { ok: true, n: await purge(all) });
});

route('GET', '/api/search', (req, res, p, url) => {
  const raw = (url.searchParams.get('q') || '').trim();
  if (!raw) return send(res, 200, { items: [] });
  const words = raw.split(/\s+/).slice(0, 5);
  const where = words.map(() => `(path LIKE ? ESCAPE '\\' OR IFNULL(camera,'') LIKE ? ESCAPE '\\' OR IFNULL(device,'') LIKE ? ESCAPE '\\')`).join(' AND ');
  const args = [];
  for (const w of words) { const x = '%' + w.replace(/[\\%_]/g, '\\$&') + '%'; args.push(x, x, x); }
  const rows = db.prepare(`SELECT ${listCols} FROM media WHERE trashed IS NULL AND ${where} ORDER BY taken DESC LIMIT 5000`).all(...args);
  send(res, 200, { items: compact(rows) });
});

route('GET', '/api/folders', (req, res) => {
  const rows = st('SELECT id, path, taken FROM media WHERE trashed IS NULL ORDER BY taken DESC').all();
  const map = new Map();
  for (const r of rows) {
    const i = r.path.lastIndexOf('/');
    const f = i < 0 ? '' : r.path.slice(0, i);
    let o = map.get(f);
    if (!o) map.set(f, o = { path: f, count: 0, cover: r.id, latest: r.taken });
    o.count++;
  }
  send(res, 200, { folders: [...map.values()].sort((a, b) => a.path.localeCompare(b.path, 'pt-BR', { numeric: true })) });
});

route('GET', '/api/albums', (req, res) => {
  const rows = st(`SELECT a.id,a.name,a.created,a.cover,
     (SELECT COUNT(*) FROM album_items i JOIN media m ON m.id=i.media WHERE i.album=a.id AND m.trashed IS NULL) AS count,
     (SELECT m.id FROM album_items i JOIN media m ON m.id=i.media WHERE i.album=a.id AND m.trashed IS NULL ORDER BY m.taken DESC LIMIT 1) AS latest
     FROM albums a ORDER BY a.created DESC`).all();
  send(res, 200, { albums: rows.map(r => ({ id: r.id, name: r.name, count: r.count, cover: r.cover || r.latest || null })) });
});
route('POST', '/api/albums', async (req, res) => {
  const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 120) || 'Álbum sem nome';
  const id = Number(st('INSERT INTO albums(name,created) VALUES(?,?)').run(name, Date.now()).lastInsertRowid);
  for (const m of ids(b)) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(id, m, Date.now());
  bump();
  send(res, 200, { ok: true, id });
});
route('PATCH', '/api/albums/:id', async (req, res, p) => {
  const b = await readJson(req);
  if (b.name != null) st('UPDATE albums SET name=? WHERE id=?').run(String(b.name).trim().slice(0, 120) || 'Álbum sem nome', +p.id);
  if (b.cover !== undefined) st('UPDATE albums SET cover=? WHERE id=?').run(b.cover == null ? null : +b.cover, +p.id);
  bump();
  send(res, 200, { ok: true });
});
route('DELETE', '/api/albums/:id', (req, res, p) => {
  st('DELETE FROM album_items WHERE album=?').run(+p.id);
  st('DELETE FROM albums WHERE id=?').run(+p.id);
  bump();
  send(res, 200, { ok: true });
});
route('POST', '/api/albums/:id/add', async (req, res, p) => {
  if (!st('SELECT 1 FROM albums WHERE id=?').get(+p.id)) throw httpErr(404, 'álbum não existe');
  const list = ids(await readJson(req));
  for (const m of list) st('INSERT OR IGNORE INTO album_items(album,media,added) VALUES(?,?,?)').run(+p.id, m, Date.now());
  bump();
  send(res, 200, { ok: true, n: list.length });
});
route('POST', '/api/albums/:id/remove', async (req, res, p) => {
  const list = ids(await readJson(req));
  for (const m of list) st('DELETE FROM album_items WHERE album=? AND media=?').run(+p.id, m);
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
      try { return Object.assign({ name }, await acceptFile(tmp, h.digest('hex'), size, { name, hint: lm > 0 ? lm : null, folder: ['Enviadas'] })); }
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
    const dup = st('SELECT id FROM media WHERE hash=? LIMIT 1').get(want);
    if (dup) { req.resume(); return send(res, 200, { ok: true, id: dup.id, dup: true }); }
  }
  const { tmp, hash, size } = await receiveRaw(req);
  const expect = +req.headers['x-size'] || 0;
  if (expect && expect !== size) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(400, 'arquivo chegou incompleto'); }
  if (want && want !== hash) { await fsp.unlink(tmp).catch(() => { }); throw httpErr(400, 'arquivo chegou diferente (hash não confere)'); }
  const r = await acceptFile(tmp, hash, size, { name, hint: hint > 0 ? hint : null, device, folder: ['Celular', safeName(device)] });
  send(res, 200, Object.assign({ ok: true, hash }, r));
});
route('POST', '/api/check', async (req, res) => {
  const b = await readJson(req);
  const list = (Array.isArray(b.hashes) ? b.hashes : []).map(h => String(h).toLowerCase()).slice(0, 5000);
  const have = list.filter(h => st('SELECT 1 FROM media WHERE hash=? LIMIT 1').get(h));
  send(res, 200, { have });
});

route('GET', '/api/stats', (req, res) => {
  const c = st(`SELECT
     SUM(CASE WHEN kind=0 AND trashed IS NULL THEN 1 ELSE 0 END) photos,
     SUM(CASE WHEN kind=1 AND trashed IS NULL THEN 1 ELSE 0 END) videos,
     SUM(CASE WHEN trashed IS NULL THEN size ELSE 0 END) bytes,
     SUM(CASE WHEN trashed IS NOT NULL THEN 1 ELSE 0 END) trash,
     SUM(CASE WHEN state=0 THEN 1 ELSE 0 END) pending,
     SUM(CASE WHEN state=-1 THEN 1 ELSE 0 END) failed
     FROM media`).get();
  const devices = st(`SELECT device, COUNT(*) n, MAX(added) last FROM media WHERE device IS NOT NULL GROUP BY device ORDER BY last DESC`).all();
  send(res, 200, Object.assign({ rev, scanning, lastScan, trashDays: TRASH_DAYS, disk: diskInfo(), devices }, c));
});
route('POST', '/api/rescan', (req, res) => { scan(); send(res, 200, { ok: true }); });

async function staticFile(req, res, pathname) {
  let p = decodeURIComponent(pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(PUB, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(PUB)) return send(res, 403, { error: 'proibido' });
  try { if (!(await fsp.stat(f)).isFile()) throw 0; } catch { return staticFile(req, res, '/index.html'); }
  const ext = path.extname(f);
  return sendFile(req, res, f, MIME[ext] || 'application/octet-stream', { 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        if (!r.open && !authed(req, url)) { req.resume(); return send(res, 401, { error: 'login necessário' }); }
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        return await r.fn(req, res, params, url);
      }
      return send(res, 404, { error: 'rota não existe' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'método não permitido' });
    return await staticFile(req, res, url.pathname);
  } catch (e) {
    if (!e.status) console.log('erro em', req.method, url.pathname, '-', e.message);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message || 'erro' });
    else res.destroy();
  }
});
server.requestTimeout = 0; // vídeos grandes demoram para subir
server.headersTimeout = 60000;
server.keepAliveTimeout = 65000;

server.listen(PORT, () => {
  console.log(`Lumen rodando na porta ${PORT} — fotos em ${PHOTOS}, dados em ${DATA}${PASSWORD ? ' (com senha)' : ''}`);
  scan();
  autoEmptyTrash();
  setInterval(scan, SCAN_MIN * 60000);
  setInterval(autoEmptyTrash, 6 * 3600000);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); try { db.close(); } catch { } process.exit(0); });
