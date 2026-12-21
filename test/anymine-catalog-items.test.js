'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const model = require('../public/anymine/catalog-items');
const { merge, combine, byline, createArchive, identity } = model;
const euro = { title: 'Sotto il blu', year: 2026, source: 'eurostreaming', type: 'tv', detailPath: '/sotto-il-blu/' };
const community = { title: 'SOTTO  IL BLU', year: 2026, source: 'streamingcommunity', type: 'tv',
  detailPath: '/it/titles/71-sotto-il-blu' };
const film = { ...community, type: 'film', detailPath: '/it/titles/52-sotto-il-blu' };

test('alterna le fonti per le serie TV e mostra film solo da StreamingCommunity', () => {
  const first = [film, { ...community, title: 'A1' }, { ...community, title: 'A2' }];
  const second = [{ ...euro, title: 'E1' }, { ...euro, title: 'Altro film', type: 'film' }, { ...euro, title: 'E2' }];
  assert.deepEqual(combine([first, second], 'tv').map(item => item.title), ['A1', 'E1', 'A2', 'E2']);
  assert.deepEqual(combine([first, second], 'film').map(item => item.title), [film.title]);
  assert.deepEqual(combine([[], second], 'film'), []);
  assert.deepEqual(combine([[], second], 'tv').map(item => item.title), ['E1', 'E2']);
  assert.deepEqual(combine([first, []], 'tv').map(item => item.title), ['A1', 'A2']);
});

test('nelle schede dei film salvate con entrambe le fonti resta solo il percorso di StreamingCommunity', () => {
  const legacy = Object.freeze({
    ...euro, type: 'film', poster: 'https://example.test/cover.jpg', description: 'Una spedizione in mare.',
    sources: Object.freeze(['eurostreaming', 'streamingcommunity']),
    detailPaths: Object.freeze({ eurostreaming: euro.detailPath, streamingcommunity: film.detailPath }),
  });
  const items = merge([legacy, euro, community]);
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(item => item.type), ['film', 'tv']);
  const [movie] = items;
  assert.equal(movie.source, 'streamingcommunity');
  assert.deepEqual(movie.sources, ['streamingcommunity']);
  assert.equal(movie.detailPath, film.detailPath);
  assert.deepEqual(movie.detailPaths, { streamingcommunity: film.detailPath });
  assert.equal(movie.poster, legacy.poster);
  assert.equal(movie.description, legacy.description);
  assert.equal(byline(movie), 'StreamingCommunity');
  assert.equal(byline(legacy), 'StreamingCommunity');
  assert.equal(legacy.source, 'eurostreaming');
  assert.equal(legacy.detailPath, euro.detailPath);
  assert.deepEqual(merge(items), items);
});

test('la fusione delle serie copia le provenienze e unisce i percorsi senza modificare gli originali', () => {
  const original = Object.freeze({
    ...euro, sources: Object.freeze(['eurostreaming']),
    detailPaths: Object.freeze({ eurostreaming: euro.detailPath }),
  });
  const [series] = merge([original, Object.freeze({ ...community }), original]);
  assert.equal(byline(series), 'Eurostreaming e StreamingCommunity');
  assert.deepEqual(series.detailPaths, { eurostreaming: euro.detailPath, streamingcommunity: community.detailPath });
  assert.notEqual(series.sources, original.sources);
  assert.notEqual(series.detailPaths, original.detailPaths);
  assert.deepEqual(original.sources, ['eurostreaming']);
  assert.deepEqual(original.detailPaths, { eurostreaming: euro.detailPath });
  assert.deepEqual(merge([series]), [series]);
});

test('mantiene le raccolte, la classifica e la trama completa quando una fonte tronca il testo', () => {
  const [item] = merge([{ ...community, rank: 2, sections: ['Top 10'], description: 'La città…' },
    { ...euro, sections: ['Serie del giorno'], description: 'La città si sveglia.', featured: true }]);
  assert.deepEqual(item.sections, ['Top 10', 'Serie del giorno']);
  assert.equal(item.description, 'La città si sveglia.');
  assert.equal(item.featured, true);
  assert.equal(item.rank, 2);
});

