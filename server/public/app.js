'use strict';
/* Lumen — galeria de fotos do Umbrel */
(() => {
const N = window.LumenNative || null;          // presente dentro do app Android
const VERSION = '1.6.1';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- ícones (Material Icons, Apache 2.0) ----------------
const P = {
  photo: 'M19 5v14H5V5h14m0-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-4.86 8.86-3 3.87L9 13.14 6 17h12l-3.86-5.14z',
  albums: 'M20 4v12H8V4h12m0-2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 9.67 1.69 2.26 2.48-3.1L19 15H9zM2 6v14c0 1.1.9 2 2 2h14v-2H4V6H2z',
  folder: 'M9.17 6l2 2H20v10H4V6h5.17M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z',
  heart: 'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z',
  heartf: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  trash: 'M16 9v10H8V9h8m-1.5-6h-5l-1 1H5v2h14V4h-3.5l-1-1zM18 7H6v12c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7z',
  search: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  upload: 'M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM19 18H6c-2.21 0-4-1.79-4-4 0-2.05 1.53-3.76 3.56-3.97l1.07-.11.5-.95C8.08 7.14 9.94 6 12 6c2.62 0 4.88 1.86 5.39 4.43l.3 1.5 1.53.11c1.56.1 2.78 1.41 2.78 2.96 0 1.65-1.35 3-3 3zM8 13h2.55v3h2.9v-3H16l-4-4z',
  gear: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
  download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  addalb: 'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H8V4h12v12zm-7-2h2v-3h3V9h-3V6h-2v3h-3v2h3z',
  restore: 'M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
  play: 'M8 5v14l11-7z',
  share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z',
  more: 'M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
  left: 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  right: 'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.9959.9959 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  phone: 'M17 1.01 7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
  pin: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  refresh: 'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  video: 'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
  cal: 'M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z',
  camera: 'M12 15.2c1.77 0 3.2-1.43 3.2-3.2S13.77 8.8 12 8.8 8.8 10.23 8.8 12s1.43 3.2 3.2 3.2zM9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9z',
  file: 'M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zM6 20V4h7v5h5v11H6z',
  cloud: 'M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM10 17l-3.5-3.5 1.41-1.41L10 14.17 15.18 9l1.41 1.41L10 17z',
  logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
  copies: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
  people: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
  merge: 'M17 20.41 18.41 19 15 15.59 13.59 17 17 20.41zM7.5 8H11v5.59L5.59 19 7 20.41l6-6V8h3.5L12 3.5 7.5 8z',
  label: 'M17.63 5.84C17.27 5.33 16.67 5 16 5L5 5.01C3.9 5.01 3 5.9 3 7v10c0 1.1.9 1.99 2 1.99L16 19c.67 0 1.27-.33 1.63-.84L22 12l-4.37-6.16zM16 17H5V7h11l3.55 5L16 17z',
  auto: 'M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z',
  star: 'M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5z',
};
const ic = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24"><path d="${P[n]}"/></svg>`;
const LOGO = `<svg class="logo" viewBox="0 0 64 64"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd166"/><stop offset="1" stop-color="#ff7a3d"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="16" fill="url(#lg)"/><circle cx="42" cy="21" r="7" fill="#fff" opacity=".95"/><path d="M8 50 L24 30 L34 41 L41 34 L56 50 Z" fill="#fff" opacity=".95"/></svg>`;

// ---------------- datas (gravadas como relógio local "ingênuo") ----------------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES3 = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const SEM = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
const SEMF = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const DAY = 86400000;
const nowWall = () => Date.now() - new Date().getTimezoneOffset() * 60000;
const dayNo = t => Math.floor(t / DAY);
const D = t => new Date(t);
const two = n => String(n).padStart(2, '0');
function dayLabel(t) {
  const d = D(t), today = dayNo(nowWall()), k = dayNo(t);
  if (k === today) return 'Hoje';
  if (k === today - 1) return 'Ontem';
  const y = d.getUTCFullYear() === D(nowWall()).getUTCFullYear();
  return `${SEM[d.getUTCDay()]}, ${d.getUTCDate()} de ${MES3[d.getUTCMonth()]}${y ? '' : ' de ' + d.getUTCFullYear()}`;
}
const monthLabel = t => { const d = D(t); return `${MESES[d.getUTCMonth()][0].toUpperCase() + MESES[d.getUTCMonth()].slice(1)} de ${d.getUTCFullYear()}`; };
const timeOf = t => { const d = D(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const fullDate = t => { const d = D(t); return `${SEMF[d.getUTCDay()]}, ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; };
const shortDate = t => { const d = D(t); return `${d.getUTCDate()} de ${MES3[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; };
const dur = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`; };
function bytes(n) { if (!n) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)).toString().replace('.', ',') + ' ' + u[i]; }
const plural = (n, a, b) => `${n.toLocaleString('pt-BR')} ${n === 1 ? a : b}`;
function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'agora mesmo';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${plural(Math.round(s / 86400), 'dia', 'dias')}`;
}

// ---------------- API ----------------
async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin', cache: 'no-store',
  });
  if (r.status === 401 && !opts.noLogin) { if (N && N.setToken) N.setToken(''); showLogin(); throw new Error('Faça login'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Erro ' + r.status);
  return j;
}
const toItem = a => ({ id: a[0], t: a[1], k: a[2], w: a[3], h: a[4], d: a[5], f: a[6], tr: a[7] });
const thumb = id => `/api/thumb/${id}`;

// ---------------- estado ----------------
const S = {
  all: [], byId: new Map(), rev: 0, loaded: false,
  sel: new Set(), selecting: false,
  view: '', arg: '', list: [], grid: null,
  stats: null, albums: null, folders: null, need: false,
  scroll: {},
};
async function loadAll() {
  const j = await api('media');
  S.rev = j.rev;
  S.all = j.items.map(toItem);
  S.byId = new Map(S.all.map(x => [x.id, x]));
  S.loaded = true;
}

// ---------------- avisos ----------------
function toast(msg, action, fn, ms = 4200) {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.append(box); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.remove(); fn(); };
  box.append(t);
  setTimeout(() => t.remove(), ms);
}
const fail = e => { if (e && e.message !== 'Faça login') toast(e.message || 'Algo deu errado'); };

// folhas (diálogos de baixo para cima)
const sheets = [];
function sheet(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet">${html}</div>`;
  document.body.append(bg);
  const close = () => {
    if (!bg.isConnected) return;
    bg.remove();
    const i = sheets.indexOf(close); if (i >= 0) sheets.splice(i, 1);
  };
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  sheets.push(close);
  onMount && onMount(bg.firstChild, close);
  return close;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheets.length) { sheets[sheets.length - 1](); e.stopImmediatePropagation(); } }, true);
function confirmSheet(title, text, okLabel, danger) {
  return new Promise(res => {
    let done = false;
    sheet(`<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}<div class="acts"><button class="btn sec" data-no>Cancelar</button><button class="btn ${danger ? 'red' : 'pri'}" data-ok>${esc(okLabel)}</button></div>`, (el, close) => {
      el.querySelector('[data-no]').onclick = () => { done = true; close(); res(false); };
      el.querySelector('[data-ok]').onclick = () => { done = true; close(); res(true); };
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); if (!done) res(false); } });
      obs.observe(document.body, { childList: true });
    });
  });
}
function promptSheet(title, value, okLabel) {
  return new Promise(res => {
    let done = false;
    sheet(`<h3>${esc(title)}</h3><input class="field" maxlength="120" value="${esc(value || '')}"><div class="acts"><button class="btn sec" data-no>Cancelar</button><button class="btn pri" data-ok>${esc(okLabel)}</button></div>`, (el, close) => {
      const inp = el.querySelector('input');
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
      const ok = () => { done = true; close(); res(inp.value.trim()); };
      inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
      el.querySelector('[data-no]').onclick = () => { done = true; close(); res(null); };
      el.querySelector('[data-ok]').onclick = ok;
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); if (!done) res(null); } });
      obs.observe(document.body, { childList: true });
    });
  });
}

// ---------------- grade com linha do tempo ----------------
function groupItems(items, mode) {
  if (mode === 'none') return [{ label: '', items }];
  const out = [];
  let cur = null, lastMonth = null;
  for (const it of items) {
    const k = dayNo(it.t);
    if (!cur || cur.k !== k) {
      const d = D(it.t), m = d.getUTCFullYear() * 12 + d.getUTCMonth();
      cur = { k, label: dayLabel(it.t), items: [], month: m !== lastMonth ? monthLabel(it.t) : null, t: it.t };
      lastMonth = m;
      out.push(cur);
    }
    cur.items.push(it);
  }
  return out;
}

class Grid {
  constructor(host, items, opts = {}) {
    this.host = host; this.items = items; this.opts = opts;
    this.index = new Map(items.map((x, i) => [x.id, i]));
    host.classList.add('grid-host');
    const groups = groupItems(items, opts.group || 'day');
    const showMonths = opts.months !== false && (opts.group || 'day') === 'day' && items.length > 60;
    this.secs = groups.map((g, gi) => {
      const sec = document.createElement('section');
      sec.className = 'day';
      sec.dataset.g = gi;
      let head = '';
      if (showMonths && g.month && gi > 0) head += `<h2 class="month">${esc(g.month)}</h2>`;
      if (g.label) head += `<h3><span>${esc(g.label)}</span>${opts.sub ? `<span class="sub">${esc(opts.sub(g))}</span>` : ''}<button class="gchk" title="Selecionar o dia">${ic('check')}</button></h3>`;
      sec.innerHTML = head + '<div class="cells"></div>';
      sec._g = g; sec._cells = sec.lastChild; sec._filled = false;
      return sec;
    });
    host.replaceChildren(...this.secs);
    this.io = new IntersectionObserver(es => {
      for (const e of es) e.isIntersecting ? this.fill(e.target) : this.unfill(e.target);
    }, { rootMargin: '1600px 0px' });
    this.layout();
    this.secs.forEach(s => this.io.observe(s));
    this.onResize = () => this.layout();
    window.addEventListener('resize', this.onResize);
    this.bind();
  }
  destroy() { this.io.disconnect(); window.removeEventListener('resize', this.onResize); }
  layout() {
    const w = this.host.clientWidth || window.innerWidth;
    const cols = w < 380 ? 3 : w < 760 ? 4 : Math.max(5, Math.round(w / 175));
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 3;
    const cell = (w - (cols - 1) * gap) / cols;
    this.host.style.setProperty('--cols', cols);
    for (const s of this.secs) {
      const rows = Math.ceil(s._g.items.length / cols);
      s._cells.style.minHeight = (rows * cell + Math.max(0, rows - 1) * gap) + 'px';
    }
  }
  tile(it) {
    const sel = S.sel.has(it.id);
    let extra = '';
    if (it.k === 1) extra += `<span class="vid">${dur(it.d)}${ic('play')}</span>`;
    if (it.f) extra += `<span class="fav">${ic('heartf')}</span>`;
    if (this.opts.badge) extra += `<span class="badge">${esc(this.opts.badge(it))}</span>`;
    return `<div class="tile${sel ? ' sel' : ''}" data-id="${it.id}"><img src="${thumb(it.id)}" loading="lazy" decoding="async" alt="">${extra}<i class="chk">${ic('check')}</i></div>`;
  }
  fill(sec) {
    if (sec._filled) return;
    sec._filled = true;
    sec._cells.innerHTML = sec._g.items.map(it => this.tile(it)).join('');
    this.syncGroup(sec);
  }
  unfill(sec) {
    if (!sec._filled) return;
    sec._filled = false;
    sec._cells.textContent = '';
  }
  refreshTile(id) {
    const el = this.host.querySelector(`.tile[data-id="${id}"]`);
    const it = S.byId.get(id) || this.items[this.index.get(id)];
    if (el && it) { const n = document.createElement('div'); n.innerHTML = this.tile(it); const t = n.firstChild; t.querySelector('img').classList.add('ok'); el.replaceWith(t); }
  }
  syncSel() {
    for (const el of $$('.tile', this.host)) el.classList.toggle('sel', S.sel.has(+el.dataset.id));
    for (const s of this.secs) this.syncGroup(s);
  }
  syncGroup(sec) {
    const b = sec.querySelector('.gchk');
    if (b) b.classList.toggle('on', sec._g.items.length > 0 && sec._g.items.every(x => S.sel.has(x.id)));
  }
  bind() {
    const host = this.host;
    host.addEventListener('load', e => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);
    host.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);
    let timer = 0, sx = 0, sy = 0, longFired = false;
    host.addEventListener('pointerdown', e => {
      const t = e.target.closest('.tile');
      longFired = false;
      if (!t || e.button > 0) return;
      sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        longFired = true;
        if (navigator.vibrate) try { navigator.vibrate(18); } catch { }
        toggleSel(+t.dataset.id, true);
      }, 480);
    });
    host.addEventListener('pointermove', e => { if (timer && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) { clearTimeout(timer); timer = 0; } });
    const stop = () => { clearTimeout(timer); timer = 0; };
    host.addEventListener('pointerup', stop);
    host.addEventListener('pointercancel', stop);
    host.addEventListener('contextmenu', e => { if (e.target.closest('.tile')) e.preventDefault(); });
    host.addEventListener('click', e => {
      if (longFired) { longFired = false; e.preventDefault(); return; }
      const g = e.target.closest('.gchk');
      if (g) {
        const sec = g.closest('section');
        const all = sec._g.items.every(x => S.sel.has(x.id));
        sec._g.items.forEach(x => all ? S.sel.delete(x.id) : S.sel.add(x.id));
        S.selecting = S.sel.size > 0;
        selChanged();
        return;
      }
      const t = e.target.closest('.tile');
      if (!t) return;
      const id = +t.dataset.id;
      if (S.selecting || e.target.closest('.chk') || e.shiftKey || e.ctrlKey || e.metaKey) { toggleSel(id); return; }
      openViewer(this.items, this.index.get(id), this.opts.ctx || {});
    });
  }
  /** rótulo do mês para a posição de rolagem (trilho de datas) */
  labelAt(y) {
    let best = this.secs[0];
    for (const s of this.secs) { if (s.getBoundingClientRect().top + window.scrollY <= y) best = s; else break; }
    return best ? (this.opts.group === 'none' ? '' : `${MES3[D(best._g.t).getUTCMonth()].replace('.', '')} ${D(best._g.t).getUTCFullYear()}`) : '';
  }
}

