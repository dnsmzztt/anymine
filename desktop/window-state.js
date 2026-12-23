'use strict';

// Ricorda dimensione e posizione della finestra fra un avvio e l'altro.
const fs = require('node:fs');
const { isFullscreen } = require('./player-fullscreen');

const size = { width: 1340, height: 850 };
const minimum = { width: 360, height: 320 };

function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (![state.x, state.y, state.width, state.height].every(Number.isSafeInteger)) return null;
    return state;
  } catch { return null; }
}

// Un monitor scollegato non deve lasciare la finestra fuori dallo schermo: la posizione vale
// solo se la barra del titolo resta raggiungibile, la dimensione solo se entra in un'area di lavoro.
function windowOptions(state, areas) {
  const saved = state && state.width >= minimum.width && state.height >= minimum.height;
  const area = saved && areas.find(a => state.y >= a.y - 8 && state.y < a.y + a.height - 40 &&
    Math.min(state.x + state.width, a.x + a.width) - Math.max(state.x, a.x) >= 120);
  const display = area || areas[0] || size;
  const initial = saved ? state : size;
  const width = Math.min(initial.width, display.width);
  const height = Math.min(initial.height, display.height);
  if (!area) return { width, height };
  // Se la risoluzione è diminuita, riporta anche il bordo della finestra nell'area utile.
  const x = width < state.width ? area.x : state.x;
  const y = height < state.height ? area.y : state.y;
  return { x, y, width, height };
}

function trackWindow(win, file) {
  let timer;
  const save = () => {
    clearTimeout(timer);
    // A schermo intero o ridotta a icona resta valido l'ultimo stato salvato: su Mac una finestra
    // a schermo intero può risultare anche ingrandita, su Windows perde l'ingrandimento.
    if (win.isDestroyed() || isFullscreen(win) || win.isMinimized()) return;
    // I limiti "normali" ignorano l'ingrandimento.
    const { x, y, width, height } = win.getNormalBounds();
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ x, y, width, height, maximized: win.isMaximized() }));
      fs.renameSync(file + '.tmp', file);
    } catch { /* Senza il file la finestra riparte con le misure iniziali. */ }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 600); };
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) win.on(event, later);
  win.on('close', save);
}

module.exports = { readState, windowOptions, trackWindow };
