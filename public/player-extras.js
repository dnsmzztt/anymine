'use strict';

/* global $, state, SHORTCUTS, fmtTime, playbackMedia, playEpisode, seekBy, flashCenter, updateVolIcon, bumpPlayerUI, toggleFullscreen */

// Comandi aggiuntivi del player, comuni a tutte le sezioni. Il video può essere il tag <video>
// oppure l'adattatore del processo desktop: si passa sempre da playbackMedia().
window.anyPlayerExtras = (() => {
  const video = $('#player');
  const dock = $('.player-dock');
  const previous = $('#p-prev');
  const next = $('#p-next');
  const pip = $('#p-pip');
  const seek = $('#p-seek');
  const tip = $('#p-seek-tip');
  const tv = document.documentElement.classList.contains('tv');
  // Sulla TV il volume è quello del telecomando e le frecce spostano il focus.
  const volumeKeys = document.documentElement.classList.contains('anymine') && !tv;
  const volumeKey = 'anymine:volume';

  const hasEpisode = (p, step) => {
    if (!p?.epList || p.idx + step < 0 || p.idx + step >= p.epList.length) return false;
    return step < 0 || p.hasNext !== false;
  };

  function goTo(step) {
    const p = state.player;
    if (!hasEpisode(p, step)) return;
    if (!p.catalog) playEpisode(p.epList[p.idx + step]);
    else if (step > 0) p.advance();
    else p.select(p.idx - 1);
  }

  function update() {
    const p = state.player;
    const series = p?.epList?.length > 1;
    previous.hidden = next.hidden = !series;
    previous.disabled = !hasEpisode(p, -1);
    next.disabled = !hasEpisode(p, 1);
    // Il riquadro mostra solo i video riprodotti dalla pagina, non quelli del processo desktop.
    pip.hidden = tv || !document.pictureInPictureEnabled || !p || playbackMedia() !== video;
    tip.hidden = true;
    closeEmptyPip();
  }

  // Uscendo dal player, o passando a un video del processo desktop, il riquadro resterebbe vuoto.
  // Fra una puntata e la successiva invece deve restare aperto.
  function closeEmptyPip() {
    if (!document.pictureInPictureElement) return;
    if (state.view !== 'player' || (state.player && playbackMedia() !== video)) document.exitPictureInPicture().catch(() => {});
  }

  function restoreVolume() {
    if (tv) return;
    try {
      const saved = JSON.parse(localStorage.getItem(volumeKey));
      if (!(saved?.volume >= 0 && saved.volume <= 1)) return;
      video.volume = saved.volume;
      video.muted = saved.muted === true;
    } catch { /* Preferenza assente o non valida: resta il volume pieno. */ }
  }

  function changeVolume(step) {
    const media = playbackMedia();
    const from = media.muted ? 0 : media.volume;
    const volume = Math.max(0, Math.min(1, Math.round((from + step) * 20) / 20));
    media.volume = volume;
    if (volume > 0 && media.muted) media.muted = false;
    updateVolIcon();
    flashCenter('Volume ' + Math.round(volume * 100) + '%');
    bumpPlayerUI();
  }

  function togglePip() {
    if (pip.hidden) return;
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    else video.requestPictureInPicture().catch(() => {});
  }

  previous.onclick = () => goTo(-1);
  next.onclick = () => goTo(1);
  pip.onclick = togglePip;
  for (const [id, step] of [['#p-rewind', -10], ['#p-forward', 10]]) {
    $(id).onclick = event => {
      seekBy(step);
      bumpPlayerUI();
      if (event.detail) video.focus({ preventScroll: true });
    };
  }
  video.addEventListener('volumechange', () => {
    try { localStorage.setItem(volumeKey, JSON.stringify({ volume: video.volume, muted: video.muted })); }
    catch { /* Il volume resta valido fino alla chiusura. */ }
  });
  video.addEventListener('emptied', closeEmptyPip);
  video.addEventListener('dblclick', () => { if (volumeKeys) toggleFullscreen(); });

  seek.addEventListener('pointermove', event => {
    const { duration } = playbackMedia();
    if (event.pointerType === 'touch' || !Number.isFinite(duration)) return;
    const box = seek.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    tip.textContent = fmtTime(fraction * duration);
    tip.hidden = false;
    // Ai bordi l'etichetta resta dentro la barra.
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(box.width - half, fraction * box.width)) + 'px';
  });
  seek.addEventListener('pointerleave', () => { tip.hidden = true; });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (state.view !== 'player' || !state.player || dock.inert || document.querySelector('dialog[open]')) return;
    if (event.target.matches?.('input, select, textarea')) return;
    if (volumeKeys && event.target === video && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      changeVolume(event.key === 'ArrowUp' ? 0.05 : -0.05);
      return;
    }
    if (event.repeat) return;
    if (/^\d$/.test(event.key)) {
      const media = playbackMedia();
      if (!Number.isFinite(media.duration)) return;
      event.preventDefault();
      media.currentTime = media.duration * Number(event.key) / 10;
      bumpPlayerUI();
    } else if (event.key.toLowerCase() === 'p') {
      event.preventDefault();
      goTo(-1);
    } else if (event.key.toLowerCase() === 'i') {
      event.preventDefault();
      togglePip();
    }
  }, true);

  const shortcuts = [...(volumeKeys ? [[['↑', '↓'], 'Volume']] : []), [['0', '…', '9'], 'Vai a un punto del video'],
    [['P'], 'Episodio precedente'], ...(!tv && document.pictureInPictureEnabled ? [[['I'], 'Riquadro in primo piano']] : [])];
  SHORTCUTS.splice(SHORTCUTS.findIndex(([keys]) => keys[0] === 'M'), 0, ...shortcuts);

  // Ogni cambio di puntata disattiva e riattiva la barra dei comandi.
  new MutationObserver(update).observe(dock, { attributes: true, attributeFilter: ['inert'] });
  restoreVolume();
  update();
  return { volumeKeys, update };
})();