// trilho para rolar rápido pela linha do tempo
let scrub = null;
function setupScrub(grid) {
  if (scrub) { scrub.remove(); scrub = null; }
  if (!grid || grid.items.length < 120 || grid.opts.group === 'none') return;
  const el = document.createElement('div');
  el.className = 'scrub';
  el.innerHTML = '<div class="thumb"></div><div class="bubble"></div>';
  document.body.append(el);
  scrub = el;
  const th = el.firstChild, bub = el.lastChild;
  let hideT = 0, drag = false;
  const pos = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    const f = max > 0 ? scrollY / max : 0;
    const top = 20 + f * (el.clientHeight - 40);
    th.style.top = top + 'px';
    bub.style.top = top + 'px';
    return f;
  };
  el._onScroll = () => {
    if (!el.isConnected) return;
    pos();
    el.classList.add('show');
    clearTimeout(hideT);
    if (!drag) hideT = setTimeout(() => el.classList.remove('show'), 1400);
    if (drag) bub.textContent = grid.labelAt(scrollY + innerHeight * 0.3);
  };
  const move = e => {
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientY - r.top - 20) / (r.height - 40)));
    window.scrollTo(0, f * (document.documentElement.scrollHeight - innerHeight));
  };
  el.addEventListener('pointerdown', e => {
    if (!el.classList.contains('show') && e.pointerType === 'touch') return;
    drag = true; el.classList.add('drag'); el.setPointerCapture(e.pointerId); move(e); e.preventDefault();
  });
  el.addEventListener('pointermove', e => { if (drag) move(e); });
  const end = () => { drag = false; el.classList.remove('drag'); el._onScroll(); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  pos();
}
window.addEventListener('scroll', () => { if (scrub && scrub._onScroll) scrub._onScroll(); }, { passive: true });

// ---------------- seleção ----------------
function toggleSel(id, force) {
  if (S.sel.has(id) && force !== true) S.sel.delete(id); else S.sel.add(id);
  S.selecting = S.sel.size > 0;
  selChanged();
}
function clearSel() { S.sel.clear(); S.selecting = false; selChanged(); }
function selChanged() {
  document.body.classList.toggle('selecting', S.selecting);
  if (S.grid) S.grid.syncSel();
  renderBar();
}

// ---------------- rotas ----------------
function parseRoute() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const i = h.indexOf('/');
  return i < 0 ? { view: h || 'fotos', arg: '' } : { view: h.slice(0, i), arg: h.slice(i + 1) };
}
function go(view, arg) {
  const h = '#/' + view + (arg != null && arg !== '' ? '/' + encodeURIComponent(arg) : '');
  if (location.hash !== h) location.hash = h; else render();
}
window.addEventListener('hashchange', () => render());
window.addEventListener('popstate', e => {
  // fecha visualizador / folhas quando o usuário volta (botão voltar do Android)
  const st = e.state || {};
  if (viewer && !st.viewer) { while (sheets.length) sheets[sheets.length - 1](); viewer.close(true); }
});

const app = $('#app');
function shell() {
  if ($('.shell')) return;
  app.innerHTML = `<nav class="nav">
      <button data-v="fotos"><span class="pill">${ic('photo')}</span>Fotos</button>
      <button data-v="albuns"><span class="pill">${ic('albums')}</span>Álbuns</button>
      <button data-v="pastas"><span class="pill">${ic('folder')}</span>Pastas</button>
      <button data-v="ajustes"><span class="pill">${ic('gear')}</span>Ajustes</button>
    </nav>
    <div class="shell"><header id="bar"></header><main id="main"></main></div>
    <input type="file" id="picker" multiple accept="image/*,video/*" hidden>`;
  $('.nav').onclick = e => { const b = e.target.closest('button'); if (b) { clearSel(); go(b.dataset.v); } };
  $('#picker').onchange = e => { Up.add([...e.target.files]); e.target.value = ''; };
}

function topBar(title, { back, actions = '', logo } = {}) {
  return `<div class="top">${back ? `<button class="ib" data-act="back" title="Voltar">${ic('back')}</button>` : ''}
    <div class="title">${logo ? LOGO : ''}<span>${esc(title)}</span></div>${actions}</div>`;
}
const btn = (act, icon, title, extra = '') => `<button class="ib" data-act="${act}" title="${esc(title)}">${ic(icon)}${extra}</button>`;

function renderBar() {
  const bar = $('#bar');
  if (!bar) return;
  if (S.selecting) {
    const v = S.view;
    let acts = '';
    if (v === 'lixeira') acts = btn('sel-restore', 'restore', 'Restaurar') + btn('sel-purge', 'trash', 'Apagar de vez');
    else {
      acts = btn('sel-fav', 'heart', 'Favoritar') + btn('sel-album', 'addalb', 'Adicionar a um álbum') + btn('sel-sep', 'label', 'Separar em… (o Lumen aprende)');
      if (v === 'auto') acts += btn('sel-notcat', 'close', 'Não é desta categoria');
      if (v === 'pessoa') acts += btn('sel-notperson', 'close', 'Não é esta pessoa');
      if (N && N.share) acts += btn('sel-share', 'share', 'Compartilhar');
      acts += btn('sel-dl', 'download', 'Baixar');
      if (v === 'album') acts += btn('sel-unalbum', 'close', 'Tirar do álbum');
      acts += btn('sel-trash', 'trash', 'Mover para a lixeira');
    }
    bar.innerHTML = `<div class="selbar">${btn('sel-clear', 'close', 'Cancelar')}<div class="count">${S.sel.size}</div>${acts}</div>`;
    return;
  }
  bar.innerHTML = S.barHtml || '';
}

async function render() {
  shell();
  const r = parseRoute();
  const prev = S.view + '/' + S.arg;
  if (S.view) S.scroll[prev] = scrollY;
  if (prev !== r.view + '/' + r.arg) clearSel();
  S.view = r.view; S.arg = r.arg;
  $$('.nav button').forEach(b => b.classList.toggle('on', b.dataset.v === ({ album: 'albuns', auto: 'albuns', pessoas: 'albuns', pessoa: 'albuns', lugares: 'albuns', lugar: 'albuns', mapa: 'albuns', favoritos: 'albuns', lixeira: 'albuns', repetidas: 'albuns', videos: 'albuns', pasta: 'pastas', busca: 'fotos', lembranca: 'fotos' }[r.view] || r.view)));
  if (S.grid) { S.grid.destroy(); S.grid = null; }
  setupScrub(null);
  const main = $('#main');
  const views = { fotos: vPhotos, albuns: vAlbums, album: vAlbum, auto: vAuto, pessoas: vPeople, pessoa: vPerson, lugares: vPlaces, lugar: vPlace, mapa: vMap, pastas: vFolders, pasta: vFolder, favoritos: vFavs, videos: vVideos, lixeira: vTrash, repetidas: vDupes, lembranca: vMemoryOpen, busca: vSearch, ajustes: vSettings };
  const fn = views[r.view] || vPhotos;
  main.onclick = null;
  main.replaceChildren();
  try { await fn(main, r.arg); } catch (e) { fail(e); }
  renderBar();
  const y = S.scroll[r.view + '/' + r.arg];
  window.scrollTo(0, y || 0);
}

function setBar(html) { S.barHtml = html; renderBar(); }
function gridView(main, items, opts) {
  const host = document.createElement('div');
  main.append(host);
  S.list = items;
  S.grid = new Grid(host, items, opts);
  setupScrub(S.grid);
  return S.grid;
}
function emptyBox(icon, title, text) { return `<div class="empty">${ic(icon)}<b>${esc(title)}</b>${esc(text)}</div>`; }

// ---------- Fotos ----------
async function vPhotos(main) {
  setBar(topBar('Lumen', { logo: true, actions: btn('search', 'search', 'Buscar') + btn('upload', 'upload', 'Enviar fotos') }));
  if (!S.loaded) { main.innerHTML = '<div class="empty"><div class="spin" style="position:static;margin:20px auto"></div></div>'; await loadAll(); }
  main.innerHTML = '';
  if (!S.all.length) {
    main.innerHTML = emptyBox('photo', 'Nenhuma foto ainda', N ? 'Ligue o backup do celular em Ajustes ou toque em ⬆ para enviar.' : `Toque em ⬆ para enviar fotos, ou coloque arquivos na pasta Fotos / ${S.me ? S.me.folder : ''} do Umbrel.`);
    return;
  }
  const box = document.createElement('div');
  box.className = 'memories';
  main.append(box);
  gridView(main, S.all, { group: 'day' });
  dupesNotice(box);
  api('memories').then(r => {
    S.memories = r.memories;
    if (!r.memories.length || !box.isConnected) { box.remove(); return; }
    box.innerHTML = r.memories.map((m, i) => `<div class="mem" data-i="${i}"><img src="${thumb(m.cover)}" alt=""><span>${esc(m.title)}<small>${esc(m.kind === 'dia' ? m.subtitle : m.kind === 'viagem' ? 'Viagem' : m.kind === 'mes' ? 'Resumo do mês' : 'Pessoa')}</small></span></div>`).join('');
    box.onclick = e => { const c = e.target.closest('.mem'); if (c) openStory(S.memories[+c.dataset.i]); };
  }).catch(() => box.remove());
}

