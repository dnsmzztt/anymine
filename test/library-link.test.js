'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { createPair } = require('../scripts/pair-tv');

const host = '127.0.0.1';
const openssl = process.platform === 'win32' ? 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe' : 'openssl';
const help = spawnSync(openssl, ['req', '-help'], { encoding: 'utf8', windowsHide: true });
const skip = [help.stdout, help.stderr].join('').includes('-addext') ? false : 'OpenSSL con -addext non disponibile';
let pair;
before(() => { if (!skip) pair = createPair(host, openssl); });

// Lo store acquisisce la cartella al caricamento. Isoliamo le due istanze senza
// cambiare i moduli già caricati né accedere alle cartelle di profilo dell'app.
function profile(dir) {
  fs.mkdirSync(dir);
  const previous = process.env.ANYMINE_DATA_DIR;
  const modules = ['../store', '../library-sync', '../library-link'].map(name => require.resolve(name));
  const cache = modules.map(id => require.cache[id]);
  try {
    process.env.ANYMINE_DATA_DIR = dir;
    for (const id of modules) delete require.cache[id];
    return { dir, store: require('../store'), ...require('../library-sync'), ...require('../library-link') };
  } finally {
    if (previous === undefined) delete process.env.ANYMINE_DATA_DIR;
    else process.env.ANYMINE_DATA_DIR = previous;
    modules.forEach((id, i) => {
      if (cache[i]) require.cache[id] = cache[i];
      else delete require.cache[id];
    });
  }
}

async function connect(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-link-'));
  const pc = profile(path.join(root, 'pc'));
  const tv = profile(path.join(root, 'tv'));
  const changes = [], responses = [];
  const server = tv.openTV(pair.android, changed => changes.push(changed));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { force: true, recursive: true });
  });
  server.prependListener('request', (req, res) => res.once('finish', () => responses.push(res.statusCode)));
  server.listen(0, host);
  await once(server, 'listening');
  const sync = (client = pair.desktop) => pc.exchange(client, pc.dir, server.address().port);
  return { pc, tv, server, sync, changes, responses, base: path.join(pc.dir, 'tv-last-sync.json') };
}

const first = { source: 'unity', id: 1, title: 'Primo', slug: 'primo' };
const second = { source: 'saturn', title: 'Secondo', slug: 'secondo' };

test('PC e TV sincronizzano preferiti, cronologia e rimozioni tramite HTTPS', { skip }, async t => {
  const { pc, tv, sync, responses, changes, base } = await connect(t);
  pc.store.addToWatchlist(first);
  pc.store.setProgress('unity:1', 1, 21, 60, false, 40);
  tv.store.addToWatchlist(second);
  tv.store.setProgress('unity:1', 1, 12, 60, false, 50);
  tv.store.setHidden('unity:1', true, 55);
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot(), tv.snapshot());
  assert.equal(tv.store.getWatchlist().length, 2);
  assert.equal(pc.store.getProgress()['unity:1:1'].position, 12);
  assert.equal(pc.store.getHidden()['unity:1'], 55);
  assert.deepEqual(JSON.parse(fs.readFileSync(base, 'utf8')).data, tv.snapshot());
  assert.deepEqual(changes, [false, true]);
  assert.equal(await sync(), false);
  assert.deepEqual(responses, [200, 204, 304]);

  pc.store.removeFromWatchlist('saturn:secondo');
  pc.store.setHidden('unity:1', false);
  tv.store.clearProgress('unity:1', 1);
  tv.store.removeFromWatchlist('unity:1');
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot(), { watchlist: [], progress: {}, hidden: {} });
  assert.deepEqual(tv.snapshot(), pc.snapshot());
  assert.equal(await sync(), false);
});

test('ciascun dispositivo rifiuta il certificato di una coppia estranea', { skip }, async t => {
  const { pc, tv, sync, changes, responses, base } = await connect(t);
  pc.store.addToWatchlist(first);
  tv.store.addToWatchlist(second);
  const stranger = createPair(host, openssl).desktop;
  // Il PC si fida della TV, ma la TV non conosce questo PC. Poi il caso inverso.
  await assert.rejects(sync({ ...stranger, peer: pair.desktop.peer }));
  await assert.rejects(sync({ ...pair.desktop, peer: stranger.peer }));
  assert.deepEqual(changes, []);
  assert.deepEqual(responses, []);
  assert.equal(fs.existsSync(base), false);
  assert.equal(pc.store.getWatchlist()[0].title, first.title);
  assert.equal(tv.store.getWatchlist()[0].title, second.title);
  assert.equal(await sync(), true);
});

test('una modifica sulla TV tra lettura e scrittura richiede un nuovo confronto', { skip }, async t => {
  const { pc, tv, server, sync, base } = await connect(t);
  pc.store.addToWatchlist(first);
  function edit(req) {
    if (req.method !== 'PUT') return;
    server.off('request', edit);
    tv.store.setProgress('saturn:secondo', 1, 21, 60, false, 30);
  }
  server.prependListener('request', edit);
  await assert.rejects(sync(), /412/);
  assert.equal(fs.existsSync(base), false);
  assert.deepEqual(tv.store.getWatchlist(), []);
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot(), tv.snapshot());
  assert.equal(pc.store.getProgress()['saturn:secondo:1'].position, 21);
  assert.equal(tv.store.getWatchlist()[0].title, first.title);
});

test('una modifica sul PC durante l’invio resta locale e raggiunge la TV al giro successivo', { skip }, async t => {
  const { pc, tv, server, sync } = await connect(t);
  pc.store.addToWatchlist(first);
  function edit(req) {
    if (req.method !== 'PUT') return;
    server.off('request', edit);
    pc.store.removeFromWatchlist('unity:1');
    pc.store.addToWatchlist(second);
  }
  server.prependListener('request', edit);
  await sync();
  assert.equal(pc.store.getWatchlist()[0].title, second.title);
  assert.equal(tv.store.getWatchlist()[0].title, first.title);
  await sync();
  assert.deepEqual(pc.snapshot(), tv.snapshot());
  assert.deepEqual(tv.store.getWatchlist().map(item => item.title), [second.title]);
});
