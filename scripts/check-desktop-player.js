'use strict';

// Prova offline con il video sintetico di 45 secondi in test/fixtures.
// La finestra è visibile sul Mac di prova per esercitare le transizioni native.
const { app, BrowserWindow, session, screen } = require('electron');
const { readState, windowOptions, trackWindow } = require('../desktop/window-state');
const { createPlayerFullscreen, isFullscreen, useSimpleFullscreen, attachHtmlFullscreen } = require('../desktop/player-fullscreen');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const mac = process.platform === 'darwin';
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
process.env.ANYMINE_DEMO_VIDEO = path.join(__dirname, '../test/fixtures/player.mp4');
const demo = require('./demo-server');
const file = path.join(process.env.ANYMINE_DATA_DIR, 'window.json');
app.on('window-all-closed', () => {});

async function until(check, label) {
  const end = Date.now() + 12000;
  while (!await check()) {
    if (Date.now() > end) throw new Error('Tempo scaduto per ' + label);
    await sleep(80);
  }
}

async function verify() {
  demo.listen(0, '127.0.0.1');
  await once(demo, 'listening');
  const origin = 'http://127.0.0.1:' + demo.address().port;
  const isolated = session.fromPartition('prova-player');
  isolated.webRequest.onBeforeRequest((d, done) => done({
    cancel: !d.url.startsWith(origin + '/') && !/^(data:|blob:)/.test(d.url),
  }));
  function open(bounds) {
    const win = new BrowserWindow({ ...bounds, show: false, webPreferences: {
      disableHtmlFullscreenWindowResize: useSimpleFullscreen(),
      session: isolated, backgroundThrottling: false, sandbox: true, contextIsolation: true,
    } });
    attachHtmlFullscreen(win);
    trackWindow(win, file);
    return win;
  }
  const area = screen.getPrimaryDisplay().workArea;
  const win = open({ x: area.x + 35, y: area.y + 40, width: 980, height: 610 });
  const wc = win.webContents;
  const run = fn => wc.executeJavaScript('(' + fn + ')()', true);
  await win.loadURL(origin + '/');
  if (mac) {
    win.show();
    win.focus();
    await until(() => win.isFocused(), 'attivazione della finestra');
  }
  await until(() => run(() => !!document.querySelector('#am-online .am-catalog-card')), 'home');
  await run(async () => {
    await document.fonts.ready;
    await openDetail({ id: 1, title: 'Oltre il cielo', source: 'unity', slug: 'demo-1' }, '1');
  });
  const playing = i => wc.executeJavaScript('state.player?.idx === ' + i +
    ' && state.player.ready && document.querySelector("#player").currentTime > 0');
  await until(() => playing(0), 'avvio del video');
  await run(() => { document.querySelector('#player').pause(); bumpPlayerUI(); });
  await sleep(350);
  const debug = wc.debugger;
  debug.attach();
  try {
    await debug.sendCommand('DOM.enable');
    await debug.sendCommand('CSS.enable');
    const { root } = await debug.sendCommand('DOM.getDocument');
    const { nodeId } = await debug.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '#queue-title' });
    const { fonts } = await debug.sendCommand('CSS.getPlatformFontsForNode', { nodeId });
    const faces = fonts.filter(f => f.glyphCount > 0).map(f => f.familyName);
    console.log('Caratteri del titolo', faces);
    if (process.env.GITHUB_ACTIONS) console.log('::notice::Caratteri del titolo ' + faces.join(', '));
    assert.ok(faces.length && !faces.includes('LastResort'), 'Caratteri mancanti nel titolo');
    const labels = await run(() => ['#queue-meta', '#p-time'].map(selector => {
      const el = document.querySelector(selector);
      return [el.textContent, el.offsetWidth, getComputedStyle(el).fontFamily];
    }));
    console.log('Etichette', labels);
    assert.ok(labels.every(([text, width, font]) => text && width > 0 && font));
  } finally { debug.detach(); }

  const before = await run(() => document.querySelector('#player').currentTime);
  await run(() => document.querySelector('#p-forward').click());
  await until(() => run(() => !document.querySelector('#player').seeking), 'salto avanti');
  assert.ok(Math.abs(await run(() => document.querySelector('#player').currentTime) - before - 10) < .2);
  const position = await run(() => document.querySelector('#player').currentTime);
  for (const language of ['jpn', 'ita']) {
    await wc.executeJavaScript(`document.querySelector('#player-editions [data-language="${language}"]').click()`);
    await until(() => wc.executeJavaScript(`state.player?.ready && state.player.version.language === "${language}"`),
      'cambio lingua ' + language);
    assert.ok(await run(() => document.querySelector('#player').paused), 'Pausa dopo il cambio lingua');
    assert.ok(Math.abs(await run(() => document.querySelector('#player').currentTime) - position) < .2,
      'Posizione dopo il cambio lingua');
  }
  console.log('Cambio lingua in pausa verificato in entrambe le direzioni.');
  await run(() => document.querySelector('#p-rewind').click());
  await until(() => run(() => !document.querySelector('#player').seeking), 'salto indietro');
  assert.ok(Math.abs(await run(() => document.querySelector('#player').currentTime) - before) < .2);
  assert.ok(await run(() => {
    const seek = document.querySelector('#p-seek');
    const rect = seek.getBoundingClientRect();
    seek.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + rect.width / 2, pointerType: 'mouse' }));
    const tip = document.querySelector('#p-seek-tip');
    const valid = !tip.hidden && /^0:2[23]$/.test(tip.textContent);
    seek.dispatchEvent(new PointerEvent('pointerleave'));
    return valid && tip.hidden;
  }), 'Tempo sulla barra');
  await run(() => document.querySelector('#p-next').click());
  await until(() => playing(1), 'episodio successivo');
  await run(() => document.querySelector('#p-prev').click());
  await until(() => playing(0), 'episodio precedente');
  await run(() => { const video = document.querySelector('#player'); video.pause(); video.volume = .45; });
  await until(() => run(() => JSON.parse(localStorage.getItem('anymine:volume'))?.volume === .45), 'volume');
  if (mac) {
    const transitions = [];
    for (const name of ['enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen']) {
      win.on(name, () => transitions.push(name));
    }
    try {
      await run(() => document.querySelector('#player').dispatchEvent(new MouseEvent('dblclick')));
      await until(() => run(() => document.fullscreenElement?.id === 'player-frame'), 'schermo intero video');
      // La modalità HTML può emettere solo gli eventi HTML. Lascia concludere
      // l'animazione di macOS prima di azionare il comando di uscita.
      await until(() => transitions.includes('enter-html-full-screen') && isFullscreen(win), 'schermo intero della finestra');
      await sleep(1800);
      await run(() => document.querySelector('#p-fullscreen').click());
      await until(() => run(() => !document.fullscreenElement), 'uscita dal video');
      await until(() => transitions.includes('leave-html-full-screen') && !isFullscreen(win), 'uscita dallo schermo intero');
      await sleep(1000);
      const events = [];
      const fullscreen = createPlayerFullscreen(win, value => events.push(value));
      fullscreen(true);
      await until(() => events.at(-1) === true && isFullscreen(win), 'schermo intero nativo');
      fullscreen(false);
      await until(() => events.at(-1) === false && !isFullscreen(win), 'uscita nativa');
    } catch (error) {
      const frame = await run(() => document.fullscreenElement?.id || 'nessuno');
      throw new Error(error.message + ' (elemento ' + frame + ', finestra ' + win.isFullScreen() + ', semplice ' + win.isSimpleFullScreen() +
        ', eventi ' + transitions.join(', ') + ')');
    }
    if (await run(() => document.pictureInPictureEnabled)) {
      await run(() => document.querySelector('#p-pip').click());
      await until(() => run(() => !!document.pictureInPictureElement), 'riquadro video');
      await run(() => document.querySelector('#p-pip').click());
      await until(() => run(() => !document.pictureInPictureElement), 'chiusura riquadro');
    }
  }
  const clipped = [];
  for (const width of [1140, 1070, 1024, 951, 721, 600, 481, 390, 360]) {
    win.setContentSize(width, 550);
    await sleep(140);
    const spill = await run(() => {
      document.querySelector('#p-time').textContent = '1:02:03 / 1:30:45';
      const last = document.querySelector('#p-fullscreen').getBoundingClientRect();
      return last.right - document.querySelector('#player-frame').getBoundingClientRect().right;
    });
    if (spill > 1) clipped.push([width, Math.ceil(spill)]);
  }
  assert.deepEqual(clipped, [], 'Comandi oltre la cornice (larghezza e pixel tagliati) ' + JSON.stringify(clipped));
  win.setBounds({ x: area.x + 25, y: area.y + 30, width: 870, height: 520 });
  await sleep(750);
  const expected = win.getNormalBounds();
  const closed = once(win, 'closed');
  win.close();
  await closed;
  const restored = open(windowOptions(readState(file), [area]));
  await restored.loadURL(origin + '/');
  if (mac) restored.show();
  assert.deepEqual(restored.getNormalBounds(), expected);
  assert.equal(await restored.webContents.executeJavaScript('document.querySelector("#player").volume'), .45);
  await checkTVSeek(restored, origin);
  restored.destroy();
  console.log('Riproduzione, comandi, caratteri e riapertura verificati.');
}

