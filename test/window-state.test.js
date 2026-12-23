'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { readState, windowOptions, trackWindow } = require('../desktop/window-state');

const main = { x: 0, y: 0, width: 1920, height: 1040 };
const left = { x: -2560, y: 0, width: 2560, height: 1400 };

test('la finestra riparte dove era, anche su un secondo monitor', () => {
  const state = { x: -2000, y: 100, width: 1600, height: 900 };
  assert.deepEqual(windowOptions(state, [main, left]), state);
});

test('con il monitor scollegato la finestra torna visibile e rientra nello schermo', () => {
  assert.deepEqual(windowOptions({ x: -2500, y: 100, width: 2400, height: 1300 }, [main]), { width: 1920, height: 1040 });
  // Una striscia di pochi pixel non basta per riprendere la finestra.
  assert.deepEqual(windowOptions({ x: 1880, y: 10, width: 1000, height: 700 }, [main]), { width: 1000, height: 700 });
});

test('il primo avvio e il ripristino dopo un cambio di risoluzione rispettano l’area di lavoro', () => {
  const small = { x: 0, y: 25, width: 1024, height: 690 };
  assert.deepEqual(windowOptions(null, [small]), { width: 1024, height: 690 });
  assert.deepEqual(windowOptions({ x: 15, y: 33, width: 2560, height: 1440 }, [small]), small);
});

test('un file assente, rovinato o con misure assurde usa le dimensioni iniziali', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-window-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'window.json');
  assert.equal(readState(file), null);
  for (const text of ['{', 'null', '{"x":1}', '{"x":0,"y":0,"width":"900","height":700}']) {
    fs.writeFileSync(file, text);
    assert.equal(readState(file), null, text);
  }
  assert.deepEqual(windowOptions(null, [main]), { width: 1340, height: 850 });
  assert.deepEqual(windowOptions({ x: 0, y: 0, width: 10, height: 10 }, [main]), { width: 1340, height: 850 });
});

test('alla chiusura salva i limiti normali e se la finestra era ingrandita', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-window-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'window.json');
  let fullscreen = false;
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isMaximized: () => true, isFullScreen: () => fullscreen, isMinimized: () => false,
    getNormalBounds: () => ({ x: 20, y: 30, width: 1200, height: 800 }),
  });
  trackWindow(win, file);
  win.emit('close');
  assert.deepEqual(readState(file), { x: 20, y: 30, width: 1200, height: 800, maximized: true });
  // Chiudendo a schermo intero resta l'ultimo stato della finestra normale.
  fullscreen = true;
  win.isMaximized = () => false;
  win.emit('close');
  assert.equal(readState(file).maximized, true);
});