// ---------- Álbuns ----------
async function vAlbums(main) {
  setBar(topBar('Álbuns', { actions: btn('new-album', 'plus', 'Novo álbum') }));
  const j = await api('albums');
  S.albums = j.albums;
  if (!S.loaded) await loadAll();
  const favs = S.all.filter(x => x.f), vids = S.all.filter(x => x.k === 1);
  let sm = null, pp = null, pl = null, dp = null;
  try { [sm, pp, pl, dp] = await Promise.all([api('smart').catch(() => null), api('people').catch(() => null), api('places').catch(() => null), api('dupes').catch(() => null)]); S.smartData = sm; } catch { }
  clearTimeout(S.albTimer);
  const busy = x => x && (x.status === 'baixando' || x.status === 'analisando' || (x.total && x.done < x.total && x.status !== 'erro'));
  if (busy(sm) || busy(pp)) S.albTimer = setTimeout(() => { if (S.view === 'albuns' && !S.selecting && !sheets.length && !viewer) { const y = scrollY; render().then(() => scrollTo(0, y)); } }, 6000);
  main.innerHTML = peopleSection(pp) + placesSection(pl) + smartSection(sm) + `<div class="chips">
      <button class="chip" data-go="favoritos">${ic('heart')}Favoritos <span style="color:var(--mut)">${favs.length}</span></button>
      <button class="chip" data-go="videos">${ic('video')}Vídeos <span style="color:var(--mut)">${vids.length}</span></button>
      <button class="chip" data-go="lixeira">${ic('trash')}Lixeira</button>
      ${dupesLeft(dp) ? `<button class="chip" data-go="repetidas">${ic('copies')}Repetidas <span style="color:var(--acc)">${dupesLeft(dp)}</span></button>` : ''}
    </div>
    ${j.albums.length ? '<h3 class="sec">Meus álbuns</h3>' : ''}<div class="cards">${j.albums.map(a => `<div class="card" data-alb="${a.id}"><div class="cv">${a.cover ? `<img src="${thumb(a.cover)}" alt="" loading="lazy">` : ic('albums')}</div><div class="nm">${esc(a.name)}</div><div class="ct">${plural(a.count, 'item', 'itens')}</div></div>`).join('')}
      <div class="card new" data-act="new-album"><div class="cv">${ic('plus')}</div><div class="nm">Novo álbum</div><div class="ct">Ou selecione fotos e toque em Adicionar a um álbum</div></div>
    </div>`;
  main.onclick = e => {
    const c = e.target.closest('[data-alb]'); if (c) return go('album', c.dataset.alb);
    const k = e.target.closest('[data-auto]'); if (k) return go('auto', k.dataset.auto);
    const pe = e.target.closest('[data-person]'); if (pe) return go('pessoa', pe.dataset.person);
    const pl2 = e.target.closest('[data-place]'); if (pl2) return go('lugar', pl2.dataset.place);
    const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  };
}
const faceImg = p => p.cover ? `<img src="/api/face/${p.cover}" alt="" loading="lazy">` : ic('phone');
function facesStatus(pp) {
  if (!pp || pp.status === 'desligado') return '';
  let t = '';
  if (pp.status === 'erro') t = `Não consegui procurar os rostos (${esc(pp.error)}). Toque em ⟳ para tentar de novo.`;
  else if (pp.status === 'baixando') t = 'Baixando o modelo de rostos (só na primeira vez)…';
  else if (pp.total && pp.done < pp.total) t = `Procurando rostos: ${pp.done.toLocaleString('pt-BR')} de ${pp.total.toLocaleString('pt-BR')} fotos…<span class="meter"><i style="width:${(pp.done / pp.total * 100).toFixed(1)}%"></i></span>`;
  else if (pp.done) t = `${plural(pp.faces || 0, 'rosto encontrado', 'rostos encontrados')} em ${plural(pp.done, 'foto', 'fotos')}.`;
  if (pp.fails) t += ` <span style="color:var(--red)">${plural(pp.fails, 'foto deu erro', 'fotos deram erro')}${pp.lastFail ? ': ' + esc(pp.lastFail) : ''}.</span>`;
  return t ? `<p class="smart-st">${t}</p>` : '';
}
function peopleSection(pp) {
  if (!pp || pp.status === 'desligado') return '';
  return `<h3 class="sec">${ic('people')}Pessoas<span class="sec-acts">${pp.people.length ? `<button class="chip sm" data-go="pessoas">Ver todas</button>` : ''}<button class="ib sm" data-act="faces-rescan" title="Procurar rostos de novo">${ic('refresh')}</button></span></h3>${facesStatus(pp)}
    ${pp.people.length ? `<div class="faces">${pp.people.slice(0, 30).map(p => `<button class="face" data-person="${p.id}"><span class="av">${faceImg(p)}</span><span class="fn">${esc(p.name || 'Quem é?')}</span><small>${p.n}</small></button>`).join('')}</div>`
      : (pp.done ? '<p class="smart-st">Nenhuma pessoa encontrada ainda.</p>' : '')}`;
}
async function vPeople(main) {
  setBar(topBar('Pessoas', { back: true }));
  const pp = await api('people?all=1');
  main.innerHTML = `<div class="head"><p>Toque numa pessoa para dar o nome. Se a mesma pessoa aparecer duas vezes, abra uma delas e toque em <b>Juntar</b>.</p></div>${facesStatus(pp)}` +
    (pp.people.length ? `<div class="faces grid">${pp.people.map(p => `<button class="face${p.hidden ? ' hid' : ''}" data-person="${p.id}"><span class="av">${faceImg(p)}</span><span class="fn">${esc(p.name || 'Quem é?')}</span><small>${plural(p.n, 'foto', 'fotos')}${p.hidden ? ' · oculta' : ''}</small></button>`).join('')}</div>` : emptyBox('people', 'Nenhuma pessoa ainda', 'Os rostos aparecem aqui conforme o Lumen analisa as fotos.'));
  main.onclick = e => { const pe = e.target.closest('[data-person]'); if (pe) go('pessoa', pe.dataset.person); };
}
async function vPerson(main, id) {
  const pp = await api('people?all=1');
  const p = pp.people.find(x => String(x.id) === String(id));
  S.person = p;
  if (!p) { setBar(topBar('Pessoa', { back: true })); main.innerHTML = emptyBox('people', 'Pessoa não encontrada', ''); return; }
  setBar(topBar(p.name || 'Sem nome', { back: true, actions: btn('person-name', 'edit', 'Dar nome') + btn('person-merge', 'merge', 'Juntar com outra pessoa') + btn('person-hide', p.hidden ? 'restore' : 'close', p.hidden ? 'Mostrar de novo' : 'Esconder esta pessoa') }));
  const r = await api('media?person=' + p.id);
  const items = r.items.map(toItem);
  main.innerHTML = `<div class="person-head"><span class="av big">${faceImg(p)}</span><div><h2>${esc(p.name || 'Sem nome')}</h2><p>${plural(items.length, 'foto', 'fotos')}</p>${p.name ? '' : '<button class="chip acc" data-act="person-name">Quem é?</button>'}</div></div>
    <p class="smart-st">Alguma foto não é desta pessoa? Selecione e toque em ✕ <b>Não é esta pessoa</b>.</p>`;
  gridView(main, items, { group: 'day', months: false, ctx: { person: p.id } });
}
async function pickPerson(title, excludeId) {
  const pp = await api('people?all=1');
  const list = pp.people.filter(x => x.id !== excludeId);
  return new Promise(res => {
    let done = false;
    sheet(`<h3>${esc(title)}</h3>${list.length ? list.map(x => `<button class="opt" data-id="${x.id}"><span class="cv round">${faceImg(x)}</span><span>${esc(x.name || 'Sem nome')}<br><small style="color:var(--mut)">${plural(x.n, 'foto', 'fotos')}</small></span></button>`).join('') : '<p>Não há outras pessoas.</p>'}`, (el, close) => {
      el.onclick = e => { const o = e.target.closest('[data-id]'); if (o) { done = true; close(); res(+o.dataset.id); } };
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); if (!done) res(null); } });
      obs.observe(document.body, { childList: true });
    });
  });
}
// ---------- Lugares ----------
function placeCard(p) { return `<div class="card" data-place="${esc(p.key)}"><div class="cv"><img src="${thumb(p.cover)}" alt="" loading="lazy"></div><div class="nm">${esc(p.label)}</div><div class="ct">${plural(p.n, 'item', 'itens')}</div></div>`; }
function placesSection(pl) {
  if (!pl || !pl.places.length) return '';
  return `<h3 class="sec">${ic('pin')}Lugares<span class="sec-acts"><button class="chip sm" data-go="mapa">Mapa</button><button class="chip sm" data-go="lugares">Ver todos</button></span></h3>
    <div class="cards row">${pl.places.slice(0, 20).map(placeCard).join('')}</div>`;
}
async function vPlaces(main) {
  setBar(topBar('Lugares', { back: true, actions: btn('go-map', 'pin', 'Ver no mapa') }));
  const pl = await api('places');
  if (!pl.places.length) { main.innerHTML = emptyBox('pin', 'Nenhum lugar ainda', pl.total ? 'Descobrindo as cidades das fotos…' : 'As fotos precisam ter a localização (GPS) ligada na câmera do celular.'); return; }
  // agrupa por país/estado
  const groups = new Map();
  for (const p of pl.places) { const g = p.cc === 'BR' ? (p.state ? `${p.state} · Brasil` : 'Brasil') : p.label.split(', ').pop(); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); }
  main.innerHTML = [...groups].map(([g, ps]) => `<h3 class="sec">${esc(g)}</h3><div class="cards">${ps.map(placeCard).join('')}</div>`).join('');
  main.onclick = e => { const c = e.target.closest('[data-place]'); if (c) go('lugar', c.dataset.place); };
}
async function vPlace(main, key) {
  const r = await api('media?place=' + encodeURIComponent(key));
  const items = r.items.map(toItem);
  const [cc, state, city] = key.split('|');
  setBar(topBar(city || 'Lugar', { back: true, actions: btn('go-map', 'pin', 'Ver no mapa') }));
  main.innerHTML = `<div class="head"><p>${esc(cc === 'BR' ? `${state ? state + ' · ' : ''}Brasil` : '')} ${plural(items.length, 'item', 'itens')}</p></div>`;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('pin', 'Nenhuma foto aqui', '')); return; }
  gridView(main, items, { group: 'day' });
}
async function vMap(main) {
  setBar(topBar('Mapa', { back: true }));
  main.innerHTML = '<div id="map" class="map"></div>';
  if (!window.L) {
    await new Promise((ok, bad) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.append(css);
      const js = document.createElement('script'); js.src = '/vendor/leaflet/leaflet.js'; js.onload = ok; js.onerror = bad; document.head.append(js);
    });
  }
  const pl = await api('places');
  const map = L.map('map', { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  const pts = [];
  for (const p of pl.places) {
    const r = Math.min(34, 12 + Math.sqrt(p.n) * 2.2);
    const icon = L.divIcon({ className: 'pin-ph', iconSize: [r * 2, r * 2], html: `<img src="${thumb(p.cover)}" alt=""><b>${p.n}</b>` });
    L.marker([p.lat, p.lon], { icon }).addTo(map).on('click', () => go('lugar', p.key));
    pts.push([p.lat, p.lon]);
  }
  if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 12 }); else map.setView([-15, -50], 4);
}
function smartStatus(sm) {
  if (!sm) return '';
  if (sm.status === 'desligado') return '';
  if (sm.status === 'erro') return `<p class="smart-st">Não consegui analisar as fotos (${esc(sm.error)}). Toque em ⟳ para tentar de novo.</p>`;
  if (sm.status === 'baixando') return `<p class="smart-st">Baixando o modelo de IA (só na primeira vez, ~150 MB)…</p>`;
  if (sm.total && sm.done < sm.total) return `<p class="smart-st">Analisando suas fotos: ${sm.done.toLocaleString('pt-BR')} de ${sm.total.toLocaleString('pt-BR')}…<span class="meter"><i style="width:${(sm.done / sm.total * 100).toFixed(1)}%"></i></span></p>`;
  return '';
}
function smartSection(sm) {
  if (!sm || sm.status === 'desligado') return '';
  const cats = sm.cats.filter(c => c.count || !c.builtin);
  return `<h3 class="sec">${ic('auto')}Separadas pelo Lumen<span class="sec-acts"><button class="ib sm" data-act="smart-rescan" title="Analisar de novo">${ic('refresh')}</button></span></h3>${smartStatus(sm)}
    ${cats.length ? `<div class="cards row">${cats.map(c => `<div class="card" data-auto="${esc(c.key)}"><div class="cv">${c.cover ? `<img src="${thumb(c.cover)}" alt="" loading="lazy">` : ic('label')}</div><div class="nm">${esc(c.name)}</div><div class="ct">${plural(c.count, 'item', 'itens')}</div></div>`).join('')}</div>`
      : (sm.done ? '<p class="smart-st">Nada separado ainda.</p>' : '')}
    <p class="smart-st">Dica: selecione fotos e toque em ${ic('label', 'i inl')} para ensinar o Lumen (ex.: "isto é Trabalho"). Ele procura as parecidas sozinho. Nada é apagado.</p>`;
}
async function vAuto(main, key) {
  const sm = S.smartData = await api('smart');
  const cat = sm.cats.find(c => c.key === key);
  S.smart = { cat };
  if (!cat) { setBar(topBar('Categoria', { back: true })); main.innerHTML = emptyBox('label', 'Categoria não encontrada', ''); return; }
  let acts = btn('smart-album', 'addalb', 'Salvar como álbum');
  if (!cat.builtin) acts += btn('smart-rename', 'edit', 'Renomear') + btn('smart-delete', 'trash', 'Apagar categoria');
  setBar(topBar(cat.name, { back: true, actions: acts }));
  const r = await api('media?smart=' + encodeURIComponent(key));
  const items = r.items.map(toItem);
  main.innerHTML = `<div class="head"><p>${esc(cat.desc)} · ${plural(items.length, 'item', 'itens')}</p><p style="margin-top:6px">Errou alguma? Selecione e toque em ✕ <b>Não é desta categoria</b>. Achou mais alguma? Selecione em Fotos e toque em ${ic('label', 'i inl')}.</p></div>${smartStatus(sm)}`;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('label', 'Nada aqui ainda', cat.builtin ? 'Quando o Lumen terminar de analisar, as fotos aparecem aqui.' : 'Marque mais algumas fotos como exemplo.')); return; }
  gridView(main, items, { group: 'day', months: false, ctx: { smart: key } });
}
async function pickSmart(ids) {
  let sm = S.smartData;
  try { sm = S.smartData = await api('smart'); } catch { }
  const cats = sm ? sm.cats : [];
  sheet(`<h3>Separar em…</h3><p>O Lumen aprende com as fotos que você marcar e procura as parecidas. Nada é apagado.</p>
    <button class="opt" data-new><span class="cv">${ic('plus')}</span><span>Nova categoria<br><small style="color:var(--mut)">Ex.: Obra da casa, Carro, Plantão</small></span></button>
    ${cats.map(c => `<button class="opt" data-key="${esc(c.key)}"><span class="cv">${c.cover ? `<img src="${thumb(c.cover)}" alt="">` : ic('label')}</span><span>${esc(c.name)}<br><small style="color:var(--mut)">${plural(c.count, 'item', 'itens')}</small></span></button>`).join('')}`,
    (el, close) => {
      el.onclick = async e => {
        const o = e.target.closest('.opt'); if (!o) return;
        close();
        try {
          if (o.hasAttribute('data-new')) {
            const name = await promptSheet('Nova categoria', '', 'Criar');
            if (!name) return;
            const r = await api('smart/cats', { body: { name, ids } });
            toast(`Categoria "${name}" criada. O Lumen vai procurar fotos parecidas.`);
            clearSel(); go('auto', r.key); return;
          }
          await api('smart/teach', { body: { key: o.dataset.key, ids, pos: true } });
          const c = cats.find(x => x.key === o.dataset.key);
          toast(`Ok! Marcadas como "${c ? c.name : ''}". O Lumen vai procurar as parecidas.`);
          clearSel();
        } catch (err) { fail(err); }
      };
    });
}
async function vAlbum(main, id) {
  const j = await api('albums');
  S.albums = j.albums;
  const a = j.albums.find(x => String(x.id) === String(id));
  if (!a) { main.innerHTML = emptyBox('albums', 'Álbum não encontrado', ''); setBar(topBar('Álbum', { back: true })); return; }
  setBar(topBar(a.name, { back: true, actions: btn('album-rename', 'edit', 'Renomear') + btn('album-delete', 'trash', 'Apagar álbum') }));
  const r = await api('media?album=' + a.id);
  const items = r.items.map(toItem);
  main.innerHTML = `<div class="head"><p>${plural(items.length, 'item', 'itens')}${items.length ? ' · ' + shortDate(items[items.length - 1].t) + (dayNo(items[0].t) !== dayNo(items[items.length - 1].t) ? ' – ' + shortDate(items[0].t) : '') : ''}</p></div>`;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('addalb', 'Álbum vazio', 'Em Fotos, segure numa foto para selecionar e toque em "Adicionar a um álbum".')); return; }
  gridView(main, items, { group: 'day', months: false, ctx: { album: a.id } });
}

// ---------- Favoritos, vídeos ----------
async function vFavs(main) {
  setBar(topBar('Favoritos', { back: true }));
  if (!S.loaded) await loadAll();
  main.innerHTML = '';
  const items = S.all.filter(x => x.f);
  if (!items.length) { main.innerHTML = emptyBox('heart', 'Nenhum favorito', 'Toque no ♡ de uma foto para ela aparecer aqui.'); S.list = []; return; }
  gridView(main, items, { group: 'day', months: false });
}
async function vVideos(main) {
  setBar(topBar('Vídeos', { back: true }));
  if (!S.loaded) await loadAll();
  main.innerHTML = '';
  const items = S.all.filter(x => x.k === 1);
  if (!items.length) { main.innerHTML = emptyBox('video', 'Nenhum vídeo', ''); S.list = []; return; }
  gridView(main, items, { group: 'day' });
}

// ---------- Lixeira ----------
async function vTrash(main) {
  const r = await api('media?trash=1');
  const items = r.items.map(toItem);
  const days = (S.stats && S.stats.trashDays) || 30;
  setBar(topBar('Lixeira', { back: true, actions: items.length ? `<button class="chip danger" data-act="empty-trash" style="margin-right:8px">Esvaziar</button>` : '' }));
  main.innerHTML = `<div class="head"><p>Itens na lixeira são apagados de vez depois de ${days} dias.</p></div>`;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('trash', 'Lixeira vazia', '')); S.list = []; return; }
  gridView(main, items, {
    group: 'none', ctx: { trash: true },
    badge: it => { const left = Math.max(0, Math.ceil((it.tr + days * DAY - Date.now()) / DAY)); return left <= 1 ? 'último dia' : `${left} dias`; },
  });
}

