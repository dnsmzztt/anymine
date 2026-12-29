'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { desktopHtml } = require('../desktop/copy-app');
const root = path.resolve(__dirname, '..');

test('il catalogo viene caricato e trova i titoli accentati anche nel runtime Android senza ICU', () => {
  const context = vm.createContext({ window: {}, RegExp: function () { throw new SyntaxError('ICU assente'); } });
  const source = fs.readFileSync(path.join(root, 'public/anymine/catalog-items.js'), 'utf8');
  assert.doesNotMatch(source, /\/[^[\n]*\[?[^'\n]*\\p\{/);
  vm.runInContext(source, context);
  const matches = context.window.anyCatalogItems.search([series], 'citta');
  assert.equal(matches.length, 1);
});

test('la TV ha gli stessi moduli di Windows e carica il suo lettore prima dei comandi video', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const desktop = desktopHtml(html);
  const tv = desktopHtml(html, false, true);
  assert.equal(tv.replace('<script src="/anymine/tv-viewer.js"></script>\n', ''), desktop);
  assert.ok(tv.indexOf('/anymine/tv-viewer.js') < tv.indexOf('/anymine/online.js'));
  assert.match(tv, /\/anymine\/catalog-sync.js/);
  assert.doesNotMatch(html, /\/anymine\//);
  for (const [, file] of tv.matchAll(/(?:src|href)="\/(anymine\/[^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(root, 'public', file)), 'Risorsa mancante ' + file);
  }
});

test('il server TV rende navigabili film e serie, riservando scritture e sessioni al client locale', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-tv-server-'));
  Object.assign(process.env, { ANYMINE_BUILD: 'android', ANYMINE_TV: '1', ANYMINE_DATA_DIR: dir });
  const sources = require('../sources');
  t.mock.method(sources.domains, 'refresh', async () => {});
  const server = require('../server');
  assert.equal(typeof sources.browse, 'function');
  t.mock.method(sources, 'browse', async ({ type }) => ({ items: [{ type }] }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.match(await (await fetch(origin)).text(), /\/anymine\/tv-viewer.js/);
  const watch = await (await fetch(origin + '/api/watchlist')).json();
  assert.equal(watch.tv, true);
  assert.ok(!watch.paired);
  for (const type of ['film', 'tv']) {
    const url = origin + '/api/preview-browse?source=streamingcommunity&type=' + type;
    assert.deepEqual((await (await fetch(url)).json()).items, [{ type }]);
  }
  for (const route of ['/api/library-catalog', '/api/tv-viewer/details', '/api/tv-viewer/session']) {
    const res = await fetch(origin + route, {
      method: 'POST', headers: { origin: 'https://altro.invalid', 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(res.status, 403);
  }
});

function renderer(api, storage = new Map()) {
  const listeners = new Map();
  const context = vm.createContext({
    api, setTimeout, clearTimeout, refreshProgressViews() {}, state: { view: 'discover' },
    document: {
      querySelectorAll: () => [], addEventListener: (name, fn) => listeners.set(name, fn),
      dispatchEvent: event => listeners.get(event.type)?.(),
    },
    CustomEvent, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  context.window = context;
  for (const file of ['catalog-items', 'progress', 'catalog', 'catalog-sync']) {
    const code = fs.readFileSync(path.join(root, 'public/anymine', file + '.js'), 'utf8');
    vm.runInContext(code, context);
  }
  return context;
}

const film = { type: 'film', title: 'Il ritorno', source: 'streamingcommunity', year: 2020 };
const series = { type: 'tv', title: 'La città', source: 'streamingcommunity', year: 2024 };
const row = { season: 2, episode: 3, duration: 3600, position: 1020, completed: false, updatedAt: 123 };

test('una copia locale illeggibile non cancella i dati del dispositivo abbinato', async () => {
  const last = { favorites: [film], progress: [{ item: series, records: [row] }] };
  for (const [favorites, progress, expected] of [
    [undefined, '[]', { favorites: [], progress: last.progress }],
    ['[]', '{', { favorites: last.favorites, progress: [] }],
    ['[null]', '[{}]', { favorites: [], progress: [] }],
    ['[]', '[]', last],
  ]) {
    const sent = [];
    const ui = renderer(async (_url, { body }) => {
      sent.push(JSON.parse(body));
      return last;
    }, new Map([
      ['anymine:catalog-sync:v1', JSON.stringify(last)],
      ['anymine:preview:catalog-favorites:v1', favorites],
      ['anymine:preview:online-progress:v1', progress],
    ]));
    ui.anyCatalogSync.start();
    await ui.anyCatalogSync.refresh();
    assert.deepEqual(sent[0].base, expected);
    assert.ok(ui.anyCatalog.isSaved(film));
    assert.equal(ui.anyProgress.get(series, 2, 3).position, row.position);
  }
});

test('la libreria del renderer riceve preferiti e progressi, propaga anche le rimozioni', async () => {
  let latest, saved = { favorites: [film], progress: [{ item: series, records: [row] }] };
  const ui = renderer(async (url, options) => {
    assert.equal(url, '/api/library-catalog');
    latest = JSON.parse(options.body);
    return saved;
  });
  ui.anyCatalogSync.start();
  await ui.anyCatalogSync.refresh();
  assert.ok(ui.anyCatalog.isSaved(film));
  assert.equal(ui.anyProgress.get(series, 2, 3).position, row.position);
  assert.equal(latest.base.favorites[0].title, film.title);
  saved = { favorites: [], progress: [] };
  await ui.anyCatalogSync.refresh();
  assert.equal(ui.anyCatalog.favorites().length, 0);
  assert.equal(ui.anyProgress.exportData().length, 0);
});

test('una modifica locale durante lo scambio resta salvata e viene inviata di nuovo', async () => {
  const sent = [];
  let release;
  const ui = renderer(async (_url, { body }) => {
    const { catalog } = JSON.parse(body);
    sent.push(catalog);
    if (sent.length === 1) await new Promise(resolve => { release = resolve; });
    return catalog;
  });
  ui.anyCatalog.toggle(film);
  assert.equal(sent.length, 0);
  ui.anyCatalogSync.start();
  ui.anyCatalog.toggle(series);
  ui.anyProgress.save(series, row);
  release();
  await ui.anyCatalogSync.refresh();
  assert.equal(sent.at(-1).favorites.length, 2);
  assert.equal(sent.at(-1).progress[0].records[0].position, row.position);
  assert.equal(ui.anyCatalog.favorites().length, 2);
});
