'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hasSeriesDirectory, parseSeriesDirectory, parse } = require('../catalog-parser');
const { createDomainRegistry } = require('../source-domains');
const { createBrowse } = require('../preview-browse');
const { validDetail } = require('../preview-details');
const { createCatalogClient } = require('../desktop/catalog-client');

const source = 'eurostreaming';
const base = 'https://eurostreaming.forum';
const first = '/elenco-serie-tv/';
const second = '/elenco-serie-tv-seconda-parte/';
const link = (href, title) => '<li><a href="' + href + '">' + title + '</a></li>';
const list = rows => '<ul class="lcp_catlist" id="lcp_instance_0">' + rows + '</ul>';
const ok = text => ({ status: 200, text });
const canonical = href => '<link rel="canonical" href="' + href + '" />';
function directory(origin, path, rows) {
  const part = path === second ? ' - seconda parte' : '';
  return '<title>Elenco Serie TV' + part + ' - euroStreaming :: Serie TV e Film in Streaming</title>' +
    canonical(origin + path) + list(rows);
}

function home(origin) {
  return '<title>euroStreaming</title>' + canonical(origin + '/') +
    '<nav><a href="' + origin + first + '">Serie TV</a></nav><ul class="recent-posts">' +
    '<li id="post-1" class="type-post category-serie-tv"><a href="/mare/" title="Mare">' +
      '<img src="/wp-content/uploads/2026/01/mare.jpg"></a></li>' +
    '<li id="post-2" class="type-post category-serie-tv"><a href="/onde/" title="Onde"></a></li></ul>';
}

function fixture(reply) {
  const calls = [];
  const read = async (url, opts) => {
    const { origin, pathname } = new URL(url);
    calls.push([url, opts.method || 'GET', opts.body, opts.maxRedirects, opts.source]);
    if (url === origin + '/') return ok(home(origin));
    return reply(origin, pathname);
  };
  const domains = createDomainRegistry(read, { [source]: base });
  const browse = createBrowse({ domains, read, parse });
  const search = (q, page = 1, type = 'tv') => browse({ source, q, type, page });
  return { domains, calls, search };
}

function requests(origin, ...paths) {
  return paths.map(path => [origin + path, 'GET', undefined, 0, source]);
}

test('solo il collegamento pubblico alla prima metà dell’indice attiva la ricerca locale', () => {
  for (const href of [first, base + first]) {
    const anchor = '<a href="' + href + '">Serie TV</a>';
    assert.equal(hasSeriesDirectory('<nav>' + anchor + '</nav>', base), true);
    for (const hidden of ['<!--' + anchor + '-->', '<script>' + anchor + '</script>', '<template>' + anchor + '</template>']) {
      assert.equal(hasSeriesDirectory(hidden, base), false);
    }
    assert.equal(hasSeriesDirectory(anchor, 'https://eurostream.beauty'), false);
  }
  for (const href of [second, 'https://other.invalid' + first, first + '?x', first + '#titoli']) {
    assert.equal(hasSeriesDirectory(link(href, 'Indice'), base), false);
  }
});

test('legge solo gruppi A-Z validi, conserva anno e caratteri speciali e scarta i percorsi duplicati', () => {
  const page = directory(base, first, link(base + '/citta/', 'Citt&#224; &#038; mare (2025)')) +
    '<ul class="other lcp_catlist">' + link('/citta/', 'Duplicato') + link('/isola/', 'L&#8217;isola') + '</ul>' +
    '<ul>' + link('/fuori/', 'Fuori elenco') + '</ul><script>' + list(link('/falso/', 'Falso')) + '</script>';
  assert.deepEqual(parseSeriesDirectory(page, base, first), [
    { type: 'tv', title: 'Città & mare', detailPath: '/citta/', year: 2025 },
    { type: 'tv', title: 'L’isola', detailPath: '/isola/' },
  ]);
  for (const invalid of [page.replace('Elenco Serie TV', 'Pubblicità'), page.replace(canonical(base + first), ''),
    page + canonical(base + first), page.replace(base + first, base + second), page.replace(base + first, 'https://other.invalid' + first),
    page.replace('</ul>', ''), page.replace('</li>', '</li><ul></ul>')]) {
    assert.deepEqual(parseSeriesDirectory(invalid, base, first), []);
  }
  assert.deepEqual(parseSeriesDirectory(page, base, '/'), []);
});

