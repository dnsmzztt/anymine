'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createViewer } = require('../android/node/tv-viewer');

const source = 'streamingcommunity';
const origin = 'https://streamingcommunity.eat';
const path = '/it/titles/72-il-treno';
const film = { type: 'film', title: 'Il treno', detailPaths: { [source]: path }, enabledSources: [source] };
const tv = { ...film, type: 'tv' };
const selection = { source, season: 1, episode: 1, attempt: 1, id: 1 };
const internal = { 'x-anymine-token': 'sessione-locale' };
const local = { origin: 'http://127.0.0.1' };

function page(series) {
  const title = { id: 72, public: 1, slug: 'il-treno', name: film.title, type: series ? 'tv' : 'movie', scws_id: 17,
    seasons: [{ id: 50, title_id: 72, number: 1, episodes_count: 2 }] };
  const loadedSeason = { id: 50, title_id: 72, number: 1, episodes: [1, 2].map(number =>
    ({ id: 50 + number, number, name: 'Episodio ' + number, season_id: 50, scws_id: number + 20 })) };
  const data = JSON.stringify({ component: 'Titles/Title', props: { title, loadedSeason } });
  return '<div id="app" data-page="' + data.replaceAll('"', '&quot;') + '"></div><a href="/it/watch/72">Guarda</a>';
}

function fixture(series = false) {
  const state = { [source]: { origin, ok: true } };
  const viewer = createViewer({ domains: { state, async check(key) { return state[key]; } } });
  const queued = [];
  async function send(action, body, headers = local) {
    const req = { method: 'POST', headers };
    const res = {};
    assert.ok(await viewer.handle(req, res, new URL('/api/tv-viewer/' + action, local.origin), {
      sendJson(out, code, data) { Object.assign(out, { code, data }); },
      sameOrigin: (req, url) => req.headers.origin === url.origin,
      async readBody() { return body; },
      async readCatalog(url) {
        assert.equal(url, origin + path);
        return { status: 200, text: page(series) };
      },
      downloads: { async enqueueCatalog(request) { queued.push(request); } },
    }));
    return res;
  }
  return { send, state, queued };
}

test('la scheda TV restituisce le puntate senza indirizzi del lettore e mantiene separato il controllo novità', async () => {
  const { send, state } = fixture(true);
  assert.equal((await send('details', tv, {})).code, 403);
  const { id, episodes } = (await send('details', tv)).data;
  assert.equal(id, 1);
  assert.deepEqual(episodes, [1, 2].map(episode =>
    ({ episode, season: 1, title: 'Episodio ' + episode, sources: [source] })));
  assert.deepEqual((await send('latest', tv)).data, { season: 1, episode: 2 });
  for (const fields of [{ id: 55 }, { episode: 3 }, { source: 'inesistente' }, { enabledSources: [] }]) {
    assert.equal((await send('play', { ...selection, ...fields })).code, 400);
  }
  const { ticket } = (await send('play', { ...selection, episode: 2 })).data;
  assert.match(ticket, /^[a-f0-9]{48}$/);
  assert.equal((await send('session', { ticket })).code, 403);
  assert.equal((await send('session', { ticket }, { ...internal, cookie: 'altro' })).code, 403);
  const session = (await send('session', { ticket }, internal)).data;
  assert.equal(session.target, origin + '/it/watch/72?e=52');
  assert.equal(session.mediaId, 22);
  assert.equal((await send('session', { ticket }, internal)).code, 403);
  state[source].origin = 'https://streamingcommunity.example';
  assert.equal((await send('play', selection)).code, 400);
});

test('la TV può scaricare solo il flusso pubblico della selezione confermata dal lettore', async () => {
  const { send, queued } = fixture();
  await send('details', film);
  const { ticket } = (await send('play', { ...selection, target: 'https://altro.invalid/' })).data;
  const url = 'https://vixcloud.cc/test.mp4';
  assert.equal((await send('declare', { ticket, url }, internal)).code, 403);
  const session = (await send('session', { ticket }, internal)).data;
  assert.equal(session.target, origin + '/it/watch/72');
  assert.equal((await send('declare', { ticket, url })).code, 403);
  for (const invalid of ['https://altro.invalid/test.mp4', url + '?firma=abc', 'blob:' + url]) {
    assert.equal((await send('declare', { ticket, url: invalid }, internal)).data, null);
  }
  assert.equal((await send('download', selection)).data, false);
  assert.deepEqual((await send('declare', { ticket, url }, internal)).data, { url, format: 'mp4', downloadable: true });
  assert.equal((await send('download', { ...selection, attempt: 2 })).data, false);
  assert.equal((await send('download', selection)).data, true);
  assert.equal(queued[0].stream.url, url);
  await send('stop', { ticket });
  assert.equal((await send('download', selection)).data, false);
  const { episodes } = (await send('details', { ...film, enabledSources: [] })).data;
  assert.deepEqual(episodes, []);
  assert.equal((await send('play', selection)).code, 400);
});

