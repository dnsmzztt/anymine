'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { discover, updatedPools } = require('../scripts/refresh-source-pools');
const sc = 'streamingcommunity';
const euro = 'eurostreaming';
const from = 'https://streamingcommunityz.ing';
const to = 'https://streamingcommunityz.here';
const old = 'https://streamingcommunityz.eat';
const series = 'https://evrstrmng.lat';
const newSeries = 'https://eurostreaming.it';
const pools = { unity: [], saturn: [], eurostreaming: [series], streamingcommunity: [from, old] };
const move = (location, status = 301) => ({ status, headers: { location } });
const ok = text => ({ status: 200, text });
const pause = async () => {};
const silent = () => {};

function page(component, start = 1) {
  const titles = [start, start + 1].map(id => ({ id, type: 'movie', name: 'Film ' + id, slug: 'film-' + id }));
  const data = { component, props: { sliders: [{ titles }] } };
  return ok('<title>StreamingCommunity</title><div id="app" data-page="' + JSON.stringify(data).replaceAll('"', '&quot;') + '"></div>');
}
const main = page('Home/Home');
const movies = page('Home/Movies');
const tv = ok('<title>Eurostreaming</title><a href="/serie/uno">Uno</a><a href="/serie/due">Due</a>');

test('conferma due volte il passaggio verificando home e archivio, senza inoltrare i parametri', async () => {
  const calls = [], slept = [];
  const changes = await discover(pools, async (url, opts) => {
    assert.equal(opts.maxRedirects, 0);
    assert.ok(opts.timeout <= 8000 && opts.maxBytes <= 2097152);
    calls.push(url);
    if (url === series + '/') return move(newSeries, 308);
    if (url === from + '/') return move(to + '/it/login?token=segreto');
    if (url === to + '/') return main;
    if (url === to + '/it/movies') return movies;
    if ([newSeries + '/', newSeries + '/serie'].includes(url)) return tv;
    throw new Error('Percorso inatteso');
  }, async ms => slept.push(ms), silent);
  assert.deepEqual(changes, { [sc]: to, [euro]: newSeries });
  assert.deepEqual(slept, [15000, 15000]);
  assert.equal(calls.length, 12);
  assert.ok(calls.every(url => !url.includes('segreto') && !url.startsWith(old)));
  assert.deepEqual(updatedPools(pools, changes), { ...pools, [sc]: [to, from], [euro]: [newSeries, series] });
  assert.equal(pools[sc][0], from);
});

test('la lista non si sposta per guasti, blocchi, redirect temporanei, altri servizi o ritorno alla riserva', async () => {
  for (const response of [main, { status: 403 }, { status: 429 }, { status: 503 }, move(to, 302), move(to, 307),
    move(old), move(series), move('https://streamingcommunityz.here.invalid'), move('https://www.streamingcommunityz.ing/'),
    move('https://streamingcommunityz.here.evil.net/'), move('http://streamingcommunityz.here/'),
    move('https://user@streamingcommunityz.here/'), move('https://streamingcommunityz.here:8888/'),
    move('https://127.0.0.1/'), move('https://streamingcommunityz.here/\\evil')]) {
    const calls = [];
    const result = await discover(pools, async url => {
      calls.push(url);
      if (url === series + '/') throw new Error('offline');
      return response;
    }, pause, silent);
    assert.deepEqual(result, {});
    assert.deepEqual(calls.sort(), [from + '/', series + '/'].sort());
  }
});

test('una falsa home, una seconda verifica discordante o un archivio estraneo non modificano il file', async () => {
  for (const problem of ['pagina', 'variabile', 'catalogo', 'catena', 'nessun titolo comune']) {
    let n = 0;
    const result = await discover(pools, async url => {
      if (url === series + '/') return tv;
      if (url === from + '/') return problem === 'variabile' && ++n > 1 ? main : move(to);
      if (url === to + '/') return problem === 'pagina' ? ok('<title>StreamingCommunity</title>') :
        problem === 'catena' ? move(old) : main;
      if (url === to + '/it/movies') return problem === 'catalogo' ? main :
        problem === 'nessun titolo comune' ? page('Home/Movies', 7) : movies;
    }, pause, silent);
    assert.deepEqual(result, {});
  }
});

test('il processo di scrittura ricontrolla i dati e non cambia chiavi, host incompatibili o protocolli', () => {
  for (const input of [{ unity: to }, { [sc]: 'https://evil.net' }, { [sc]: to + '/path' },
    { [euro]: 'https://evrstrmng.uno' }, { [sc]: old }, { [sc]: [to] }, null, []]) {
    assert.throws(() => updatedPools(pools, input));
  }
  assert.deepEqual(updatedPools(pools, {}), pools);
});

function wordpress(origin, count = 2, canonical = origin) {
  const posts = Array.from({ length: count }, (_, n) =>
    '<li id="post-' + n + '" class="post type-post category-serie-tv-archive">' +
    '<a href="' + origin + '/serie-' + n + '/" title="Serie ' + n + '"></a></li>').join('');
  return ok('<title>euroStreaming</title><link rel="canonical" href="' + canonical + '/">' +
    '<ul class="recent-posts">' + posts + '</ul>');
}

test('riconosce una nuova home WordPress e verifica due volte lo stesso archivio', async () => {
  const original = 'https://eurostreaming.forum';
  const next = 'https://eurostreaming.uno';
  const active = { ...pools, [euro]: [original, series] };
  const archive = next + '/category/serie-tv-archive/';
  const calls = [];
  const result = await discover(active, async url => {
    if (url === from + '/') return main;
    calls.push(url);
    if (url === original + '/') return move(next);
    if (url === next + '/' || url === archive) return wordpress(next);
    throw new Error('Percorso inatteso');
  }, pause, silent);
  assert.deepEqual(result, { [euro]: next });
  assert.deepEqual(calls, Array(2).fill([original + '/', next + '/', archive]).flat());
  assert.deepEqual(updatedPools(active, result)[euro], [next, original]);
});

test('la scoperta del formato non accetta un solo articolo, un altro dominio o una home non canonica', async () => {
  const next = 'https://eurostreaming.due';
  for (const response of [wordpress(next, 1), wordpress(next, 2, series), wordpress(series, 2, next)]) {
    const calls = [];
    const result = await discover(pools, async url => {
      if (url === from + '/') return main;
      calls.push(url);
      return url === series + '/' ? move(next) : response;
    }, pause, silent);
    assert.deepEqual(result, {});
    assert.deepEqual(calls, [series + '/', next + '/']);
  }
});