test('separa gli omonimi di anni diversi e completa i dati solo se non ambigui', () => {
  const noYear = { ...community, year: undefined };
  const older = { ...euro, year: 1995 };
  assert.equal(merge([noYear, older, euro]).length, 3);
  assert.equal(merge([noYear, older])[0].year, 1995);
  assert.equal(merge([euro, noYear]).length, 1);
  assert.equal(merge([euro, { ...community, type: 'anime' }, { ...euro, source: 'altro' }, null]).length, 1);
});

test('Carica altri conserva la pagina fallita e Riprova fa ripartire solo la fonte interrotta', async () => {
  const calls = [];
  let first = true;
  const next = createArchive([community.source, euro.source], async (source, page) => {
    calls.push([source, page]);
    if (source === euro.source && first) {
      first = false;
      return { failed: [source], more: [], items: [] };
    }
    const item = { ...(source === euro.source ? euro : community), title: source + page };
    return { failed: [], more: page < 3 ? [source] : [], items: [item] };
  });
  assert.deepEqual((await next()).failed, [euro.source]);
  const second = await next();
  assert.deepEqual(second.failed, [euro.source]);
  assert.equal(second.hasMore, true);
  const retried = await next(true);
  assert.deepEqual(retried.failed, []);
  assert.equal(retried.items.length, 3);
  assert.equal((await next()).hasMore, true);
  const end = await next();
  assert.equal(end.hasMore, false);
  assert.equal(end.items.length, 6);
  assert.deepEqual(calls, [
    [community.source, 1], [euro.source, 1], [community.source, 2], [euro.source, 1],
    [community.source, 3], [euro.source, 2], [euro.source, 3],
  ]);
});

test('le pagine successive completano le serie senza anno senza duplicarle o confondere i remake', async () => {
  const next = createArchive([community.source, euro.source], async (source, page) => {
    if (source === euro.source) return { items: [{ ...euro, year: undefined }], more: [], failed: [] };
    const first = { ...film, title: 'Altro titolo' };
    const item = [first, community, { ...community, year: 1997 }][page - 1];
    return { items: [item], more: page < 3 ? [source] : [], failed: [] };
  });
  const first = await next();
  assert.equal(first.items.length, 2);
  assert.equal(first.items[1].year, undefined);
  const second = await next();
  assert.equal(second.items.length, 2);
  assert.equal(second.items[1].year, 2026);
  assert.deepEqual(second.items[1].detailPaths, { [euro.source]: euro.detailPath, [community.source]: community.detailPath });
  assert.deepEqual([...second.changed], [identity(community)]);
  const third = await next();
  assert.deepEqual(third.items.slice(1).map(item => item.year), [undefined, 2026, 1997]);
  assert.deepEqual(third.items[1].sources, [euro.source]);
});