// ---------- Repetidas ----------
// grupos que o usuário mandou manter (neste aparelho): não pergunta de novo
const dupKey = g => g.items.map(x => x.id).sort((a, b) => a - b).join(',');
const dupIgnored = () => { try { return new Set(JSON.parse(localStorage.getItem('lumen-dup-ok') || '[]')); } catch { return new Set(); } };
function dupIgnore(keys) { try { const s = dupIgnored(); keys.forEach(k => s.add(k)); localStorage.setItem('lumen-dup-ok', JSON.stringify([...s].slice(-2000))); } catch { } }
const dupGroups = dp => { if (!dp) return []; const ig = dupIgnored(); return dp.groups.filter(g => !ig.has(dupKey(g))); };
const dupesLeft = dp => dupGroups(dp).reduce((n, g) => n + g.items.length - 1, 0);
/** pergunta na tela de Fotos quando acha repetidas novas */
function dupesNotice(before) {
  api('dupes').then(dp => {
    const n = dupesLeft(dp);
    let seen = 0; try { seen = +localStorage.getItem('lumen-dup-seen') || 0; } catch { }
    if (!n || n <= seen || !before.isConnected || S.view !== 'fotos') return;
    const el = document.createElement('div');
    el.className = 'dup-note';
    el.innerHTML = `${ic('copies')}<span>Achei ${plural(n, 'foto repetida', 'fotos repetidas')}. Quer apagar as cópias e deixar só 1 de cada?</span><button class="chip acc" data-r>Revisar</button><button class="ib sm" data-x title="Agora não">${ic('close')}</button>`;
    el.querySelector('[data-r]').onclick = () => go('repetidas');
    el.querySelector('[data-x]').onclick = () => { try { localStorage.setItem('lumen-dup-seen', n); } catch { } el.remove(); };
    before.before(el);
  }).catch(() => { });
}
function dupInfo(it) {
  const dir = it.path.split('/').slice(0, -1).join(' / ') || 'Fotos';
  return `${it.w && it.h ? `${it.w}×${it.h} · ` : ''}${bytes(it.size)}<br>${esc(dir)}`;
}
async function vDupes(main) {
  setBar(topBar('Fotos repetidas', { back: true }));
  const dp = await api('dupes');
  const groups = dupGroups(dp);
  const keep = new Map(groups.map(g => [dupKey(g), g.keep]));
  const draw = () => {
    if (!groups.length) {
      main.innerHTML = emptyBox('copies', 'Nenhuma foto repetida', dp.waiting ? `Ainda conferindo ${plural(dp.waiting, 'foto', 'fotos')}… volte daqui a pouco.` : 'Quando o Lumen achar a mesma foto em mais de um arquivo, ela aparece aqui.');
      return;
    }
    const extra = groups.reduce((n, g) => n + g.items.length - 1, 0);
    main.innerHTML = `<div class="head"><p>${plural(groups.length, 'foto aparece', 'fotos aparecem')} mais de uma vez (${plural(extra, 'cópia', 'cópias')} a mais). Fica a marcada com ✓; toque em outra para trocar. As cópias vão para a lixeira e podem ser restauradas por ${(S.stats && S.stats.trashDays) || 30} dias.</p>
      ${dp.waiting ? `<p class="smart-st">Ainda conferindo ${plural(dp.waiting, 'foto', 'fotos')}…</p>` : ''}</div>
      <div class="dup-all"><button class="btn red" data-all>${ic('trash')}Apagar ${plural(extra, 'cópia', 'cópias')} e deixar 1 de cada</button></div>
      ${groups.map((g, i) => { const k = keep.get(dupKey(g)); return `<section class="dup" data-g="${i}">
        <div class="dup-h"><b>${g.kind === 'igual' ? 'Arquivos idênticos' : 'Mesma foto em outro arquivo'}</b><small>${esc(shortDate(g.t))}</small></div>
        <div class="dup-row">${g.items.map(it => `<button class="dup-it${it.id === k ? ' on' : ''}" data-id="${it.id}"><span class="dup-im"><img src="${thumb(it.id)}" alt="" loading="lazy">${it.id === k ? `<i class="dup-ok">${ic('check')}</i>` : ''}${it.fav ? `<i class="dup-fav">${ic('heartf')}</i>` : ''}</span><small>${it.id === k ? '<b>Fica</b>' : 'Vai para a lixeira'}<br>${dupInfo(it)}</small></button>`).join('')}</div>
        <div class="dup-acts"><button class="chip" data-keepall>Manter todas</button><button class="chip danger" data-one>${ic('trash')}Apagar ${g.items.length === 2 ? 'a outra' : 'as outras'}</button></div>
      </section>`; }).join('')}`;
  };
  const clean = async list => {
    const body = { groups: list.map(g => { const k = keep.get(dupKey(g)); return { keep: k, remove: g.items.map(x => x.id).filter(id => id !== k) }; }) };
    const r = await api('dupes/clean', { body });
    toast(plural(r.n, 'cópia foi para a lixeira', 'cópias foram para a lixeira'));
    S.loaded = false;
    for (const g of list) groups.splice(groups.indexOf(g), 1);
    draw();
  };
  draw();
  main.onclick = async e => {
    const sec = e.target.closest('[data-g]');
    if (e.target.closest('[data-all]')) {
      const extra = groups.reduce((n, g) => n + g.items.length - 1, 0);
      if (await confirmSheet(`Apagar ${plural(extra, 'cópia', 'cópias')}?`, 'Fica 1 de cada foto (a marcada com ✓). As cópias vão para a lixeira; álbuns e favoritos passam para a que fica.', 'Apagar cópias', true)) clean(groups.slice()).catch(fail);
      return;
    }
    if (!sec) return;
    const g = groups[+sec.dataset.g];
    const it = e.target.closest('[data-id]');
    if (it) { keep.set(dupKey(g), +it.dataset.id); const y = scrollY; draw(); scrollTo(0, y); return; }
    if (e.target.closest('[data-keepall]')) { dupIgnore([dupKey(g)]); groups.splice(groups.indexOf(g), 1); const y = scrollY; draw(); scrollTo(0, y); toast('Ok, não pergunto mais sobre essas'); return; }
    if (e.target.closest('[data-one]')) clean([g]).catch(fail);
  };
}

// ---------- Pastas ----------
async function vFolders(main) {
  setBar(topBar('Pastas', { actions: btn('rescan', 'refresh', 'Procurar fotos novas') }));
  const j = await api('folders');
  S.folders = j.folders;
  if (!j.folders.length) { main.innerHTML = emptyBox('folder', 'Nenhuma pasta', 'As pastas dentro de "Fotos" no Umbrel aparecem aqui.'); return; }
  main.innerHTML = `<div class="head"><p>Suas pastas em "Fotos${S.me ? ' / ' + esc(S.me.folder) : ''}" no app Arquivos do Umbrel.</p></div><div class="cards">${j.folders.map((f, i) => {
    const parts = f.label ? f.label.split('/') : [];
    const name = parts.length ? parts[parts.length - 1] : (f.path ? 'Minha pasta' : 'Fotos (raiz)');
    const parent = parts.slice(0, -1).join(' / ');
    return `<div class="card" data-i="${i}"><div class="cv"><img src="${thumb(f.cover)}" alt="" loading="lazy"></div><div class="nm">${esc(name)}</div>${parent ? `<div class="folder-path">${esc(parent)}</div>` : ''}<div class="ct">${plural(f.count, 'item', 'itens')}</div></div>`;
  }).join('')}</div>`;
  main.onclick = e => { const c = e.target.closest('[data-i]'); if (c) go('pasta', j.folders[+c.dataset.i].path || '.'); };
}
async function vFolder(main, f) {
  const p = f === '.' ? '' : f;
  const mine = S.me && (p === S.me.folder || p.startsWith(S.me.folder + '/'));
  const label = mine ? p.slice(S.me.folder.length + 1) : p;
  setBar(topBar(label ? label.split('/').pop() : (p ? 'Minha pasta' : 'Fotos (raiz)'), { back: true }));
  const r = await api('media?folder=' + encodeURIComponent(p));
  const items = r.items.map(toItem);
  main.innerHTML = `<div class="head"><p>${esc(p ? 'Fotos / ' + p.split('/').join(' / ') : 'Fotos')} · ${plural(items.length, 'item', 'itens')}</p></div>`;
  void label;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('folder', 'Pasta vazia', '')); return; }
  gridView(main, items, { group: 'day' });
}

// ---------- Busca ----------
function dateQuery(q) {
  const s = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const ms = MESES.map(m => m.normalize('NFD').replace(/[̀-ͯ]/g, ''));
  let month = -1, year = 0, day = 0, rest = s;
  const ym = rest.match(/\b(19|20)\d{2}\b/); if (ym) { year = +ym[0]; rest = rest.replace(ym[0], ' '); }
  for (let i = 0; i < 12; i++) { const re = new RegExp('\\b' + ms[i].slice(0, 3) + '[a-z]*\\b'); if (re.test(rest)) { month = i; rest = rest.replace(re, ' '); break; } }
  const dm = rest.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dm) { day = +dm[1]; month = +dm[2] - 1; if (dm[3]) year = +dm[3] < 100 ? 2000 + +dm[3] : +dm[3]; rest = rest.replace(dm[0], ' '); }
  else { const d1 = rest.match(/\b(\d{1,2})\b/); if (d1 && month >= 0) { day = +d1[1]; rest = rest.replace(d1[0], ' '); } }
  rest = rest.replace(/\bde\b/g, ' ').trim();
  if ((month < 0 && !year) || rest) return null;
  return it => { const d = D(it.t); return (!year || d.getUTCFullYear() === year) && (month < 0 || d.getUTCMonth() === month) && (!day || d.getUTCDate() === day); };
}
async function vSearch(main, q) {
  setBar(`<div class="top"><button class="ib" data-act="back">${ic('back')}</button><form class="searchbox" id="sform"><input id="sq" type="search" placeholder="Buscar: dezembro 2024, 25/12, praia, Galaxy…" value="${esc(q)}" enterkeyhint="search" autocomplete="off"><button class="ib" type="submit">${ic('search')}</button></form></div>`);
  const form = $('#sform');
  form.onsubmit = e => { e.preventDefault(); const v = $('#sq').value.trim(); go('busca', v); };
  if (!q) { setTimeout(() => $('#sq') && $('#sq').focus(), 50); main.innerHTML = emptyBox('search', 'Busque por data, pasta, nome ou celular', 'Exemplos: "dezembro 2024", "25/12", "Viagem", "IMG_2024", "Galaxy".'); return; }
  if (!S.loaded) await loadAll();
  let items;
  const f = dateQuery(q);
  if (f) items = S.all.filter(f);
  else items = (await api('search?q=' + encodeURIComponent(q))).items.map(toItem);
  main.innerHTML = `<div class="head"><p>${plural(items.length, 'resultado', 'resultados')}</p></div>`;
  if (!items.length) { main.insertAdjacentHTML('beforeend', emptyBox('search', 'Nada encontrado', '')); return; }
  gridView(main, items, { group: 'day' });
}

