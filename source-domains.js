'use strict';

const dns = require('node:dns');
const net = require('node:net');
const bundled = require('./source-pools.json');
const { htmlCatalog, hasSeriesDirectory, euroMove } = require('./catalog-parser');
const manifestURL = 'https://raw.githubusercontent.com/dnsmzztt/anymine/main/source-pools.json';
const directory = 'https://www.animesaturn.me/';
const paths = { unity: '/api/top-anime', saturn: '/rss/episodes', eurostreaming: '/', streamingcommunity: '/' };
const hosts = {
  unity: /^(?:www\.)?animeunity\.[a-z]{2,24}$/,
  saturn: /^(?:www\.)?(?:animesaturn|animemars)\.[a-z]{2,24}$/,
  eurostreaming: /^(?:www\.)?(?:eurostream(?:ing)?|evrstrmng(?!(?:\.example|\.test|\.invalid)$))\.[a-z]{2,24}$/,
  streamingcommunity: /^(?:www\.)?streamingcommunityz?\.[a-z]{2,24}$/,
};
const sources = Object.keys(paths);
const community = 'streamingcommunity';
const maxOrigins = 6;
const probeOptions = { maxRedirects: 0, timeout: 3500, maxBytes: 2 * 1024 * 1024 };
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

// Filtra gli indirizzi nella lookup usata dal socket stesso. Non risolvere due volte.
const privateIPs = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) privateIPs.addSubnet(ip, bits);
const globalIPv6 = new net.BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  privateIPs.addSubnet(ip, bits, 'ipv6');
}

// Solo il processo principale desktop fornisce un resolver per le fonti.
// Il controllo degli aggiornamenti e il collegamento in LAN restano separati.
let sourceResolver;
function setSourceResolver(resolve) {
  sourceResolver = resolve;
}

function publicAddress(address, family = net.isIP(address)) {
  return family === 4 ? !privateIPs.check(address) :
    family === 6 && globalIPv6.check(address, 'ipv6') && !privateIPs.check(address, 'ipv6');
}

function publicLookup(host, options, callback) {
  function finish(error, addresses) {
    if (error) return callback(error);
    if (!addresses.length) return callback(Object.assign(new Error('Dominio non raggiungibile'), { code: 'ENOTFOUND' }));
    const safe = addresses.filter(({ address, family }) => publicAddress(address, family));
    if (!safe.length) return callback(Object.assign(new Error('Indirizzo di rete non pubblico.'), { code: 'ENONPUBLIC' }));
    if (options.all) return callback(null, safe);
    callback(null, safe[0].address, safe[0].family);
  }
  if (!sourceResolver || host === 'raw.githubusercontent.com' || host === 'api.aniskip.com' ||
      !host.includes('.') || /\.(?:local|localhost|lan|home\.arpa)\.?$/i.test(host)) {
    return dns.lookup(host, { ...options, all: true }, finish);
  }
  sourceResolver(host, options.family).then(addresses => finish(null, addresses), () =>
    finish(Object.assign(new Error('Dominio non raggiungibile'), { code: 'ENOTFOUND' })));
}

function providerOrigin(source, value, redirect = false) {
  const invalid = 'Inserisci un dominio HTTPS della fonte selezionata.';
  if (typeof value !== 'string' || value.length > 512 || !/^https:\/\//i.test(value)) throw new Error(invalid);
  let u;
  try { u = new URL(value); } catch { throw new Error(invalid); }
  const known = Object.hasOwn(hosts, source) && hosts[source].test(u.hostname);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !known ||
      /\.(?:localhost|local|lan|home|internal|onion|arpa|corp|localdomain)$/.test(u.hostname) ||
      (!redirect && (u.pathname !== '/' || u.search || u.hash))) throw new Error(invalid);
  return u.origin;
}

