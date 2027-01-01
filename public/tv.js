'use strict';

/* global $, state, icon, fmtTime, playbackMedia, togglePlay, flashCenter, bumpPlayerUI, updateSeekUI, showMenu, closeMenus */

// Modalità Google TV: navigazione con il telecomando, video a tutto schermo e azioni con OK premuto a lungo.
// Si attiva solo nell'app Android su una TV (o con ?tv=1 per provarla dal computer).
(() => {
  // Sceglie il prossimo elemento. I rettangoli sono in coordinate dello schermo.
  // Destra e sinistra restano sulla stessa linea; su e giù vanno alla linea più vicina, mai in diagonale oltre.
  function pick(origin, items, dx, dy) {
    const overlap = rect => Math.min(origin.bottom, rect.bottom) - Math.max(origin.top, rect.top);
    const center = rect => (rect.left + rect.right) / 2;
    if (dx) {
      let best = null, distance = Infinity;
      for (const item of items) {
        const { rect } = item;
        const gap = dx * (center(rect) - center(origin));
        if (gap < 2 || overlap(rect) < Math.min(origin.bottom - origin.top, rect.bottom - rect.top) * 0.3) continue;
        if (gap < distance) { best = item; distance = gap; }
      }
      return best;
    }
    const ahead = items.map(item => ({ item, gap: dy > 0 ? item.rect.top - origin.bottom : origin.top - item.rect.bottom }))
      .filter(({ gap }) => gap > -8);
    if (!ahead.length) return null;
    const nearest = ahead.reduce((a, b) => b.gap < a.gap ? b : a).item.rect;
    // Tutto ciò che sta alla stessa altezza del più vicino forma la linea di arrivo.
    const line = ahead.filter(({ item: { rect } }) =>
      Math.min(rect.bottom, nearest.bottom) - Math.max(rect.top, nearest.top) > 0);
    const across = rect => rect.left <= center(origin) && rect.right >= center(origin) ? 0
      : Math.min(Math.abs(rect.left - center(origin)), Math.abs(rect.right - center(origin)));
    return line.reduce((a, b) => across(b.item.rect) < across(a.item.rect) ? b : a).item;
  }

  // Tenendo premuta la freccia il salto cresce: 10 secondi, poi 30, poi un minuto.
  const seekStep = presses => presses < 4 ? 10 : presses < 10 ? 30 : 60;
  const isTV = (agent, search) => /\bAnyMineTV\b/.test(agent) || new URLSearchParams(search).get('tv') === '1';

  // La fascia dei suggerimenti è sopra le lettere. Non spostare il focus
  // automaticamente mentre arrivano i risultati o l'utente sta ancora scrivendo.
  function searchJump(from, key, hasResults) {
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return;
    if (from === 'suggestions') return key === 'ArrowDown' ? 'keyboard' : 'tools';
    if (from === 'first-row' && key === 'ArrowUp') return hasResults ? 'suggestions' : 'tools';
    if (from === 'input' || (from === 'tools' && key === 'ArrowDown')) return hasResults ? 'suggestions' : 'keyboard';
  }

  if (typeof module !== 'undefined') {
    module.exports = { pick, seekStep, isTV, searchJump };
    return;
  }

  const root = document.documentElement;
  if (!isTV(navigator.userAgent, location.search)) return;
  root.classList.add('tv');

  const directions = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  const focusable = 'button:enabled, input:not([type=hidden]):enabled, select:enabled, summary, [tabindex="0"]';
  // Azioni secondarie: sulla TV si aprono con OK premuto a lungo, così il focus va da un titolo all'altro.
  const secondary = '.row-controls *, .card .fav-btn, .card-tools *, .history-remove, .ep-more, #gq[readonly], ' +
    '.nav-brand, .am-prev, .am-next, .am-dots button, .am-heart';
  const lists = '.row, .grid, .ep-grid, #queue-grid, #history-list, #downloads-list, .am-posters, .am-grid, #am-browse';
  const horizontal = '.row, .am-strip:not(.expanded) .am-posters';
  const rowMemory = new WeakMap();
  let last = null;

  const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' &&
    !el.closest('[inert], details:not([open]) > :not(summary)');
  const lost = () => !document.activeElement || document.activeElement === document.body || !visible(document.activeElement);
  const queueOpen = () => document.body.classList.contains('tv-queue');
  const inPlayer = () => state.view === 'player' && !!state.player;
  const dockHidden = () => $('.player-dock').classList.contains('hidden-ui');

  function scopes() {
    const dialog = [...document.querySelectorAll('dialog[open]')].pop();
    if (dialog) return [dialog];
    if (state.view === 'player') {
      return [queueOpen() ? $('#episode-panel') : $('#player-language').open ? $('#player-language') : $('#player-frame')];
    }
    return [$('#topbar'), $('#view-' + state.view), $('#toast')];
  }

  function candidates() {
    return scopes().flatMap(scope => [...scope.querySelectorAll(focusable)])
      .filter(el => el.id !== 'player' && !el.matches(secondary) && visible(el));
  }

  // ------------------------------------------------------------------ focus

  function reveal(el, smooth = true) {
    const behavior = smooth ? 'smooth' : 'instant';
    if (el.closest('#search-dialog')) return el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
    if (el.closest('dialog, #queue-grid')) return el.scrollIntoView({ block: 'center', behavior });
    if (state.view === 'player' || el.closest('#toast')) return;
    if (el.closest('#topbar, #hero, #am-lead')) return window.scrollTo({ top: 0, behavior });
    if (el.closest('#am-browse')) return el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
    const row = el.closest(horizontal);
    if (row) {
      const card = el.closest('.card, .am-poster-item') || el;
      row.scrollTo({ left: row.scrollLeft + card.getBoundingClientRect().left - row.getBoundingClientRect().left
        - parseFloat(getComputedStyle(row).paddingLeft), behavior });
      // Il titolo della riga resta sempre visibile sopra le copertine.
      return window.scrollTo({ top: scrollY + row.closest('.section, .am-shelf').getBoundingClientRect().top - 28, behavior });
    }
    const box = (el.closest('.card, .ep-item, .am-poster-item, .am-resume') || el).getBoundingClientRect();
    if (box.top < 70 || box.bottom > innerHeight - 60) {
      window.scrollTo({ top: scrollY + box.top - (innerHeight - box.height) / 2, behavior });
    }
  }

  function focus(el, smooth) {
    el.focus({ preventScroll: true });
    reveal(el, smooth);
  }

  // Dopo un cambio di pagina o la rimozione di una scheda il focus non deve sparire.
  const firstChoice = {
    discover: '#am-lead .am-primary, #am-browse button[aria-pressed=true]', catalog: '#am-watch button:enabled',
    home: '#hero-play, #hero .am-primary', detail: '#detail-play', releases: '#releases-grid .card-open', top: '#top-grid .card-open',
    search: '#am-results .am-catalog-card, #results-grid .card-open, #search-retry',
    watchlist: '#watchlist-grid .card-open, #am-favorites .am-catalog-card', history: '#history-list .card-open, #history-list .am-tile',
  };
  const visited = new WeakSet();
  let lostSince = 0;
  function recover(now = false) {
    if (document.hidden && !now) return false;
    // Chiudendo la ricerca il browser restituisce il focus alla lente. Una sola
    // volta per scheda passa invece a Guarda, appena la fonte risponde.
    const page = state.view === 'catalog' ? $('#am-card-content') : null;
    if (page?.contains(document.activeElement)) visited.add(page);
    const entering = page && !visited.has(page) && !document.querySelector('dialog[open]');
    const onHeading = state.view === 'search' && document.activeElement?.id === 'search-heading';
    if (!entering && !onHeading && !lost()) { lostSince = 0; return false; }
    if (state.view === 'player') {
      const retry = $('#player-retry');
      (visible(retry) ? retry : $('#player')).focus({ preventScroll: true });
      return true;
    }
    lostSince ||= Date.now();
    const available = candidates();
    let target = !entering && last?.view === state.view && available.includes(last.el) ? last.el : null;
    if (!target && last?.view === state.view && last.list?.isConnected) {
      const siblings = available.filter(el => last.list.contains(el));
      target = siblings[Math.min(last.index, siblings.length - 1)];
    }
    target ||= [...document.querySelectorAll(firstChoice[state.view] || 'nothing')].find(el => available.includes(el));
    // Mentre arrivano i titoli aspetta: altrimenti il focus finirebbe sulla barra in alto.
    if (!target && !now && Date.now() - lostSince < 5000) return false;
    target ||= available.find(el => !el.closest('#topbar')) || $('.nav-item.active') || available[0];
    if (!target) return false;
    if (entering) visited.add(page);
    focus(target, false);
    return true;
  }

  function remember(event) {
    const el = event.target;
    if (el.closest('.popover-menu, dialog, #player-frame')) return;
    const list = el.closest(lists);
    const siblings = list ? [...list.querySelectorAll(focusable)].filter(item => !item.matches(secondary)) : [];
    last = { el, list, index: Math.max(0, siblings.indexOf(el)), view: state.view };
    const row = el.closest(horizontal);
    if (row) rowMemory.set(row, el);
  }

  function move(dx, dy) {
    const active = document.activeElement;
    // Dalle sezioni Film e Serie TV si scende su Dettagli. Il cuore è più
    // vicino alla barra, ma deve restare un'azione esplicita con la freccia destra.
    if (dy > 0 && active.closest('#nav')) {
      const primary = $('#view-' + state.view + ' .am-spotlight .am-primary');
      if (primary && visible(primary)) return focus(primary);
    }
    const target = pick(active.getBoundingClientRect(),
      // Scendendo si va dritti a copertine ed episodi: i comandi accanto al titolo si raggiungono risalendo.
      candidates().filter(el => el !== active && !(dy > 0 && el.matches('.section-head *, .episode-heading *, .am-heading *') &&
        el.closest('.section, .am-shelf, .view')?.querySelector('.row .card, .ep-grid .ep-cell, .am-posters button, .am-grid button')))
        .map(el => ({ el, rect: el.getBoundingClientRect() })), dx, dy)?.el;
    if (!target) return;
    // Tornando su una riga si riprende dal titolo su cui eri.
    const row = dy && target.closest(horizontal);
    const remembered = row && row !== active.closest(horizontal) && rowMemory.get(row);
    focus(remembered?.isConnected && visible(remembered) ? remembered : target);
  }

  // ------------------------------------------------------------------ ricerca

  // La tastiera di Android TV trattiene le frecce finché non viene chiusa.
  // Quella integrata usa lo stesso campo e la stessa ricerca live del telefono.
  let searchKey;
  function initTVSearch() {
    const dialog = $('#search-dialog');
    const input = $('#gq');
    const results = $('#gq-results');
    const keyboard = document.createElement('div');
    keyboard.className = 'tv-keys';
    keyboard.setAttribute('role', 'group');
    keyboard.setAttribute('aria-label', 'Tastiera');
    results.after(keyboard);

    function button(label, action) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.onclick = action;
      return el;
    }

    input.readOnly = true;
    input.addEventListener('blur', () => { input.readOnly = true; });
    const native = button('Tastiera di sistema', () => {
      input.readOnly = false;
      input.focus();
    });
    native.id = 'tv-native-search';
    $('#search-close').before(native);
    input.onclick = native.onclick;
    const hint = document.createElement('p');
    hint.className = 'tv-search-hint';
    results.after(hint);

    function edit(value) {
      const end = input.selectionEnd;
      const start = value === '' && input.selectionStart === end ? Math.max(0, end - 1) : input.selectionStart;
      input.setRangeText(value, start, end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    for (const row of ['QWERTYUIOP', 'ASDFGHJKL⌫', "ZXCVBNM'-.", '1234567890']) {
      for (const letter of row) {
        const key = button(letter, () => edit(letter === '⌫' ? '' : letter.toLowerCase()));
        if (letter === '⌫') key.setAttribute('aria-label', 'Cancella un carattere');
        keyboard.appendChild(key);
      }
    }
    keyboard.append(button('Cancella tutto', () => { input.setSelectionRange(0, input.value.length); edit(''); }),
      button('Spazio', () => edit(' ')), button('Tutti i risultati', () => $('#search-form').requestSubmit()));

    let lastKey = keyboard.firstElementChild, lastItem = null;
    const emptyHint = 'Scrivi almeno due caratteri per vedere i suggerimenti';
    new MutationObserver(() => {
      if (!dialog.open) return;
      // Indietro da una scheda di film o serie ripristina il suggerimento scelto.
      if (results.contains(document.activeElement)) return;
      lastKey = keyboard.firstElementChild;
      lastItem = null;
      hint.textContent = emptyHint;
      lastKey.focus();
      if (input.value) input.dispatchEvent(new Event('input', { bubbles: true }));
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    dialog.addEventListener('focusin', ({ target }) => {
      if (keyboard.contains(target)) lastKey = target;
      if (results.contains(target)) lastItem = target;
    });
    input.addEventListener('input', () => {
      lastItem = null;
      hint.textContent = input.value.trim().length < 2 ? emptyHint : 'Ricerca…';
    });

    searchKey = (event, active) => {
      if (!dialog.open || !dialog.contains(active)) return false;
      const key = event.key;
      if (input.readOnly && (key.length === 1 || key === 'Backspace')) {
        lastKey.focus();
        edit(key === 'Backspace' ? '' : key);
        return true;
      }
      if (key !== 'ArrowUp' && key !== 'ArrowDown') return false;
      const from = active === input ? 'input' : results.contains(active) ? 'suggestions'
        : active.closest('#search-form') ? 'tools' : active.matches('.tv-keys > :nth-child(-n+10)') ? 'first-row' : '';
      const item = lastItem?.isConnected ? lastItem : results.querySelector('button.gq-item') || results.querySelector('button');
      const destination = searchJump(from, key, !!item);
      if (!destination) return false;
      focus(destination === 'suggestions' ? item : destination === 'tools' ? native : lastKey);
      return true;
    };
  }

  // ------------------------------------------------------------------ OK premuto a lungo

  function actionsFor(el) {
    const episode = el.closest('.ep-item')?.querySelector('.ep-more');
    if (episode && el.matches('.ep-cell')) return () => episode.click();
    const card = el.matches('.card-open, .am-tile, .am-catalog-card') && el.closest('.card, .am-resume, .am-poster-item');
    const buttons = card ? [...card.querySelectorAll('.tool-btn, .fav-btn, .am-heart')] : [];
    if (!buttons.length) return null;
    return () => showMenu($('#episode-menu'), el, buttons.map(button => {
      const glyph = button.querySelector('use')?.getAttribute('href').split('#')[1] || 'dots';
      const label = button.title || button.getAttribute('aria-label').split(' · ')[0];
      return [glyph, label, () => {
        // Il menu ha preso il focus. Restituiscilo al titolo prima che l'azione ricrei la fila.
        if (card.hasAttribute('data-resume-key') && el.isConnected) el.focus({ preventScroll: true });
        button.click();
      }];
    }));
  }

  let press = null;
  function ok(event) {
    const el = event.target;
    if (press) {
      event.preventDefault();
      return;
    }
    if (el.matches('input[type=checkbox], input[type=radio]')) {
      event.preventDefault();
      if (!event.repeat) el.click();
      return;
    }
    if (el.closest('.popover-menu, dialog') || event.repeat) return;
    const open = actionsFor(el);
    if (!open) return;
    event.preventDefault();
    event.stopPropagation();
    press = { el, timer: setTimeout(() => { press.long = true; open(); }, 550) };
  }

  function release(event) {
    const dx = directions[event.key]?.[0];
    if (dx && state.player?.seekPreview?.direction === dx) commitSeek(state.player);
    if (event.key !== 'Enter' || !press) return;
    event.preventDefault();
    const { el, timer, long } = press;
    clearTimeout(timer);
    press = null;
    if (!long && el.isConnected) el.click();
  }

  // ------------------------------------------------------------------ player

  let idle, hideTip;
  function wake() {
    bumpPlayerUI();
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (!inPlayer() || playbackMedia().paused || queueOpen() || state.player.seekPreview || $('#player-language').open ||
          document.querySelector('dialog[open], .popover-menu:not([hidden])')) return;
      if (!document.activeElement.closest('.episode-action')) $('#player').focus({ preventScroll: true });
      hideDock();
    }, 5000);
  }

  function hideDock() {
    $('#p-top').classList.add('hidden-ui');
    $('.player-dock').classList.add('hidden-ui');
  }

  // Durante la pressione sposta subito la barra. Al rilascio invia un solo salto al lettore.
  function commitSeek(p) {
    const preview = p?.seekPreview;
    if (!preview || preview.committed) return;
    clearTimeout(preview.timer);
    if (state.player !== p || playbackMedia() !== preview.media || $('.player-dock').inert) {
      p.seekPreview = null;
      return;
    }
    preview.committed = true;
    preview.media.currentTime = preview.target;
    // La vista nativa comunica la posizione a intervalli. Somma i tocchi ravvicinati
    // al punto richiesto finché non arriva la conferma, anche a video in pausa.
    if (p.mediaAdapter) {
      preview.timer = setTimeout(() => {
        if (state.player !== p || p.seekPreview !== preview) return;
        p.seekPreview = null;
        updateSeekUI();
      }, 1000);
    } else p.seekPreview = null;
    updateSeekUI();
    hideTip = setTimeout(() => { $('#p-seek-tip').hidden = true; }, 500);
  }

  function seek(direction) {
    const p = state.player;
    const media = playbackMedia();
    if (!Number.isFinite(media.duration) || media.duration <= 0 || $('.player-dock').inert) return;
    const prev = p.seekPreview?.media === media ? p.seekPreview : null;
    const presses = prev && !prev.committed && prev.direction === direction ? prev.presses + 1 : 0;
    // Limita le ripetizioni dei telecomandi più veloci, senza rallentare i tocchi singoli.
    const now = performance.now();
    if (presses && now - prev.at < 140) return;
    const from = prev?.target ?? media.currentTime;
    const target = Math.max(0, Math.min(media.duration - 0.5, from + direction * seekStep(presses)));
    clearTimeout(p.seekPreview?.timer);
    clearTimeout(hideTip);
    p.seekPreview = { media, target, direction, presses, at: now };
    // Alcuni telecomandi non inviano il rilascio se nel frattempo cambia il focus.
    p.seekPreview.timer = setTimeout(() => commitSeek(p), 900);
    updateSeekUI();
    const tip = $('#p-seek-tip');
    const width = $('#p-seek').clientWidth;
    tip.textContent = fmtTime(target);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(width - half, width * target / media.duration)) + 'px';
    if (document.activeElement === $('#player')) flashCenter((direction > 0 ? '▸▸ ' : '◂◂ ') + fmtTime(target));
  }

  function openQueue(open = true) {
    document.body.classList.toggle('tv-queue', open);
    if (!open) return $('#player').focus({ preventScroll: true });
    focus($('#queue-grid [aria-current]') || $('#queue-grid .ep-cell'), false);
  }

  function playerKey(event) {
    const active = document.activeElement;
    const onVideo = active === $('#player');
    const direction = directions[event.key];
    const [dx, dy] = direction || [];
    if (!queueOpen()) wake();
    if (queueOpen()) {
      if (!direction) return false;
      if (dx < 0) openQueue(false);
      else move(dx, dy);
      return true;
    }
    const onSeek = active.id === 'p-seek';
    if (event.key === 'Enter' && (onVideo || onSeek)) {
      if (!event.repeat && !$('.player-dock').inert) {
        const preview = state.player.seekPreview;
        if (preview && !preview.committed) commitSeek(state.player);
        else togglePlay();
      }
      return true;
    }
    if (!direction) return false;
    const skipping = active.id === 'skip-intro' && $('#stay-here').hidden;
    if (dx && (onVideo || onSeek || skipping)) {
      if (skipping) $('#player').focus({ preventScroll: true });
      seek(dx);
      return true;
    }
    if (onSeek && dy > 0) {
      $('#p-play').focus({ preventScroll: true });
      return true;
    }
    if (onVideo) {
      const action = dy < 0 && [...document.querySelectorAll('.episode-action')].find(visible);
      const command = dy < 0 && [...document.querySelectorAll('#p-top :is(#am-download, #am-switch):enabled')].find(visible);
      const target = action || command || $('#p-seek');
      if (visible(target)) target.focus({ preventScroll: true });
      return true;
    }
    move(dx, dy);
    return true;
  }

  // ------------------------------------------------------------------ tasti

  document.addEventListener('focusin', remember);
  document.addEventListener('keyup', release, true);
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const active = document.activeElement;
    // Il menu a comparsa gestisce da solo su e giù.
    const menu = document.querySelector('.popover-menu:not([hidden])');
    if (event.key === 'Escape' || event.key === 'BrowserBack' || event.key === 'GoBack') {
      event.preventDefault();
      event.stopPropagation();
      window.anyMineBack();
      return;
    }
    if (press?.long || (menu && !directions[event.key])) {
      if (press) event.preventDefault();
      return;
    }
    if (menu) {
      if (directions[event.key][0]) event.preventDefault();
      return;
    }
    if (recover(true)) {
      if (directions[event.key] || event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (searchKey?.(event, active)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (inPlayer() && !document.querySelector('dialog[open]') && playerKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === 'Enter') return ok(event);
    if (event.key === 'ContextMenu') {
      const open = actionsFor(active);
      if (open) { event.preventDefault(); open(); }
      return;
    }
    const direction = directions[event.key];
    if (!direction) return;
    // Nei campi di testo destra e sinistra muovono il cursore.
    if (direction[0] && active.matches('input:not([type=checkbox], [type=radio], [type=range]), textarea')) return;
    event.preventDefault();
    event.stopPropagation();
    move(...direction);
  }, true);

  // ------------------------------------------------------------------ avvio

  document.addEventListener('DOMContentLoaded', () => {
    initTVSearch();
    const queue = document.createElement('button');
    queue.type = 'button';
    queue.id = 'p-episodes';
    queue.className = 'p-btn';
    queue.innerHTML = icon('list') + '<span>Episodi</span>';
    queue.onclick = () => openQueue();
    $('#p-shortcuts').before(queue);
    // La testata della finestra non è visibile sulla TV a schermo intero.
    // Manteniamo i pulsanti originali e i loro gestori anche nel lettore TV.
    $('#p-top').append(...document.querySelectorAll('.watch-header :is(#am-download, #am-switch)'));
    $('#player').addEventListener('focus', () => document.body.classList.remove('tv-queue'));
    $('#player').addEventListener('play', wake);

    // Quando compare "Salta intro" o il conto alla rovescia, OK lo attiva subito. Il salto generico di 90 secondi
    // è solo un'ipotesi e non prende il posto della pausa.
    const actions = new MutationObserver(() => {
      if (document.activeElement !== $('#player') || queueOpen()) return;
      const skip = $('#skip-intro');
      const target = !$('#stay-here').hidden ? $('#nav-next') : !skip.hidden && !skip.textContent.includes('+1:30') ? skip : null;
      if (target && visible(target)) target.focus({ preventScroll: true });
    });
    for (const id of ['#skip-intro', '#stay-here']) actions.observe($(id), { attributes: true, attributeFilter: ['hidden'], childList: true });

    const back = window.anyMineBack;
    window.anyMineBack = () => {
      if (document.querySelector('.popover-menu:not([hidden])')) { closeMenus(true); return true; }
      if (!document.querySelector('dialog[open]')) {
        if (queueOpen()) { openQueue(false); return true; }
        // Il primo Indietro toglie i comandi, il secondo esce dal video.
        if (inPlayer() && !$('#player-language').open && !dockHidden() && !playbackMedia().paused) {
          $('#player').focus({ preventScroll: true });
          hideDock();
          return true;
        }
        if ((state.view === 'home' || state.view === 'discover') && scrollY > 40) {
          focus($('.nav-item.active'));
          return true;
        }
      }
      return back();
    };
    setInterval(recover, 400);
  });
})();
