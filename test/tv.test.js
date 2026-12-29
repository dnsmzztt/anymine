'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pick, seekStep, isTV, searchJump } = require('../public/tv');

test('la modalità TV si attiva con AnyMineTV o con tv=1', () => {
  assert.equal(isTV('Mozilla/5.0 AnyMineTV', ''), true);
  assert.equal(isTV('AnyMineTV/1.2.5', ''), true);
  assert.equal(isTV('Mozilla/5.0', '?demo=1&tv=1'), true);
  for (const search of ['', '?tv=0', '?tv', '?tv=false']) {
    assert.equal(isTV('Mozilla/5.0 AnyMineAndroid', search), false);
  }
});

const box = (id, left, top, width, height) => ({ id, rect: { left, top, right: left + width, bottom: top + height } });
const go = (from, items, dx, dy) => pick(from.rect, items.filter(item => item !== from), dx, dy)?.id;

const nav = [box('home', 170, 20, 70, 34), box('preferiti', 250, 20, 90, 34), box('cerca', 850, 20, 36, 34)];
const hero = [box('guarda', 80, 330, 110, 42), box('dettagli', 200, 330, 100, 42)];
const first = Array.from({ length: 8 }, (_, i) => box('a' + i, 48 + i * 278, 470, 262, 96));
const second = Array.from({ length: 8 }, (_, i) => box('b' + i, 48 + i * 152, 640, 136, 250));
const all = [...nav, ...hero, ...first, ...second];

test('destra e sinistra restano sulla riga e si fermano ai bordi', () => {
  assert.equal(go(first[0], all, 1, 0), 'a1');
  assert.equal(go(first[4], all, -1, 0), 'a3');
  assert.equal(go(first[0], all, -1, 0), undefined);
  assert.equal(go(second[7], all, 1, 0), undefined);
  assert.equal(go(hero[1], all, 1, 0), undefined);
});

test('su e giù raggiungono la linea più vicina senza saltare righe', () => {
  assert.equal(go(nav[2], all, 0, 1), 'dettagli');
  assert.equal(go(hero[0], all, 0, 1), 'a0');
  assert.equal(go(first[1], all, 0, 1), 'b2');
  assert.equal(go(second[0], all, 0, -1), 'a0');
  assert.equal(go(hero[1], all, 0, -1), 'preferiti');
  assert.equal(go(second[3], all, 0, 1), undefined);
});

test('nella griglia elementi di altezza diversa restano una sola linea', () => {
  const grid = [box('x', 0, 0, 100, 40), box('y', 0, 60, 100, 40), box('z', 120, 70, 100, 60)];
  assert.equal(go(grid[0], grid, 0, 1), 'y');
  assert.equal(go(grid[1], grid, 1, 0), 'z');
});

test('la fila di ricerca TV scorre tra film, serie TV e anime anche oltre il bordo dello schermo', () => {
  const risultati = ['film', 'serie TV', 'anime', 'altro'].map((titolo, i) => box(titolo, 90 + i * 260, 100, 250, 106));
  assert.equal(go(risultati[0], risultati, 1, 0), 'serie TV');
  assert.equal(go(risultati[1], risultati, 1, 0), 'anime');
  assert.equal(go(risultati[2], risultati, 1, 0), 'altro');
  assert.equal(go(risultati[3], risultati, -1, 0), 'anime');
});

test('tenendo premuta la freccia il salto cresce', () => {
  assert.deepEqual([0, 3, 4, 9, 10, 50].map(seekStep), [10, 10, 30, 30, 60, 60]);
});

test('la ricerca TV raggiunge i titoli live con su e torna alla tastiera con giù senza conferma', () => {
  assert.equal(searchJump('first-row', 'ArrowUp', true), 'suggestions');
  assert.equal(searchJump('suggestions', 'ArrowDown', true), 'keyboard');
  assert.equal(searchJump('suggestions', 'ArrowUp', true), 'tools');
  assert.equal(searchJump('tools', 'ArrowDown', true), 'suggestions');
  assert.equal(searchJump('input', 'ArrowDown', true), 'suggestions');
  assert.equal(searchJump('input', 'ArrowUp', true), 'suggestions');
  for (const key of ['ArrowLeft', 'ArrowRight', 'Enter']) {
    assert.equal(searchJump('suggestions', key, true), undefined);
  }
});

test('con la ricerca ancora vuota o in attesa si passa tra tastiera e comandi senza perdere il focus', () => {
  assert.equal(searchJump('first-row', 'ArrowUp', false), 'tools');
  assert.equal(searchJump('tools', 'ArrowDown', false), 'keyboard');
  assert.equal(searchJump('input', 'ArrowDown', false), 'keyboard');
  assert.equal(searchJump('first-row', 'ArrowDown', true), undefined);
});