function redirectOrigin(source, origin, location) {
  if (typeof location !== 'string' || !location || location.length > 2048 ||
      /[\\\s\x00-\x1f\x7f]/.test(location) || !/^(?:https:)?\/\//i.test(location)) return;
  try {
    const next = providerOrigin(source, new URL(location, origin).href, true);
    if (next !== origin) return next;
  } catch { /* Una destinazione esterna non può proporre indirizzi per questa fonte. */ }
}

function readPool(source, values) {
  if (!Array.isArray(values) || values.length > maxOrigins) throw new Error('Elenco non valido.');
  return [...new Set(values.map(value => providerOrigin(source, value)))];
}

function parseManifest(data) {
  if (!data || typeof data !== 'object' || Object.keys(data).length !== sources.length) throw new Error('Elenco non valido.');
  return Object.fromEntries(sources.map(key => [key, readPool(key, data[key])]));
}
const basePools = parseManifest(bundled);
const defaults = Object.fromEntries(sources.map(key => [key, basePools[key][0] || null]));

function catalogInfo(source, response, origin) {
  if (response.status !== 200 || typeof response.text !== 'string') return null;
  if (paths[source] === '/') {
    const catalog = htmlCatalog(source, response.text, origin);
    if (catalog && source === 'eurostreaming') catalog.directory = hasSeriesDirectory(response.text, origin);
    return catalog;
  }
  if (source === 'saturn') {
    const item = response.text.search(/<item>/i);
    return item >= 0 && /<rss\b/i.test(response.text) && /<channel>/i.test(response.text)
      && /\/episode\//i.test(response.text.slice(item)) ? {} : null;
  }
  try {
    const rows = JSON.parse(response.text).data;
    return Array.isArray(rows) && rows.some(anime => anime.id && anime.slug && anime.title && Array.isArray(anime.variants)) ? {} : null;
  } catch { return null; }
}

function httpReason(status) {
  if ([401, 403, 451].includes(status)) return 'Accesso negato · HTTP ' + status;
  if (status === 429) return 'Troppe richieste · HTTP 429';
  return Number.isInteger(status) && status >= 400 && status < 600
    ? 'Errore HTTP ' + status : 'Catalogo non riconosciuto';
}

function networkReason(error) {
  if (error?.code === 'ENONPUBLIC') return 'Il DNS indica un indirizzo non pubblico';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(error?.code)) return 'Dominio non raggiungibile';
  if (['ABORT_ERR', 'ETIMEDOUT'].includes(error?.code)) return 'Tempo di attesa scaduto';
  return 'Connessione non riuscita';
}

// Gli errori di trasporto possono arrivare da Node, da fetch o da un evento
// di navigazione di Electron. Un annullamento o un rifiuto HTTP non è un guasto.
function canFailover(error, status) {
  if (Number.isInteger(status) && status > 0) return status >= 500 && status < 600;
  if (!error || error.name === 'AbortError' || error.code === 'ABORT_ERR' || error.code === -3) return false;
  if (error.name === 'TimeoutError') return true;
  const code = error.code ?? error.cause?.code;
  if (Number.isInteger(code)) {
    return [-7, -21, -100, -101, -102, -103, -104, -105, -106, -107, -109, -118, -137, -356].includes(code) ||
      (code <= -200 && code >= -219);
  }
  if (/^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|EPIPE|EPROTO|CERT_HAS_EXPIRED|ERR_TLS_\w+|ERR_SSL_\w+|UND_ERR_(?:CONNECT_TIMEOUT|SOCKET|HEADERS_TIMEOUT))$/.test(code)) return true;
  const chromium = error.message?.match(/\bnet::(ERR_[A-Z_]+)\b/)?.[1] || code;
  return /^ERR_(?:CONNECTION_(?:RESET|CLOSED|REFUSED|ABORTED|FAILED|TIMED_OUT)|NAME_(?:NOT_RESOLVED|RESOLUTION_FAILED)|ADDRESS_UNREACHABLE|TIMED_OUT|NETWORK_CHANGED|INTERNET_DISCONNECTED|QUIC_PROTOCOL_ERROR|HTTP2_PROTOCOL_ERROR|SSL_\w+|CERT_\w+)$/.test(chromium);
}