// ---------- Ajustes ----------
let setTimer = 0;
async function vSettings(main) {
  setBar(topBar('Ajustes'));
  clearInterval(setTimer);
  const draw = async () => {
    if (S.view !== 'ajustes') { clearInterval(setTimer); return; }
    let st;
    try { st = S.stats = await api('stats'); } catch (e) { return fail(e); }
    const used = st.disk.total ? (st.disk.total - st.disk.free) / st.disk.total : 0;
    let html = `<div class="panel"><h3>Biblioteca</h3>
      <div class="stat"><div><b>${(st.photos || 0).toLocaleString('pt-BR')}</b><small>${st.photos === 1 ? 'foto' : 'fotos'}</small></div><div><b>${(st.videos || 0).toLocaleString('pt-BR')}</b><small>${st.videos === 1 ? 'vídeo' : 'vídeos'}</small></div><div><b>${bytes(st.bytes)}</b><small>ocupado</small></div></div>
      <div class="prow">${ic('cloud')}<div class="tx">Espaço no Umbrel<small>${bytes(st.disk.free)} livres de ${bytes(st.disk.total)}</small><div class="meter"><i style="width:${(used * 100).toFixed(1)}%"></i></div></div></div>
      ${st.pending ? `<div class="prow">${ic('refresh')}<div class="tx">Preparando ${plural(st.pending, 'item', 'itens')}…<small>Criando miniaturas e lendo as datas. As fotos já aparecem enquanto isso.</small></div></div>` : ''}
      ${st.failed ? `<div class="prow">${ic('info')}<div class="tx">${plural(st.failed, 'arquivo não pôde ser lido', 'arquivos não puderam ser lidos')}<small>Continuam guardados e dá para baixar o original.</small></div></div>` : ''}
      <div class="prow">${ic('folder')}<div class="tx">Procurar fotos novas na pasta<small>${st.scanning ? 'Procurando agora…' : 'Última vez ' + (st.lastScan ? ago(st.lastScan) : '—') + '. Ele também procura sozinho a cada 30 min.'}</small></div><button class="chip" data-act="rescan">Procurar</button></div>
      <div class="prow">${ic('trash')}<div class="tx">Lixeira<small>${plural(st.trash || 0, 'item', 'itens')} · apagados de vez depois de ${st.trashDays} dias</small></div><button class="chip" data-go="lixeira">Abrir</button></div>
    </div>`;
    if (N) html += backupPanel();
    else html += `<div class="panel"><h3>Backup do celular</h3><div class="prow">${ic('phone')}<div class="tx">Use o app Lumen para Android<small>Ele envia sozinho as fotos novas da câmera para cá, em casa ou pelo Tailscale.</small></div></div></div>`;
    if (st.devices && st.devices.length) html += `<div class="panel"><h3>Celulares que fazem backup</h3>${st.devices.map(d => `<div class="prow">${ic('phone')}<div class="tx">${esc(d.device)}<small>${plural(d.n, 'item enviado', 'itens enviados')} · último ${ago(d.last)}</small></div></div>`).join('')}</div>`;
    if (N) html += connPanel();
    html += accountPanel();
    if (S.me && S.me.admin) html += await usersPanel();
    html += `<p style="color:var(--mut);text-align:center;font-size:12.5px;margin:22px">Lumen ${VERSION}${N && N.version ? ' · app ' + esc(N.version()) : ''}</p>`;
    const keep = document.activeElement && document.activeElement.closest && document.activeElement.closest('#main') ? document.activeElement.id : null;
    if (keep) return; // não redesenha enquanto digita
    main.innerHTML = html;
  };
  main.onclick = async e => {
    const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
    const ua = e.target.closest('[data-user]');
    if (ua) { try { await userAction(ua.dataset.user, +ua.dataset.id); await draw(); } catch (err) { fail(err); } return; }
    const sw = e.target.closest('[data-bk]');
    if (sw && N) {
      const st = JSON.parse(N.getBackupState());
      const k = sw.dataset.bk;
      if (k === 'folder') {
        const id = sw.dataset.id;
        const on = new Set(st.folders.filter(f => f.on).map(f => f.id));
        on.has(id) ? on.delete(id) : on.add(id);
        N.setBackup(JSON.stringify({ folders: [...on] }));
      } else if (k === 'memNotify' && !st.memNotify) {
        N.setBackup(JSON.stringify({ memNotify: true }));
        if (!st.notifOk) N.requestPermission();
      } else if (k === 'freeDays') {
        N.setBackup(JSON.stringify({ freeDays: +sw.dataset.v }));
        freePanel.asked = 0;
      } else if (k === 'freeAuto' && !st.freeAuto) {
        if (await confirmSheet('Apagar do celular o que já está no Lumen?', 'Quando você abrir o app, o Lumen confere com o servidor e pergunta se pode apagar do celular as fotos e vídeos que já estão guardados. Eles continuam no Lumen.', 'Ligar', false)) N.setBackup(JSON.stringify({ freeAuto: true }));
      } else if (k === 'enabled' && !st.enabled && st.permission !== 'granted') {
        N.requestPermission();
      } else N.setBackup(JSON.stringify({ [k]: !st[k] }));
      setTimeout(draw, 150);
    }
  };
  await draw();
  setTimer = setInterval(draw, N ? 2000 : 8000);
}
function accountPanel() {
  const u = S.me || {};
  return `<div class="panel"><h3>Minha conta</h3>
    <div class="prow">${ic('phone')}<div class="tx">${esc(u.name || '')}${u.admin ? ' <span style="color:var(--acc);font-size:12px">· administrador</span>' : ''}<small>Usuário: ${esc(u.login || '')} · pasta Fotos / ${esc(u.folder || '')}</small></div></div>
    <div class="prow"><div class="tx">Trocar minha senha</div><button class="chip" data-user="mypass">Trocar</button></div>
    <div class="prow">${ic('logout')}<div class="tx">Sair<small>Pede usuário e senha de novo neste aparelho</small></div><button class="chip" data-act="logout">Sair</button></div>
  </div>`;
}
async function usersPanel() {
  let us = [];
  try { us = (await api('users')).users; } catch { return ''; }
  return `<div class="panel"><h3>Usuários</h3>
    ${us.map(u => `<div class="prow">${ic('phone')}<div class="tx">${esc(u.name)}${u.admin ? ' <span style="color:var(--acc);font-size:12px">· administrador</span>' : ''}<small>${esc(u.login)} · ${plural(u.n, 'item', 'itens')} · ${bytes(u.bytes)}</small></div>
      <button class="chip" data-user="reset" data-id="${u.id}">Senha</button>${u.admin ? '' : `<button class="chip danger" data-user="delete" data-id="${u.id}">Apagar</button>`}</div>`).join('')}
    <div class="prow"><div class="tx"><small>Cada pessoa vê só as próprias fotos. As fotos dela ficam em Fotos / Nome.</small></div><button class="chip acc" data-user="new">${ic('plus')}Novo usuário</button></div>
  </div>`;
}
function formSheet(title, fields, okLabel) {
  return new Promise(res => {
    let done = false;
    sheet(`<h3>${esc(title)}</h3>${fields.map((f, i) => `<label style="display:block;color:var(--mut);font-size:13px;margin:10px 0 6px">${esc(f.label)}</label><input class="field" data-f="${i}" type="${f.type || 'text'}" autocomplete="off" autocapitalize="${f.caps || 'sentences'}" value="${esc(f.value || '')}">`).join('')}
      <div class="err" style="color:var(--red);min-height:20px;margin-top:8px"></div><div class="acts"><button class="btn sec" data-no>Cancelar</button><button class="btn pri" data-ok>${esc(okLabel)}</button></div>`, (el, close) => {
      setTimeout(() => el.querySelector('input').focus(), 60);
      el.querySelector('[data-no]').onclick = () => { done = true; close(); res(null); };
      const ok = async () => {
        const vals = $$('input', el).map(i => i.value);
        try { await fields.onOk(vals); done = true; close(); res(vals); }
        catch (err) { el.querySelector('.err').textContent = err.message; }
      };
      el.querySelector('[data-ok]').onclick = ok;
      el.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); if (!done) res(null); } });
      obs.observe(document.body, { childList: true });
    });
  });
}
async function userAction(kind, id) {
  if (kind === 'new') {
    const f = [{ label: 'Nome (aparece no app e vira a pasta dela)' }, { label: 'Usuário (para entrar)', caps: 'none' }, { label: 'Senha', type: 'password' }];
    f.onOk = ([name, login, password]) => api('users', { body: { name, login: login || name, password } });
    if (await formSheet('Novo usuário', f, 'Criar')) toast('Usuário criado');
  } else if (kind === 'reset') {
    const f = [{ label: 'Senha nova', type: 'password' }];
    f.onOk = ([password]) => api('users/' + id, { method: 'PATCH', body: { password } });
    if (await formSheet('Redefinir a senha', f, 'Salvar')) toast('Senha trocada');
  } else if (kind === 'mypass') {
    const f = [{ label: 'Senha atual', type: 'password' }, { label: 'Senha nova', type: 'password' }];
    f.onOk = ([current, password]) => api('me/password', { body: { current, password } });
    if (await formSheet('Trocar minha senha', f, 'Salvar')) toast('Senha trocada');
  } else if (kind === 'delete') {
    const files = await new Promise(res => {
      sheet(`<h3>Apagar este usuário?</h3><p>Ele não consegue mais entrar. E as fotos dele?</p>
        <button class="opt" data-k="keep"><span class="cv">${ic('folder')}</span><span>Manter as fotos<br><small style="color:var(--mut)">Ficam com você (administrador)</small></span></button>
        <button class="opt" data-k="del"><span class="cv" style="color:var(--red)">${ic('trash')}</span><span style="color:var(--red)">Apagar as fotos também<br><small style="color:var(--mut)">Some tudo da pasta dele. Não dá para desfazer.</small></span></button>`, (el, close) => {
        el.onclick = e => { const o = e.target.closest('[data-k]'); if (o) { close(); res(o.dataset.k); } };
        const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); res(null); } });
        obs.observe(document.body, { childList: true });
      });
    });
    if (!files) return;
    await api(`users/${id}${files === 'del' ? '?files=1' : ''}`, { method: 'DELETE' });
    toast('Usuário apagado');
  }
}
function backupPanel() {
  let st;
  try { st = JSON.parse(N.getBackupState()); } catch { return ''; }
  const s = st.status || {};
  const sw = (k, on) => `<button class="sw${on ? ' on' : ''}" data-bk="${k}" aria-label="ligar/desligar"></button>`;
  let line = '';
  if (s.running) line = s.total ? `Enviando ${Math.min(s.done + 1, s.total)} de ${s.total}${s.current ? ' · ' + esc(s.current) : ''}` : 'Procurando fotos novas…';
  else if (s.error) line = 'Último erro: ' + esc(s.error);
  else if (s.lastRun) line = `Último backup ${ago(s.lastRun)}${s.pending ? ' · faltam ' + s.pending : ' · tudo em dia ✓'}`;
  else line = st.enabled ? 'Aguardando o primeiro backup' : 'Desligado';
  if (st.enabled && 'memNotify' in st && !s.running) line += `<br>Foto nova na galeria sobe sozinha em alguns segundos${st.wifiOnly ? ' (no Wi-Fi)' : ''}`;
  const pct = s.running && s.total ? (s.done / s.total * 100) : 0;
  return `<div class="panel"><h3>Backup deste celular</h3>
    ${st.permission !== 'granted' ? `<div class="warn">O app precisa da permissão de fotos e vídeos ("Permitir tudo") para fazer o backup. <button class="btn sec" data-act="perm" style="height:30px;padding:0 6px">Dar permissão</button></div>` : ''}
    <div class="prow">${ic('cloud')}<div class="tx">Backup automático<small>${line}</small>${s.running ? `<div class="meter"><i style="width:${pct}%"></i></div>` : ''}</div>${sw('enabled', st.enabled)}</div>
    <div class="prow"><div class="tx">Só pelo Wi-Fi<small>Se desligar, usa os dados móveis também (fora de casa, pelo Tailscale)</small></div>${sw('wifiOnly', st.wifiOnly)}</div>
    <div class="prow"><div class="tx">Só carregando<small>Espera o celular estar na tomada</small></div>${sw('charging', st.charging)}</div>
    <div class="prow"><div class="tx">Enviar também os vídeos</div>${sw('videos', st.videos)}</div>
    <h3 style="margin-top:14px">Pastas do celular</h3>
    ${(st.folders || []).length ? st.folders.map(f => `<div class="prow">${ic('folder')}<div class="tx">${esc(f.name)}<small>${plural(f.count, 'item', 'itens')}</small></div>${`<button class="sw${f.on ? ' on' : ''}" data-bk="folder" data-id="${esc(f.id)}"></button>`}</div>`).join('') : `<div class="prow"><div class="tx"><small>${st.permission === 'granted' ? 'Nenhuma pasta com fotos encontrada' : 'Dê a permissão para ver as pastas'}</small></div></div>`}
    <div class="prow"><div class="tx">${s.uploaded ? plural(s.uploaded, 'item deste celular já está', 'itens deste celular já estão') + ' no Lumen' : ''}</div><button class="chip acc" data-act="backup-now">${ic('upload')}Fazer backup agora</button></div>
  </div>${freePanel(st)}${memPanel(st)}`;
}
/** Notificações de lembranças (só no app Android 1.3 ou mais novo) */
function memPanel(st) {
  if (!N || !N.memTest || !('memNotify' in st)) return '';
  const sw = (k, on) => `<button class="sw${on ? ' on' : ''}" data-bk="${k}" aria-label="ligar/desligar"></button>`;
  return `<div class="panel"><h3>Lembranças</h3>
    <div class="prow">${ic('star')}<div class="tx">Avisar sobre lembranças<small>No máximo uma notificação por dia, entre 9h e 21h: "Neste dia", viagens, meses e momentos com pessoas</small></div>${sw('memNotify', st.memNotify)}</div>
    ${st.memNotify && !st.notifOk ? `<div class="prow"><div class="tx">As notificações do Lumen estão bloqueadas<small>Sem elas não dá para avisar.</small></div><button class="chip acc" data-act="perm">Permitir</button></div>` : ''}
    ${st.memNotify ? `<div class="prow"><div class="tx"><small>Quer ver como fica? Toque em "Testar" e a notificação aparece agora.</small></div><button class="chip" data-act="mem-test">Testar</button></div>` : ''}
  </div>`;
}
/** aberto por uma notificação: mostra Fotos e abre a lembrança */
async function vMemoryOpen(main, key) {
  history.replaceState(null, '', '#/fotos');
  S.view = 'fotos'; S.arg = '';
  await vPhotos(main);
  let r = null;
  try { r = await api('memories'); } catch { }
  const m = r && r.memories.find(x => x.key === key);
  if (m) openStory(m); else toast('Essa lembrança não está mais disponível');
}
/** Liberar espaço: apagar do celular o que já está guardado no Lumen (só no app Android novo) */
function freePanel(st) {
  if (!N || !N.freeScan || !('freeAuto' in st)) return '';
  if (!st.freeSupported) return `<div class="panel"><h3>Liberar espaço no celular</h3><div class="prow"><div class="tx"><small>Precisa do Android 11 ou mais novo.</small></div></div></div>`;
  const f = st.free || {};
  // confere de tempos em tempos quanto dá para liberar
  if (!f.busy && (!f.at || Date.now() - f.at > 120000) && (!freePanel.asked || Date.now() - freePanel.asked > 120000)) { freePanel.asked = Date.now(); N.freeScan(); }
  const sw = (k, on) => `<button class="sw${on ? ' on' : ''}" data-bk="${k}" aria-label="ligar/desligar"></button>`;
  const days = st.freeDays;
  let line;
  if (f.busy) line = 'Conferindo com o servidor…';
  else if (f.error) line = esc(f.error);
  else if (f.count) line = `<b style="color:var(--fg)">${plural(f.count, 'item', 'itens')} (${bytes(f.bytes)})</b> já ${f.count === 1 ? 'está guardado' : 'estão guardados'} no Lumen e ${f.count === 1 ? 'pode' : 'podem'} sair do celular`;
  else if (f.at) line = 'Nada para liberar agora' + (days ? ` (as dos últimos ${days} dias ficam no celular)` : '');
  else line = '';
  const freed = f.freedAt ? `<small>Última vez: ${plural(f.freedCount, 'item apagado', 'itens apagados')} (${bytes(f.freedBytes)}) ${ago(f.freedAt)}</small>` : '';
  return `<div class="panel"><h3>Liberar espaço no celular</h3>
    <div class="prow">${ic('phone')}<div class="tx">Apagar do celular o que já está no Lumen<small>${st.freeManage ? 'Ao abrir o app, apaga sozinho as fotos e vídeos que o servidor confirmou que guardou' : 'Ao abrir o app, pergunta se pode apagar as fotos e vídeos que o servidor confirmou que guardou'}</small></div>${sw('freeAuto', st.freeAuto)}</div>
    <div class="prow"><div class="tx">Manter no celular as mais recentes<small>As tiradas nos últimos dias ficam no celular para ver sem internet</small>
      <div class="days">${[0, 7, 30, 90].map(d => `<button class="chip${d === days ? ' acc' : ''}" data-bk="freeDays" data-v="${d}">${d ? d + ' dias' : 'Nenhuma'}</button>`).join('')}</div></div></div>
    <div class="prow"><div class="tx">${line ? `<span style="font-size:13.5px;color:var(--mut)">${line}</span>` : ''}${freed}</div><button class="chip danger" data-act="free-now"${f.busy ? ' disabled' : ''}>${ic('trash')}Liberar espaço agora</button></div>
    ${st.freeManageAsk && !st.freeManage ? `<div class="prow"><div class="tx">Apagar sem perguntar toda vez<small>O Android pede confirmação a cada vez. Se quiser, permita "Gerenciar mídia" para o Lumen.</small></div><button class="chip" data-act="free-manage">Permitir</button></div>` : ''}
    <div class="prow"><div class="tx"><small>Só sai do celular o que o servidor confirma, na hora, que está guardado (fora da lixeira e com o arquivo inteiro). As fotos continuam no Lumen.</small></div></div>
  </div>`;
}
window.__lumenFreeAsk = async (n, b) => {
  if (await confirmSheet(`Liberar ${bytes(b)} no celular?`, `${plural(n, 'foto ou vídeo', 'fotos e vídeos')} deste celular já ${n === 1 ? 'está guardado' : 'estão guardados'} no Lumen. Quer apagar do celular? Continua${n === 1 ? '' : 'm'} no Lumen.`, 'Apagar do celular', true)) N.freeNow();
};
window.__lumenFreed = (n, b, err) => {
  if (n) toast(`Pronto: ${bytes(b)} liberados no celular (${plural(n, 'item', 'itens')})`);
  else if (err === 'nada') toast('Nada para liberar: o que está no celular ainda não está no Lumen ou é recente');
  else if (err) toast(err);
};
function connPanel() {
  let c = {};
  try { c = JSON.parse(N.getConfig()); } catch { }
  return `<div class="panel"><h3>Conexão com o servidor</h3>
    <div class="prow"><div class="tx">Em casa<small>IP do Umbrel na rede de casa</small><input class="field" id="cf-home" style="margin-top:8px" value="${esc(c.home || '')}" placeholder="192.168.0.249:4700"></div></div>
    <div class="prow"><div class="tx">Fora de casa (Tailscale)<small>IP do Umbrel no Tailscale, começa com 100.</small><input class="field" id="cf-remote" style="margin-top:8px" value="${esc(c.remote || '')}" placeholder="100.x.x.x:4700"></div></div>
    <div class="prow"><div class="tx"><small>Usando agora: ${esc(c.active || '—')}</small></div><button class="chip acc" data-act="save-conn">Salvar</button></div>
    <div class="prow"><div class="tx"><a href="https://github.com/vitoralbert61-a11y/Lumen-app/blob/main/PRIVACIDADE.md" style="color:var(--acc)">Política de privacidade</a></div></div>
  </div>`;
}