test('indice e client ammettono solo schede semplici della stessa fonte, con caratteri codificati validi', async () => {
  const paths = ['/ranma-%c2%bd/', '/storia%ea%9e%89-citta/', '/futuro_2045/'];
  const bad = ['/__trashed/', '/wp-admin/', '/w%70-admin/', '/login/', '/account/', '/film/', '/feed/',
    '/sotto/percorso/', '/titolo/?q=test', '/serie/#id', '/a%2fb/', '/a%5cb/', '/a%3fb/', '/a%00/', '/a%/', '/a%252fb/'];
  const external = ['https://other.invalid/test/', 'https://eurostreaming.forum.invalid/test/',
    'https://user@eurostreaming.forum/test/', '//eurostreaming.forum/test/', 'http://eurostreaming.forum/test/'];
  const html = directory(base, second, [...paths, ...bad, ...external, first, second].map(path => link(path, 'Esempio')).join(''));
  assert.deepEqual(parseSeriesDirectory(html, base, second).map(row => row.detailPath), paths);
  const calls = [];
  const read = createCatalogClient({ fromPartition: () => ({
    webRequest: { onHeadersReceived() {} }, fetch: async url => { calls.push(url); return new Response('ok'); },
  }) });
  for (const path of [...paths, first, second]) {
    assert.equal(validDetail(source, path, 'tv'), paths.includes(path));
    await read(base + path, { source });
  }
  for (const path of bad) {
    assert.equal(validDetail(source, path, 'tv'), false);
    await assert.rejects(read(base + path, { source }));
  }
  assert.deepEqual(calls, [...paths, first, second].map(path => base + path));
});

test('ricerche simultanee condividono A-M e N-Z e non trasmettono i termini né interrogano Eurostreaming per i film', async () => {
  const { search, calls } = fixture((origin, path) => ok(directory(origin, path, path === first
    ? link('/mare/', 'Mare') + link('/citta/', 'Città &#038; mare')
    : link('/nuvole/', 'Nuvole (2026)'))));
  assert.deepEqual((await search('Mare', 1, 'film')).items, []);
  assert.deepEqual(calls, []);
  const [a, b, c] = await Promise.all([search('mare'), search('nuvole 2026', 1, 'all'), search('citta mare')]);
  assert.deepEqual(a.items.map(item => item.title), ['Mare', 'Città & mare']);
  assert.equal(a.items[0].poster, base + '/wp-content/uploads/2026/01/mare.jpg');
  assert.equal(a.items[1].poster, undefined);
  assert.deepEqual(b.items, [{ title: 'Nuvole', year: 2026, detailPath: '/nuvole/', type: 'tv' }]);
  assert.equal(c.items[0].detailPath, '/citta/');
  const none = await search('nessuna corrispondenza');
  assert.ok(none.ok && !none.hasMore && !none.partial);
  assert.equal(none.total, 0);
  assert.deepEqual(calls, requests(base, '/', first, second));
});

test('la seconda pagina usa lo stesso indice e i remake mantengono percorsi distinti', async () => {
  const series = Array.from({ length: 30 }, (_, i) => link('/alba-' + i + '/', 'Alba ' + i)).join('');
  const { search, calls } = fixture((origin, path) => ok(directory(origin, path, path === first ? series :
    link('/nord-1980/', 'Nord Alba (1980)') + link('/nord-2020/', 'Nord Alba (2020)'))));
  const page1 = await search('alba');
  const page2 = await search('alba', 2);
  assert.equal(page1.total, 32);
  assert.ok(page1.hasMore && !page2.hasMore);
  assert.equal(page1.items.length, 30);
  assert.deepEqual(page2.items.map(item => item.year), [1980, 2020]);
  assert.equal(new Set([...page1.items, ...page2.items].map(row => row.detailPath)).size, 32);
  assert.deepEqual(calls, requests(base, '/', first, second));
});

