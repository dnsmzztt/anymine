'use strict';

const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-sync-'));
process.env.ANYMINE_DATA_DIR = dir;
const store = require('../store');
const { snapshot, merge, apply, syncCatalog } = require('../library-sync');
const empty = { watchlist: [], progress: {}, hidden: {} };
const first = { key: 'unity:7', source: 'unity', id: 7, slug: 'sette', title: 'Sette', addedAt: 10 };
const second = { key: 'saturn:otto', source: 'saturn', animeSlug: 'otto', title: 'Otto', addedAt: 20 };
const point = (updatedAt, position) => ({ updatedAt, position, duration: 60, completed: position === 60 });
const one = snapshot({ watchlist: [first], progress: { 'unity:7:1': point(11, 40) }, hidden: { 'unity:7': 12 } });
const file = name => path.join(dir, name + '.json');
beforeEach(() => {
  for (const name of [...Object.keys(empty), 'catalog']) fs.rmSync(file(name), { force: true });
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('il primo collegamento unisce entrambe le librerie anche con formati precedenti', () => {
  const old = snapshot({ ...one, watchlist: [first, first], progress: {
    'unity:7:1': { ...point(11, 40), series: { title: 'Sette', slug: 'sette', total: 3 } },
    'unity:7:2': { position: 0, duration: 0 },
  } });
  const recent = snapshot({ watchlist: [second], progress: {
    'saturn:otto:3-4': point(20, 32), 'unity:7:1': point(30, 2),
  }, hidden: { 'saturn:otto': 21 } });
  const merged = merge(null, old, recent);
  assert.deepEqual(merged.watchlist.map(item => item.key), ['saturn:otto', 'unity:7']);
  assert.equal(merged.progress['unity:7:1'].position, 2);
  assert.equal(merged.progress['unity:7:1'].series.total, 3);
  assert.equal(merged.progress['unity:7:2'].completed, true);
  assert.equal(merged.progress['saturn:otto:3-4'].position, 32);
  assert.deepEqual(merged.hidden, { 'unity:7': 12, 'saturn:otto': 21 });
  assert.equal(JSON.stringify(merged), JSON.stringify(merge(null, recent, old)));
  assert.deepEqual(merge(merged, merged, merged), merged);
});

test('una rimozione si propaga senza ripristinare righe che erano già condivise', () => {
  assert.deepEqual(merge(one, one, empty), empty);
  assert.deepEqual(merge(one, empty, one), empty);
  assert.deepEqual(merge(null, empty, one), one);
  const updated = snapshot({ watchlist: [{ ...first, addedAt: 23 }], progress: { 'unity:7:1': point(27, 8) }, hidden: { 'unity:7': 26 } });
  assert.deepEqual(merge(one, updated, empty), updated);
  assert.deepEqual(merge(one, empty, updated), updated);
});

test('mantiene le modifiche durante lo scambio e risolve anche date uguali', () => {
  const local = snapshot({ ...one, progress: { 'unity:7:1': point(12, 16) } });
  const remote = snapshot({ ...one, watchlist: [], progress: { 'unity:7:1': point(12, 60) } });
  const response = merge(one, local, remote);
  assert.equal(response.progress['unity:7:1'].completed, true);
  assert.deepEqual(merge(one, remote, local), response);
  const newer = snapshot({ ...local, progress: { 'unity:7:1': point(14, 8) } });
  const effective = merge(local, newer, response);
  assert.deepEqual(effective.watchlist, []);
  assert.equal(effective.progress['unity:7:1'].position, 8);
});

test('dai file Anime invia solo Anime, conserva i dati estranei e non riscrive a parità di contenuto', t => {
  const extra = { source: 'film', key: 'film:7', title: 'Film' };
  fs.writeFileSync(file('watchlist'), JSON.stringify([{ ...first, locale: true }, extra, null]));
  fs.writeFileSync(file('progress'), JSON.stringify({ 'film:7:1': point(5, 6), 'unity:7:1': point(11, 40) }));
  fs.writeFileSync(file('hidden'), JSON.stringify({ 'film:7': 32, 'unity:7': 12 }));
  assert.deepEqual(snapshot(), one);
  const both = merge(null, one, snapshot({ ...empty, watchlist: [second] }));
  assert.equal(apply(both), true);
  assert.deepEqual(snapshot(), both);
  assert.equal(store.exportBackup().watchlist.find(row => row?.key === first.key).locale, true);
  assert.equal(apply(empty), true);
  const original = store.exportBackup();
  assert.deepEqual(original.watchlist, [extra, null]);
  assert.deepEqual(original.progress, { 'film:7:1': point(5, 6) });
  assert.deepEqual(original.hidden, { 'film:7': 32 });
  t.mock.method(fs, 'renameSync', () => assert.fail('Salvataggio superfluo'));
  assert.equal(apply(empty), false);
});

test('messaggi incompleti o corrotti non diventano cancellazioni', () => {
  apply(one);
  for (const bad of [null, undefined, {}, { ...empty, hidden: [] }, { ...empty, watchlist: [null] },
    { ...empty, progress: { 'unity:7:1': point(20, 1000) } },
    { ...empty, progress: { 'film:7:1': point(20, 10) } },
    { ...empty, hidden: JSON.parse('{"__proto__":9}') },
    { ...empty, hidden: { 'unity:7': -1 } },
    { ...one, watchlist: [{ ...one.watchlist[0], key: 'unity:8' }] },
  ]) {
    assert.throws(() => merge(one, one, bad), /non validi/);
    assert.throws(() => apply(bad), /non validi/);
  }
  assert.deepEqual(snapshot(), one);
  fs.writeFileSync(file('hidden'), '[]');
  assert.throws(() => apply(empty), /non validi/);
  assert.deepEqual(store.getProgress(), one.progress);
});

test('aggiornare altri titoli non ripristina una copia meno recente di un preferito duplicato', () => {
  const recent = { ...first, addedAt: 123, title: 'Titolo aggiornato' };
  fs.writeFileSync(file('watchlist'), JSON.stringify([recent, first]));
  const combined = merge(null, snapshot(), snapshot({ ...empty, watchlist: [second] }));
  assert.equal(apply(combined), true);
  assert.deepEqual(snapshot(), combined);
  assert.deepEqual(store.getWatchlist().map(item => item.title), ['Titolo aggiornato', 'Otto']);
});

test('ripristina i file precedenti se una scrittura successiva fallisce', t => {
  apply(one);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file('hidden')) throw new Error('File occupato');
    rename(from, to);
  });
  assert.throws(() => apply(empty), /File occupato/);
  assert.deepEqual(snapshot(), one);
});

