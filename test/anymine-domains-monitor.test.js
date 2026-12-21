'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync(require.resolve('../public/anymine/domains'), 'utf8');
const interval = 15 * 60_000;
const community = 'streamingcommunity';
const euro = 'eurostreaming';
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ selection, online = true, reply = () => ({ changed: false }) } = {}) {
  let now = 0, refreshes = 0;
  const calls = [], timers = new Map(), nodes = new Map();
  function target() {
    const listeners = new Map();
    return {
      addEventListener(name, fn) { listeners.set(name, fn); },
      emit(name, event) { return listeners.get(name)?.(event); },
    };
  }
  const window = { ...target(), navigator: { onLine: online }, anyCatalog: { refresh() { refreshes++; } } };
  const modal = {
    ...target(), setAttribute() {}, querySelectorAll: () => [],
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} }, querySelectorAll: () => [] });
      return nodes.get(selector);
    },
  };
  const document = { ...target(), createElement: () => modal, body: { append() {} }, dispatchEvent() {} };
  const context = {
    window, document, state: { source: 'unity', view: 'player' }, icon: () => '', CustomEvent: class {},
    localStorage: { getItem: key => key.endsWith(':v3') ? JSON.stringify(selection) : null, setItem() {} },
    Date: class extends Date { static now() { return now; } },
    setTimeout(fn, delay) {
      const id = Symbol();
      timers.set(id, { fn, due: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    AbortSignal,
    async fetch(url, options) {
      const request = JSON.parse(options.body);
      calls.push({ url, method: options.method, ...request });
      const result = await reply(request);
      return { ok: true, json: async () => result };
    },
  };
  vm.runInNewContext(script, context);
  const click = dataset => modal.emit('click', { target: { closest: () => ({ dataset, closest: () => null }) } });
  return {
    calls, window, document, click, refreshes: () => refreshes, pending: () => timers.size,
    select(value, type, checked) {
      click({ provider: value });
      modal.querySelector('#any-playback-source').onchange({ target: { dataset: { type }, value, checked } });
    },
    async advance(ms, run = true) {
      now += ms;
      if (run) for (const [id, timer] of [...timers]) {
        if (timer.due > now) continue;
        timers.delete(id);
        timer.fn();
      }
      await settle();
    },
  };
}

test('un controllo ogni 15 minuti per le sole fonti attive, senza duplicare Film e Serie TV', async () => {
  const app = fixture({ selection: { tv: [euro, community], film: [community] },
    reply: () => ({ changed: app.calls.length === 2 }) });
  await app.advance(interval - 1);
  assert.deepEqual(app.calls, []);
  await app.advance(1);
  assert.deepEqual(app.calls, [{ url: '/api/domains', method: 'POST', action: 'monitor', sources: [euro, community] }]);
  assert.equal(app.refreshes(), 0);
  app.select(community, 'film', false);
  app.select(community, 'tv', false);
  await app.advance(interval);
  assert.deepEqual(app.calls[1].sources, [euro]);
  assert.equal(app.refreshes(), 1);
  app.select(euro, 'tv', false);
  await app.advance(interval * 2);
  app.window.emit('focus');
  assert.equal(app.calls.length, 2);
  assert.equal(app.pending(), 0);
});

test('la prima riattivazione dopo lo stop recupera un solo controllo scaduto, senza spostare i successivi', async () => {
  const app = fixture();
  await app.advance(interval * 5, false);
  app.document.hidden = true;
  app.document.emit('visibilitychange');
  assert.equal(app.calls.length, 0);
  app.document.hidden = false;
  app.document.emit('visibilitychange');
  app.window.emit('focus');
  app.window.emit('pageshow');
  await app.advance(0);
  assert.equal(app.calls.length, 1);
  assert.deepEqual(app.calls[0].sources, [community]);
  assert.equal(app.pending(), 1);
  await app.advance(interval - 1);
  app.window.emit('focus');
  assert.equal(app.calls.length, 1);
  await app.advance(1);
  assert.equal(app.calls.length, 2);
});

test('nessuna chiamata a sezioni spente o senza rete, una sola alla riconnessione anche prima dei 15 minuti', async () => {
  const off = fixture({ selection: { tv: [], film: [] } });
  await off.advance(2 * interval);
  off.window.emit('offline');
  off.window.emit('online');
  assert.deepEqual(off.calls, []);
  const app = fixture({ online: false });
  await app.advance(2 * interval);
  assert.equal(app.calls.length, 0);
  app.window.navigator.onLine = true;
  app.window.emit('online');
  await settle();
  app.window.emit('online');
  assert.equal(app.calls.length, 1);
  app.window.emit('offline');
  await app.advance(1000);
  app.window.emit('online');
  app.window.emit('focus');
  await settle();
  assert.equal(app.calls.length, 2);
  assert.equal(app.pending(), 1);
});

test('una modifica delle preferenze invalida il controllo in corso anche se le fonti finali coincidono', async () => {
  let finish;
  const app = fixture({ reply: () => new Promise(resolve => { finish = resolve; }) });
  await app.advance(interval);
  app.select(community, 'film', false);
  app.select(community, 'film', true);
  app.window.emit('focus');
  assert.equal(app.calls.length, 1);
  finish({ changed: true });
  await settle();
  assert.equal(app.refreshes(), 0);
  assert.equal(app.pending(), 1);
});

test('la verifica manuale ha precedenza e la risposta automatica precedente non altera il catalogo', async () => {
  let finishMonitor, finishManual;
  const app = fixture({ reply: request => new Promise(resolve => {
    if (request.action === 'monitor') finishMonitor = resolve;
    else finishManual = resolve;
  }) });
  await app.advance(interval);
  app.click({ provider: community });
  const manual = app.click({ action: 'refresh' });
  assert.deepEqual(app.calls.map(c => c.action), ['monitor', 'refresh']);
  finishMonitor({ changed: true });
  await app.advance(interval);
  app.window.emit('focus');
  assert.equal(app.refreshes(), 0);
  assert.equal(app.calls.length, 2);
  finishManual({});
  await manual;
  assert.equal(app.refreshes(), 1);
  assert.equal(app.pending(), 1);
  await app.advance(interval - 1);
  assert.equal(app.calls.length, 2);
});

test('dopo una disconnessione scarta il risultato tardivo, recupera una sola volta e tollera guasti temporanei', async () => {
  let finish;
  const app = fixture({ reply() {
    if (app.calls.length === 1) return new Promise(resolve => { finish = resolve; });
    if (app.calls.length === 2) throw new Error('offline');
    return { changed: true };
  } });
  await app.advance(interval);
  app.window.emit('offline');
  app.window.emit('online');
  assert.equal(app.calls.length, 1);
  finish({ changed: true });
  await settle();
  await app.advance(0);
  assert.equal(app.calls.length, 2);
  assert.equal(app.refreshes(), 0);
  await app.advance(interval);
  assert.equal(app.refreshes(), 1);
  assert.equal(app.pending(), 1);
});
