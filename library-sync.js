'use strict';

const { isDeepStrictEqual: same } = require('node:util');
const store = require('./store');

const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const seriesKey = key => typeof key === 'string' && /^(?:unity:\d+|saturn:[^:\r\n]+)$/.test(key);
const episodeKey = key => seriesKey(key.slice(0, key.lastIndexOf(':'))) && key.slice(key.lastIndexOf(':') + 1).trim() !== '';
const date = value => Number.isSafeInteger(value) && value >= 0 && value < 253402300800000;
const alphabetical = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byKey = items => Object.fromEntries(items.map(item => [item.key, item]));
const ordered = (values, valid) => Object.fromEntries(Object.keys(values).filter(valid).sort().map(key => [key, values[key]]));

function check(valid) {
  if (!valid) throw new Error('Dati della libreria Anime non validi.');
}

// A parità di data evitiamo che scambiando i dispositivi cambi il risultato.
function latest(a, b) {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (typeof a === 'number') return Math.max(a, b);
  const order = (a.updatedAt ?? a.addedAt) - (b.updatedAt ?? b.addedAt) ||
    Number(a.completed ?? false) - Number(b.completed ?? false) || (a.position ?? 0) - (b.position ?? 0) ||
    alphabetical(JSON.stringify(a), JSON.stringify(b));
  const [winner, other] = order >= 0 ? [a, b] : [b, a];
  return other.series && !winner.series ? { ...winner, series: other.series } : winner;
}

// In rete viaggiano solo i campi della libreria Anime. Film, serie TV, impostazioni,
// percorsi di download e metadati locali non entrano nella copia condivisa.
function snapshot(data = store.syncLibrary()) {
  check(object(data) && Array.isArray(data.watchlist) && object(data.progress) && object(data.hidden));
  const rows = data.watchlist.filter(row => seriesKey(row?.key));
  const favorites = store.getWatchlist(rows);
  check(favorites.length === rows.length);
  const saved = new Map();
  for (const row of favorites) {
    const { key, source, animeSlug, title, poster, editions } = row;
    const animeId = source === 'unity' ? row.animeId : null;
    check(key === source + ':' + (animeId ?? animeSlug));
    const year = typeof row.year === 'string' || Number.isFinite(row.year) ? row.year : null;
    const item = { key, source, animeId, animeSlug, title, poster, year, editions, addedAt: row.addedAt ?? 0 };
    check(date(item.addedAt));
    saved.set(key, latest(saved.get(key), item));
  }
  const watchlist = [...saved.values()].sort((a, b) => b.addedAt - a.addedAt || alphabetical(a.key, b.key));
  const episodes = ordered(data.progress, episodeKey);
  const progress = store.getProgress(episodes);
  const hidden = ordered(data.hidden, seriesKey);
  check(Object.keys(episodes).length === Object.keys(progress).length &&
    Object.values(progress).every(row => date(row.updatedAt)) && Object.values(hidden).every(date));
  return { watchlist, progress, hidden };
}

// Una voce scartata dal normale lettore potrebbe sembrare una cancellazione.
// Rifiutiamo l'intero messaggio se non corrisponde al formato prodotto da snapshot.
function validated(data) {
  check(object(data));
  const result = snapshot(data);
  check(same(data, result));
  return result;
}

function combine(base, left, right) {
  const result = {};
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    const a = left[key], b = right[key];
    // L'assenza cancella solo ciò che era già condiviso e non è cambiato sull'altro dispositivo.
    // Una nuova visione o un preferito riaggiunto nel frattempo hanno la precedenza.
    if ((a === undefined || b === undefined) && same(base[key], a ?? b)) continue;
    result[key] = latest(a, b);
  }
  return result;
}

function merge(base, local, remote) {
  const previous = base === null ? { watchlist: [], progress: {}, hidden: {} } : validated(base);
  const left = validated(local), right = validated(remote);
  return snapshot({
    watchlist: Object.values(combine(byKey(previous.watchlist), byKey(left.watchlist), byKey(right.watchlist))),
    progress: combine(previous.progress, left.progress, right.progress),
    hidden: combine(previous.hidden, left.hidden, right.hidden),
  });
}

function apply(data) {
  const target = validated(data);
  return store.syncLibrary(current => {
    const before = snapshot(current);
    const next = { ...current };
    if (!same(before.watchlist, target.watchlist)) {
      const old = byKey(before.watchlist);
      const originals = new Map();
      for (const row of current.watchlist) {
        // Se un vecchio backup conteneva duplicati usa il vincitore scelto da snapshot.
        if (seriesKey(row?.key)) originals.set(row.key, originals.has(row.key) ? null : row);
      }
      next.watchlist = target.watchlist.map(item => same(old[item.key], item) ? originals.get(item.key) ?? item : item)
        .concat(current.watchlist.filter(row => !seriesKey(row?.key)));
    }
    for (const name of ['progress', 'hidden']) {
      if (same(before[name], target[name])) continue;
      const values = { ...current[name] };
      for (const key of Object.keys(before[name])) {
        if (!Object.hasOwn(target[name], key)) delete values[key];
      }
      for (const [key, value] of Object.entries(target[name])) {
        if (!same(before[name][key], value)) values[key] = value;
      }
      next[name] = values;
    }
    return next;
  });
}

module.exports = { snapshot, merge, apply };
