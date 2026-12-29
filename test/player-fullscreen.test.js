'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createPlayerFullscreen, isFullscreen, useSimpleFullscreen, attachHtmlFullscreen } = require('../desktop/player-fullscreen');

test('uscire dal video HTML ripristina la finestra solo se era in modalità normale', () => {
  for (const initial of [false, true]) {
    const { win } = fixture({ initial });
    let active = false;
    win.isSimpleFullScreen = () => active;
    win.setSimpleFullScreen = value => { active = value; };
    attachHtmlFullscreen(win, true);
    win.emit('enter-html-full-screen');
    assert.equal(active, !initial);
    win.emit('leave-html-full-screen');
    assert.equal(active, false);
    assert.equal(isFullscreen(win), initial);
  }
});

test('solo macOS 26 Intel e macOS 15 Apple Silicon mantengono lo stesso spazio', () => {
  const intel = { platform: 'darwin', arch: 'x64', getSystemVersion: () => '26.2.0' };
  assert.equal(useSimpleFullscreen(intel), true);
  assert.equal(useSimpleFullscreen({ ...intel, platform: 'win32' }), false);
  assert.equal(useSimpleFullscreen({ ...intel, arch: 'arm64' }), false);
  assert.equal(useSimpleFullscreen({ ...intel, getSystemVersion: () => '15.7' }), false);
  const apple = { platform: 'darwin', arch: 'arm64', getSystemVersion: () => '15.8.3' };
  assert.equal(useSimpleFullscreen(apple), true);
  assert.equal(useSimpleFullscreen({ ...apple, platform: 'win32' }), false);
  assert.equal(useSimpleFullscreen({ ...apple, getSystemVersion: () => '14.8' }), false);
});

test('su macOS 15 Apple Silicon il lettore può rientrare dopo il video HTML', () => {
  const simple = useSimpleFullscreen({ platform: 'darwin', arch: 'arm64', getSystemVersion: () => '15.8.3' });
  const { win, calls } = fixture();
  let active = false;
  const changes = [];
  win.isSimpleFullScreen = () => active;
  win.setSimpleFullScreen = value => { active = value; };
  attachHtmlFullscreen(win, simple);
  const set = createPlayerFullscreen(win, value => changes.push(value), simple);
  win.emit('enter-html-full-screen');
  assert.equal(isFullscreen(win), true);
  win.emit('leave-html-full-screen');
  assert.equal(isFullscreen(win), false);
  set(true);
  assert.equal(isFullscreen(win), true);
  set(false);
  assert.equal(isFullscreen(win), false);
  assert.deepEqual(changes, [true, false]);
  assert.deepEqual(calls, []);
});

test('la modalità semplice si chiude subito e rispetta una finestra già a schermo intero', () => {
  const f = fixture();
  let simple = false;
  f.win.setSimpleFullScreen = enabled => { simple = enabled; };
  f.win.isSimpleFullScreen = () => simple;
  const set = createPlayerFullscreen(f.win, enabled => f.changes.push(enabled), true);
  set(true);
  assert.equal(isFullscreen(f.win), true);
  set(false);
  assert.equal(isFullscreen(f.win), false);
  simple = true;
  set(true);
  set(false);
  assert.equal(isFullscreen(f.win), true);
  assert.deepEqual(f.changes, [true, false, true, false]);
  assert.deepEqual(f.calls, []);
});

function fixture({ initial = false, synchronous = false } = {}) {
  const win = new EventEmitter();
  const calls = [], changes = [];
  let full = initial, animation = null;
  win.isDestroyed = () => false;
  win.isFullScreen = () => {
    assert.equal(animation, null, 'Lo stato nativo non è stabile durante la transizione');
    return full;
  };
  function complete(enabled = animation) {
    assert.equal(typeof enabled, 'boolean');
    full = enabled;
    animation = null;
    win.emit(full ? 'enter-full-screen' : 'leave-full-screen');
  }
  win.setFullScreen = enabled => {
    assert.equal(animation, null, 'Due animazioni contemporanee');
    assert.notEqual(enabled, full, 'Transizione superflua');
    animation = enabled;
    calls.push(enabled);
    if (synchronous) complete();
  };
  const set = createPlayerFullscreen(win, enabled => changes.push(enabled));
  return { win, calls, changes, set, complete };
}

test('il player notifica solo a fine transizione e ignora richieste duplicate', () => {
  const f = fixture();
  assert.equal(f.set(true), true);
  assert.equal(f.set(true), true);
  assert.deepEqual(f.calls, [true]);
  assert.deepEqual(f.changes, []);
  f.complete();
  assert.equal(f.set(true), true);
  assert.equal(f.set(false), false);
  assert.deepEqual(f.changes, [true]);
  f.complete();
  assert.equal(f.set(false), false);
  assert.deepEqual(f.calls, [true, false]);
  assert.deepEqual(f.changes, [true, false]);
});

test('la chiusura durante l’ingresso attende macOS e non riapre il player', () => {
  const f = fixture();
  f.set(true);
  assert.equal(f.set(false), false);
  assert.deepEqual(f.calls, [true]);
  f.complete();
  assert.deepEqual(f.calls, [true, false]);
  assert.deepEqual(f.changes, []);
  f.complete();
  assert.deepEqual(f.changes, [false]);
  assert.equal(f.win.isFullScreen(), false);
});

test('i comandi rapidi mantengono l’ultima richiesta anche durante l’uscita', () => {
  const f = fixture();
  f.set(true);
  f.set(false);
  f.set(true);
  f.complete();
  assert.deepEqual(f.calls, [true]);
  f.set(false);
  f.set(true);
  assert.deepEqual(f.calls, [true, false]);
  f.complete();
  assert.deepEqual(f.calls, [true, false, true]);
  assert.deepEqual(f.changes, [true]);
  f.complete();
  assert.deepEqual(f.changes, [true, true]);
  assert.equal(f.win.isFullScreen(), true);
});

test('la finestra già a schermo intero resta tale chiudendo il player', () => {
  const f = fixture({ initial: true });
  assert.equal(f.set(true), true);
  assert.equal(f.set(false), false);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.changes, [true, false]);
  assert.equal(f.win.isFullScreen(), true);
});

test('l’ingresso manuale non forza il player, l’uscita manuale lo ripristina', () => {
  const f = fixture();
  f.complete(true);
  assert.deepEqual(f.changes, []);
  f.set(true);
  f.complete(false);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.changes, [true, false]);
  f.set(true);
  f.complete();
  f.complete(false);
  assert.deepEqual(f.calls, [true]);
  assert.deepEqual(f.changes, [true, false, true, false]);
  f.complete(true);
  f.set(false);
  assert.equal(f.win.isFullScreen(), true);
});

test('sono supportati anche gli eventi nativi sincroni', () => {
  const f = fixture({ synchronous: true });
  assert.equal(f.set(true), true);
  assert.equal(f.set(false), false);
  assert.deepEqual(f.calls, [true, false]);
  assert.deepEqual(f.changes, [true, false]);
});

test('nessuna chiamata alla finestra distrutta durante una transizione', () => {
  const f = fixture();
  f.set(true);
  f.set(false);
  f.win.isDestroyed = () => true;
  f.complete();
  assert.equal(f.set(true), false);
  assert.deepEqual(f.calls, [true]);
  assert.deepEqual(f.changes, []);
});
