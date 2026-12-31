'use strict';

// Il runtime Android ospita una sola interfaccia dell'app. Ogni nuova scheda
// invalida le precedenti, anche quando il catalogo risponde fuori ordine.
const { randomBytes } = require('node:crypto');
const { latestEpisode, resolveTitle, communityRoute, startMedia, declaredSource, sanitizeMedia,
  publicStream, catalogRequest } = require('../../desktop/online-player');
const { focusEmbed, controlVideo, isolateSurface } = require('../../desktop/media-surface');

const source = 'streamingcommunity';
const mediaOrigin = 'https://vixcloud.cc';

// La pagina della fonte non ha accesso al bridge Android. I comandi viaggiano
// solo fra la pagina scelta, il suo iframe e il lettore della puntata corrente.
function inPage(config, helpers) {
  const { target, mediaId, origin, mediaOrigin, position, duration } = config;
  const { communityRoute, startMedia, declaredSource, sanitizeMedia, focusEmbed, controlVideo, isolateSurface } = helpers;
  const route = communityRoute(target, mediaId);
  const main = window === top && route.page(location.href);
  const wrapper = parent === top && window !== top && route.wrapper(location.href);
  const player = parent !== top && parent.parent === top && route.media(location.href);
  if (!main && !wrapper && !player) return;

  if (player) {
    let started = false, tries = 0, retryAt = 0, direct, checked = false;
    let resume = position, expected = duration, fallback = false;
    const report = state => parent.postMessage({ anymineState: state }, origin);
    addEventListener('message', event => {
      if (event.origin !== origin || event.source !== parent || !route.media(location.href)) return;
      const command = event.data?.anymineCommand;
      if (!command) return;
      const { action, value } = command;
      if (action === 'fallback') {
        direct = null;
        checked = fallback = true;
        if (command.position > 0) { resume = command.position; expected = command.duration; }
      }
      if (!checked && document.querySelector('video.jw-video')) {
        direct = declaredSource(false);
        checked = !!direct;
      }
      if (direct) return report({ direct });
      if (!started && tries < 2 && Date.now() >= retryAt) {
        const result = startMedia(false);
        if (result === 'error') return report({ error: true });
        if (result === 'requested') tries++;
        retryAt = Date.now() + (result === 'requested' ? 1400 : 300);
      }
      const media = controlVideo(action, value, resume, expected, false, fallback);
      if (media?.error) return report({ error: true });
      if (!media || (!started && media.paused && !media.completed && tries < 2)) return;
      if (!isolateSurface('video[data-anymine-video]')) return;
      // controlVideo ha già applicato il punto di ripresa. Con i soli metadati
      // la WebView mostrerebbe ancora il poster al posto del primo fotogramma.
      resume = 0;
      if (!started) {
        const video = document.querySelector('video[data-anymine-video]');
        if (video.hasAttribute('poster')) video.removeAttribute('poster');
        if (video.readyState < 2) return;
        checked = started = true;
      }
      report(media);
    });
    return;
  }
  const matches = main ? route.wrapper : route.media;
  const childOrigin = main ? origin : mediaOrigin;
  let child, last;
  function send(command) {
    const frame = [...document.querySelectorAll('iframe')].find(el => !el.hasAttribute('srcdoc') && matches(el.src));
    if (!frame || !focusEmbed(frame.src) || !isolateSurface('iframe[data-anymine-embed]')) {
      child = last = null;
      return;
    }
    child = frame;
    child.contentWindow.postMessage({ anymineCommand: command }, childOrigin);
  }
  addEventListener('message', event => {
    if (wrapper && event.origin === origin && event.source === parent && event.data?.anymineCommand) {
      return send(event.data.anymineCommand);
    }
    if (event.origin !== childOrigin || !child?.isConnected || event.source !== child.contentWindow || !matches(child.src)) return;
    const data = event.data?.anymineState;
    if (!data) return;
    const state = data.error ? { error: true } :
      typeof data.direct === 'string' && data.direct.length <= 2048 ? { direct: data.direct } : sanitizeMedia(data);
    if (!state) return;
    if (wrapper) parent.postMessage({ anymineState: state }, origin);
    else last = state;
  });
  if (main) Object.defineProperty(window, '__anymineVideo', { value(command) {
    if (!route.page(location.href)) return { error: true };
    if (command.action === 'fallback') last = null;
    send(command);
    if (command.action !== 'state') return;
    const data = last;
    last = null;
    return data;
  } });
}