const film = { type: 'film', source: 'streamingcommunity', title: 'Ritorno', year: 2001, detailPath: '/it/titles/10-ritorno' };
const tv = { ...film, type: 'tv', detailPath: '/it/titles/11-ritorno' };
const ep = episode => ({ season: 1, episode });
const catalog = (favorites = [], progress = []) => snapshot({ ...empty, catalog: { favorites, progress } });

test('film, serie e remake si distinguono mentre le schede della stessa serie si uniscono', () => {
  const remake = { ...film, year: 2020, detailPath: '/it/titles/12-ritorno' };
  const other = { ...tv, title: 'Ritorno (Serie TV)', source: 'eurostreaming', detailPath: '/ritorno' };
  const left = catalog([film, tv]), right = catalog([remake, other, { ...film, year: undefined }]);
  const joined = merge(null, left, right);
  assert.equal(joined.catalog.favorites.length, 3);
  const series = joined.catalog.favorites.find(item => item.type === 'tv');
  assert.equal(series.title, 'Ritorno');
  assert.deepEqual(series.detailPaths, { streamingcommunity: tv.detailPath, eurostreaming: '/ritorno' });
  assert.equal(JSON.stringify(joined), JSON.stringify(merge(null, right, left)));
  assert.deepEqual(merge(joined, joined, joined), joined);
  assert.deepEqual(merge(joined, joined, catalog([remake])), catalog([remake]));
});

test('unisce puntate, ordine e ultima visione senza ripristinare quelle eliminate', () => {
  const first = { ...ep(1), ...point(12, 60), next: ep(2) };
  const second = { ...ep(2), ...point(15, 20) };
  const third = { ...ep(3), ...point(18, 30) };
  const revised = { ...ep(2), ...point(17, 4) };
  const base = catalog([], [{ item: tv, records: [first, second], hiddenAt: 16 }]);
  const left = catalog([], [{ item: tv, records: [second], order: [ep(1), ep(2)] }]);
  const right = catalog([], [{ item: tv, records: [first, revised, third], order: [ep(2), ep(3)], hiddenAt: 16 }]);
  const joined = merge(base, left, right);
  assert.deepEqual(joined, catalog([], [{ item: tv, records: [revised, third], order: [ep(1), ep(2), ep(3)] }]));
  assert.deepEqual(joined, merge(base, right, left));
  assert.deepEqual(merge(base, catalog(), right).catalog.progress[0].records, [revised, third]);
  assert.deepEqual(merge(base, base, catalog()), catalog());
});

test('al cambio di porta WebView la libreria resta disponibile e non vengono annullate modifiche remote', () => {
  const saved = syncCatalog(null, { favorites: [film], progress: [] });
  assert.deepEqual(syncCatalog(null, { favorites: [], progress: [] }), saved);
  assert.equal(apply(catalog([tv])), true);
  assert.deepEqual(syncCatalog(saved, saved), catalog([tv]).catalog);
  assert.equal(apply(one), true);
  assert.deepEqual(snapshot(), { ...one, catalog: catalog([tv]).catalog });
  assert.deepEqual(syncCatalog(catalog([tv]).catalog, catalog().catalog), catalog().catalog);
  assert.deepEqual(snapshot(), { ...one, catalog: catalog().catalog });
});

test('scarta campi privati e rifiuta il catalogo danneggiato prima di modificare la libreria', () => {
  const record = { ...ep(1), ...point(10, 40) };
  const saved = syncCatalog(null, { favorites: [{ ...film, file: '/privato', stream: '/video' }],
    progress: [{ item: tv, records: [{ ...record, url: '/video' }] }] });
  assert.deepEqual(saved, catalog([film], [{ item: tv, records: [record] }]).catalog);
  for (const invalid of [null, {}, { favorites: [], progress: [{}] }, { favorites: [null], progress: [] },
    { favorites: [], progress: [{ item: tv, records: [record, record] }] },
    { favorites: [], progress: [{ item: film, records: [{ ...record, episode: 2 }] }] },
    { favorites: [], progress: [{ item: tv, records: [{ ...record, position: 99 }] }] },
  ]) {
    assert.throws(() => syncCatalog(saved, invalid), /non validi/);
    assert.throws(() => apply({ ...one, catalog: invalid }), /non validi/);
    assert.deepEqual(snapshot(), { ...empty, catalog: saved });
  }
});