function createDomainRegistry(read, saved = {}, persist = () => {}) {
  const state = {};
  const lists = {};
  const catalogs = new Map();
  const pending = new Map();
  const listeners = new Set();
  let refreshing;
  let refreshedAt = 0;
  let backgroundRefresh = false;
  let manifestTask;
  let manifestCache;
  let manifestAt = -Infinity;
  const media = ['eurostreaming', community];

  function rebuild(source) {
    const entry = state[source];
    const { manual, remote, excluded } = lists[source];
    const urls = new Set([entry.origin, ...manual, ...remote, ...basePools[source]]);
    for (const origin of excluded) urls.delete(origin);
    for (const row of entry.pool) if (!urls.has(row.origin)) catalogs.delete(row.origin);
    entry.pool = [...urls].filter(Boolean).map(origin => {
      const previous = entry.pool.find(row => row.origin === origin);
      const status = excluded.includes(previous?.redirectTo) ? null : previous;
      return { checkedAt: 0, ok: null, ...status, origin, manual: manual.includes(origin) };
    });
  }

  for (const source of sources) {
    const list = lists[source] = { manual: [], remote: [], excluded: [] };
    for (const key of ['manual', 'remote']) {
      try { list[key] = readPool(source, saved?.pools?.[source]?.[key]); } catch { /* Formato precedente. */ }
    }
    // Le esclusioni possono accumularsi nel tempo, oltre il limite di sei candidati.
    const excluded = saved?.pools?.[source]?.excluded;
    if (Array.isArray(excluded)) {
      const valid = new Set();
      for (const value of excluded) {
        try { valid.add(providerOrigin(source, value)); } catch { /* Ignora solo la voce non valida. */ }
      }
      list.excluded = [...valid];
    }
    // Per le fonti HTML un indirizzo nuovo è solo un candidato finché non vediamo il catalogo.
    let origin = paths[source] === '/' ? null : defaults[source];
    if (saved?.[source]) {
      try {
        origin = providerOrigin(source, saved[source]);
        // L'anteprima precedente salvava automaticamente il vecchio dominio.
        if (source === 'eurostreaming' && origin === 'https://eurostream.beauty' && !list.manual.includes(origin)) {
          origin = null;
        }
        if (origin && !saved.pools?.[source] && !basePools[source].includes(origin)) list.manual.push(origin);
      } catch { /* Indirizzo precedente non compatibile. */ }
    }
    if (list.excluded.includes(origin)) {
      origin = paths[source] === '/' ? null : [...list.manual, ...list.remote, ...basePools[source]]
        .find(url => !list.excluded.includes(url));
      // Un profilo incoerente non deve lasciare una fonte Anime senza indirizzo.
      if (origin === undefined) {
        origin = defaults[source];
        list.excluded = list.excluded.filter(url => url !== origin);
      }
    }
    state[source] = { origin, checkedAt: 0, ok: null, pool: [] };
    rebuild(source);
  }

  function onCatalogOrigin(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function save(source, origin, list = lists[source]) {
    const entry = state[source];
    const changed = origin !== entry.origin;
    if (!changed && list === lists[source]) return;
    persist(source, origin, list);
    lists[source] = list;
    entry.origin = origin;
    rebuild(source);
    if (media.includes(source) && origin && changed) {
      for (const listener of listeners) {
        try { listener(origin); } catch { /* La finestra può essere già chiusa. */ }
      }
    }
  }

  async function probe(source, initial, signal, unavailable, euroTimeout = 7500, manual = null) {
    let origin = initial, transfer;
    const seen = new Set();
    const options = { ...probeOptions, signal };
    if (paths[source] === '/') Object.assign(options, { source, timeout: source === community ? 3000 : euroTimeout });
    while (!signal.aborted && seen.size < 4 && !seen.has(origin)) {
      // Un reindirizzamento non può riattivare un indirizzo rimosso.
      if (origin !== manual && lists[source].excluded.includes(origin)) return { reason: 'Indirizzo escluso' };
      // Non rientrare nel dominio appena fallito attraverso un reindirizzamento.
      if (origin === unavailable) return { reason: 'Dominio non raggiungibile' };
      seen.add(origin);
      const response = await read(origin + paths[source], options);
      const catalog = catalogInfo(source, response, origin);
      if (transfer) {
        const matches = catalog?.items.filter(row => row.type === 'tv' && transfer.paths.has(row.detailPath));
        if (!matches || matches.length < 2) return { reason: httpReason(response.status) };
      }
      if (catalog) return { origin, ...catalog };
      if (source === 'eurostreaming' && response.status === 200) {
        const hint = euroMove(response.text, origin);
        const next = hint && redirectOrigin(source, origin, hint.next);
        if (next && !seen.has(next)) {
          transfer = hint;
          origin = next;
          continue;
        }
      }
      if ([401, 403, 429, 451].includes(response.status)) return { reason: httpReason(response.status) };
      const move = redirectStatuses.has(response.status) || paths[source] === '/' ? response : await read(origin + '/', options);
      if (!redirectStatuses.has(move.status) || !move.headers?.location) {
        return { reason: httpReason(response.status), interrupted: canFailover(null, response.status) };
      }
      const next = redirectOrigin(source, origin, move.headers.location);
      if (!next) return { reason: 'Reindirizzamento non consentito' };
      origin = next;
    }
    return { reason: signal.aborted ? 'Tempo di attesa scaduto' : 'Troppi reindirizzamenti' };
  }

  async function verify(source, manual, full, unavailable, suggested, recheckHome = false) {
    const entry = state[source];
    let signal = AbortSignal.timeout(unavailable ? 5000 : 9000);
    const options = manual ? [manual] : entry.pool.map(row => row.origin);
    let interrupted = Boolean(unavailable);
    if (suggested) options.unshift(suggested);
    const results = new Map();
    if (unavailable) results.set(unavailable, { ok: false, reason: 'Connessione non riuscita' });
    async function attempt(candidates = options) {
      let first = null;
      for (const candidate of candidates) {
        if (signal.aborted) break;
        if (results.has(candidate)) continue;
        let result;
        // Un vecchio dominio lento non deve consumare il tempo della riserva.
        const timeout = candidates.length > 1 ? (unavailable ? 2500 : 4500) : 7500;
        try { result = await probe(source, candidate, signal, unavailable, timeout, manual); }
        catch (error) { result = { reason: networkReason(error), interrupted: canFailover(error) || signal.aborted }; }
        interrupted ||= result.interrupted;
        const { origin, reason, items } = result;
        const redirectTo = media.includes(source) && origin !== candidate ? origin : undefined;
        results.set(candidate, { ok: Boolean(origin), reason, redirectTo, items: redirectTo ? undefined : items });
        if (origin) {
          results.set(origin, { ok: true, items, directory: result.directory });
          first ||= origin;
          // La navigazione richiede solo il primo catalogo funzionante. Un
          // controllo esplicito aggiorna anche le alternative entro il limite.
          if (!full) break;
        }
      }
      return first;
    }
    let origin = await attempt();
    if (!origin && !manual && source === 'saturn' && !signal.aborted &&
        !lists[source].excluded.includes(new URL(directory).origin)) {
      try {
        const page = await read(directory, { ...probeOptions, signal });
        if (page.status === 200) {
          for (const match of page.text.matchAll(/<a\b[^>]{0,1024}\bhref=["'](https:\/\/[^"'\s]+)["']/gi)) {
            try { options.push(providerOrigin(source, match[1])); } catch { /* Link esterno al catalogo. */ }
            if (options.length >= 8) break;
          }
        }
      } catch { /* Elenco temporaneamente irraggiungibile. */ }
      origin = await attempt();
    }
    // Se anche le riserve note sono cadute, cerca subito nuovi indirizzi nel
    // solo elenco condiviso. Non accodare un altro lavoro alla stessa fonte.
    if (!origin && !manual && media.includes(source) && interrupted) {
      const data = await loadManifest();
      if (applyManifest(source, data)) {
        const added = entry.pool.filter(row => !options.includes(row.origin) && !results.has(row.origin));
        if (added.length) {
          signal = AbortSignal.timeout(3500);
          origin = await attempt(added.map(row => row.origin));
        }
      }
    }
    // Un guasto al solo archivio non deve disattivare anche film e serie.
    // Prima di conservare l'indirizzo, verifica la Home senza ripetere la richiesta fallita.
    if (!origin && recheckHome && unavailable && !suggested && source === community) {
      try {
        const home = await probe(source, unavailable, AbortSignal.timeout(3000));
        if (home.origin === unavailable) {
          origin = unavailable;
          results.set(origin, { ok: true, items: home.items });
        }
      } catch { /* Anche la Home non risponde. */ }
    }
    if (origin && suggested && results.get(suggested)?.ok) {
      results.set(unavailable, { ok: true, redirectTo: origin });
    }
    const list = lists[source];
    if (!origin && manual) {
      catalogs.delete(manual);
      const reason = results.get(manual)?.reason;
      const row = entry.pool.find(item => item.origin === manual);
      if (row) Object.assign(row, { checkedAt: Date.now(), ok: false, reason, redirectTo: undefined });
      if (entry.origin === manual) Object.assign(entry, { checkedAt: Date.now(), ok: false });
      throw new Error('Il dominio indicato non ha restituito il catalogo della fonte.' + (reason ? ' ' + reason + '.' : ''));
    }
    if (origin) {
      let next = list;
      if (manual === origin && list.excluded.includes(origin)) {
        next = { ...list, excluded: list.excluded.filter(url => url !== origin) };
      }
      if (manual && !list.manual.includes(origin) && !basePools[source].includes(origin) && !list.remote.includes(origin)) {
        if (list.manual.length >= maxOrigins) throw new Error('Puoi salvare fino a sei indirizzi personali per fonte.');
        next = { ...next, manual: [origin, ...list.manual] };
      }
      save(source, origin, next);
    }
    const now = Date.now();
    for (const row of entry.pool) {
      const result = results.get(row.origin);
      if (!result) continue;
      if (result.items) catalogs.set(row.origin, result);
      else catalogs.delete(row.origin);
      Object.assign(row, { checkedAt: now, ok: result.ok, reason: result.reason, redirectTo: result.redirectTo });
    }
    Object.assign(entry, { checkedAt: now, ok: Boolean(origin) });
    return { ...entry };
  }

  // Serializza le modifiche personali, condividendo solo i controlli equivalenti.
  async function schedule(source, work, share = false) {
    if (!sources.includes(source)) throw new Error('Fonte sconosciuta.');
    while (pending.has(source)) {
      const previous = pending.get(source);
      if (share && (previous.share === share || (share === 'first' && previous.share === 'all'))) return previous.task;
      await previous.task.catch(() => {});
    }
    const task = Promise.resolve().then(work).finally(() => pending.delete(source));
    pending.set(source, { task, share });
    return task;
  }

  async function check(source, { force = false, candidate } = {}) {
    if (!sources.includes(source)) throw new Error('Fonte sconosciuta.');
    const manual = candidate === undefined || candidate === '' ? null : providerOrigin(source, candidate);
    const entry = state[source];
    const active = pending.get(source);
    if (!force && !manual && typeof active?.share === 'string' && active.share.startsWith('switch:')) return active.task;
    // Una connessione interrotta non deve rendere inutile il pulsante Riprova
    // per un minuto. Non ridurre l'intervallo in presenza di un rifiuto HTTP.
    const temporary = paths[source] === '/' && entry.pool.length && entry.pool.every(row =>
      ['Connessione non riuscita', 'Tempo di attesa scaduto', 'Dominio non raggiungibile'].includes(row.reason));
    const ttl = entry.ok ? (media.includes(source) ? 15 * 60 * 1000 : 3600000) : temporary ? 5000 : 60000;
    if (!force && !manual && entry.checkedAt && Date.now() - entry.checkedAt < ttl) return { ...entry };
    return schedule(source, () => verify(source, manual, force), manual ? false : force ? 'all' : 'first');
  }

  // Una richiesta fallita invalida la scelta anche prima della scadenza
  // della cache. Ricerche e schede simultanee condividono la stessa verifica.
  async function failover(source, failedOrigin, location, { recheckHome = false } = {}) {
    if (!media.includes(source)) throw new Error('Fonte non valida.');
    const failed = providerOrigin(source, failedOrigin);
    let suggested;
    if (location) {
      // Un redirect suggerisce solo il dominio. Non trasferire path, parametri
      // o dati di sessione alla destinazione senza verificarne la home.
      suggested = redirectOrigin(source, failed, location);
      if (!suggested) return { ...state[source], ok: false };
    }
    return schedule(source, () => {
      const current = state[source];
      // Una scelta manuale o un'altra richiesta potrebbe aver già risolto il problema.
      if (current.origin !== failed || !current.ok) return { ...current };
      return verify(source, null, false, failed, suggested, recheckHome);
    }, 'switch:' + failed);
  }

  function directoryHome(origin) {
    const entry = state.eurostreaming;
    const home = entry.ok && entry.origin === origin && catalogs.get(origin);
    return home?.directory ? home.items : null;
  }

  async function catalog(source) {
    if (source !== 'eurostreaming' && source !== 'streamingcommunity') throw new Error('Fonte non valida.');
    // Condivide il controllo già in corso all'avvio senza ripetere il GET.
    const { origin, ok, checkedAt } = await check(source);
    const rows = (ok && catalogs.get(origin)?.items) || [];
    const items = source === 'eurostreaming' ? rows.filter(item => item.type === 'tv') : rows;
    return { source, items, ok: items.length > 0, checkedAt,
      ...(items.length ? { origin } : {}) };
  }

  function remove(source, candidate) {
    return schedule(source, () => {
      const removed = providerOrigin(source, candidate);
      const entry = state[source], list = lists[source];
      if (!entry.pool.some(row => row.origin === removed)) throw new Error('Indirizzo assente dalla fonte.');
      // Ricontrolla dopo eventuali verifiche in coda, che possono aver cambiato il dominio attivo.
      if (removed === entry.origin || entry.pool.length === 1) {
        throw new Error('Verifica e usa un altro indirizzo prima di rimuovere questo.');
      }
      save(source, entry.origin, {
        manual: list.manual.filter(url => url !== removed),
        remote: list.remote.filter(url => url !== removed),
        excluded: [...list.excluded, removed],
      });
      return { ...entry };
    });
  }

  async function downloadManifest() {
    try {
      const response = await read(manifestURL, { maxRedirects: 0, maxBytes: 16384, timeout: 3000 });
      if (response.status !== 200 || Buffer.byteLength(response.text) > 16384) return;
      // Anche un elenco precedente continua ad aggiornare Anime ed Eurostreaming.
      // Se la voce nuova non è compatibile conserva l'ultimo elenco valido della fonte.
      const raw = JSON.parse(response.text);
      if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== sources.length) return;
      if (!Object.hasOwn(raw, 'streamingcommunity') && !Object.hasOwn(raw, 'altadefinizione')) return;
      let community;
      try { community = readPool('streamingcommunity', raw.streamingcommunity); } catch { /* Mantieni i candidati verificati. */ }
      const data = parseManifest({ unity: raw.unity, saturn: raw.saturn,
        eurostreaming: raw.eurostreaming, streamingcommunity: community || [] });
      if (!community) delete data.streamingcommunity;
      return data;
    } catch { /* Se la rete o il formato non sono validi, conserva gli indirizzi locali. */ }
  }

  // Solo il GET è condiviso fra le fonti. Applicare l'elenco dentro la
  // rispettiva coda evita stalli con i controlli in corso e gli inserimenti manuali.
  function loadManifest() {
    if (manifestTask) return manifestTask;
    if (Date.now() - manifestAt < 60000) return Promise.resolve(manifestCache);
    manifestTask = downloadManifest().then(data => {
      manifestAt = Date.now();
      manifestCache = data;
      return data;
    }).finally(() => { manifestTask = null; });
    return manifestTask;
  }

  function applyManifest(source, data) {
    if (!data?.[source]) return false;
    const list = lists[source];
    const remote = data[source].filter(url => !basePools[source].includes(url) && !list.excluded.includes(url));
    if (JSON.stringify(list.remote) === JSON.stringify(remote)) return false;
    const entry = state[source];
    save(source, entry.origin, { ...list, remote });
    if (!entry.ok && entry.pool.some(row => !row.checkedAt)) entry.checkedAt = 0;
    return true;
  }

  async function syncManifest(automatic) {
    const data = await loadManifest();
    if (!data) return;
    await Promise.all(sources.map(key => schedule(key, () => applyManifest(key, data))
      .then(changed => changed && automatic.includes(key) ? check(key, { force: true }) : null)));
  }

  // Un solo controllo della home per ciascun servizio attivo. Se è già
  // raggiungibile, un nuovo indirizzo resta di riserva e non prende il suo posto.
  async function monitor(active) {
    if (!Array.isArray(active) || active.length > media.length || active.some(id => !media.includes(id))) {
      throw new Error('Elenco delle fonti non valido.');
    }
    if (!active.length) return { changed: false };
    const previous = new Map(active.map(id => [id, { origin: state[id].origin, ok: state[id].ok }]));
    const data = await loadManifest();
    const results = await Promise.all([...previous].map(([source, before]) => schedule(source, async () => {
      applyManifest(source, data);
      const entry = state[source];
      // Una scelta manuale o un controllo appena completato ha la precedenza.
      const transient = !entry.ok && entry.pool.some(row =>
        ['Dominio non raggiungibile', 'Tempo di attesa scaduto', 'Connessione non riuscita'].includes(row.reason));
      if (!entry.checkedAt || Date.now() - entry.checkedAt >= (transient ? 5000 : 60000)) {
        await verify(source, null, false);
      }
      return entry.ok && (!before.ok || before.origin !== entry.origin);
    })));
    return { changed: results.some(Boolean) };
  }

  async function refreshCommunity() {
    // All'avvio rendi disponibile il primo catalogo valido senza aspettare
    // che scadano anche le richieste ai vecchi domini non più attivi.
    const since = Date.now();
    const first = await schedule(community, () => verify(community, null, false), 'first');
    if (!first.ok) return;
    const signal = AbortSignal.timeout(5000);
    for (const row of first.pool) {
      if (row.checkedAt >= since || row.origin === first.origin) continue;
      const current = state[community];
      if (signal.aborted || current.checkedAt !== first.checkedAt || current.origin !== first.origin || !current.pool.includes(row)) break;
      let result;
      try { result = await probe(community, row.origin, signal); }
      catch (error) { result = { reason: networkReason(error) }; }
      // Il controllo in background non deve mai sovrascrivere uno switch recente.
      if (current.checkedAt !== first.checkedAt || current.origin !== first.origin ||
          !current.pool.includes(row) || row.checkedAt >= since) continue;
      if (result.origin === row.origin) catalogs.set(row.origin, result);
      else catalogs.delete(row.origin);
      Object.assign(row, { checkedAt: Date.now(), ok: Boolean(result.origin), reason: result.reason,
        redirectTo: result.origin !== row.origin ? result.origin : undefined });
    }
  }

  function refresh({ background = false } = {}) {
    // Il catalogo facoltativo viene verificato al primo utilizzo o da Fonti.
    const automatic = background ? sources.filter(key => key !== 'eurostreaming') : sources;
    if (refreshing) {
      if (!background && backgroundRefresh) return refreshing.then(() => refresh());
      return refreshing;
    }
    if (refreshedAt && (background || !backgroundRefresh) && Date.now() - refreshedAt < 60000) return Promise.resolve(state);
    backgroundRefresh = background;
    // Il download dell'elenco non ritarda l'avvio dei controlli locali.
    refreshing = Promise.allSettled([...automatic.map(source =>
      source === community ? refreshCommunity() : check(source, { force: true })), syncManifest(automatic)])
      .then(() => { refreshedAt = Date.now(); return state; }).finally(() => { refreshing = null; });
    return refreshing;
  }
  return { state, check, remove, refresh, monitor, catalog, directoryHome, failover, onCatalogOrigin, get refreshing() { return Boolean(refreshing); } };
}

module.exports = { createDomainRegistry, defaults, providerOrigin, publicLookup, publicAddress, setSourceResolver, canFailover, redirectOrigin };
