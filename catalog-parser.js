'use strict';

// Lettere, cifre e segni diacritici di qualsiasi alfabeto. Il Node dell'app Android è compilato
// senza i dati Unicode e rifiuta \p{...}: lì vale ogni carattere alfanumerico oltre l'ASCII.
const WORD_CHARS = (() => {
  try {
    new RegExp('\\p{L}', 'u');
    return '\\p{L}\\p{N}\\p{M}';
  } catch {
    return '0-9A-Za-z\\u00AA\\u00B5\\u00BA\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u{10FFFF}';
  }
})();
const UPLOAD_PATH = new RegExp(`^/wp-content/uploads/\\d{4}/\\d{2}/[${WORD_CHARS}._ –—-]+\\.(?:jpe?g|png|webp|avif)$`, 'iu');
const SLUG = new RegExp(`^[${WORD_CHARS}_-]+$`, 'u');

// La pagina non arriva mai al renderer. Conserviamo solo il testo delle schede
// riconosciute e URL di immagini su host previsti, senza query o credenziali.
function attributes(tag) {
  const values = Object.create(null);
  for (const match of tag.matchAll(/\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3];
  }
  return values;
}

function plainText(value, limit) {
  const named = { amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>', ndash: '–', rsquo: '’', hellip: '…' };
  const clean = (value || '').replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, entity) => {
    if (entity[0] !== '#') return named[entity.toLowerCase()] ?? whole;
    const code = Number(entity.slice(1).replace(/^x/i, '0x'));
    return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  }).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return /[<>]|(?:https?:\/\/|javascript:|data:)/i.test(clean) ? '' : clean.slice(0, limit);
}

function posterURL(value, origin, wordpress = wordPressEuro(origin)) {
  if (!value || value.length > 512) return;
  try {
    const url = new URL(value, origin);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return;
    const host = new URL(origin).hostname.replace(/^www\./, '');
    if (url.origin === origin && wordpress &&
        UPLOAD_PATH.test(decodeURIComponent(url.pathname))) {
      return url.href;
    }
    if (url.hostname === 'cdn.' + host) {
      if (/^streamingcommunityz?\.[a-z]{2,24}$/.test(host)) {
        return /^\/images\/[\w-]{1,128}\.(?:jpe?g|webp|png|avif)$/i.test(url.pathname) ? url.href : undefined;
      }
      // Consenti solo le locandine del catalogo, mai trasformazioni o destinazioni arbitrarie.
      if (/^\/unsafe\/rs:(?:fit|fill):\d{2,4}(?::\d{2,4})?\/q:\d{1,3}\/plain\/tmdb\/t\/p\/(?:w\d{2,4}|original)\/[\w-]+\.(?:jpe?g|webp|png)$/i.test(url.pathname)) return url.href;
      return;
    }
    if (url.origin !== origin && url.hostname !== 'img.' + host && url.hostname !== 'image.tmdb.org') return;
    if (/^\/(?:[\w-]+\/){0,12}[\w-]+\.(?:jpe?g|png|webp|avif)$/i.test(url.pathname)) return url.href;
  } catch { /* Una copertina mancante non impedisce di mostrare la scheda. */ }
}

function cleanPage(text) {
  return text.replace(/<(script|style|iframe|template|noscript|nav|header|footer)\b[\s\S]*?(?:<\/\1\s*>|$)|<!--[\s\S]*?(?:-->|$)/gi, '');
}

function textOnly(value, limit = 160) {
  return plainText((value || '').replace(/<[^<>]*>/g, ' '), limit);
}

function addCard(rows, id, item, section) {
  const found = rows.get(id);
  if (!found && rows.size >= 500) return;
  if (found) {
    if (item.description && found.description?.endsWith('…') && item.description.length > found.description.length) {
      found.description = item.description;
    }
    for (const [key, value] of Object.entries(item)) if (value) found[key] ||= value;
  } else rows.set(id, item);
  if (section) {
    const row = rows.get(id);
    row.sections ||= [];
    if (!row.sections.includes(section)) row.sections.push(section);
  }
}

function metadata(item, { year, rating, genre, duration, description }) {
  if (/^(?:18[89]\d|19\d\d|20\d\d)$/.test(year)) item.year = Number(year);
  const score = Number(String(rating || '').replace(',', '.'));
  if (score > 0 && score <= 10) item.rating = score;
  const label = plainText(genre, 110);
  if (label) item.genre = label;
  if (duration && /^(?:\d{1,2}\s*h\s*)?(?:\d{1,3}\s*m(?:in)?)?$/i.test(duration)) {
    item.runtime = duration.trim().replace(/^(\d+)m$/, '$1 min');
  }
  const plot = plainText(description, 600);
  if (plot) item.description = plot.length >= 180 && !/[.!?…]$/.test(plot)
    ? plot.replace(/\s+\S*$/, '') + '…' : plot;
}