test('se manca metà elenco mostra risultati parziali e rilegge solo la parte mancante al nuovo tentativo', async t => {
  let now = Date.now(), denied = true;
  t.mock.method(Date, 'now', () => now);
  const { search, calls } = fixture((origin, path) => {
    if (path === second && denied) return { status: 403 };
    return ok(directory(origin, path, path === first ? link('/mare/', 'Mare') : link('/nord/', 'Nord')));
  });
  const result = await search('mare');
  assert.ok(result.ok && result.partial);
  assert.equal(result.items[0].title, 'Mare');
  const missing = await search('nord');
  assert.ok(missing.ok && missing.partial);
  assert.deepEqual(missing.items, []);
  assert.deepEqual(calls, requests(base, '/', first, second));
  denied = false;
  now += 61_000;
  const recovered = await search('nord');
  assert.ok(recovered.ok && !recovered.partial);
  assert.equal(recovered.items[0].title, 'Nord');
  assert.deepEqual(calls, requests(base, '/', first, second, second));
});

test('un rifiuto su entrambe le parti non invia la query al sito né sposta il dominio ad ogni tasto', async () => {
  for (const status of [401, 403, 429, 451]) {
    const { search, calls, domains } = fixture(() => ({ status }));
    for (const q of ['ma', 'mar', 'mare']) {
      const result = await search(q);
      assert.equal(result.ok, false);
      assert.deepEqual(result.items, []);
    }
    assert.equal(domains.state[source].origin, base);
    assert.deepEqual(calls, requests(base, '/', first, second));
  }
});

test('cambiare il dominio verificato sostituisce l’indice e le immagini della vecchia origine', async () => {
  const next = 'https://eurostreaming.uno';
  const { search, calls, domains } = fixture((origin, path) => ok(directory(origin, path,
    path === first ? link('/mare/', 'Mare') : origin === base ? link('/nuvole/', 'Nuvole') : link('/nord/', 'Nord'))));
  assert.equal((await search('nuvole')).items[0].title, 'Nuvole');
  assert.equal((await domains.check(source, { candidate: next })).origin, next);
  assert.equal(domains.directoryHome(base), null);
  const result = await search('nord');
  assert.equal(result.origin, next);
  assert.equal(result.items[0].detailPath, '/nord/');
  assert.deepEqual((await search('nuvole')).items, []);
  assert.equal((await search('mare')).items[0].poster, next + '/wp-content/uploads/2026/01/mare.jpg');
  assert.deepEqual(calls, [...requests(base, '/', first, second), ...requests(next, '/', first, second)]);
});

test('un remake datato non prende il percorso dell’omonimo senza anno nello stesso indice', async () => {
  const undated = '/ranma-%c2%bd/', remake = '/ranma-%c2%bd-2024/';
  const { search } = fixture((origin, path) => ok(directory(origin, path, path === first
    ? link('/mare/', 'Mare') : link(undated, 'Ranma ½') + link(remake, 'Ranma ½ (2024)'))));
  const all = await search('Ranma');
  assert.equal(all.items.length, 2);
  assert.equal(all.items.find(item => !item.year).detailPath, undated);
  const recent = await search('Ranma 2024');
  assert.deepEqual(recent.items, [{ type: 'tv', title: 'Ranma ½', year: 2024, detailPath: remake }]);
});

test('un rifiuto su una metà prevale sul guasto o sul redirect dell’altra se non ci sono risultati', async () => {
  for (const other of [{ status: 503 }, { status: 308, headers: { location: 'https://eurostreaming.uno/' } }]) {
    const { search, calls, domains } = fixture((origin, path) => path === first ? other : { status: 403 });
    assert.equal((await search('titolo')).ok, false);
    assert.equal((await search('altro')).ok, false);
    assert.deepEqual(calls, requests(base, '/', first, second));
    assert.equal(domains.state[source].origin, base);
  }
});
