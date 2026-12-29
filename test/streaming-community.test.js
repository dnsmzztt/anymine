'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, parseTitle } = require('../streaming-community');
const { communityRoute } = require('../desktop/online-player');
const { htmlCatalog } = require('../catalog-parser');

const origin = 'https://streamingcommunityz.eat';
const film = { id: 1, name: 'Il porto', slug: 'il-porto', type: 'movie' };
const show = { id: 2, name: 'La costa', slug: 'la-costa', type: 'tv' };
function home(component, title, other) {
  const sliders = [
    { name: 'trending', label: 'Di tendenza', titles: [other, title] },
    { name: 'latest', label: 'Novità', titles: [title, other] },
    { name: 'top10', label: 'Top 10', titles: [{ ...other, top10_index: 2 }, { ...title, top10_index: 1 }] },
  ];
  const data = JSON.stringify({ component, props: { sliders, title } }).replaceAll('"', '&quot;');
  return '<title>StreamingCommunity</title><div id="app" data-page="' + data + '"></div>';
}

for (const [component, type, title, other] of [['Home/Movies', 'film', film, show], ['Home/Shows', 'tv', show, film]]) {
  test(component + ' conserva raccolte, evidenza e posizione solo per il tipo previsto', () => {
    const html = home(component, title, other);
    assert.deepEqual(parse(html, origin), [{
      type, title: title.name, detailPath: '/it/titles/' + title.id + '-' + title.slug,
      sections: ['Di tendenza', 'Novità', 'Top 10'], featured: true, rank: 1,
    }]);
    assert.deepEqual(parse(html, origin, true), []);
    assert.equal(htmlCatalog('streamingcommunity', html, origin), null);
  });
}

test('soltanto la home generale può convalidare il dominio, conservando film e serie', () => {
  const html = home('Home/Home', film, show);
  const items = parse(html, origin, true);
  assert.deepEqual(items.map(row => row.type), ['tv', 'film']);
  assert.deepEqual(htmlCatalog('streamingcommunity', html, origin), { items });
  assert.deepEqual(parse(home('Home/Other', film, show), origin), []);
});

test('il lettore accetta solo la variante TS dichiarata per il film selezionato', () => {
  const cam = { id: 8, title_id: film.id, scws_id: 205 };
  function episodes(extra = {}, link = true) {
    const title = { ...film, scws_id: 101, quality: 'TS', cam, ...extra };
    const html = home('Titles/Title', title, show) + (link ? '<a href="/it/watch/1">Guarda</a>' : '');
    return parseTitle(html, origin, '/it/titles/1-il-porto', 'film').episodes;
  }
  const [movie] = episodes();
  assert.equal(movie.mediaId, 205);
  const route = communityRoute(movie.target, movie.mediaId);
  assert.ok(route.wrapper(origin + '/it/iframe/1'));
  assert.ok(route.media('https://vixcloud.cc/embed/205'));
  assert.ok(!route.media('https://vixcloud.cc/embed/101'));
  assert.ok(!route.media('https://vixcloud.cc/embed/206'));
  assert.deepEqual(episodes({}, false), []);
  for (const extra of [{ quality: 'HD' }, { cam: null }, { cam: { ...cam, title_id: 2 } },
    { cam: { ...cam, title_id: '1' } }, { cam: { ...cam, scws_id: '205' } },
    { cam: { ...cam, scws_id: 0 } }, { cam: { ...cam, scws_id: Number.MAX_SAFE_INTEGER + 1 } }]) {
    assert.equal(episodes(extra)[0].mediaId, 101);
  }
  assert.deepEqual(episodes({ scws_id: null, cam: { ...cam, title_id: 2 } }), []);
});