// I domini storici sono noti anche prima del primo controllo. Per un nuovo
// suffisso scegliamo il formato solo dopo aver verificato la sua home.
// La cache è locale al processo e non concede l'accesso a nuovi host.
const detectedWordPress = new Set();
const euroHost = /^(?:www\.)?eurostream(?:ing)?\.(?!example$|test$|invalid$)[a-z]{2,24}$/i;
function isEuroWordPress(hostname) {
  return /^(?:www\.)?(?:evrstrmng\.(?!example$|test$|invalid$)[a-z]{2,24}|eurostreaming\.forum)$/i.test(hostname) ||
    detectedWordPress.has(hostname);
}

function wordPressEuro(origin) {
  return typeof origin === 'string' && origin.startsWith('https://') && isEuroWordPress(origin.slice(8));
}

function validSlug(slug) {
  if (typeof slug !== 'string' || !slug || slug.length > 300) return false;
  try { return SLUG.test(decodeURIComponent(slug)); }
  catch { return false; }
}

// I percorsi di navigazione vengono decisi dall'app. L'HTML può solo
// confermare che la home offre l'elenco della stessa fonte.
const directoryPaths = Object.freeze(['/elenco-serie-tv/', '/elenco-serie-tv-seconda-parte/']);

function hasSeriesDirectory(html, origin) {
  if (!wordPressEuro(origin)) return false;
  const page = html.replace(/<(script|style|iframe|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)|<!--[\s\S]*?(?:-->|$)/gi, '');
  for (const [tag] of page.matchAll(/<a\b[^<>]{1,2048}>/gi)) {
    const { href } = attributes(tag);
    if (href === directoryPaths[0] || href === origin + directoryPaths[0]) return true;
  }
  return false;
}

function euroDetailPath(path) {
  // Un solo segmento, mai delimitatori codificati o percorsi di servizio.
  return typeof path === 'string' && /^\/[a-z\d][a-z\d%_-]{0,199}\/$/i.test(path) &&
    validSlug(path.slice(1, -1).replace(/%ea%9e%89/gi, '-')) &&
    !/^\/(?:wp-|login|account|accedi|(?:cdn-cgi|film|page|category|tag|feed|author|search|elenco-serie-tv(?:-seconda-parte)?)\/$)/i.test(decodeURIComponent(path));
}

function parseSeriesDirectory(html, origin, path) {
  if (!wordPressEuro(origin) || !directoryPaths.includes(path)) return [];
  const page = cleanPage(html);
  if (!/<title\b[^<>]*>\s*Elenco Serie TV\b[^<>]{0,200}eurostreaming\b/i.test(page)) return [];
  const canonical = [...page.matchAll(/<link\b[^<>]{1,1024}>/gi)].map(m => attributes(m[0]))
    .filter(link => link.rel === 'canonical');
  if (canonical.length !== 1 || canonical[0].href !== origin + path) return [];
  const rows = new Map();
  for (const group of page.matchAll(/<ul\b[^<>]{1,512}>/gi)) {
    const classes = attributes(group[0]).class || '';
    if (!classes.split(/\s+/).includes('lcp_catlist')) continue;
    const start = group.index + group[0].length;
    const end = page.indexOf('</ul>', start);
    const nested = page.indexOf('<ul', start);
    if (end < 0 || (nested >= 0 && nested < end)) return [];
    for (const [, tag, name] of page.slice(start, end).matchAll(/<li\b[^<>]{0,512}>\s*(<a\b[^<>]{1,1024}>)([^<>]{1,512})<\/a>\s*<\/li>/gi)) {
      const { href } = attributes(tag);
      const detailPath = href?.startsWith(origin + '/') ? href.slice(origin.length) : href;
      if (!euroDetailPath(detailPath) || rows.has(detailPath)) continue;
      const title = plainText(name, 161);
      if (!title || title.length > 160) continue;
      const dated = title.match(/^(.+?)\s+\(((?:19|20)\d\d)\)$/);
      const item = { type: 'tv', title: dated?.[1] || title, detailPath };
      if (dated) item.year = Number(dated[2]);
      rows.set(detailPath, item);
      if (rows.size > 12000) return [];
    }
  }
  return [...rows.values()];
}

