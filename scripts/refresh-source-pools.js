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

async function observe(source, pool, read) {
  const original = validate(source, pool[0]);
  const get = url => read(url, { ...limits, source });
  const first = await get(original + '/');
  if (first.status === 200) {
    if (!htmlCatalog(source, first.text, original)) throw new Error('Catalogo assente');
    return;
  }
  const next = target(source, first);
  if (!next || !validMove(source, pool, next)) throw new Error('Nessuno spostamento confermato');
  const home = await get(next + '/');
  const rows = home.status === 200 && htmlCatalog(source, home.text, next)?.items;
  if (!rows || rows.length < 2) throw new Error('Home non riconosciuta');
  const sc = source === 'streamingcommunity';
  const route = sc ? '/it/movies' : wordPressEuro(next) ? '/category/serie-tv-archive/' : '/serie';
  const section = await get(next + route);
  if (section.status !== 200 || (sc && readPage(section.text)?.component !== 'Home/Movies')) {
    throw new Error('Sezione non riconosciuta');
  }
  const items = parse(source, section.text, next).filter(item => item.type === (sc ? 'film' : 'tv'));
  if (items.length < 2 || !items.some(item => rows.some(row =>
    row.type === item.type && row.detailPath === item.detailPath))) throw new Error('Cataloghi non coerenti');
  return next;
}

async function discover(pools, read, pause = delay, log = console.log) {
  const confirmed = {};
  await Promise.all(services.map(async source => {
    try {
      const first = await observe(source, pools[source], read);
      if (!first) return log(source + ' · catalogo attivo');
      await pause(15000);
      const second = await observe(source, pools[source], read);
      if (first !== second) throw new Error('Spostamento instabile');
      confirmed[source] = first;
      log(source + ' · nuova origine confermata ' + first);
    } catch {
      // Un guasto, un blocco o un redirect ambiguo non cambiano la scelta.
      log(source + ' · verifica non conclusiva, elenco conservato');
    }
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
