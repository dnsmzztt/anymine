'use strict';

// Il job con accesso alla rete non ha credenziali di scrittura. Il secondo
// processo ricostruisce localmente il solo elenco a partire da due origini.
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { providerOrigin } = require('../source-domains');
const { htmlCatalog, parse, wordPressEuro } = require('../catalog-parser');
const { readPage } = require('../streaming-community');

const file = path.resolve(__dirname, '../source-pools.json');
const services = ['streamingcommunity', 'eurostreaming'];
const limits = { maxRedirects: 0, timeout: 8000, maxBytes: 2 * 1024 * 1024 };
const key = origin => new URL(origin).hostname.replace(/^www\./, '');

function validate(source, url) {
  if (!services.includes(source) || typeof url !== 'string' || url !== providerOrigin(source, url)) {
    throw new Error('Origine non valida');
  }
  // La 1.2.2 scarta l'intero elenco se un indirizzo Euro non è compatibile.
  const host = key(url);
  const family = source === 'streamingcommunity'
    ? /^streamingcommunityz?\.[a-z]{2,24}$/
    : /^(?:evrstrmng\.lat|eurostream(?:ing)?\.[a-z]{2,24})$/;
  if (!family.test(host) || /\.(?:example|invalid|test)$/.test(host)) throw new Error('Dominio incompatibile');
  return url;
}

