'use strict';

const { isIP } = require('node:net');
const { setSourceResolver } = require('../source-domains');

// La modalità automatica di Chromium può usare il DNS locale già alla prima
// richiesta. Verifica prima Cloudflare, senza inviare titoli o dati del profilo.
module.exports = async function configureSourceDns(app, net) {
  const config = { enableBuiltInResolver: true, secureDnsServers: ['https://cloudflare-dns.com/dns-query'] };
  app.configureHostResolver({ ...config, secureDnsMode: 'secure' });
  let timer;
  try {
    const probe = net.resolveHost('one.one.one.one', { source: 'dns', queryType: 'A', cacheUsage: 'disallowed' });
    const answer = await Promise.race([probe, new Promise(resolve => { timer = setTimeout(resolve, 1500); })]);
    if (!answer?.endpoints?.some(({ address }) => address === '1.1.1.1' || address === '1.0.0.1')) {
      throw new Error('DNS non disponibile');
    }
  } catch {
    app.configureHostResolver({ ...config, secureDnsMode: 'automatic' });
  } finally {
    clearTimeout(timer);
  }

  // Le richieste HTTPS di Node conservano il nome originale per TLS e usano
  // gli stessi risultati di Chromium, sempre filtrati da publicLookup.
  setSourceResolver(async (host, family) => {
    const queryType = family === 4 ? 'A' : family === 6 ? 'AAAA' : undefined;
    const { endpoints } = await net.resolveHost(host, queryType ? { queryType } : {});
    return endpoints.map(({ address }) => ({ address, family: isIP(address) }))
      .filter(row => row.family && (!family || row.family === family));
  });
};