// Esegui lo stesso script che riceve la WebView, con le finestre della pagina,
// del passaggio intermedio e del lettore separate e senza traffico esterno.
function surface(session) {
  const pages = [session.target, origin + '/it/iframe/72', 'https://vixcloud.cc/embed/17'];
  class Video {
    constructor() {
      Object.assign(this, { className: 'jw-video', readyState: 4, paused: true, duration: 5400, currentTime: 0,
        currentSrc: 'blob:https://vixcloud.cc/abc', volume: 1, isConnected: true, flags: new Set() });
    }
    pause() { this.paused = true; }
    play() { this.paused = false; }
    matches() { return true; }
    closest() { return null; }
    hasAttribute(name) { return this.flags.has(name); }
    setAttribute(name) { this.flags.add(name); }
    removeAttribute(name) { this.flags.delete(name); }
  }
  const frames = pages.map(() => ({}));
  const elements = pages.map(() => new Video());
  for (const [i, frame] of frames.entries()) {
    const parent = frames[Math.max(0, i - 1)];
    frame.parent = parent;
    frame.postMessage = (data, address) => {
      assert.equal(address, new URL(pages[i]).origin);
      const from = data.anymineCommand ? i - 1 : i + 1;
      frame.receive({ source: frames[from], origin: new URL(pages[from]).origin, data });
    };
    const target = elements[i];
    target.contentWindow = frames[i + 1];
    target.src = pages[i + 1];
    const html = {};
    const body = { contains: () => true, parentElement: html, children: [target] };
    html.children = [body];
    target.parentElement = body;
    const document = { body, documentElement: html, adoptedStyleSheets: [], querySelector: () => target,
      querySelectorAll: selector => selector.startsWith('dialog') ? [] : [target] };
    vm.runInNewContext(session.script, { window: frame, parent, top: frames[0], location: new URL(pages[i]), URL,
      document, addEventListener(name, fn) { if (name === 'message') frame.receive = fn; },
      HTMLVideoElement: Video, CSSStyleSheet: class { replaceSync() {} }, MutationObserver: class { observe() {} } });
  }
  return { act: frames[0].__anymineVideo, elements };
}

test('la TV avvia il film ma non mostra il poster mentre attende il primo fotogramma', async () => {
  const { send } = fixture();
  await send('details', film);
  const { ticket } = (await send('play', selection)).data;
  const { act, elements } = surface((await send('session', { ticket }, internal)).data);
  const video = elements[2];
  const status = () => act({ action: 'state' });
  video.readyState = 1;
  video.setAttribute('poster');
  assert.ok(!status());
  assert.equal(video.paused, false);
  assert.equal(video.hasAttribute('poster'), false);
  assert.ok(!status());
  video.readyState = 2;
  assert.equal(status().paused, false);
  video.readyState = 1;
  act({ action: 'pause' });
  assert.equal(status().paused, true);
});

test('la TV segnala subito il flusso diretto e attende il fotogramma se torna alla WebView', async () => {
  const { send } = fixture();
  await send('details', film);
  const { ticket } = (await send('play', selection)).data;
  const { act, elements } = surface((await send('session', { ticket }, internal)).data);
  const video = elements[2];
  const status = () => act({ action: 'state' });
  video.readyState = 1;
  video.currentSrc = 'https://vixcloud.cc/test.mp4';
  video.getAttribute = name => name === 'src' ? video.currentSrc : null;
  assert.equal(status().direct, video.currentSrc);
  act({ action: 'fallback', position: 138, duration: 5400 });
  assert.equal(video.currentTime, 138);
  assert.equal(video.paused, false);
  assert.ok(!status());
  video.currentTime = 139;
  video.readyState = 2;
  assert.equal(status().position, 139);
});

test('il lettore TV riprende il film, riceve pausa e salto, interrompe i comandi se cambia il video', async () => {
  const { send } = fixture();
  await send('details', film);
  const { ticket } = (await send('play', { ...selection, position: 138, duration: 5400 })).data;
  const session = (await send('session', { ticket }, internal)).data;
  const { act, elements } = surface(session);
  const status = () => act({ action: 'state' });
  assert.equal(status().position, 138);
  assert.equal(status().paused, false);
  act({ action: 'pause' });
  assert.equal(status().paused, true);
  act({ action: 'seek', value: 1200 });
  assert.equal(status().position, 1200);
  elements[1].src = 'https://vixcloud.cc/embed/18';
  act({ action: 'play' });
  assert.equal(status(), null);
  assert.equal(elements[2].paused, true);
});