// I risultati WordPress usano percorsi piatti. La categoria dell'articolo,
// non il suo titolo o la pagina corrente, identifica il tipo di contenuto.
function wordPressCards(page, origin, absoluteOnly = false) {
  const rows = new Map();
  for (const tag of page.matchAll(/<li\b[^<>]{1,2048}>/gi)) {
    const post = attributes(tag[0]);
    if (!/^post-\d+$/.test(post.id)) continue;
    const classes = new Set((post.class || '').split(/\s+/));
    const tv = classes.has('category-serie-tv-archive') || classes.has('category-serie-tv');
    const film = classes.has('category-film');
    if (!classes.has('type-post') || tv === film) continue;
    const start = tag.index + tag[0].length;
    const block = page.slice(start, start + 4096).split(/<\/?li\b/i, 1)[0];
    const anchor = attributes(block.match(/<a\b[^<>]{1,1400}>/i)?.[0] || '');
    if (!anchor.href || anchor.href.length > 512 || (absoluteOnly && !anchor.href.startsWith(origin + '/'))) continue;
    let url;
    try { url = new URL(anchor.href, origin); } catch { continue; }
    if (url.origin !== origin || url.username || url.password || url.search || url.hash) continue;
    const slug = url.pathname.match(/^\/([^/]+)\/$/)?.[1];
    if (!validSlug(slug) || /^(?:wp-|cdn-cgi$|film$|page$|category$)/i.test(decodeURIComponent(slug))) continue;
    const image = attributes(block.match(/<img\b[^<>]{1,1800}>/i)?.[0] || '');
    const title = plainText(anchor.title || image.alt, 160);
    if (!title) continue;
    const dated = title.match(/^(.+?)\s+\(((?:19|20)\d\d)\)$/);
    const item = { title: dated?.[1] || title, type: tv ? 'tv' : 'film', detailPath: url.pathname };
    if (dated) item.year = Number(dated[2]);
    const poster = posterURL(image['data-src'] || image.src, origin, true);
    if (poster) item.poster = poster;
    addCard(rows, url.pathname, item);
  }
  return [...rows.values()];
}

// A volte la vecchia home rimane online ma tutti i collegamenti indicano
// la nuova. Un canonical isolato o una pubblicità non bastano.
function euroMove(text, origin) {
  if (!wordPressEuro(origin) || typeof text !== 'string') return;
  const page = cleanPage(text);
  if (!/<title\b[^<>]*>[^<>]{0,200}eurostreaming\b/i.test(page)) return;
  const links = [...page.matchAll(/<link\b[^<>]{1,1024}>/gi)].map(m => attributes(m[0]))
    .filter(link => link.rel === 'canonical');
  if (links.length !== 1) return;
  const next = links[0].href?.match(/^(https:\/\/[a-z.-]+)\/$/)?.[1];
  if (!next || next === origin || !(euroHost.test(next.slice(8)) || wordPressEuro(next))) return;
  const tv = wordPressCards(page, next, true).filter(item => item.type === 'tv' && euroDetailPath(item.detailPath));
  if (tv.length >= 2) return { next, paths: new Set(tv.map(item => item.detailPath)) };
}

