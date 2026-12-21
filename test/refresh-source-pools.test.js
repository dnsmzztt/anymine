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
    const expected = [from + '/', series + '/'];
    if (response !== main) expected.push(old + '/');
    assert.deepEqual(calls.sort(), expected.sort());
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

const forum = 'https://eurostreaming.forum';
const current = { ...pools, [euro]: [forum, series] };
const nextEuro = 'https://eurostreaming.tre';

test('la riserva può confermare due volte un nuovo dominio se il principale è bloccato', async () => {
  const calls = [], slept = [], logs = [];
  const result = await discover(current, async (url, opts) => {
    if (url === from + '/') return main;
    calls.push(url);
    assert.equal(opts.maxRedirects, 0);
    if (url === forum + '/') return { status: 403, text: 'segreto' };
    if (url === series + '/') return move(nextEuro + '/profilo?token=segreto', 308);
    return wordpress(nextEuro);
  }, async ms => slept.push(ms), line => logs.push(line));
  assert.deepEqual(result, { [euro]: nextEuro });
  const sequence = [series + '/', nextEuro + '/', nextEuro + '/category/serie-tv-archive/'];
  assert.deepEqual(calls, [forum + '/', ...sequence, ...sequence]);
  assert.deepEqual(slept, [15000]);
  assert.deepEqual(updatedPools(current, result)[euro], [nextEuro, forum]);
  assert.match(logs.join(' '), /eurostreaming · principale · HTTP 403/);
  assert.match(logs.join(' '), /riserva 1 · HTTP 308/);
  assert.doesNotMatch(logs.join(' '), /segreto|profilo/);
});

test('la riserva attiva, i ritorni e le migrazioni ambigue non sostituiscono il principale', async () => {
  for (const situation of ['attiva', 'ritorno', 'temporaneo', 'discordi', 'cambia', 'recupero', 'incompatibile']) {
    const pool = situation === 'discordi' ? { ...current, [euro]: [forum, series, newSeries] } : current;
    let round = 1;
    const result = await discover(pool, async url => {
      if (url === from + '/') return main;
      if (url === forum + '/') return situation === 'recupero' && round === 2 ? wordpress(forum) : { status: 503 };
      if (url === series + '/') {
        if (situation === 'attiva') return wordpress(series);
        if (situation === 'ritorno') return move(forum);
        if (situation === 'temporaneo') return move(nextEuro, 302);
        if (situation === 'incompatibile') return move('https://evrstrmng.uno');
        if (situation === 'cambia' && round === 2) return move(newSeries);
        return move(nextEuro);
      }
      if (url === newSeries + '/' && situation === 'discordi') return move('https://eurostreaming.quattro');
      return wordpress(new URL(url).origin);
    }, async () => { round++; }, silent);
    assert.deepEqual(result, {}, situation);
  }
});

test('diagnostica per fase senza dati delle richieste, con nessuna pubblicazione su errori o blocchi', async () => {
  for (const [failure, reason] of [['EAI_AGAIN', 'errore DNS'], ['ETIMEDOUT', 'timeout'],
    ['ECONNRESET', 'connessione non riuscita'], ['ERR_TLS_CERT_ALTNAME_INVALID', 'errore TLS'],
    ['segreto', 'richiesta non riuscita']]) {
    const lines = [];
    const result = await discover(current, async url => {
      if (url === from + '/') return main;
      if (url === forum + '/') throw Object.assign(new Error('segreto'), { code: failure });
      if (url === series + '/') return move(nextEuro);
      if (url === nextEuro + '/') return wordpress(nextEuro);
      return { status: 403, text: 'segreto' };
    }, pause, line => lines.push(line));
    assert.deepEqual(result, {});
    assert.ok(lines.includes('eurostreaming · principale · ' + reason));
    assert.ok(lines.includes('eurostreaming · nuova home · HTTP 200'));
    assert.ok(lines.includes('eurostreaming · archivio · HTTP 403'));
    assert.doesNotMatch(lines.join(' '), /segreto/);
  }
});