// ---------------- ações ----------------
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.closest('.viewer')) return;
  const a = b.dataset.act;
  try {
    switch (a) {
      case 'back': if (history.length > 1 && !(history.state && history.state.root)) history.back(); else go('fotos'); break;
      case 'search': go('busca'); break;
      case 'upload': if (N && N.pickUpload) N.pickUpload(); else $('#picker').click(); break;
      case 'rescan': await api('rescan', { body: {} }); toast('Procurando fotos novas na pasta…'); setTimeout(refresh, 4000); break;
      case 'new-album': await newAlbum([]); break;
      case 'album-rename': {
        const a2 = S.albums.find(x => String(x.id) === S.arg);
        const name = await promptSheet('Renomear álbum', a2 && a2.name, 'Salvar');
        if (name) { await api('albums/' + S.arg, { method: 'PATCH', body: { name } }); render(); }
        break;
      }
      case 'album-delete':
        if (await confirmSheet('Apagar este álbum?', 'Só o álbum é apagado. As fotos continuam na biblioteca.', 'Apagar álbum', true)) { await api('albums/' + S.arg, { method: 'DELETE' }); go('albuns'); }
        break;
      case 'empty-trash':
        if (await confirmSheet('Esvaziar a lixeira?', 'Os arquivos são apagados de vez do Umbrel. Não dá para desfazer.', 'Apagar tudo', true)) { const r = await api('empty-trash', { body: {} }); toast(plural(r.n, 'item apagado', 'itens apagados')); render(); }
        break;
      case 'logout': await api('logout', { body: {} }); if (N && N.setToken) N.setToken(''); location.reload(); break;
      case 'perm': N && N.requestPermission(); break;
      case 'free-now': if (N && N.freeNow) { N.freeNow(); toast('Conferindo com o servidor…'); } break;
      case 'free-manage': if (N && N.openManageMedia) N.openManageMedia(); break;
      case 'mem-test': if (N && N.memTest) { N.memTest(); toast('Procurando uma lembrança…'); } break;
      case 'backup-now': N && N.backupNow(); toast('Backup iniciado'); break;
      case 'save-conn': N && N.setConfig(JSON.stringify({ home: $('#cf-home').value, remote: $('#cf-remote').value })); toast('Endereços salvos'); break;
      case 'sel-clear': clearSel(); break;
      case 'sel-fav': await setFav([...S.sel], !([...S.sel].every(id => (S.byId.get(id) || {}).f))); clearSel(); break;
      case 'sel-album': await pickAlbum([...S.sel]); break;
      case 'sel-dl': download([...S.sel]); clearSel(); break;
      case 'sel-share': share([...S.sel]); break;
      case 'sel-trash': await doTrash([...S.sel]); break;
      case 'sel-sep': await pickSmart([...S.sel]); break;
      case 'go-map': go('mapa'); break;
      case 'faces-rescan': { b.classList.add('spinning'); const r = await api('people/rescan', { body: {} }); toast(r.n ? `Procurando rostos de novo em ${plural(r.n, 'foto', 'fotos')}…` : 'Procurando rostos nas fotos novas…'); setTimeout(() => render(), 1500); break; }
      case 'smart-rescan': { b.classList.add('spinning'); await api('smart/rescan', { body: {} }); toast('Analisando as fotos de novo…'); setTimeout(() => render(), 1500); break; }
      case 'sel-notperson': {
        const ids = [...S.sel];
        await api(`people/${S.arg}/remove`, { body: { ids } });
        toast(`Ok! ${plural(ids.length, 'foto tirada', 'fotos tiradas')} desta pessoa.`);
        clearSel(); render(); break;
      }
      case 'person-name': {
        const p = S.person || {};
        const name = await promptSheet('Quem é?', p.name || '', 'Salvar');
        if (name == null) break;
        const r = await api('people/' + S.arg, { method: 'PATCH', body: { name } });
        if (r.merged) { toast(`Juntado com "${name}", que já existia`); go('pessoa', r.id); } else render();
        break;
      }
      case 'person-merge': {
        const other = await pickPerson('É a mesma pessoa que…', +S.arg);
        if (!other) break;
        await api('people/merge', { body: { ids: [other, +S.arg] } });
        toast('Pessoas juntadas');
        go('pessoa', other); break;
      }
      case 'person-hide': {
        const p = S.person || {};
        await api('people/' + S.arg, { method: 'PATCH', body: { hidden: !p.hidden } });
        toast(p.hidden ? 'Pessoa aparece de novo' : 'Pessoa escondida (aparece em Ver todas)');
        if (p.hidden) render(); else go('albuns'); break;
      }
      case 'sel-notcat': {
        const ids = [...S.sel];
        await api('smart/teach', { body: { key: S.arg, ids, pos: false } });
        toast(`Ok! ${plural(ids.length, 'foto tirada', 'fotos tiradas')}. O Lumen aprende com isso.`);
        clearSel(); render(); break;
      }
      case 'smart-album': {
        const c = (S.smart || {}).cat;
        const name = await promptSheet('Salvar como álbum', c ? c.name : '', 'Criar álbum');
        if (name) { const r = await api('smart/album', { body: { key: S.arg, name } }); toast(`Álbum "${name}" criado com ${plural(r.n, 'item', 'itens')}`); }
        break;
      }
      case 'smart-rename': {
        const c = (S.smart || {}).cat;
        const name = await promptSheet('Renomear categoria', c ? c.name : '', 'Salvar');
        if (name) { await api('smart/cats/' + S.arg.slice(1), { method: 'PATCH', body: { name } }); render(); }
        break;
      }
      case 'smart-delete':
        if (await confirmSheet('Apagar esta categoria?', 'Só a categoria some. As fotos continuam na biblioteca.', 'Apagar categoria', true)) { await api('smart/cats/' + S.arg.slice(1), { method: 'DELETE' }); go('albuns'); }
        break;
      case 'sel-unalbum': { const ids = [...S.sel]; await api(`albums/${S.arg}/remove`, { body: { ids } }); toast(`${plural(ids.length, 'item tirado', 'itens tirados')} do álbum`); clearSel(); render(); break; }
      case 'sel-restore': { const ids = [...S.sel]; await api('restore', { body: { ids } }); toast(plural(ids.length, 'item restaurado', 'itens restaurados')); clearSel(); await refresh(true); break; }
      case 'sel-purge': {
        const ids = [...S.sel];
        if (await confirmSheet(`Apagar ${plural(ids.length, 'item', 'itens')} de vez?`, 'Os arquivos somem do Umbrel. Não dá para desfazer.', 'Apagar de vez', true)) { await api('purge', { body: { ids } }); clearSel(); render(); }
        break;
      }
    }
  } catch (err) { fail(err); }
});

async function setFav(ids, fav) {
  await api('fav', { body: { ids, fav } });
  for (const id of ids) { const it = S.byId.get(id); if (it) it.f = fav ? 1 : 0; for (const x of S.list) if (x.id === id) x.f = fav ? 1 : 0; if (S.grid) S.grid.refreshTile(id); }
  toast(fav ? (ids.length > 1 ? plural(ids.length, 'favorito', 'favoritos') + ' adicionados' : 'Adicionada aos favoritos') : 'Tirado dos favoritos');
}
async function doTrash(ids, afterViewer) {
  if (!ids.length) return;
  await api('trash', { body: { ids } });
  dropLocal(ids);
  clearSel();
  toast(`${plural(ids.length, 'item movido', 'itens movidos')} para a lixeira`, 'Desfazer', async () => { await api('restore', { body: { ids } }); await refresh(true); });
  if (!afterViewer) render();
}
function dropLocal(ids) {
  const s = new Set(ids);
  S.all = S.all.filter(x => !s.has(x.id));
  ids.forEach(id => S.byId.delete(id));
}
function download(ids) {
  ids.forEach((id, i) => setTimeout(() => {
    const a = document.createElement('a');
    a.href = `/api/original/${id}?dl=1`;
    a.download = '';
    document.body.append(a); a.click(); a.remove();
  }, i * 400));
  if (ids.length > 1) toast(`Baixando ${ids.length} arquivos…`);
}
function share(ids) {
  if (!N || !N.share) return;
  N.share(JSON.stringify(ids.map(id => ({ id, url: location.origin + '/api/original/' + id }))));
}
async function newAlbum(ids) {
  const name = await promptSheet('Novo álbum', '', 'Criar');
  if (!name) return;
  const r = await api('albums', { body: { name, ids } });
  toast(ids.length ? `Álbum "${name}" criado com ${plural(ids.length, 'item', 'itens')}` : `Álbum "${name}" criado`);
  clearSel();
  if (!ids.length) go('album', r.id);
}
async function pickAlbum(ids) {
  const { albums } = await api('albums');
  sheet(`<h3>Adicionar a um álbum</h3>
    <button class="opt" data-new><span class="cv">${ic('plus')}</span><span>Novo álbum</span></button>
    ${albums.map(a => `<button class="opt" data-id="${a.id}"><span class="cv">${a.cover ? `<img src="${thumb(a.cover)}" alt="">` : ic('albums')}</span><span>${esc(a.name)}<br><small style="color:var(--mut)">${plural(a.count, 'item', 'itens')}</small></span></button>`).join('')}`,
    (el, close) => {
      el.onclick = async e => {
        const o = e.target.closest('.opt'); if (!o) return;
        close();
        try {
          if (o.hasAttribute('data-new')) return await newAlbum(ids);
          await api(`albums/${o.dataset.id}/add`, { body: { ids } });
          const a = albums.find(x => String(x.id) === o.dataset.id);
          toast(`${plural(ids.length, 'item adicionado', 'itens adicionados')} a "${a ? a.name : 'álbum'}"`);
          clearSel();
        } catch (err) { fail(err); }
      };
    });
}

