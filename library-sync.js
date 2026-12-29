'use strict';

const { isDeepStrictEqual: same } = require('node:util');
const store = require('./store');
const model = require('./public/anymine/catalog-items');

const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const seriesKey = key => typeof key === 'string' && /^(?:unity:\d+|saturn:[^:\r\n]+)$/.test(key);
const episodeKey = key => seriesKey(key.slice(0, key.lastIndexOf(':'))) && key.slice(key.lastIndexOf(':') + 1).trim() !== '';
const date = value => Number.isSafeInteger(value) && value >= 0 && value < 253402300800000;
const alphabetical = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byKey = items => Object.fromEntries(items.map(item => [item.key, item]));
const ordered = (values, valid) => Object.fromEntries(Object.keys(values).filter(valid).sort().map(key => [key, values[key]]));

function check(valid) {
  if (!valid) throw new Error('Dati della libreria non validi.');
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

// In rete viaggiano i campi della libreria, senza impostazioni, file o percorsi di download.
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
  return { watchlist, progress, hidden, ...(data.catalog !== undefined && { catalog: catalogData(data.catalog) }) };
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

// Film e serie usano il formato del backup desktop. Conserviamo le coordinate
// delle puntate e i metadati di catalogo, mai file o collegamenti di riproduzione.
function metadata(raw) {
  const item = model.restoreItem(raw);
  check(object(item) && typeof item.type === 'string' && typeof item.source === 'string' && model.valid(item));
  const source = item.type === 'film' ? 'streamingcommunity' : item.source;
  const copy = { type: item.type, title: item.title, source };
  for (const key of ['year', 'description', 'genre', 'rating', 'runtime', 'country', 'originalTitle']) {
    if (typeof item[key] === 'string' || (['year', 'rating', 'runtime'].includes(key) && Number.isFinite(item[key]))) copy[key] = item[key];
  }
  for (const key of ['genres', 'directors', 'creators', 'cast']) {
    if (Array.isArray(item[key])) copy[key] = item[key].filter(value => typeof value === 'string').slice(0, 12);
  }
  for (const key of ['poster', 'backdrop']) {
    if (typeof item[key] === 'string' && /^https:\/\//i.test(item[key])) copy[key] = item[key];
  }
  const extra = Array.isArray(item.sources) && item.type === 'tv' ? item.sources : [];
  copy.sources = [...new Set([source, ...extra.filter(id => typeof id === 'string' && Object.hasOwn(model.sources, id))])];
  const paths = {};
  for (const id of copy.sources) {
    const path = item.detailPaths?.[id] || (id === item.source && item.detailPath);
    if (typeof path === 'string' && /^\/(?!\/)[\w./-]{1,511}$/.test(path)) paths[id] = path;
  }
  if (Object.keys(paths).length || item.type === 'film') copy.detailPaths = paths;
  if (paths[source]) copy.detailPath = paths[source];
  return copy;
}

const compareParts = (a, b) => a.season - b.season || a.episode - b.episode;
const partKey = row => row.season + ':' + row.episode;
const episodes = rows => Object.fromEntries(rows.map(row => [partKey(row), row]));
function part(row) {
  check(Number.isSafeInteger(row?.season) && row.season > 0 && Number.isSafeInteger(row.episode) && row.episode > 0);
  return { season: row.season, episode: row.episode };
}

function catalogData(data) {
  check(object(data) && Array.isArray(data.favorites) && Array.isArray(data.progress));
  const favorites = data.favorites.map(metadata);
  const progress = data.progress.map(row => {
    const item = metadata(row?.item);
    check(Array.isArray(row.records) && row.records.length);
    const records = row.records.map(record => {
      const current = part(record);
      const { position, duration, completed, updatedAt, next } = record;
      check((item.type === 'tv' || partKey(current) === '1:1') && date(updatedAt) && updatedAt > 0 &&
        Number.isFinite(position) && Number.isFinite(duration) && position >= 0 &&
        (completed === true ? position === duration : completed === false && position > 0 && position < duration));
      const saved = { ...current, position, duration, completed, updatedAt };
      if (next !== undefined) {
        saved.next = part(next);
        check(item.type === 'tv' && compareParts(current, saved.next) < 0);
      }
      return saved;
    }).sort(compareParts);
    check(new Set(records.map(partKey)).size === records.length);
    const title = { item, records };
    if (row.order !== undefined) {
      check(item.type === 'tv' && Array.isArray(row.order));
      title.order = Object.values(episodes(row.order.map(part))).sort(compareParts);
    }
    if (row.hiddenAt !== undefined) {
      check(date(row.hiddenAt) && row.hiddenAt > 0);
      title.hiddenAt = row.hiddenAt;
    }
    return title;
  });
  progress.sort((a, b) => alphabetical(model.identity(a.item), model.identity(b.item)));
  return { favorites, progress };
}

// Come nell'app, due remake rimangono separati. Un titolo senza anno eredita
// quello di una scheda con percorso comune solo se la corrispondenza è univoca.
function titleKeys(catalogs) {
  const group = item => JSON.stringify([item.type, model.normalize(model.lookupTitle(item))]);
  const known = new Map();
  for (const catalog of catalogs) {
    for (const item of [...catalog.favorites, ...catalog.progress.map(row => row.item)]) {
      if (!item.year) continue;
      const key = group(item);
      if (!known.has(key)) known.set(key, []);
      known.get(key).push(item);
    }
  }
  return item => {
    const name = group(item);
    if (item.year) return JSON.stringify([name, String(item.year)]);
    const years = new Set((known.get(name) || []).filter(other => model.sameTitle(item, other)).map(other => String(other.year)));
    return JSON.stringify([name, years.size === 1 ? [...years][0] : '']);
  };
}

function joinItem(a, b) {
  if (!a || !b || same(a, b)) return a || b;
  const items = JSON.stringify(a) < JSON.stringify(b) ? [a, b] : [b, a];
  return metadata(model.merge(items)[0]);
}

function joinHistory(previous, a, b) {
  const records = Object.values(combine(episodes(previous?.records || []), episodes(a?.records || []), episodes(b?.records || [])));
  if (!records.length) return;
  const title = { item: joinItem(a?.item, b?.item), records: records.sort(compareParts) };
  const order = [...(a?.order || []), ...(b?.order || [])];
  if (order.length) title.order = Object.values(episodes(order)).sort(compareParts);
  const hidden = row => row?.hiddenAt ? { at: row.hiddenAt } : {};
  const { at } = combine(hidden(previous), hidden(a), hidden(b));
  if (at) title.hiddenAt = at;
  return title;
}

function mergeCatalog(base, left, right) {
  if (!left || !right || same(left, right)) return left || right;
  // Se un lato non è cambiato, rispetta anche l'ordine dell'altro.
  if (same(base, left)) return right;
  if (same(base, right)) return left;
  const catalogs = [base || { favorites: [], progress: [] }, left, right];
  const key = titleKeys(catalogs);
  const [previous, a, b] = catalogs.map(catalog => {
    const favorites = new Map(), progress = new Map();
    for (const item of catalog.favorites) {
      const id = key(item);
      favorites.set(id, joinItem(favorites.get(id), item));
    }
    for (const title of catalog.progress) {
      const id = key(title.item);
      progress.set(id, joinHistory(null, progress.get(id), title));
    }
    return { favorites, progress };
  });
  // I preferiti del catalogo non hanno una data. Mantieni i nuovi in testa
  // e l'ordine già condiviso per quelli che non sono stati rimossi.
  const ids = [...new Set([...a.favorites.keys(), ...b.favorites.keys()])];
  const rank = new Map([...previous.favorites.keys()].map((id, i) => [id, i]));
  const incoming = new Map();
  for (const list of [a.favorites, b.favorites]) {
    let index = 0;
    for (const id of list.keys()) incoming.set(id, Math.min(incoming.get(id) ?? Infinity, index++));
  }
  const favorites = ids.filter(id => !rank.has(id) || (a.favorites.has(id) && b.favorites.has(id)))
    .sort((x, y) => (rank.get(x) ?? -1) - (rank.get(y) ?? -1) ||
      incoming.get(x) - incoming.get(y) || alphabetical(x, y))
    .map(id => joinItem(a.favorites.get(id), b.favorites.get(id)));
  const progress = [];
  for (const id of new Set([...a.progress.keys(), ...b.progress.keys()])) {
    const title = joinHistory(previous.progress.get(id), a.progress.get(id), b.progress.get(id));
    if (title) progress.push(title);
  }
  return catalogData({ favorites, progress });
}

// La WebView può cambiare porta a ogni avvio. Il file nella libreria resta
// indipendente dall'origine del browser e viene unito al primo accesso.
function syncCatalog(base, catalog) {
  const previous = base === null ? null : catalogData(base);
  const sent = catalogData(catalog);
  let result;
  store.syncLibrary(current => {
    const saved = current.catalog === undefined ? undefined : catalogData(current.catalog);
    result = mergeCatalog(previous, sent, saved);
    return same(saved, result) ? current : { ...current, catalog: result };
  });
  return result;
}

function merge(base, local, remote) {
  const previous = base === null ? { watchlist: [], progress: {}, hidden: {} } : validated(base);
  const left = validated(local), right = validated(remote);
  return snapshot({
    watchlist: Object.values(combine(byKey(previous.watchlist), byKey(left.watchlist), byKey(right.watchlist))),
    progress: combine(previous.progress, left.progress, right.progress),
    hidden: combine(previous.hidden, left.hidden, right.hidden),
    catalog: mergeCatalog(previous.catalog, left.catalog, right.catalog),
  });
}

function apply(data) {
  const target = validated(data);
  return store.syncLibrary(current => {
    const before = snapshot(current);
    const next = { ...current };
    if (target.catalog && !same(before.catalog, target.catalog)) next.catalog = target.catalog;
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

module.exports = { snapshot, merge, apply, syncCatalog };
