'use strict';
// Lembranças: "Neste dia", viagens, resumo do mês e momentos com uma pessoa.
// Fotos de trabalho, documentos e prints ficam de fora.
const geo = require('./geo');

const DAY = 86400000;
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES3 = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cap = s => s[0].toUpperCase() + s.slice(1);
let EN = false; // idioma da resposta (definido em build)

/** escolhe até k fotos espalhadas no tempo, pulando rajadas (fotos tiradas em menos de 40 s) */
function spread(rows, k) {
  const out = [];
  let last = -Infinity;
  for (const r of rows) { if (r.taken - last >= 40000) { out.push(r); last = r.taken; } }
  if (out.length <= k) return out;
  const step = out.length / k;
  return Array.from({ length: k }, (_, i) => out[Math.floor(i * step + step / 2)]);
}
function range(a, b) {
  const x = new Date(a), y = new Date(b);
  const d1 = x.getUTCDate(), d2 = y.getUTCDate(), m1 = x.getUTCMonth(), m2 = y.getUTCMonth(), y1 = x.getUTCFullYear(), y2 = y.getUTCFullYear();
  if (EN) {
    if (y1 === y2 && m1 === m2) return d1 === d2 ? `${MON3[m1]} ${d1}, ${y1}` : `${MON3[m1]} ${d1}–${d2}, ${y1}`;
    if (y1 === y2) return `${MON3[m1]} ${d1} – ${MON3[m2]} ${d2}, ${y1}`;
    return `${MON3[m1]} ${d1}, ${y1} – ${MON3[m2]} ${d2}, ${y2}`;
  }
  if (y1 === y2 && m1 === m2) return d1 === d2 ? `${d1} de ${MES3[m1]} de ${y1}` : `${d1}–${d2} de ${MES3[m1]} de ${y1}`;
  if (y1 === y2) return `${d1} de ${MES3[m1]} – ${d2} de ${MES3[m2]} de ${y1}`;
  return `${d1} de ${MES3[m1]} de ${y1} – ${d2} de ${MES3[m2]} de ${y2}`;
}
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const fotos = n => EN ? plural(n, 'photo', 'photos') : plural(n, 'foto', 'fotos');

function build({ st, owner, exclude, nowWall, lang }) {
  EN = lang === 'en';
  const rows = st(`SELECT id, taken, kind, lat, lon, place FROM media WHERE owner=? AND trashed IS NULL AND state<>-1 ORDER BY taken`).all(owner)
    .filter(r => !exclude.has(r.id));
  const out = [];
  const add = (key, kind, title, subtitle, list, k) => {
    const pick = spread(list, k);
    if (pick.length >= 3) out.push({ key, kind, title, subtitle, cover: pick[Math.floor(pick.length / 3)].id, ids: pick.map(r => r.id), total: list.length, t: list[list.length - 1].taken });
  };
  const now = new Date(nowWall), Y = now.getUTCFullYear(), M = now.getUTCMonth(), D = now.getUTCDate();

  // 1) Neste dia: mesma data (±1 dia) em anos anteriores
  const today = Date.UTC(2000, M, D);
  const onDay = rows.filter(r => {
    const d = new Date(r.taken);
    if (d.getUTCFullYear() >= Y) return false;
    return Math.abs(Date.UTC(2000, d.getUTCMonth(), d.getUTCDate()) - today) <= DAY;
  });
  if (onDay.length) {
    const years = [...new Set(onDay.map(r => new Date(r.taken).getUTCFullYear()))].sort();
    const ago = Y - years[0];
    const sub = years.length === 1 ? (EN ? (ago === 1 ? '1 year ago' : `${ago} years ago`) : (ago === 1 ? 'Há 1 ano' : `Há ${ago} anos`)) : `${years[0]} – ${years[years.length - 1]}`;
    add('dia', 'dia', EN ? 'On this day' : 'Neste dia', sub, onDay, 30);
  }

  // 2) Viagens: dias seguidos longe da cidade onde você mais tira fotos
  const withPlace = rows.filter(r => r.place);
  if (withPlace.length >= 10) {
    const count = new Map();
    for (const r of withPlace) count.set(r.place, (count.get(r.place) || 0) + 1);
    const home = [...count].sort((a, b) => b[1] - a[1])[0][0];
    const homePt = withPlace.find(r => r.place === home);
    const far = withPlace.filter(r => r.place !== home && geo.km(homePt.lat, homePt.lon, r.lat, r.lon) >= 100);
    let trip = [];
    const flush = () => {
      if (trip.length >= 6) {
        const c = new Map();
        for (const r of trip) c.set(r.place, (c.get(r.place) || 0) + 1);
        const top = [...c].sort((a, b) => b[1] - a[1]);
        const [cc, state, city] = top[0][0].split('|');
        const spreadOut = top.length > 1 && top[0][1] < trip.length * 0.6;
        const region = cc === 'BR' ? state : geo.labelOf(top[0][0]).split(', ').pop();
        const title = EN ? (spreadOut ? `Trip around ${region}` : `Trip to ${city}`)
          : 'Viagem ' + (spreadOut ? (cc === 'BR' ? `pelo ${state}` : `pela ${region}`) : `a ${city}`);
        // pega também as fotos sem GPS tiradas nesses dias
        const a = trip[0].taken - 6 * 3600e3, b = trip[trip.length - 1].taken + 6 * 3600e3;
        const all = rows.filter(r => r.taken >= a && r.taken <= b);
        add('viagem-' + trip[0].id, 'viagem', title, `${range(trip[0].taken, trip[trip.length - 1].taken)} · ${fotos(all.length)}`, all, 40);
      }
      trip = [];
    };
    for (const r of far) {
      if (trip.length && r.taken - trip[trip.length - 1].taken > 2.5 * DAY) flush();
      trip.push(r);
    }
    flush();
  }

  // 3) Resumo de cada mês dos últimos 12 meses (meses com bastante foto)
  for (let i = 1; i <= 12; i++) {
    const m = (M - i + 12 * 2) % 12, y = Y - (M - i < 0 ? 1 : 0) - (M - i < -12 ? 1 : 0);
    const a = Date.UTC(y, m, 1), b = Date.UTC(y, m + 1, 1);
    const list = rows.filter(r => r.taken >= a && r.taken < b);
    if (list.length >= 12) add(`mes-${y}-${m + 1}`, 'mes', EN ? `${MON[m]} ${y}` : `${cap(MES[m])} de ${y}`, `${EN ? 'Best moments' : 'Os melhores momentos'} · ${fotos(list.length)}`, list, 30);
  }

  // 4) Com uma pessoa (pessoas com nome)
  try {
    const people = st(`SELECT p.id, p.name FROM people p WHERE p.owner=? AND p.name IS NOT NULL AND p.hidden=0`).all(owner);
    const byId = new Map(rows.map(r => [r.id, r]));
    for (const p of people) {
      const list = [...new Set(st('SELECT media FROM faces WHERE person=?').all(p.id).map(r => r.media))].map(id => byId.get(id)).filter(Boolean).sort((a, b) => a.taken - b.taken);
      if (list.length >= 6) add('pessoa-' + p.id, 'pessoa', `${EN ? 'With' : 'Com'} ${p.name}`, `${range(list[0].taken, list[list.length - 1].taken)} · ${fotos(list.length)}`, list, 30);
    }
  } catch { }

  // ordem: neste dia, viagens recentes, meses recentes, pessoas
  const ord = { dia: 0, viagem: 1, mes: 2, pessoa: 3 };
  return out.sort((a, b) => ord[a.kind] - ord[b.kind] || b.t - a.t);
}
module.exports = { build };
