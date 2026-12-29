'use strict';

/* global api */

// Stesso contratto del lettore desktop. Solo la pagina locale usa il bridge
// Android. La WebView della fonte non riceve la chiave del server o della libreria.
(() => {
  const bridge = window.anyMineAndroid;
  if (window.anyViewer || !bridge || !/\bAnyMineTV\b/.test(navigator.userAgent)) return;
  const post = (name, data) => api('/api/tv-viewer/' + name,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  let active, listener, revision = 0, bounds, cardType;
  function resize(area = bounds) {
    bounds = area;
    if (!active || !area) return;
    const queue = document.body.classList.contains('tv-queue');
    // Il pannello degli episodi può essere ancora in movimento quando si apre.
    const end = queue ? innerWidth - document.querySelector('#episode-panel').offsetWidth : innerWidth;
    const box = area.hidden ? [0, 0, 0, 0] :
      [area.x / innerWidth, area.y / innerHeight, Math.min(end, area.x + area.width) / innerWidth,
        (area.y + area.height) / innerHeight];
    bridge.clipTvVideo(active.ticket, ...box);
  }
  new MutationObserver(() => resize()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  async function stop(options) {
    if (options?.sourceType && (options.sourceType !== cardType || options.enabledSources?.includes('streamingcommunity'))) return;
    revision++;
    const old = active;
    active = null;
    if (old) {
      bridge.stopTvVideo(old.ticket);
      await post('stop', { ticket: old.ticket });
    }
  }
  window.__anymineTvState = (ticket, encoded) => {
    const s = active;
    if (!s || s.ticket !== ticket) return;
    const { id, attempt } = s;
    const data = JSON.parse(encoded);
    if (data.error) return listener({ id, attempt, kind: 'failed' });
    if (data.url && ['mp4', 'hls'].includes(data.format)) {
      return listener({ id, attempt, kind: 'stream', format: data.format, url: data.url, downloadable: !!data.downloadable });
    }
    const { duration, position, paused, seeking, completed, volume, muted } = data;
    if (![duration, position, volume].every(Number.isFinite) || duration < 60 || duration > 86400 ||
      position < 0 || position > duration || volume < 0 || volume > 1) return;
    listener({ id, attempt, kind: 'media', duration, position, volume, paused: !!paused, seeking: !!seeking,
      completed: !!completed, muted: !!muted });
    if (s === active && !seeking && position > 0 && position !== s.last &&
      (s.last === undefined || paused || completed || Math.abs(position - s.last) >= 3)) {
      s.last = position;
      listener({ id, attempt, kind: 'progress', duration, position, completed: !!completed });
    }
  };
  window.anyViewer = {
    details(item) {
      stop().catch(() => {});
      cardType = item.type;
      return post('details', item);
    },
    latest: item => post('latest', item),
    listen: receive => { listener = receive; },
    download: item => post('download', item),
    async play(selection) {
      const current = ++revision;
      const { id, attempt } = selection;
      const { ticket } = await post('play', selection);
      if (current !== revision || !ticket || !bridge.startTvVideo(ticket)) return false;
      active = { id, attempt, ticket };
      resize(selection.bounds);
      return true;
    },
    async control({ id, attempt, action, value, position, duration }) {
      if (!active || active.id !== id || active.attempt !== attempt) return false;
      bridge.controlTvVideo(active.ticket, action, value || 0, position || 0, duration || 0);
      return true;
    },
    stop, resize,
  };
})();