// ---------------- visualizador ----------------
let viewer = null;
function openViewer(list, index, ctx) {
  if (viewer) viewer.close(true);
  viewer = new Viewer(list, index, ctx);
}
class Viewer {
  constructor(list, index, ctx) {
    this.list = list; this.i = index; this.ctx = ctx || {};
    this.z = { s: 1, x: 0, y: 0 };
    this.info = null;
    const el = this.el = document.createElement('div');
    el.className = 'viewer';
    el.innerHTML = `<div class="stage"></div>
      <div class="vbar">
        <button class="ib" data-v="close" title="Fechar">${ic('back')}</button>
        <div class="when"><b></b><small></small></div>
        ${this.ctx.trash ? `<button class="ib" data-v="restore" title="Restaurar">${ic('restore')}</button><button class="ib" data-v="purge" title="Apagar de vez">${ic('trash')}</button>` :
        `<button class="ib" data-v="fav" title="Favoritar (F)">${ic('heart')}</button>
         ${N && N.share ? `<button class="ib" data-v="share" title="Compartilhar">${ic('share')}</button>` : ''}
         <button class="ib" data-v="info" title="Informações (I)">${ic('info')}</button>
         <button class="ib" data-v="trash" title="Mover para a lixeira (Del)">${ic('trash')}</button>
         <button class="ib" data-v="more" title="Mais">${ic('more')}</button>`}
      </div>
      <button class="vnav l" data-v="prev">${ic('left')}</button><button class="vnav r" data-v="next">${ic('right')}</button>
      <div class="info"></div>`;
    document.body.append(el);
    document.body.style.overflow = 'hidden';
    this.stage = el.firstChild;
    this.slides = [0, 1, 2].map(() => { const s = document.createElement('div'); s.className = 'slide'; this.stage.append(s); return s; });
    history.pushState(Object.assign({}, history.state, { viewer: 1 }), '');
    el.addEventListener('click', e => this.onClick(e));
    this.keys = e => this.onKey(e);
    document.addEventListener('keydown', this.keys);
    this.gestures();
    this.show();
  }
  get cur() { return this.list[this.i]; }
  close(fromPop) {
    if (!this.el) return;
    document.removeEventListener('keydown', this.keys);
    this.el.remove(); this.el = null;
    document.body.style.overflow = '';
    if (viewer === this) viewer = null;
    if (!fromPop && history.state && history.state.viewer) history.back();
    // rola a grade até a foto que estava aberta
    const it = this.cur;
    if (it && S.grid) {
      const sec = S.grid.secs.find(s => s._g.items.includes(it));
      if (sec) { S.grid.fill(sec); const t = sec.querySelector(`[data-id="${it.id}"]`); if (t) { const r = t.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 70) t.scrollIntoView({ block: 'center' }); } }
    }
  }
  slideHtml(it, isCur) {
    if (!it) return '';
    const lo = `<img class="lo" src="${thumb(it.id)}" alt="">`;
    if (it.k === 1) {
      if (!isCur) return `<div class="zoom">${lo}<img class="hi" src="/api/preview/${it.id}" alt="" style="opacity:0" onload="this.style.opacity=1"><span class="ib" style="position:absolute;background:#0008;width:64px;height:64px">${ic('play')}</span></div>`;
      return `<div class="zoom"><video src="/api/original/${it.id}" poster="/api/preview/${it.id}" controls autoplay playsinline preload="metadata"></video></div>`;
    }
    return `<div class="zoom">${lo}<img class="hi" src="/api/preview/${it.id}" alt="" style="opacity:0"><div class="spin"></div></div>`;
  }
  show() {
    const L = this.list;
    if (!L.length) return this.close();
    this.i = Math.max(0, Math.min(this.i, L.length - 1));
    this.z = { s: 1, x: 0, y: 0 };
    [L[this.i - 1], L[this.i], L[this.i + 1]].forEach((it, k) => {
      const s = this.slides[k];
      s.style.transition = 'none';
      s.style.transform = `translateX(${(k - 1) * 100}%)`;
      s.style.opacity = 1;
      s.innerHTML = this.slideHtml(it, k === 1);
      const hi = s.querySelector('img.hi');
      if (hi) {
        const done = () => { hi.style.opacity = 1; const sp = s.querySelector('.spin'); if (sp) sp.remove(); const lo = s.querySelector('img.lo'); if (lo) lo.style.visibility = 'hidden'; };
        if (hi.complete && hi.naturalWidth) done(); else { hi.onload = done; hi.onerror = () => { const sp = s.querySelector('.spin'); if (sp) sp.remove(); }; }
      }
      const v = s.querySelector('video');
      if (v) v.onerror = () => { if (!s.querySelector('.verr')) s.insertAdjacentHTML('beforeend', `<div class="verr">Este formato de vídeo não abre no navegador.<br><button data-v="download">Baixar o vídeo</button></div>`); };
    });
    const it = this.cur;
    $('.when b', this.el).textContent = dayLabel(it.t) === 'Hoje' || dayLabel(it.t) === 'Ontem' ? dayLabel(it.t) : shortDate(it.t);
    $('.when small', this.el).textContent = timeOf(it.t);
    const fb = $('[data-v="fav"]', this.el);
    if (fb) { fb.innerHTML = ic(it.f ? 'heartf' : 'heart'); fb.classList.toggle('on', !!it.f); }
    $('.vnav.l', this.el).style.visibility = this.i > 0 ? '' : 'hidden';
    $('.vnav.r', this.el).style.visibility = this.i < L.length - 1 ? '' : 'hidden';
    this.details = null;
    this.loadDetails();
  }
  async loadDetails() {
    const id = this.cur.id;
    try {
      const d = await api('media/' + id);
      if (!this.el || this.cur.id !== id) return;
      this.details = d;
      $('.when b', this.el).textContent = (dayLabel(d.taken) === 'Hoje' || dayLabel(d.taken) === 'Ontem') ? dayLabel(d.taken) : shortDate(d.taken);
      if ($('.info', this.el).classList.contains('open')) this.renderInfo();
    } catch { }
  }
  renderInfo() {
    const d = this.details, box = $('.info', this.el);
    if (!d) { box.innerHTML = '<div class="grab"></div><p style="color:var(--mut)">Carregando…</p>'; return; }
    const mp = d.width ? (d.width * d.height / 1e6) : 0;
    const folder = d.path.includes('/') ? d.path.slice(0, d.path.lastIndexOf('/')) : '';
    box.innerHTML = `<div class="grab"></div>
      <h4>Detalhes</h4>
      <div class="row">${ic('cal')}<div>${esc(fullDate(d.taken))}<small>${timeOf(d.taken)}</small></div></div>
      <div class="row">${ic(d.kind ? 'video' : 'photo')}<div>${esc(d.name)}<small>${[mp ? mp.toFixed(1).replace('.', ',') + ' MP' : '', d.width ? d.width + ' × ' + d.height : '', bytes(d.size), d.duration ? dur(d.duration) : ''].filter(Boolean).join(' · ')}</small></div></div>
      ${d.camera ? `<div class="row">${ic('camera')}<div>${esc(d.camera)}</div></div>` : ''}
      <div class="row">${ic('folder')}<div>Fotos${folder ? ' / ' + esc(folder.split('/').join(' / ')) : ''}<small>${d.device ? 'Backup de ' + esc(d.device) + ' · ' : ''}adicionado ${shortDate(d.added - new Date().getTimezoneOffset() * 60000)}</small></div></div>
      ${d.lat != null ? `<div class="row">${ic('pin')}<div>${d.place ? `<a href="#/lugar/${encodeURIComponent(d.placeKey)}" data-v="goalbum">${esc(d.place)}</a>${d.area ? `<small>${esc(d.area)}</small>` : ''}` : 'Local da foto'}<small><a href="https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lon}#map=16/${d.lat}/${d.lon}" target="_blank" rel="noopener">Ver no mapa</a> · ${d.lat.toFixed(4)}, ${d.lon.toFixed(4)}</small></div></div>` : ''}
      ${d.people && d.people.length ? `<h4>Pessoas</h4><div class="faces">${d.people.map(p => `<a class="face" href="#/pessoa/${p.id}" data-v="goalbum"><span class="av"><img src="/api/face/${p.face}" alt=""></span><span class="fn">${esc(p.name || 'Quem é?')}</span></a>`).join('')}</div>` : ''}
      ${d.albums.length ? `<h4>Álbuns</h4>${d.albums.map(a => `<div class="row">${ic('albums')}<div><a href="#/album/${a.id}" data-v="goalbum">${esc(a.name)}</a></div></div>`).join('')}` : ''}`;
  }
  async onClick(e) {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const v = b.dataset.v, it = this.cur;
    try {
      switch (v) {
        case 'close': this.close(); break;
        case 'prev': this.go(-1); break;
        case 'next': this.go(1); break;
        case 'fav': {
          const nf = !it.f;
          await api('fav', { body: { ids: [it.id], fav: nf } });
          it.f = nf ? 1 : 0;
          const g = S.byId.get(it.id); if (g) g.f = it.f;
          if (S.grid) S.grid.refreshTile(it.id);
          b.innerHTML = ic(nf ? 'heartf' : 'heart'); b.classList.toggle('on', nf);
          break;
        }
        case 'info': {
          const box = $('.info', this.el);
          box.classList.toggle('open');
          if (box.classList.contains('open')) this.renderInfo();
          break;
        }
        case 'download': download([it.id]); break;
        case 'share': share([it.id]); break;
        case 'trash': {
          await api('trash', { body: { ids: [it.id] } });
          dropLocal([it.id]);
          const ids = [it.id];
          toast('Movida para a lixeira', 'Desfazer', async () => { await api('restore', { body: { ids } }); await refresh(true); });
          this.removeCurrent();
          break;
        }
        case 'restore': await api('restore', { body: { ids: [it.id] } }); toast('Restaurada'); this.removeCurrent(); break;
        case 'purge':
          if (await confirmSheet('Apagar de vez?', 'O arquivo some do Umbrel. Não dá para desfazer.', 'Apagar de vez', true)) { await api('purge', { body: { ids: [it.id] } }); this.removeCurrent(); }
          break;
        case 'more': this.moreSheet(); break;
        case 'goalbum': this.close(true); break;
      }
    } catch (err) { fail(err); }
  }
  removeCurrent() {
    const id = this.cur.id;
    this.list.splice(this.i, 1);
    if (S.list !== this.list) { const k = S.list.findIndex(x => x.id === id); if (k >= 0) S.list.splice(k, 1); }
    const t = document.querySelector(`.tile[data-id="${id}"]`); if (t) t.remove();
    if (S.grid) { S.grid.index = new Map(S.grid.items.map((x, i) => [x.id, i])); for (const s of S.grid.secs) { const k = s._g.items.findIndex(x => x.id === id); if (k >= 0) s._g.items.splice(k, 1); } S.grid.layout(); }
    if (!this.list.length) return this.close();
    if (this.i >= this.list.length) this.i = this.list.length - 1;
    this.show();
  }
  moreSheet() {
    const it = this.cur, inAlbum = this.ctx.album;
    const inSmart = this.ctx.smart;
    sheet(`<button class="opt" data-m="album"><span class="cv">${ic('addalb')}</span>Adicionar a um álbum</button>
      <button class="opt" data-m="sep"><span class="cv">${ic('label')}</span>Separar em…</button>
      ${inSmart ? `<button class="opt" data-m="notcat"><span class="cv">${ic('close')}</span>Não é desta categoria</button>` : ''}
      <button class="opt" data-m="dl"><span class="cv">${ic('download')}</span>Baixar o original</button>
      ${inAlbum ? `<button class="opt" data-m="cover"><span class="cv">${ic('star')}</span>Usar como capa do álbum</button><button class="opt" data-m="unalbum"><span class="cv">${ic('close')}</span>Tirar deste álbum</button>` : ''}
      <button class="opt" data-m="info"><span class="cv">${ic('info')}</span>Informações</button>`, (el, close) => {
      el.onclick = async e => {
        const o = e.target.closest('[data-m]'); if (!o) return;
        close();
        try {
          switch (o.dataset.m) {
            case 'album': await pickAlbum([it.id]); break;
            case 'sep': await pickSmart([it.id]); break;
            case 'notcat': await api('smart/teach', { body: { key: inSmart, ids: [it.id], pos: false } }); toast('Ok! Tirada desta categoria.'); this.removeCurrent(); break;
            case 'dl': download([it.id]); break;
            case 'cover': await api('albums/' + inAlbum, { method: 'PATCH', body: { cover: it.id } }); toast('Capa do álbum trocada'); break;
            case 'unalbum': await api(`albums/${inAlbum}/remove`, { body: { ids: [it.id] } }); toast('Tirada do álbum'); this.removeCurrent(); break;
            case 'info': $('[data-v="info"]', this.el).click(); break;
          }
        } catch (err) { fail(err); }
      };
    });
  }
  onKey(e) {
    if (sheets.length || (e.target.tagName === 'INPUT')) return;
    const k = e.key;
    if (k === 'ArrowLeft') this.go(-1);
    else if (k === 'ArrowRight') this.go(1);
    else if (k === 'Escape') { const box = $('.info.open', this.el); box ? box.classList.remove('open') : this.close(); }
    else if (k === 'Delete' && !this.ctx.trash) $('[data-v="trash"]', this.el).click();
    else if ((k === 'f' || k === 'F') && !this.ctx.trash) $('[data-v="fav"]', this.el).click();
    else if (k === 'i' || k === 'I') $('[data-v="info"]', this.el) && $('[data-v="info"]', this.el).click();
    else return;
    e.preventDefault();
  }
  go(dir, animated = true) {
    const ni = this.i + dir;
    if (ni < 0 || ni >= this.list.length) { this.snap(); return; }
    const w = this.stage.clientWidth;
    const done = () => { this.i = ni; this.show(); };
    if (!animated) return done();
    this.slides.forEach((s, k) => { s.style.transition = 'transform .22s ease-out'; s.style.transform = `translateX(${(k - 1 - dir) * w}px)`; });
    clearTimeout(this.goT);
    this.goT = setTimeout(done, 220);
  }
  snap() { this.slides.forEach((s, k) => { s.style.transition = 'transform .2s ease-out, opacity .2s'; s.style.transform = `translateX(${(k - 1) * 100}%)`; s.style.opacity = 1; }); this.el.style.background = '#000'; }
  applyZoom(anim) {
    const zEl = this.slides[1].querySelector('.zoom');
    if (!zEl) return;
    const z = this.z, W = this.stage.clientWidth, H = this.stage.clientHeight;
    z.s = Math.min(6, Math.max(1, z.s));
    z.x = Math.min(0, Math.max(W - W * z.s, z.x));
    z.y = Math.min(0, Math.max(H - H * z.s, z.y));
    if (z.s === 1) { z.x = 0; z.y = 0; }
    zEl.style.transition = anim ? 'transform .22s ease-out' : 'none';
    zEl.style.transform = `translate(${z.x}px,${z.y}px) scale(${z.s})`;
    if (z.s > 1.6 && !this.origLoaded && this.details && this.details.browser && this.cur.k === 0) {
      this.origLoaded = this.cur.id;
      const hi = zEl.querySelector('img.hi'); const o = new Image();
      const id = this.cur.id;
      o.onload = () => { if (this.cur && this.cur.id === id && hi) hi.src = o.src; };
      o.src = `/api/original/${id}`;
    }
  }
  zoomAt(cx, cy, ns, anim) {
    const z = this.z, px = (cx - z.x) / z.s, py = (cy - z.y) / z.s;
    z.s = Math.min(6, Math.max(1, ns));
    z.x = cx - px * z.s; z.y = cy - py * z.s;
    this.applyZoom(anim);
  }
  gestures() {
    const st = this.stage, pts = new Map();
    let mode = null, sx = 0, sy = 0, lx = 0, ly = 0, t0 = 0, pinch0 = null, lastTap = 0, tapT = 0;
    const rect = () => st.getBoundingClientRect();
    st.addEventListener('pointerdown', e => {
      if (e.target.closest('video, .verr')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { st.setPointerCapture(e.pointerId); } catch { }
      if (pts.size === 1) { mode = this.z.s > 1 ? 'pan' : 'pending'; sx = lx = e.clientX; sy = ly = e.clientY; t0 = Date.now(); }
      if (pts.size === 2 && this.cur.k === 0) {
        const [a, b] = [...pts.values()], r = rect();
        mode = 'pinch';
        pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.z.s, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, x: this.z.x, y: this.z.y };
        this.slides.forEach((s, k) => { s.style.transition = 'none'; s.style.transform = `translateX(${(k - 1) * 100}%)`; });
      }
    });
    st.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (mode === 'pinch' && pts.size >= 2) {
        const [a, b] = [...pts.values()], r = rect();
        const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
        const s = Math.min(6, Math.max(1, pinch0.s * d / pinch0.d));
        const px = (pinch0.cx - pinch0.x) / pinch0.s, py = (pinch0.cy - pinch0.y) / pinch0.s;
        this.z = { s, x: cx - px * s, y: cy - py * s };
        this.applyZoom(false);
        return;
      }
      if (mode === 'pan') { this.z.x += e.clientX - lx; this.z.y += e.clientY - ly; lx = e.clientX; ly = e.clientY; this.applyZoom(false); return; }
      if (mode === 'pending' && Math.hypot(dx, dy) > 8) mode = Math.abs(dx) > Math.abs(dy) ? 'swipe' : (dy > 0 ? 'down' : 'up');
      if (mode === 'swipe') {
        const edge = (this.i === 0 && dx > 0) || (this.i === this.list.length - 1 && dx < 0);
        const ddx = edge ? dx / 3 : dx;
        this.slides.forEach((s, k) => { s.style.transition = 'none'; s.style.transform = `translateX(calc(${(k - 1) * 100}% + ${ddx}px))`; });
      } else if (mode === 'down') {
        const s = this.slides[1];
        s.style.transition = 'none';
        s.style.transform = `translate(${dx * 0.4}px, ${dy}px) scale(${Math.max(0.7, 1 - dy / 1400)})`;
        this.el.style.background = `rgba(0,0,0,${Math.max(0.2, 1 - dy / 500)})`;
      }
      lx = e.clientX; ly = e.clientY;
    });
    const up = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      const dx = e.clientX - sx, dy = e.clientY - sy, dt = Date.now() - t0;
      if (mode === 'pinch') { if (pts.size === 0) { mode = null; this.applyZoom(true); } else { mode = 'pan'; const p = [...pts.values()][0]; lx = p.x; ly = p.y; } return; }
      if (pts.size) return;
      const W = st.clientWidth;
      if (mode === 'swipe') {
        const fast = dt < 300 && Math.abs(dx) > 40;
        if ((dx < -W * 0.22 || (fast && dx < 0)) && this.i < this.list.length - 1) this.go(1);
        else if ((dx > W * 0.22 || (fast && dx > 0)) && this.i > 0) this.go(-1);
        else this.snap();
      } else if (mode === 'down') {
        if (dy > 110) this.close(); else this.snap();
      } else if (mode === 'up') {
        if (dy < -60 && !this.ctx.trash) { const box = $('.info', this.el); if (!box.classList.contains('open')) { box.classList.add('open'); this.renderInfo(); } }
      } else if ((mode === 'pending' || mode === 'pan') && Math.hypot(dx, dy) < 8 && dt < 350) {
        // toque: duplo = zoom, simples = mostra/esconde a barra
        const now = Date.now();
        if (now - lastTap < 300 && this.cur.k === 0) {
          clearTimeout(tapT); lastTap = 0;
          const r = rect();
          if (this.z.s > 1) { this.z = { s: 1, x: 0, y: 0 }; this.applyZoom(true); }
          else this.zoomAt(e.clientX - r.left, e.clientY - r.top, 2.6, true);
        } else {
          lastTap = now;
          if (!e.target.closest('video')) tapT = setTimeout(() => { const box = $('.info.open', this.el); if (box) box.classList.remove('open'); else this.el.classList.toggle('chrome-off'); }, 300);
        }
      }
      mode = null;
    };
    st.addEventListener('pointerup', up);
    st.addEventListener('pointercancel', e => { pts.delete(e.pointerId); if (!pts.size) { mode = null; this.snap(); this.applyZoom(true); } });
    st.addEventListener('wheel', e => {
      if (this.cur.k !== 0) return;
      e.preventDefault();
      const r = rect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, this.z.s * (e.deltaY < 0 ? 1.18 : 1 / 1.18), false);
    }, { passive: false });
  }
}

