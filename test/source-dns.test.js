'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const https = require('node:https');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const configure = require('../desktop/source-dns');
const { publicLookup, setSourceResolver } = require('../source-domains');
const { nodeHttp } = require('../downloads/node');

async function fixture(t, resolveHost) {
  t.after(() => setSourceResolver(null));
  const configs = [];
  await configure({ configureHostResolver(config) { configs.push(config); } }, {
    resolveHost: (host, opts) => host === 'one.one.one.one' ? { endpoints: [{ address: '1.1.1.1' }] } : resolveHost(host, opts),
  });
  assert.deepEqual(configs, [{ enableBuiltInResolver: true, secureDnsMode: 'secure',
    secureDnsServers: ['https://cloudflare-dns.com/dns-query'] }]);
}

test('se la verifica iniziale fallisce o scade, il catalogo può usare il DNS di sistema', async t => {
  t.after(() => setSourceResolver(null));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const probe of [() => Promise.reject(new Error('Offline')), () => ({ endpoints: [{ address: '172.16.0.2' }] }),
    () => new Promise(() => {})]) {
    const modes = [], calls = [];
    const ready = configure({ configureHostResolver(c) { modes.push(c.secureDnsMode); } }, {
      resolveHost(host, options) {
        calls.push([host, options]);
        return probe();
      },
    });
    t.mock.timers.tick(1500);
    await ready;
    assert.deepEqual(calls, [['one.one.one.one', { source: 'dns', queryType: 'A', cacheUsage: 'disallowed' }]]);
    assert.deepEqual(modes, ['secure', 'automatic']);
  }
});

function lookup(host, options = {}) {
  return new Promise((resolve, reject) => publicLookup(host, options, (err, address, family) =>
    err ? reject(err) : resolve(options.all ? address : { address, family })));
}

test('desktop usa il resolver di Electron anche per Node e mantiene il filtro degli indirizzi pubblici', async t => {
  const calls = [];
  await fixture(t, async (host, options) => {
    calls.push([host, options]);
    return { endpoints: ['127.0.0.1', '172.16.0.2', '1.1.1.1', '::1', '2606:4700:4700::1111'].map(address => ({ address })) };
  });
  t.mock.method(dns, 'lookup', () => assert.fail('Risoluzione fuori dal browser'));
  const host = 'catalogo.example';
  const v4 = { family: 4, address: '1.1.1.1' };
  const v6 = { family: 6, address: '2606:4700:4700::1111' };
  assert.deepEqual(await lookup(host, { all: true }), [v4, v6]);
  assert.deepEqual(await lookup(host, { family: 6 }), v6);
  assert.deepEqual(await lookup(host, { family: 4 }), v4);
  assert.deepEqual(calls, [[host, {}], [host, { queryType: 'AAAA' }], [host, { queryType: 'A' }]]);
});

test('risposte private o vuote ed errori del resolver non autorizzano una seconda connessione', async t => {
  await fixture(t, async host => {
    if (host === 'errore.example') throw new Error('Dati della rete');
    return { endpoints: host === 'vuoto.example' ? [] : [{ address: '192.168.1.1' }] };
  });
  t.mock.method(dns, 'lookup', () => assert.fail('Seconda risoluzione'));
  await assert.rejects(lookup('privato.example'), { code: 'ENONPUBLIC' });
  for (const host of ['vuoto.example', 'errore.example']) {
    await assert.rejects(lookup(host), { code: 'ENOTFOUND', message: 'Dominio non raggiungibile' });
  }
});

test('manifest, marcatori e nomi locali restano sul resolver di sistema', async t => {
  await fixture(t, () => assert.fail('Non inviare al resolver delle fonti'));
  const system = t.mock.method(dns, 'lookup', (_host, _opts, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
  for (const host of ['raw.githubusercontent.com', 'api.aniskip.com', 'localhost', 'tv.local', 'tv.home.arpa']) {
    await assert.rejects(lookup(host), { code: 'ENONPUBLIC' });
  }
  assert.equal(system.mock.callCount(), 5);
});

test('il download desktop mantiene nome TLS e filtro DNS anche dopo un reindirizzamento', async t => {
  const previous = process.env.ANYMINE_BUILD;
  t.after(() => {
    if (previous === undefined) delete process.env.ANYMINE_BUILD;
    else process.env.ANYMINE_BUILD = previous;
  });
  process.env.ANYMINE_BUILD = 'desktop';
  const hosts = [];
  t.mock.method(https, 'get', (url, opts, reply) => {
    hosts.push(url.hostname);
    assert.equal(opts.lookup, publicLookup);
    const res = Readable.from([Buffer.from('ok')]);
    res.statusCode = hosts.length === 1 ? 302 : 200;
    res.headers = { location: 'https://cdn.example/film.mp4' };
    queueMicrotask(() => reply(res));
    return new EventEmitter();
  });
  assert.equal((await nodeHttp.text('https://video.example/film.mp4')).text, 'ok');
  for (const host of ['127.0.0.1', '172.16.0.2', '[::1]', '[::ffff:127.0.0.1]']) {
    await assert.rejects(nodeHttp.text('https://' + host + '/film.mp4'), { permanent: true });
  }
  assert.deepEqual(hosts, ['video.example', 'cdn.example']);
});
