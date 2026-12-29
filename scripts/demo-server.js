'use strict';

// Interfaccia con titoli inventati, per lavorare su grafica e navigazione senza contattare i cataloghi.
//   node scripts/demo-server.js            versione desktop su http://127.0.0.1:18990
//   node scripts/demo-server.js --android  pagina di telefono e Google TV (aggiungi ?tv=1 per la TV)
// Con ANYMINE_DEMO_VIDEO si indica un file MP4 da usare nel player.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const root = path.resolve(__dirname, '..');
const android = process.argv.includes('--android');
// Libreria temporanea: la prova non legge e non modifica quella dell'utente.
delete process.env.ANYMINE_BUILD;
process.env.ANYMINE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-demo-'));
const local = require('../server').listeners('request')[0];
const store = require('../store');
const { desktopHtml } = require('../desktop/copy-app');

const names = {
  anime: ['Oltre il cielo', 'Redline 86', 'Il bosco dei giganti', 'La cartografa delle nuvole', 'Kintsugi', 'Notturno per Osaka',
    'L’ultima lanterna', 'Il club dei fari spenti', 'Sette minuti a mezzanotte', 'Stazione Aurora', 'Vento di carta', 'La casa sul binario 9'],
  film: ['Terra rossa', 'Luglio a sud', 'Sotto il blu', 'La lunga attesa di Marta', 'Ore piccole', 'Il collezionista di mappe',
    'Fermata Colosseo', 'Nessuno al volante', 'Quando torna la neve', 'Il peso dell’acqua', 'Doppio salto', 'Vetro'],
  tv: ['Bassa marea', 'Sala e cucina', 'Meridiano zero', 'I giorni dispari', 'Procura Est', 'Quartiere latino',
    'La settima firma', 'Isola di mezzo', 'Fuori turno', 'Codice Vesta', 'Le sorelle Amati', 'Alta quota'],
};
const plot = 'Una telefonata nel cuore della notte riporta la protagonista nel paese che aveva lasciato da ragazza. ' +
  'Fra vecchie amicizie e una casa piena di stanze chiuse, scopre che nessuno ha raccontato la stessa versione di quell’estate. ' +
  'Per rimettere insieme i pezzi dovrà fidarsi proprio di chi aveva giurato di non rivedere mai più.';
const artwork = fs.readFileSync(path.join(root, 'public/anymine/art.jpg')).toString('base64');
// Le pagine accettano solo immagini https: la pagina dimostrativa riporta questo host al server locale.
const image = (index, wide) => 'https://demo.invalid/demo/' + (wide ? 'wide' : 'poster') + '/' + index % 9 + '.svg';