// ---------------- lembranças (stories) ----------------
let story = null;
function openStory(m) {
  if (story) story.close();
  const el = document.createElement('div');
  el.className = 'story';
  const slides = [{ title: true, id: m.cover }, ...m.ids.map(id => ({ id }))];
  el.innerHTML = `<div class="st-bars">${slides.map(() => '<i><b></b></i>').join('')}</div>
    <button class="ib st-x" title="Fechar">${ic('close')}</button>
    <div class="st-img"></div><div class="st-title"><h2>${esc(m.title)}</h2><p>${esc(m.subtitle)}</p></div>
    <div class="st-acts"><button class="chip" data-s="all">${ic('photo')}Ver as fotos</button><button class="chip" data-s="album">${ic('addalb')}Salvar como álbum</button></div>`;
  document.body.append(el);
  document.body.style.overflow = 'hidden';
  const bars = $$('.st-bars b', el), box = $('.st-img', el), title = $('.st-title', el);
  let i = 0, t0 = 0, paused = false, raf = 0, left = 0;
  const DUR = 4500;
  const pre = new Map();
  const load = k => { const s = slides[k]; if (s && !pre.has(k)) { const im = new Image(); im.src = `/api/preview/${s.id}`; pre.set(k, im); } };
  const show = k => {
    i = Math.max(0, Math.min(k, slides.length - 1));
    bars.forEach((b, j) => { b.style.width = j < i ? '100%' : '0%'; });
    load(i); load(i + 1); load(i + 2);
    const im = document.createElement('img');
    im.src = `/api/preview/${slides[i].id}`;
    im.className = 'kb' + (i % 2 ? ' kb2' : '');
    box.replaceChildren(im);
    title.style.display = slides[i].title ? '' : 'none';
    el.classList.toggle('first', !!slides[i].title);
    left = DUR; t0 = performance.now();
  };
  const tick = now => {
    if (!el.isConnected) return;
    if (!paused) {
      const p = Math.min(1, 1 - (left - (now - t0)) / DUR);
      bars[i].style.width = (p * 100) + '%';
      if (p >= 1) { if (i < slides.length - 1) show(i + 1); else { paused = true; el.classList.add('end'); } }
    }
    raf = requestAnimationFrame(tick);
  };
  const pause = on => { if (on && !paused) { left -= performance.now() - t0; paused = true; } else if (!on && paused && !el.classList.contains('end')) { t0 = performance.now(); paused = false; } };
  let downAt = 0;
  el.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; downAt = Date.now(); pause(true); });
  el.addEventListener('pointerup', e => {
    if (e.target.closest('button')) return;
    const held = Date.now() - downAt > 300;
    pause(false);
    if (held) return;
    el.classList.remove('end');
    if (e.clientX < innerWidth * 0.3) show(i - 1); else show(i + 1 < slides.length ? i + 1 : i);
    paused = false;
  });
  const close = () => { cancelAnimationFrame(raf); el.remove(); document.body.style.overflow = ''; story = null; document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(i + 1); else if (e.key === 'ArrowLeft') show(i - 1); else if (e.key === ' ') pause(!paused); };
  document.addEventListener('keydown', key);
  $('.st-x', el).onclick = close;
  $('.st-acts', el).onclick = async e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    if (b.dataset.s === 'all') { close(); openViewer(m.ids.map(id => S.byId.get(id)).filter(Boolean), 0, {}); }
    else {
      pause(true);
      const name = await promptSheet('Salvar como álbum', m.title, 'Criar álbum');
      if (name) { await api('albums', { body: { name, ids: m.ids } }); toast(`Álbum "${name}" criado`); }
      pause(false);
    }
  };
  story = { close };
  show(0);
  raf = requestAnimationFrame(tick);
}

// ---------------- envio de fotos pelo navegador ----------------
const Up = {
  q: [], active: 0, total: 0, done: 0, dups: 0, errs: 0, bytesTotal: 0, bytesDone: 0, cur: new Map(), box: null,
  add(files) {
    files = files.filter(f => /^(image|video)\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif|mp4|mov|3gp|mkv|avi|webm|m4v|avif|tiff?)$/i.test(f.name));
    if (!files.length) return toast('Escolha fotos ou vídeos');
    if (!this.active && !this.q.length) { this.total = 0; this.done = 0; this.dups = 0; this.errs = 0; this.bytesTotal = 0; this.bytesDone = 0; }
    this.q.push(...files);
    this.total += files.length;
    this.bytesTotal += files.reduce((a, f) => a + f.size, 0);
    this.draw();
    for (let i = 0; i < 2; i++) this.next();
  },
  next() {
    if (this.active >= 2 || !this.q.length) { if (!this.active && !this.q.length) this.finish(); return; }
    const f = this.q.shift();
    this.active++;
    const fd = new FormData();
    fd.append('lm:' + f.name, String(f.lastModified || 0));
    fd.append('file', f, f.name);
    const x = new XMLHttpRequest();
    x.open('POST', '/api/upload');
    x.upload.onprogress = e => { this.cur.set(x, e.loaded); this.draw(); };
    x.onloadend = () => {
      this.cur.delete(x);
      this.active--;
      this.done++;
      this.bytesDone += f.size;
      try {
        const r = JSON.parse(x.responseText);
        if (x.status >= 400) this.errs++;
        else for (const it of r.results || []) { if (it.error) this.errs++; else if (it.dup) this.dups++; }
      } catch { this.errs++; }
      this.draw();
      this.next();
    };
    x.send(fd);
  },
  draw() {
    if (!this.box) { this.box = document.createElement('div'); this.box.className = 'upbox'; document.body.append(this.box); }
    const inflight = [...this.cur.values()].reduce((a, b) => a + b, 0);
    const pct = this.bytesTotal ? Math.min(100, (this.bytesDone + inflight) / this.bytesTotal * 100) : 0;
    this.box.innerHTML = `<b>Enviando ${Math.min(this.done + 1, this.total)} de ${this.total}</b><br><small>${bytes(this.bytesDone + inflight)} de ${bytes(this.bytesTotal)}${this.dups ? ` · ${this.dups} já estavam aqui` : ''}${this.errs ? ` · ${this.errs} com erro` : ''}</small><div class="bar"><i style="width:${pct}%"></i></div>`;
  },
  finish() {
    if (this.box) { this.box.remove(); this.box = null; }
    const sent = this.total - this.dups - this.errs;
    toast([sent ? plural(sent, 'item enviado', 'itens enviados') : '', this.dups ? plural(this.dups, 'já existia', 'já existiam') : '', this.errs ? plural(this.errs, 'erro', 'erros') : ''].filter(Boolean).join(' · ') || 'Pronto');
    refresh(true);
  },
};
let dragN = 0;
window.addEventListener('dragenter', e => { if (![...(e.dataTransfer.types || [])].includes('Files')) return; dragN++; if (!$('.drop')) document.body.insertAdjacentHTML('beforeend', '<div class="drop">Solte para enviar ao Lumen</div>'); });
window.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; const d = $('.drop'); if (d) d.remove(); } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { e.preventDefault(); dragN = 0; const d = $('.drop'); if (d) d.remove(); if (e.dataTransfer.files.length) Up.add([...e.dataTransfer.files]); });

// ---------------- atualização automática ----------------
async function refresh(force) {
  try {
    const st = await api('stats');
    S.stats = st;
    const aiOnly = !force && st.rev === S.rev;
    if (aiOnly) {
      // só a análise mudou (categorias, rostos, lugares): atualiza só as telas que mostram isso
      if (st.arev === S.arev) return;
      S.arev = st.arev;
      if (viewer || S.selecting || sheets.length || !['pessoas', 'lugares', 'auto', 'repetidas', 'mapa'].includes(S.view)) return;
      const y = scrollY; await render(); window.scrollTo(0, y);
      return;
    }
    S.arev = st.arev;
    if (viewer || S.selecting || sheets.length) return;
    if (['fotos', 'favoritos', 'videos', 'busca'].includes(S.view) || force) { await loadAll(); }
    if (S.view !== 'ajustes') {
      const y = scrollY;
      await render();
      window.scrollTo(0, y);
    }
  } catch { }
}
setInterval(() => { if (!document.hidden) refresh(false); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });

// chamadas vindas do app Android
// botão voltar do Android: devolve true se tratou aqui
window.__lumenBack = () => {
  if (sheets.length) { sheets[sheets.length - 1](); return true; }
  if (story) { story.close(); return true; }
  if (viewer) { const box = viewer.el && viewer.el.querySelector('.info.open'); if (box) box.classList.remove('open'); else viewer.close(); return true; }
  if (S.selecting) { clearSel(); return true; }
  if (S.view && S.view !== 'fotos') { if (history.state && history.state.root) go('fotos'); else history.back(); return true; }
  return false;
};
window.__lumenUploaded = () => refresh(true);
window.__lumenOnline = () => refresh(false);

// ---------------- login ----------------
function showLogin(setup) {
  if ($('.login')) return;
  app.innerHTML = setup
    ? `<div class="login"><form>${LOGO}<h1>Bem-vindo ao Lumen</h1><p style="color:var(--mut);margin:-12px 0 18px">Crie a conta do administrador. Depois você cria os outros usuários em Ajustes.</p>
        <input class="field" name="name" placeholder="Seu nome" autocomplete="name"><input class="field" name="login" placeholder="Usuário (para entrar)" autocapitalize="none" autocomplete="username">
        <input class="field" name="password" type="password" placeholder="Senha" autocomplete="new-password"><input class="field" name="password2" type="password" placeholder="Repita a senha" autocomplete="new-password">
        <div class="err"></div><button class="btn pri" style="width:100%">Criar e entrar</button></form></div>`
    : `<div class="login"><form>${LOGO}<h1>Lumen</h1><input class="field" name="login" placeholder="Usuário" autocapitalize="none" autocomplete="username">
        <input class="field" name="password" type="password" placeholder="Senha" autocomplete="current-password"><div class="err"></div><button class="btn pri" style="width:100%">Entrar</button></form></div>`;
  const f = $('.login form');
  const v = n => (f.querySelector(`[name="${n}"]`) || {}).value || '';
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      if (setup && v('password') !== v('password2')) throw new Error('As senhas não são iguais');
      const r = setup
        ? await api('setup', { body: { name: v('name'), login: v('login') || v('name'), password: v('password') }, noLogin: true })
        : await api('login', { body: { login: v('login'), password: v('password') }, noLogin: true });
      if (N && N.setToken) N.setToken(r.token);
      app.innerHTML = '';
      S.loaded = false;
      start();
    } catch (err) { f.querySelector('.err').textContent = err.message; btn.disabled = false; }
  };
  setTimeout(() => f.querySelector('input').focus(), 50);
}

async function start() {
  try {
    const a = await api('auth', { noLogin: true });
    S.need = true;
    S.me = a.user;
    if (!a.ok) return showLogin(a.setup);
    history.replaceState(Object.assign({}, history.state, { root: 1 }), '');
    await render();
    api('stats').then(s => { S.stats = s; }).catch(() => { });
  } catch (e) {
    app.innerHTML = `<div class="empty">${ic('cloud')}<b>Não consegui falar com o servidor</b>${esc(e.message)}<br><br><button class="btn pri" onclick="location.reload()">Tentar de novo</button></div>`;
  }
}
start();
})();
