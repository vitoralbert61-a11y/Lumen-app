'use strict';
// Fotos repetidas: arquivos idênticos (mesmo hash) e a mesma foto em outro arquivo
// (cópia do WhatsApp, foto reduzida...), achada pela "impressão digital" da imagem (dHash).
// Nada é apagado sozinho: o usuário revisa e as repetidas vão para a lixeira.

function init({ st, thumbPath, sharp, bump, log }) {
  let running = false;

  /** impressão digital da miniatura: dHash grosso (64 bits, para achar candidatas), dHash fino (256 bits) e cor média.
   *  Fica gravada como "grosso:fino:cor". */
  async function dhash(file) {
    const bits = (px, w, h) => { let out = ''; for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) { n = (n << 1) | (px[y * (w + 1) + x] > px[y * (w + 1) + x + 1] ? 1 : 0); if (x % 4 === 3) { out += n.toString(16); n = 0; } } } return out; };
    const g = sharp(file).greyscale();
    const coarse = bits(await g.clone().resize(9, 8, { fit: 'fill' }).raw().toBuffer(), 8, 8);
    const fine = bits(await g.clone().resize(17, 16, { fit: 'fill' }).raw().toBuffer(), 16, 16);
    const c = await sharp(file).removeAlpha().resize(1, 1, { fit: 'fill' }).raw().toBuffer();
    return `${coarse}:${fine}:${[c[0], c[1], c[2]].map(v => v.toString(16).padStart(2, '0')).join('')}`;
  }
  const POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  const dist = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) n += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)]; return n; };
  /** mesma foto? estrutura quase igual (até 24 de 256 bits diferentes) e a mesma cor média */
  function sameImage(a, b) {
    const [, fa, ca] = a.split(':'), [, fb, cb] = b.split(':');
    if (!fa || !fb || dist(fa, fb) > 24) return false;
    for (let i = 0; i < 6; i += 2) if (Math.abs(parseInt(ca.slice(i, i + 2), 16) - parseInt(cb.slice(i, i + 2), 16)) > 14) return false;
    return true;
  }
  // imagem quase lisa (tudo preto, tudo branco) dá hash sem informação: não serve para comparar
  const useful = h => { if (!h) return false; let n = 0; for (const c of h.slice(0, 16)) n += POP[parseInt(c, 16)]; return n >= 6 && n <= 58; };

  /** calcula as impressões digitais que faltam (em segundo plano, aos poucos) */
  async function work() {
    if (running) return;
    running = true;
    let done = 0;
    try {
      for (;;) {
        const rows = st(`SELECT id FROM media WHERE kind=0 AND state=1 AND dhash IS NULL LIMIT 200`).all();
        if (!rows.length) break;
        for (const r of rows) {
          let h = '';
          try { h = await dhash(thumbPath(r.id)); } catch { }
          st('UPDATE media SET dhash=? WHERE id=?').run(h, r.id);
          done++;
        }
        await new Promise(r => setTimeout(r, 50));
      }
    } catch (e) { log('repetidas:', e.message); }
    running = false;
    if (done) { log(`repetidas: ${done} fotos conferidas`); bump(); }
  }

  /** grupos de repetidas de um usuário. Cada grupo traz qual fica (keep) e os itens. */
  function groups(owner) {
    const rows = st(`SELECT m.id, m.name, m.path, m.kind, m.size, m.width, m.height, m.taken, m.added, m.fav, m.hash, m.dhash,
        (SELECT COUNT(*) FROM album_items a WHERE a.media=m.id) AS albums
      FROM media m WHERE m.owner=? AND m.trashed IS NULL AND m.state=1 AND (
        m.hash IN (SELECT hash FROM media WHERE owner=? AND trashed IS NULL AND hash IS NOT NULL GROUP BY hash HAVING COUNT(*)>1)
        OR substr(m.dhash,1,16) IN (SELECT substr(dhash,1,16) FROM media WHERE owner=? AND trashed IS NULL AND dhash IS NOT NULL AND dhash<>'' GROUP BY substr(dhash,1,16) HAVING COUNT(*)>1))`)
      .all(owner, owner, owner);
    // junta quem tem o mesmo hash ou a mesma impressão digital (com o mesmo formato de foto)
    const parent = new Map(rows.map(r => [r.id, r.id]));
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(Math.max(a, b), Math.min(a, b)); };
    const ratio = r => r.width && r.height ? r.width / r.height : 0;
    const byHash = new Map(), byD = new Map();
    for (const r of rows) {
      if (r.hash) { if (byHash.has(r.hash)) join(byHash.get(r.hash), r.id); else byHash.set(r.hash, r.id); }
      if (r.kind === 0 && useful(r.dhash)) {
        const k = r.dhash.slice(0, 16), list = byD.get(k) || [];
        for (const o of list) if (Math.abs(ratio(o) - ratio(r)) < 0.03 && sameImage(o.dhash, r.dhash)) join(o.id, r.id);
        list.push(r); byD.set(k, list);
      }
    }
    const map = new Map();
    for (const r of rows) { const g = find(r.id); if (!map.has(g)) map.set(g, []); map.get(g).push(r); }
    const out = [];
    for (const items of map.values()) {
      if (items.length < 2) continue;
      // fica a melhor: favorita, que está em álbum, maior resolução, maior arquivo, a mais antiga no Lumen
      const score = r => [r.fav ? 1 : 0, r.albums ? 1 : 0, (r.width || 0) * (r.height || 0), r.size || 0, -r.id];
      const best = items.slice().sort((a, b) => { const x = score(a), y = score(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; })[0];
      const same = items.every(r => r.hash && r.hash === items[0].hash);
      out.push({
        kind: same ? 'igual' : 'copia', keep: best.id, t: best.taken,
        items: items.map(r => ({ id: r.id, name: r.name, path: r.path, size: r.size, w: r.width, h: r.height, t: r.taken, fav: !!r.fav, albums: r.albums })),
      });
    }
    return out.sort((a, b) => b.t - a.t);
  }

  /** confere se cada pedido (fica / sai) bate com um grupo de verdade; devolve só o que é válido */
  function validate(owner, reqs) {
    const gs = groups(owner);
    const where = new Map();
    gs.forEach((g, i) => g.items.forEach(it => where.set(it.id, i)));
    const ok = [];
    for (const q of reqs) {
      const keep = Number(q.keep), gi = where.get(keep);
      if (gi === undefined) continue;
      const remove = (Array.isArray(q.remove) ? q.remove : []).map(Number).filter(id => id !== keep && where.get(id) === gi);
      if (remove.length) ok.push({ keep, remove });
    }
    return ok;
  }

  const waiting = owner => st(`SELECT COUNT(*) AS n FROM media WHERE owner=? AND kind=0 AND trashed IS NULL AND dhash IS NULL`).get(owner).n;

  return { work, groups, validate, waiting, busy: () => running };
}
module.exports = { init };