async function checkTVSeek(win, origin) {
  win.setContentSize(960, 540);
  await win.loadURL(origin + '/?tv=1');
  const run = fn => win.webContents.executeJavaScript('(' + fn + ')()', true);
  await until(() => run(() => !!document.querySelector('#am-online .am-catalog-card')), 'home TV');
  await run(() => openDetail({ id: 1, title: 'Oltre il cielo', source: 'unity', slug: 'demo-1' }, '1'));
  await until(() => run(() => state.player?.ready), 'player TV');
  const result = await run(() => {
    const press = (key, type = 'keydown') => document.activeElement.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    const video = document.querySelector('#player');
    video.pause();
    video.currentTime = 10;
    video.focus();
    document.querySelector('.player-dock').classList.add('hidden-ui');
    press('ArrowDown');
    const bar = document.activeElement.id;
    press('ArrowRight');
    onTimeUpdate();
    const preview = [video.currentTime, document.querySelector('#p-seek-tip').textContent,
      document.querySelector('#p-time').textContent.split(' / ')[0],
      Math.round(parseFloat(document.querySelector('#p-seek-progress').style.width) * video.duration / 100)];
    press('ArrowRight', 'keyup');
    const after = video.currentTime;
    press('ArrowLeft');
    press('ArrowLeft', 'keyup');
    const back = video.currentTime;
    press('ArrowDown');
    const play = document.activeElement.id;
    press('ArrowUp');

    // La vista nativa può restituire ancora il tempo precedente al secondo tocco.
    const jumps = [];
    state.player.mediaAdapter = {
      duration: 120, paused: true, get currentTime() { return 50; },
      set currentTime(value) { jumps.push(value); },
    };
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      press(key);
      press(key, 'keyup');
      onTimeUpdate();
    }
    return { bar, preview, after, back, paused: video.paused, play, jumps };
  });
  assert.deepEqual(result, { bar: 'p-seek', preview: [10, '0:20', '0:20', 20], after: 20,
    back: 10, paused: true, play: 'p-play', jumps: [60, 70, 60] });
  console.log('Barra TV, anteprima in pausa, salti in entrambe le direzioni e tocchi rapidi verificati.');
}

app.whenReady().then(verify).then(() => app.exit(0), error => {
  console.error(error);
  if (process.env.GITHUB_ACTIONS) console.log('::error::' + String(error.message).replace(/[\r\n]/g, ' '));
  app.exit(1);
});