function euroHTML(page, origin) {
  if (wordPressEuro(origin) && /<li\b[^<>]*\bid=["']post-\d+["']|<ul\b[^<>]*class=["'](?:recent-)?posts["']/i.test(page)) {
    return wordPressCards(page, origin);
  }
  const pattern = /^\/(film|serie)\/[\w%-]+\/?$/i;
  const rows = new Map();
  const euroCards = /\bm-card\b/.test(page);
  const headings = [...page.matchAll(/<h2\b[^<>]*>([\s\S]{1,600}?)<\/h2>/gi)];
  const featureImages = new Map();
  for (const match of page.matchAll(/<img\b[^<>]{0,1800}data-m-bg=[^<>]{1,2500}>/gi)) {
    const data = attributes(match[0]);
    const url = posterURL(data['data-src'] || data.src, origin);
    if (url) featureImages.set(url.split('/').pop(), url);
  }
  let heading = 0, section;
  for (const tag of page.matchAll(/<a\b[^<>]{1,4096}>/gi)) {
    while (heading < headings.length && headings[heading].index < tag.index) {
      section = textOnly(headings[heading++][1], 70);
    }
    const data = attributes(tag[0]);
    if (!data.href || data.href.length > 512) continue;
    if (euroCards && !/(?:^|\s)m-card(?:\s|$)/.test(data.class || '')) continue;
    let url;
    try { url = new URL(data.href, origin); } catch { continue; }
    if (url.origin !== origin || url.username || url.password || url.search || url.hash) continue;
    const path = url.pathname.match(pattern);
    if (!path || !validSlug(url.pathname.split('/')[2].replace(/\.html$/, ''))) continue;
    const type = /^(serie|serie-tv)$/i.test(path[1]) ? 'tv' : 'film';
    const id = url.pathname.replace(/\/$/, '');
    const kind = data['data-kind'];
    if (kind && !(type === 'tv' ? /^(?:series|tv)$/i : /^(?:movie|film)$/i).test(kind)) continue;
    const start = tag.index + tag[0].length;
    const block = page.slice(start, start + 4500);
    const content = block.split(/<\/?a\b/i, 1)[0];
    const image = attributes(content.match(/<img\b[^<>]{1,2600}>/i)?.[0] || '');
    const name = plainText(data['data-title'] || (content.match(/<span>\s*([^<>]+)<\/span>/i)?.[1]) ||
      image.alt || data.title || content.replace(/<[^<>]*>/g, ' '), 160);
    if (!name || /^(?:riproduci|altre info|guarda(?: ora)?|streaming|play)$/i.test(name)) continue;
    const dated = name.match(/^(.+?)\s+\(((?:19|20)\d\d)\)$/);
    const item = { title: dated?.[1] || name, type, detailPath: url.pathname };
    const imageURL = posterURL(image['data-src'] || image.src, origin);
    const meta = (data['data-meta'] || '').split(/\s*•\s*/);
    const thumb = content.match(/<source\b[^<>]*srcset="([^"]+)"/i)?.[1].split(',').pop().trim().split(/\s+/)[0];
    const poster = posterURL(thumb, origin);
    if (poster) item.poster = poster;
    if (imageURL && euroCards) {
      const feature = featureImages.get(imageURL.split('/').pop());
      item.backdrop = feature || imageURL;
      if (feature) item.featured = true;
    } else if (imageURL) item.poster = imageURL;
    metadata(item, { year: meta[0] || dated?.[2], rating: content.match(/<b>([\d,.]+)<\/b>/i)?.[1],
      duration: meta[1], description: data['data-overview'] });
    addCard(rows, id, item, section);
  }
  return [...rows.values()];
}

// Le liste e le ricerche possono contenere anche un solo risultato.
function parse(source, html, origin) {
  if (source === 'streamingcommunity') return require('./streaming-community').parse(html, origin);
  return source === 'eurostreaming' ? euroHTML(cleanPage(html), origin) : [];
}

function htmlCatalog(source, text, origin) {
  const page = cleanPage(text);
  const title = page.match(/<title\b[^<>]*>([^<]{1,512})<\/title>/i)?.[1] || '';
  if (source === 'streamingcommunity') {
    if (!/streamingcommunity/i.test(title)) return null;
    const items = require('./streaming-community').parse(page, origin, true);
    return items.length >= 2 ? { items } : null;
  }
  if (source !== 'eurostreaming' || !/eurostream(?:ing)?/i.test(title)) return null;
  const host = typeof origin === 'string' && origin.startsWith('https://') && origin.slice(8);
  if (host && euroHost.test(host)) {
    const canonical = [...page.matchAll(/<link\b[^<>]{1,1024}>/gi)].map(m => attributes(m[0]))
      .find(link => link.rel === 'canonical');
    if (canonical?.href === origin + '/' && /<ul\b[^<>]*class=["']recent-posts["']/i.test(page)) {
      const posts = wordPressCards(page, origin);
      if (posts.filter(item => item.type === 'tv').length >= 2) {
        if (!detectedWordPress.has(host) && detectedWordPress.size >= 32) {
          detectedWordPress.delete(detectedWordPress.values().next().value);
        }
        detectedWordPress.add(host);
        return { items: posts };
      }
    }
  }
  const items = euroHTML(page, origin);
  if (items.length >= 2 && items.some(item => item.detailPath.startsWith('/serie/'))) detectedWordPress.delete(host);
  return items.length >= 2 ? { items } : null;
}

module.exports = { euroMove, directoryPaths, hasSeriesDirectory, parseSeriesDirectory, euroDetailPath,
  htmlCatalog, parse, posterURL, plainText, isEuroWordPress, wordPressEuro, validSlug };
