'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { X509Certificate } = require('node:crypto');
const { createPair } = require('../scripts/pair-tv');

const host = '127.0.0.1';
const openssl = process.platform === 'win32' ? 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe' : 'openssl';
const help = spawnSync(openssl, ['version'], { encoding: 'utf8', windowsHide: true });
const skip = help.error?.code === 'ENOENT' ? 'OpenSSL non installato' : false;
let pair;
before(() => { if (!skip) pair = createPair(host, openssl); });

test('ogni certificato di abbinamento appartiene a un solo dispositivo e al suo ruolo TLS', { skip }, () => {
  for (const [peer, name, usage] of [[pair.desktop, 'pc', '1.3.6.1.5.5.7.3.2'], [pair.android, 'tv', '1.3.6.1.5.5.7.3.1']]) {
    const cert = new X509Certificate(peer.cert);
    assert.equal(cert.ca, false);
    assert.equal(cert.subjectAltName, 'DNS:' + name + '.anymine.invalid');
    assert.deepEqual(cert.keyUsage, [usage]);
    assert.equal(cert.subject, cert.issuer);
    assert.ok(cert.verify(cert.publicKey));
  }
});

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

const film = { type: 'film', source: 'streamingcommunity', title: 'Film di prova' };
const tvShow = { type: 'tv', source: 'streamingcommunity', title: 'Serie di prova' };
const catalog = (...favorites) => ({ favorites, progress: [] });

test('con la cache precedente il primo scambio unisce le librerie, poi le modifiche viaggiano in entrambe le direzioni', { skip }, async t => {
  const { pc, tv, sync, changes, base } = await connect(t);
  pc.store.addToWatchlist(first);
  fs.writeFileSync(base, JSON.stringify({ peer: pair.desktop.peer, data: pc.snapshot() }));
  pc.syncCatalog(null, catalog(film));
  tv.syncCatalog(null, catalog(tvShow));
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot(), tv.snapshot());
  assert.equal(tv.store.getWatchlist()[0].title, first.title);
  const cache = JSON.parse(fs.readFileSync(base, 'utf8'));
  assert.equal(cache.version, 2);
  assert.equal(cache.data.catalog, undefined);
  assert.deepEqual(cache.catalog, tv.snapshot().catalog);
  assert.equal(cache.catalog.favorites.length, 2);

  tv.syncCatalog(cache.catalog, catalog());
  const record = { season: 1, episode: 1, position: 5, duration: 100, completed: false, updatedAt: 15 };
  pc.syncCatalog(cache.catalog, { ...cache.catalog, progress: [{ item: film, records: [record] }] });
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot(), tv.snapshot());
  assert.deepEqual(pc.snapshot().catalog.favorites, []);
  assert.deepEqual(tv.snapshot().catalog.progress[0].records, [record]);
  assert.deepEqual(changes, [false, true, false, true]);
  assert.equal(await sync(), false);
});

test('il PC aggiornato continua a scambiare solo gli Anime con una TV precedente', { skip }, async t => {
  const { pc, tv, server, sync, responses, base } = await connect(t);
  const handler = server.listeners('request').at(-1);
  server.off('request', handler);
  server.on('request', (req, res) => {
    if (req.url === '/anime/v1') return handler(req, res);
    res.writeHead(403).end();
  });
  const local = pc.syncCatalog(null, catalog(tvShow));
  pc.store.addToWatchlist(second);
  await sync();
  assert.deepEqual(responses, [403, 200, 204]);
  assert.equal(tv.snapshot().catalog, undefined);
  assert.equal(tv.store.getWatchlist()[0].title, second.title);
  assert.equal(JSON.parse(fs.readFileSync(base, 'utf8')).version, 1);
  tv.store.removeFromWatchlist('saturn:secondo');
  assert.equal(await sync(), true);
  assert.deepEqual(pc.snapshot().catalog, local);
  assert.deepEqual(pc.store.getWatchlist(), []);
});

test('un PC precedente può aggiornare soltanto la parte Anime della TV', { skip }, async t => {
  const { pc, tv, server } = await connect(t);
  const local = tv.syncCatalog(null, catalog(film));
  const request = (data, hash) => new Promise((resolve, reject) => {
    const { cert, key, peer } = pair.desktop;
    const req = https.request({
      host, cert, key, ca: peer, port: server.address().port, agent: false, servername: 'tv.anymine.invalid',
      path: '/anime/v1', method: data ? 'PUT' : 'GET',
      headers: data ? { 'If-Match': hash, 'Content-Type': 'application/json' } : {},
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ body, hash: res.headers.etag, status: res.statusCode }));
    });
    req.once('error', reject);
    req.end(data && JSON.stringify(data));
  });
  const { body, hash } = await request();
  assert.deepEqual(JSON.parse(body), pc.snapshot());
  pc.store.addToWatchlist(first);
  assert.equal((await request({ ...pc.snapshot(), catalog: catalog() }, hash)).status, 400);
  assert.equal((await request(pc.snapshot(), hash)).status, 204);
  assert.deepEqual(tv.snapshot(), { ...pc.snapshot(), catalog: local });
});