test('senza rete la ricerca trova i preferiti anche con trattini, accenti e apostrofi diversi', () => {
  const window = { anyCatalogItems: model };
  const saved = [{ ...film, title: 'Spider-Man' }, { ...euro, title: 'L’estate in città' }];
  const localStorage = { getItem: () => JSON.stringify(saved) };
  const document = { createElement: () => ({ setAttribute() {} }), body: { append() {} } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'), { window, localStorage, document });
  const { search } = window.anyCatalog;
  assert.equal(search('spiderman')[0].title, 'Spider-Man');
  assert.equal(search("l'estate in citta")[0].title, 'L’estate in città');
  assert.equal(search('citta eurostreaming').length, 0);
  const [migrated] = search('citta', community.source);
  assert.equal(migrated.type, 'tv');
  assert.equal(migrated.source, community.source);
  assert.equal(migrated.detailPath, undefined);
  assert.equal(window.anyCatalog.favorites()[1].detailPath, euro.detailPath);
  assert.equal(search('Spider-Man 2026')[0].type, 'film');
  assert.equal(search('spider città').length, 0);
  assert.equal(search('...').length, 0);
});

test('un vecchio preferito non sostituisce il percorso appena trovato dalla ricerca', () => {
  const [saved] = merge([{ ...euro, detailPath: '/sotto-il-blu-vecchio/' }, community]);
  const [item] = model.search([euro, saved], euro.title);
  assert.equal(item.detailPath, euro.detailPath);
  assert.deepEqual(item.detailPaths, { [euro.source]: euro.detailPath, [community.source]: community.detailPath });
  assert.equal(saved.detailPaths[euro.source], '/sotto-il-blu-vecchio/');
});

test('unisce La Gabbia (Serie TV) a La gabbia senza riscrivere gli identificativi salvati', () => {
  const withLabel = { ...euro, title: 'La Gabbia (Serie TV)', year: undefined, detailPath: '/la-gabbia-serie-tv/' };
  const withoutLabel = { ...community, title: 'La gabbia', year: '2024', detailPath: '/it/titles/28104-la-gabbia' };
  const legacy = JSON.stringify([JSON.stringify(['tv', 'la gabbia (serie tv)']), '']);
  assert.equal(identity(withLabel), legacy);
  assert.equal(identity(merge([withLabel])[0]), legacy);
  for (const pair of [[withLabel, withoutLabel], [withoutLabel, withLabel]]) {
    const items = merge(pair);
    assert.equal(items.length, 1);
    assert.equal(identity(items[0]), identity(withoutLabel));
    assert.deepEqual(items[0].detailPaths, { [community.source]: withoutLabel.detailPath, [euro.source]: withLabel.detailPath });
  }
  assert.equal(merge([withLabel, withoutLabel, { ...withoutLabel, year: 1998 }]).length, 3);
  assert.equal(merge([{ ...withLabel, year: 1998 }, withoutLabel]).length, 2);
  assert.equal(merge([{ ...withLabel, title: 'La gabbia (UK)' }, withoutLabel]).length, 2);
  assert.equal(merge([{ ...film, title: 'La gabbia (Serie TV)' }, { ...film, title: 'La gabbia' }]).length, 2);
});

test('i vecchi preferiti conservano la propria identità e soltanto i percorsi ancora utilizzabili', () => {
  const old = 'altadefinizione';
  const legacyFilm = { ...film, source: old, detailPath: '/azione/52-sotto-il-blu-streaming.html' };
  const legacySeries = { ...euro, sources: ['eurostreaming', old],
    detailPaths: { [old]: '/serie-tv/71-sotto-il-blu-streaming.html', eurostreaming: euro.detailPath } };
  const window = { anyCatalogItems: model };
  const localStorage = { getItem: () => JSON.stringify([legacyFilm, legacySeries]) };
  const document = { createElement: () => ({ setAttribute() {} }), body: { append() {} } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'), { window, localStorage, document });
  const catalog = window.anyCatalog;
  const [movie, show] = catalog.favorites();
  assert.equal(identity(movie), identity(legacyFilm));
  assert.equal(catalog.isSaved(film), true);
  assert.equal(catalog.isSaved(community), true);
  assert.equal(catalog.isSaved({ ...film, year: 1997 }), false);
  assert.equal(movie.detailPath, undefined);
  assert.deepEqual(movie.detailPaths, {});
  assert.deepEqual(show.detailPaths, { eurostreaming: euro.detailPath });
  assert.equal(catalog.search('sotto', 'streamingcommunity').length, 2);
  assert.equal(catalog.search('sotto', 'eurostreaming').length, 0);
  assert.doesNotMatch(JSON.stringify(catalog.favorites()), /altadefinizione|-streaming\.html/);
  const mixed = Object.freeze({ ...legacyFilm, detailPaths: { [old]: legacyFilm.detailPath, streamingcommunity: film.detailPath } });
  assert.equal(model.restoreItem(mixed).detailPath, film.detailPath);
  assert.equal(model.restoreItem(film), film);
  assert.equal(model.valid(legacyFilm), false);
  assert.equal(model.restoreItem(legacyFilm).source, 'streamingcommunity');
  assert.equal(legacyFilm.source, old);
});

test('i profili nuovi e v1 usano solo StreamingCommunity senza riscrivere le vecchie preferenze', () => {
  const script = fs.readFileSync(require.resolve('../public/anymine/domains'), 'utf8');
  for (const saved of ['altadefinizione', 'eurostreaming', 'streamingcommunity', null]) {
    const key = 'anymine:preview:playback-source:v1';
    const store = new Map([[key, saved]]);
    const window = {};
    const modal = { setAttribute() {}, querySelector: () => ({}), addEventListener() {} };
    const document = { createElement: () => modal, body: { append() {} } };
    const localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
    vm.runInNewContext(script, { window, document, localStorage, icon: () => '' });
    assert.equal(window.anyDomains.preferredSource(), community.source);
    assert.deepEqual([...window.anyDomains.enabledSources('tv')], [community.source]);
    assert.deepEqual([...window.anyDomains.enabledSources('film')], ['streamingcommunity']);
    assert.equal(store.get(key), saved);
    assert.doesNotMatch(modal.innerHTML, /altadefinizione/i);
    assert.match(modal.innerHTML, /StreamingCommunity/);
  }
});

test('classifiche Film e Serie TV distinte dalla Home anche se Eurostreaming sta ancora caricando', async () => {
  const window = { anyCatalogItems: model, anyDomains: {
    enabledSources: type => type === 'film' ? [community.source] : [euro.source, community.source],
  } };
  const localStorage = { getItem: () => '[]' };
  const document = { createElement: () => ({ setAttribute() {} }), body: { append() {} }, dispatchEvent() {} };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const api = async path => {
    const params = new URL(path, 'http://localhost').searchParams;
    const source = params.get('source');
    const type = params.get('type');
    const section = params.get('section');
    if (source === 'eurostreaming') return pending;
    const item = type === 'tv' ? community : film;
    const items = section === 'featured' ? [{ ...item, title: 'Primo ' + type, rank: 1 }] :
      section === 'views' ? [{ ...item, title: 'Popolare ' + type }] : [{ ...film, title: 'Primo misto', rank: 1 }];
    return { source, ok: true, items };
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'),
    { window, localStorage, document, api, CustomEvent: class {}, AbortSignal, URLSearchParams, clearTimeout });
  const task = window.anyCatalog.refresh(false);
  await new Promise(resolve => setImmediate(resolve));
  const names = type => Array.from(window.anyCatalog.entries(type), item => item.title);
  assert.deepEqual(names('film'), ['Primo film', 'Popolare film']);
  assert.deepEqual(names('tv'), ['Primo tv', 'Popolare tv']);
  assert.equal(names()[0], 'Primo misto');
  release({ source: euro.source, ok: true, items: [euro] });
  await task;
  assert.equal(names('tv')[0], euro.title);
  assert.deepEqual(names('film'), ['Primo film', 'Popolare film']);
});

test('una risposta tardiva di Home o ricerca non ripristina il vecchio dominio delle copertine dopo una notifica desktop', async () => {
  let notify, release;
  const window = { anyCatalogItems: model, anyViewer: { onCatalogOrigin(listener) { notify = listener; } } };
  const localStorage = { getItem: () => '[]' };
  const document = { querySelectorAll: () => [], querySelector: () => null, dispatchEvent() {} };
  const pending = new Promise(resolve => { release = resolve; });
  const api = async path => {
    const params = new URL(path, 'http://localhost').searchParams;
    if (params.has('section') && !params.get('q')) return { ok: false }; // Nessuna vetrina aggiuntiva.
    return pending;
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'),
    { window, localStorage, document, api, CustomEvent: class {}, AbortController, AbortSignal, URLSearchParams, clearTimeout });
  const catalog = window.anyCatalog;
  const poster = 'https://cdn.streamingcommunityz.ing/images/abc.webp';
  const next = 'https://cdn.streamingcommunityz.example/images/abc.webp';
  const home = catalog.refresh(false);
  const search = catalog.browse({ q: 'blu' });
  notify('https://streamingcommunityz.example');
  assert.equal(catalog.imageUrl(poster), next);
  release({ ok: true, source: community.source, origin: 'https://streamingcommunityz.ing', items: [{ ...film, poster }] });
  const [, result] = await Promise.all([home, search]);
  assert.equal(catalog.imageUrl(catalog.entries('film')[0].poster), next);
  assert.equal(catalog.imageUrl(result.items[0].poster), next);
  // Una nuova richiesta può ancora aggiornare il dominio dopo un altro cambio.
  await catalog.browse({ q: 'blu' });
  assert.equal(catalog.imageUrl(poster), poster);
});

test('le vecchie locandine di Eurostreaming seguono solo origini e percorsi validi, senza riscrivere i preferiti', async () => {
  const path = '/wp-content/uploads/2026/12/Serie-%C2%BD.jpg';
  const old = 'https://evrstrmng.lat', next = 'https://eurostreaming.forum';
  const poster = old + path;
  const item = { ...euro, poster };
  const failed = { src: poster, hidden: true, getAttribute(name) { return this[name]; } };
  const placeholder = { dataset: {}, replaceWith(img) { this.replacement = img; } };
  const art = { dataset: { amBackdrop: poster }, style: {} };
  const document = { querySelectorAll: selector => selector.startsWith('img[') ? [failed] : [placeholder],
    querySelector: () => art, dispatchEvent() {} };
  const localStorage = { getItem: () => JSON.stringify([item]) };
  let notify, origin, ok = true;
  const window = { anyCatalogItems: model, anyDomains: { enabledSources: () => [euro.source] },
    anyViewer: { onCatalogOrigin(listener) { notify = listener; } } };
  const api = async () => ({ source: euro.source, origin, ok, items: [euro] });
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'),
    { window, localStorage, document, api, CustomEvent: class {}, Image: class {}, AbortController, AbortSignal,
      URLSearchParams, clearTimeout });
  const { browse, favorites, imageUrl, missingImage, refresh } = window.anyCatalog;
  missingImage(failed, placeholder);
  assert.equal(placeholder.dataset.amPoster, poster);
  origin = next;
  ok = false;
  await refresh(false);
  ok = true;
  for (origin of [next + '.evil.net', next + ':443', next + '/test', 'https://eurostreaming.local',
    'https://user@eurostreaming.forum', 'http://eurostreaming.forum', 'https://streamingcommunityz.here']) {
    await browse({ q: 'blu' });
  }
  assert.equal(imageUrl(poster), poster);
  assert.equal(placeholder.replacement, undefined);
  origin = next;
  const home = refresh(false);
  notify('https://streamingcommunityz.here');
  await home;
  assert.equal(failed.src, next + path);
  assert.equal(failed.hidden, false);
  assert.equal(placeholder.replacement.src, next + path);
  assert.ok(art.style.backgroundImage.includes(next + path));
  assert.equal(imageUrl(favorites()[0].poster), next + path);
  for (const bad of [poster + '?q=1', poster + '#x', poster.replace(old, old + '.example'),
    poster.replace('Serie', '..%2Fserie'), poster.replace('Serie', '%zz'), poster.replace('Serie', '../serie'),
    poster.replace('Serie', 'x%5Cserie'), poster.replace('.jpg', '.svg'), poster.replace('https:', 'http:'),
    poster.replace('/uploads/', '/plugins/'), poster.replace(old, 'https://image.tmdb.org')]) {
    assert.equal(imageUrl(bad), bad);
  }
  const pending = browse({ q: 'blu' });
  notify('https://www.eurostreaming.uno');
  await pending;
  assert.equal(imageUrl(poster), 'https://www.eurostreaming.uno' + path);
  assert.equal(imageUrl('https://cdn.streamingcommunityz.ing/images/a.png'), 'https://cdn.streamingcommunityz.here/images/a.png');
  await browse({ q: 'blu' });
  assert.equal(imageUrl(poster), next + path);
  assert.equal(favorites()[0].poster, poster);
});

test('le preferenze per sezione conservano lo spegnimento esplicito, la priorità e i limiti delle fonti', () => {
  const script = fs.readFileSync(require.resolve('../public/anymine/domains'), 'utf8');
  function load(value, version = 'v3') {
    const window = {};
    const modal = { setAttribute() {}, querySelector: () => ({}), addEventListener() {} };
    const document = { createElement: () => modal, body: { append() {} } };
    const localStorage = { getItem: key => key.endsWith(':' + version) ? value : null };
    vm.runInNewContext(script, { window, document, localStorage, icon: () => '' });
    return window.anyDomains;
  }
  for (const tv of [[euro.source], [community.source, euro.source], [euro.source, community.source], [community.source], []]) {
    const migrated = load(JSON.stringify({ tv, film: [] }), 'v2');
    assert.deepEqual([...migrated.enabledSources('tv')], tv.length ? [community.source] : []);
    assert.deepEqual([...migrated.enabledSources('film')], []);
  }
  const both = load(JSON.stringify({ tv: [community.source, euro.source, community.source], film: [] }));
  const copy = both.enabledSources('tv');
  copy.pop();
  assert.deepEqual([...both.enabledSources('tv')], [community.source, euro.source]);
  assert.equal(both.preferredSource('film'), null);
  const none = load('{"tv":[],"film":[]}');
  assert.deepEqual([...none.enabledSources()], []);
  assert.equal(none.preferredSource(), null);
  const invalid = load('{"film":["eurostreaming"],"tv":"wrong"}');
  assert.deepEqual([...invalid.enabledSources('film')], [community.source]);
  assert.deepEqual([...invalid.enabledSources('tv')], [community.source]);
  assert.deepEqual([...load('{').enabledSources()], [community.source]);
});

test('la Home, i badge e la ricerca sui preferiti misti rispettano le sezioni senza modificare la libreria', async () => {
  const enabled = { tv: [euro.source], film: [community.source] };
  const window = { anyCatalogItems: model, anyDomains: {
    enabledSources: type => enabled[type] || [...new Set([...enabled.tv, ...enabled.film])],
  } };
  const storage = JSON.stringify([merge([community, euro])[0], film, { ...community, title: 'Altra serie' }]);
  const localStorage = { getItem: () => storage };
  const document = { dispatchEvent() {} };
  const calls = [];
  const api = async path => {
    const params = new URL(path, 'http://localhost').searchParams;
    const source = params.get('source');
    calls.push([source, params.get('type')]);
    return { source, ok: true, items: source === euro.source ? [euro] : [film, community] };
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/anymine/catalog'), 'utf8'),
    { window, localStorage, document, api, CustomEvent: class {}, AbortController, AbortSignal, URLSearchParams, clearTimeout });
  const catalog = window.anyCatalog;
  await catalog.refresh(false);
  assert.deepEqual(calls, [[euro.source, null], [community.source, null], [community.source, 'film'], [community.source, 'film']]);
  assert.equal(catalog.entries('tv', community.source).length, 0);
  assert.deepEqual(Array.from(catalog.entries(), item => item.source), [euro.source, community.source]);
  assert.deepEqual(Array.from(catalog.search('streamingcommunity'), item => item.type), ['film']);
  assert.equal(catalog.search('Altra serie').length, 0);
  const tv = catalog.search('sotto il blu').find(item => item.type === 'tv');
  assert.equal(tv.detailPath, euro.detailPath);
  assert.equal(tv.detailPaths[community.source], undefined);
  const mixed = catalog.favorites().find(item => item.title.toLowerCase().includes('sotto') && item.type === 'tv');
  assert.equal(mixed.detailPaths[community.source], community.detailPath);
  assert.doesNotMatch(catalog.sourceBadges(mixed), /StreamingCommunity/);
  assert.match(catalog.sourceBadges(mixed), /Eurostreaming/);
  assert.match(catalog.sourceBadges({ source: 'saturn' }), /AnimeSaturn/);
  enabled.tv = [];
  enabled.film = [];
  calls.length = 0;
  await catalog.refresh(false);
  await catalog.browse({ type: 'tv', sources: [euro.source, community.source] });
  assert.equal(calls.length, 0);
  assert.equal(catalog.entries().length, 0);
  assert.equal(catalog.search('sotto').length, 0);
  assert.equal(catalog.favorites().length, 3);
});