function svg(index, wide) {
  const [w, h] = wide ? [1280, 720] : [480, 720];
  // La tavola contiene nove scene 16:9 in una griglia 3×3.
  const x = -(index % 3) * 1280 - (wide ? 0 : 400);
  const y = -Math.floor(index / 3) * 720;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    <image href="data:image/jpeg;base64,${artwork}" x="${x}" y="${y}" width="3840" height="2160" preserveAspectRatio="none"/></svg>`;
}

const offset = { anime: 0, film: 3, tv: 6 };
const art = (type, i) => offset[type] + i % 3;
const anime = names.anime.map((title, i) => ({
  source: 'unity', id: i + 1, slug: 'demo-' + (i + 1), title, year: 2026 - i % 6, score: Math.round(91 - i * 2) / 10,
  episodes: i === 1 ? 36 : 12, editions: i % 2 ? ['sub'] : ['dub', 'sub'],
  poster: image(art('anime', i)), banner: image(art('anime', i), true),
}));
const catalog = ['film', 'tv'].flatMap(type => names[type].map((title, i) => ({
  source: 'streamingcommunity', type, title, year: 2026 - i % 7, rating: Math.round(88 - i * 2) / 10, rank: i < 10 ? i + 1 : undefined,
  genre: ['Drammatico', 'Thriller', 'Commedia'][i % 3], description: plot.slice(0, 200), featured: i < 3,
  runtime: type === 'film' ? 92 + i * 3 + ' min' : undefined, detailPath: `/it/titles/${i + 1}-${type}-demo`,
  sections: i < 10 ? ['Top 10 titoli di oggi'] : ['Titoli aggiunti di recente'],
  poster: image(art(type, i)), backdrop: image(art(type, i), true),
})));

const episodesOf = item => Array.from({ length: item.episodes }, (_, i) => ({
  id: item.id * 1000 + i + 1, number: String(i + 1),
  videos: item.editions.map((key, j) => ({ id: item.id * 10000 + i * 2 + j, language: key === 'dub' ? 'ita' : 'jpn' })),
}));
const latest = anime.map((item, i) => ({
  source: 'unity', animeId: item.id, animeSlug: item.slug, title: item.title, episodeNumber: String(12 - i % 5),
  editions: item.editions.slice(0, 1), runtime: 1440, poster: item.poster, banner: item.banner,
}));

const matches = (item, q) => item.title.toLocaleLowerCase('it').includes(q.toLocaleLowerCase('it'));

// Undefined lascia la richiesta al server locale, che per queste rotte usa solo la libreria temporanea.
function reply(url) {
  const { pathname, searchParams } = url;
  const q = searchParams.get('q') || '';
  if (pathname === '/api/home') {
    return { source: 'unity', latestEpisodes: latest, topAnime: anime, errors: [],
      calendar: anime.slice(4, 9).map(a => ({ animeId: a.id, animeSlug: a.slug, title: a.title, poster: a.poster,
        editions: a.editions, nextEpisodeNumber: '8', day: 'Oggi' })) };
  }
  if (pathname === '/api/releases') return { items: latest, results: latest, hasMore: false };
  if (pathname === '/api/top') return { results: anime };
  if (pathname === '/api/search') return { unity: anime.filter(a => matches(a, q)), saturn: [], results: anime.filter(a => matches(a, q)), errors: [] };
  if (pathname === '/api/markers') return { segments: [] };
  if (pathname === '/api/domains') {
    const pool = origin => ({ origin, ok: true, pool: [{ origin, ok: true }] });
    return { unity: pool('https://demo.invalid'), saturn: pool('https://demo.invalid'),
      streamingcommunity: pool('https://demo.invalid'), eurostreaming: pool('https://demo.invalid') };
  }
  if (pathname === '/api/preview-catalog') {
    const source = searchParams.get('source');
    return { source, ok: true, items: source === 'streamingcommunity' ? catalog : [] };
  }
  if (pathname === '/api/preview-browse') {
    const type = searchParams.get('type') || 'all';
    const items = catalog.filter(i => (type === 'all' || i.type === type) && matches(i, q));
    return { source: searchParams.get('source'), ok: true, items, page: 1, total: items.length, hasMore: false };
  }
  if (pathname === '/api/capabilities') return { build: android ? 'android' : 'desktop', downloads: { enabled: true, offline: true } };
  if (pathname === '/api/downloads') {
    return { folder: '/Demo/Download', folderAvailable: true, limitBytes: 10 * 1024 ** 3, usedBytes: 0, items: [] };
  }
  const unity = pathname.match(/^\/api\/unity\/(episodes|details|summary|stream)\/(\d+)/);
  if (unity) {
    const item = anime[unity[2] - 1];
    if (!item) return { error: 'Titolo inesistente' };
    if (unity[1] === 'episodes') return { episodes: episodesOf(item) };
    if (unity[1] === 'summary') return { episodes: item.episodes, editions: item.editions };
    if (unity[1] === 'stream') return { servers: [{ playlist: '/demo/video.mp4' }], segments: [] };
    return { anime: { ...item, plot, genres: ['Avventura', 'Fantascienza', 'Mistero'].map(name => ({ name })) },
      related: anime.filter(a => a !== item).slice(0, 8) };
  }
}

function localImages() {
  const remote = 'https://demo.invalid';
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(url) { src.set.call(this, String(url).replace(remote, '')); } });
  const fix = node => {
    for (const el of [node, ...(node.querySelectorAll?.('img, [style*="demo.invalid"]') || [])]) {
      const url = el.getAttribute?.('src');
      if (url?.startsWith(remote)) el.src = url;
      const style = el.getAttribute?.('style');
      if (style?.includes(remote)) el.setAttribute('style', style.replaceAll(remote, ''));
    }
  };
  new MutationObserver(changes => {
    for (const change of changes) (change.type === 'attributes' ? [change.target] : change.addedNodes).forEach(fix);
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'src'] });
}

// In Electron le schede di film e serie arrivano dal processo principale: qui bastano dati di prova.
function viewer(details) {
  let notify;
  window.anyViewer = {
    listen(fn) { notify = fn; }, onFullscreen() {}, onCatalogOrigin() {}, stop: async () => {}, resize() {},
    control: async () => {}, fullscreen: async () => {}, latest: async () => null,
    details: async ({ type, title }) => ({
      id: 1, metadata: { ...details, poster: '', backdrop: '' },
      episodes: Array.from({ length: type === 'film' ? 1 : 16 }, (_, i) => ({ season: i < 8 ? 1 : 2, episode: i % 8 + 1,
        title: type === 'film' ? title : 'Capitolo ' + (i % 8 + 1), sources: ['streamingcommunity'] })),
    }),
    async play({ id, attempt }) {
      notify({ id, attempt, kind: 'stream', format: 'mp4', url: location.origin + '/demo/video.mp4' });
      return true;
    },
  };
}

function page(tv) {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
    .replace('<head>', `<head><script>(${localImages})()</script>`);
  if (android && !tv) return html;
  const details = { directors: ['Giulia Rossi'], cast: ['Ada Conti', 'Carlo Bianchi', 'Irene Valli'], country: 'Italia',
    description: plot, genres: ['Drammatico', 'Mistero'], year: '2026', rating: 8.4 };
  return desktopHtml(html).replace('</head>', `<script>(${viewer})(${JSON.stringify(details)})</script></head>`);
}

function sendVideo(req, res) {
  const file = process.env.ANYMINE_DEMO_VIDEO;
  if (!file || !fs.existsSync(file)) return res.writeHead(404).end();
  const { size } = fs.statSync(file);
  const [, from = '0', to = ''] = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '') || [];
  const start = Number(from), end = to ? Math.min(Number(to), size - 1) : size - 1;
  if (start >= size || end < start) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
  res.writeHead(req.headers.range ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1, ...(req.headers.range && { 'Content-Range': `bytes ${start}-${end}/${size}` }) });
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}

const allowed = /^\/api\/(?:watchlist|progress|hidden|backup)(?:\/|$)/;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    .end(page(url.searchParams.get('tv') === '1'));
  if (url.pathname === '/demo/video.mp4') return sendVideo(req, res);
  const picture = url.pathname.match(/^\/demo\/(wide|poster)\/(\d)\.svg$/);
  if (picture) return res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' }).end(svg(Number(picture[2]), picture[1] === 'wide'));
  const data = reply(url);
  if (data) return res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
  // Nessuna rotta che userebbe le fonti può raggiungere il server vero.
  if (url.pathname.startsWith('/api/') && !allowed.test(url.pathname)) return res.writeHead(404).end('{}');
  return local(req, res);
});

// Alcuni titoli già iniziati, così "Continua a guardare" e la cronologia non sono vuoti.
[[0, 4, 700], [1, 17, 300], [3, 2, 1100], [5, 9, 1300], [6, 1, 200]].forEach(([index, episode, position], i) => {
  const item = anime[index];
  store.setProgress('unity:' + item.id, String(episode), position, 1440, false, Date.now() - i * 5_400_000,
    { title: item.title, slug: item.slug, poster: item.poster, total: item.episodes }, true, String(episode + 1));
});
anime.slice(2, 5).forEach(item => store.addToWatchlist(item));

if (require.main === module) {
  const port = Number(process.env.PORT) || 18990;
  server.listen(port, '127.0.0.1', () => console.log(`Demo ${android ? 'Android e TV' : 'desktop'} su http://127.0.0.1:${port}`));
}

module.exports = server;