function target(source, response) {
  const value = response.headers?.location;
  if (![301, 308].includes(response.status) || typeof value !== 'string' || value.length > 1024 ||
      /[\\\s\x00-\x1f\x7f]/.test(value) || !/^(?:https:)?\/\/[a-z\d.-]+(?:[/?#]|$)/i.test(value)) return;
  // Nessun percorso, query o cookie del redirect viene inoltrato al nuovo host.
  const origin = new URL(value.startsWith('//') ? 'https:' + value : value).origin;
  return validate(source, origin);
}

function validMove(source, pool, next) {
  if (!Array.isArray(pool) || !pool.length || pool.length > 6) return false;
  validate(source, pool[0]);
  validate(source, next);
  if (pool.some(url => key(url) === key(next))) return false;
  return true;
}

function networkReason(error) {
  const code = error?.code ?? error?.cause?.code;
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'errore DNS';
  if (['ABORT_ERR', 'ETIMEDOUT'].includes(code) || error?.name === 'TimeoutError') return 'timeout';
  if (/^(?:CERT_|ERR_TLS_|ERR_SSL_|UNABLE_TO_VERIFY_|SELF_SIGNED_)/.test(code)) return 'errore TLS';
  if (['ECONNRESET', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) return 'connessione non riuscita';
  return 'richiesta non riuscita';
}

// I metadati RSS servono solo alla diagnostica. Ignora gli articoli e non
// usare mai un link nel documento come destinazione di una richiesta.
function publicFeed(text, origin) {
  if (typeof text !== 'string' || /<!DOCTYPE|<!ENTITY/i.test(text)) return false;
  const xml = text.slice(0, 16384).replace(/<!--[\s\S]*?-->/g, '');
  const header = xml.match(/^\s*(?:<\?xml\b[^<>]*\?>\s*)?<rss\b[^<>]*>\s*<channel\b[^<>]*>([\s\S]*?)(?=<item\b|<image\b|<\/channel>)/i)?.[1];
  if (!header || !/<\/channel>\s*<\/rss>\s*$/i.test(text)) return false;
  const title = header.match(/<title>\s*([^<>]{1,256})<\/title>/i)?.[1] || '';
  const link = header.match(/<link>\s*([^<>]{1,256})<\/link>/i)?.[1].trim();
  if (!/^eurostreaming\b/i.test(title) || (link !== origin && link !== origin + '/')) return false;
  return [...header.matchAll(/<atom:link\b[^<>]{1,1024}>/gi)].some(([tag]) =>
    /\srel=["']self["']/i.test(tag) && tag.match(/\shref=["']([^"']+)["']/i)?.[1] === origin + '/feed/');
}

async function feedMove(source, pool, get, log) {
  const origin = pool[0];
  const response = await get(origin + '/feed/', 'RSS');
  if (!response) return;
  if (response.status === 200) {
    log(publicFeed(response.text, origin) ? 'RSS · canale riconosciuto' : 'RSS · canale non riconosciuto');
    return;
  }
  if (![301, 308].includes(response.status)) return;
  let next;
  try { next = target(source, response); } catch { /* Destinazione non ammessa. */ }
  if (!next || response.headers.location !== next + '/feed/' || !validMove(source, pool, next)) {
    log('RSS · redirect non ammesso o verso un indirizzo già noto');
    return;
  }
  return { origin, next, feed: true };
}

async function observe(source, pool, get, log, allowFeed = true) {
  // La riserva è solo un altro punto da cui osservare uno spostamento.
  // Non basta che sia raggiungibile per sostituire l'indirizzo principale.
  async function inspect(origin, index) {
    const label = index ? 'riserva ' + index : 'principale';
    const response = await get(origin + '/', label);
    if (!response) return {};
    if (response.status === 200) {
      const active = !!htmlCatalog(source, response.text, origin);
      log(label + (active ? ' · catalogo attivo' : ' · catalogo non riconosciuto'));
      return { active };
    }
    if ([401, 429, 451].includes(response.status)) return { skipFeed: true };
    if (response.status < 300 || response.status >= 400) return {};
    let next;
    try { next = target(source, response); } catch { /* Destinazione non ammessa. */ }
    if (!next || !validMove(source, pool, next)) {
      log(label + ' · redirect non ammesso o verso un indirizzo già noto');
      return { ambiguous: true };
    }
    return { origin, next };
  }

  const primary = await inspect(pool[0], 0);
  if (primary.active) return primary;
  let candidate = primary;
  if (!primary.next) {
    const reserves = await Promise.all(pool.slice(1).map((origin, i) => inspect(origin, i + 1)));
    const moves = reserves.filter(row => row.next);
    if (primary.ambiguous || reserves.some(row => row.ambiguous || row.active) ||
        moves.some(row => row.next !== moves[0].next)) {
      if (moves.length) log('indicazioni discordanti');
      return {};
    }
    candidate = moves[0];
    if (!candidate) {
      // Solo il feed pubblico offerto dal catalogo WordPress principale.
      // Un feed attivo non convalida la home e non basta per una rotazione.
      if (!allowFeed || source !== 'eurostreaming' || !wordPressEuro(pool[0]) ||
          primary.skipFeed || reserves.some(row => row.skipFeed)) return {};
      candidate = await feedMove(source, pool, get, log);
      if (!candidate) return {};
    }
  }

  const { next } = candidate;
  const home = await get(next + '/', 'nuova home');
  const rows = home?.status === 200 && htmlCatalog(source, home.text, next)?.items;
  if (!rows || rows.length < 2) {
    if (home?.status === 200) log('nuova home · catalogo non riconosciuto');
    return {};
  }
  const sc = source === 'streamingcommunity';
  const route = sc ? '/it/movies' : wordPressEuro(next) ? '/category/serie-tv-archive/' : '/serie';
  const section = await get(next + route, 'archivio');
  if (section?.status !== 200) return {};
  if (sc && readPage(section.text)?.component !== 'Home/Movies') {
    log('archivio · sezione non riconosciuta');
    return {};
  }
  const items = parse(source, section.text, next).filter(item => item.type === (sc ? 'film' : 'tv'));
  if (items.length < 2 || !items.some(item => rows.some(row =>
    row.type === item.type && row.detailPath === item.detailPath))) {
    log('archivio · cataloghi non coerenti');
    return {};
  }
  return candidate;
}

async function discover(pools, read, pause = delay, log = console.log) {
  const confirmed = {};
  await Promise.all(services.map(async source => {
    const report = message => log(source + ' · ' + message);
    const denied = new Set();
    async function get(url, phase) {
      if (denied.has(url)) return;
      // Nei log solo fasi fisse, codici HTTP e categorie di errore.
      // Anche un errore di rete può contenere query o valori controllati dal sito.
      try {
        const response = await read(url, { ...limits, source });
        const status = response?.status;
        if (!Number.isInteger(status) || status < 100 || status > 599) {
          report(phase + ' · risposta non valida');
          return;
        }
        report(phase + ' · HTTP ' + status);
        if ([401, 403, 429, 451].includes(status)) denied.add(url);
        return response;
      } catch (error) {
        report(phase + ' · ' + networkReason(error));
      }
    }

    try {
      const pool = pools[source];
      if (!Array.isArray(pool) || !pool.length || pool.length > 6) throw new Error();
      for (const origin of pool) validate(source, origin);
      const first = await observe(source, pool, get, report);
      if (first.active) return;
      if (first.next) {
        await pause(15000);
        const second = await observe(source, pool, get, report, !!first.feed);
        if (first.feed === second.feed && first.origin === second.origin && first.next === second.next) {
          confirmed[source] = first.next;
          return report('nuova origine confermata ' + first.next);
        }
        report('spostamento non confermato dalla stessa origine');
      }
    } catch {
      report('elenco o risposta non validi');
    }
    report('verifica non conclusiva, elenco conservato');
  }));
  return confirmed;
}

function updatedPools(pools, changes) {
  if (!changes || Array.isArray(changes) || typeof changes !== 'object') throw new Error('Proposta non valida');
  const next = { ...pools };
  for (const [source, origin] of Object.entries(changes)) {
    if (!services.includes(source) || !validMove(source, pools[source], origin)) throw new Error('Cambio non valido');
    next[source] = [origin, ...pools[source]].slice(0, 2);
  }
  return next;
}

async function main() {
  const pools = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (process.argv[2] === '--apply') {
    const next = updatedPools(pools, JSON.parse(process.env.VERIFIED_ORIGINS));
    const lines = Object.entries(next).map(([id, urls]) =>
      '  ' + JSON.stringify(id) + ': [' + urls.map(url => JSON.stringify(url)).join(', ') + ']');
    fs.writeFileSync(file, '{\n' + lines.join(',\n') + '\n}\n');
    return;
  }
  const changes = await discover(pools, require('../sources').fetchText);
  if (process.env.GITHUB_OUTPUT && Object.keys(changes).length) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, 'origins=' + JSON.stringify(changes) + '\n');
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { discover, updatedPools };