// Solo funzioni dell'app e valori verificati, mai codice fornito dal chiamante.
// communityRoute verifica nuovamente il target prima di creare i due filtri.
function bootstrap(config) {
  const args = JSON.stringify(config);
  const helpers = [communityRoute, startMedia, declaredSource, sanitizeMedia, focusEmbed, controlVideo, isolateSurface]
    .map(fn => fn.name + ':' + fn.toString()).join(',');
  return '(()=>{const config=' + args + ',community="streamingcommunity",safePage=url=>url===config.target;' +
    '(' + inPage + ')(config,{' + helpers + '})})()';
}

function createViewer(sources) {
  let revision = 0, card, active, read;
  const enabled = item => item.enabledSources === undefined ||
    (Array.isArray(item.enabledSources) && item.enabledSources.includes(source));
  const select = item => ({ ...item, enabledSources: enabled(item) ? [source] : [] });

  async function handle(req, res, url, { sendJson, readBody, sameOrigin, readCatalog, downloads }) {
    const prefix = '/api/tv-viewer/';
    if (!url.pathname.startsWith(prefix)) return false;
    const send = (code, data) => { sendJson(res, code, data); return true; };
    const action = url.pathname.slice(prefix.length);
    // Solo NodeRuntime.open usa l'intestazione privata verificata da main.js.
    const native = action === 'session' || action === 'declare';
    if (req.method !== 'POST' || (native ?
      !req.headers['x-anymine-token'] || req.headers.cookie || req.headers.origin : !sameOrigin(req, url))) {
      return send(403, null);
    }
    const item = await readBody(req, 12288);
    if (action === 'latest') return send(200, await latestEpisode(select(item), sources, readCatalog));
    if (action === 'details') {
      const id = ++revision;
      read?.abort();
      read = new AbortController();
      card = active = null;
      const { episodes, metadata, detailPaths } = await resolveTitle(select(item), sources, readCatalog,
        { signal: read.signal, isCurrent: () => id === revision });
      if (id !== revision) return send(200, null);
      card = { id, episodes, item: { ...item, detailPaths, poster: metadata.poster || item.poster } };
      return send(200, { id, metadata, episodes: episodes.map(({ season, episode, title, targets }) =>
        ({ season, episode, title, sources: Object.keys(targets) })) });
    }
    if (action === 'play') {
      const { id, season, episode, attempt, position, duration } = item;
      if (!card || card.id !== id || item.source !== source || !enabled(item) ||
          !Number.isSafeInteger(attempt) || attempt < 1) return send(400, null);
      const row = card.episodes.find(row => row.season === season && row.episode === episode);
      const dest = row?.targets[source];
      if (!dest || !communityRoute(dest.target, dest.mediaId) || dest.origin !== sources.domains.state[source]?.origin) {
        return send(400, null);
      }
      const valid = Number.isFinite(position) && Number.isFinite(duration) && position > 0 && position < duration && duration <= 86400;
      const config = { ...dest, mediaOrigin, position: valid ? position : 0, duration: valid ? duration : 0 };
      const ticket = randomBytes(24).toString('hex');
      active = { id, attempt, ticket, config, row, source, frameUrl: mediaOrigin, expires: Date.now() + 15000 };
      return send(200, { ticket });
    }
    if (native) {
      if (!active || active.ticket !== item.ticket) return send(403, null);
      const { config } = active;
      if (action === 'session') {
        if (active.launched || Date.now() > active.expires) return send(403, null);
        active.launched = true;
        return send(200, { target: config.target, origin: config.origin, mediaId: config.mediaId, script: bootstrap(config) });
      }
      if (!active.launched || active.stream) return send(403, null);
      active.stream = publicStream(item.url, mediaOrigin);
      if (!active.stream) return send(200, null);
      return send(200, { ...active.stream, downloadable: !!downloads?.enqueueCatalog });
    }
    if (action === 'download') {
      if (!active || active.id !== item.id || active.attempt !== item.attempt || !downloads?.enqueueCatalog) return send(200, false);
      const request = catalogRequest(card, active);
      if (!request) return send(200, false);
      await downloads.enqueueCatalog(request);
      return send(200, true);
    }
    if (action === 'stop') {
      if (active && active.ticket === item.ticket) active = null;
      return send(200, true);
    }
    return send(404, null);
  }
  return { handle };
}

let viewer;
module.exports = {
  createViewer,
  handle(...args) {
    viewer ||= createViewer(require('../../sources'));
    return viewer.handle(...args);
  },
};
