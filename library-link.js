'use strict';

// Canale dedicato alla libreria Anime. Le API dell'app rimangono su localhost.
// La TV e il PC accettano solo il certificato del dispositivo abbinato.
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { isIPv4 } = require('node:net');
const { createHash, X509Certificate } = require('node:crypto');
const { snapshot, merge, apply } = require('./library-sync');

const port = 18791;
const route = '/anime/v1';
const maxSize = 8 * 1024 * 1024;
const interval = 10000;
const tag = data => '"' + createHash('sha256').update(JSON.stringify(data)).digest('hex') + '"';
const local = ip => isIPv4(ip) && /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.)/.test(ip);

async function read(stream) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > maxSize) throw new Error('Libreria troppo grande.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function credentials(pair) {
  return { cert: pair.cert, key: pair.key, ca: pair.peer, rejectUnauthorized: true, minVersion: 'TLSv1.2' };
}

function openTV(pair, notify) {
  const expected = new X509Certificate(pair.peer).fingerprint256;
  const server = https.createServer({
    ...credentials(pair), requestCert: true, handshakeTimeout: 5000, requestTimeout: 10000,
  }, async (req, res) => {
    const end = code => res.writeHead(code).end();
    if (req.url !== route || !local(req.socket.remoteAddress) ||
        req.socket.getPeerCertificate().fingerprint256 !== expected) return end(403);
    try {
      if (req.method === 'GET') {
        const data = snapshot();
        const hash = tag(data);
        res.setHeader('ETag', hash);
        notify(false);
        if (req.headers['if-none-match'] === hash) return end(304);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify(data));
      }
      if (req.method !== 'PUT' || req.headers['content-type'] !== 'application/json') return end(405);
      const data = await read(req);
      // Se la TV è cambiata nel frattempo il PC deve rifare il confronto.
      if (req.headers['if-match'] !== tag(snapshot())) return end(412);
      notify(apply(data));
      return end(204);
    } catch { end(400); }
  });
  server.maxConnections = 6;
  server.setTimeout(12000);
  return server;
}

function request(pair, headers, body, targetPort) {
  if (!local(pair.host)) throw new Error('Indirizzo TV non locale.');
  return new Promise((resolve, reject) => {
    const req = https.request({
      ...credentials(pair), host: pair.host, servername: 'tv.anymine.invalid', port: targetPort,
      method: body ? 'PUT' : 'GET', path: route, headers, agent: false, signal: AbortSignal.timeout(8000),
    }, async res => {
      try {
        const code = res.statusCode;
        if (code === 200 && !body) {
          const data = await read(res);
          if (res.headers.etag !== tag(data)) throw new Error('Risposta TV incompleta.');
          return resolve(data);
        }
        res.resume();
        if (code === (body ? 204 : 304)) return resolve(null);
        reject(new Error('Sincronizzazione da riprovare (' + code + ').'));
      } catch (error) { reject(error); }
    });
    req.once('error', reject);
    req.end(body);
  });
}

async function exchange(pair, directory, targetPort = port) {
  const file = path.join(directory, 'tv-last-sync.json');
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const base = previous?.peer === pair.peer ? previous.data : null;
  const remote = (await request(pair, base ? { 'If-None-Match': tag(base) } : {}, null, targetPort)) || base;
  if (!remote) throw new Error('TV senza dati di confronto.');
  const sent = snapshot();
  const shared = merge(base, sent, remote);
  if (tag(remote) !== tag(shared)) {
    await request(pair, { 'If-Match': tag(remote), 'Content-Type': 'application/json' },
      JSON.stringify(shared), targetPort);
  }
  // Mantieni anche le modifiche locali avvenute durante lo scambio.
  const changed = apply(merge(sent, snapshot(), shared));
  if (!base || tag(base) !== tag(shared)) {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ peer: pair.peer, data: shared }), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }
  return changed;
}

function start(build, directory) {
  const file = path.join(directory, 'tv-pair.json');
  if (!fs.existsSync(file)) return;
  const pair = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (pair.build !== build || !['desktop', 'android'].includes(build)) return;
  let revision = 0, last = 0;
  const notify = changed => { last = Date.now(); if (changed) revision++; };
  const status = () => ({ revision, online: !!last && Date.now() - last < interval * 3 });
  if (build === 'android') {
    const server = openTV(pair, notify);
    server.on('error', () => { last = 0; });
    server.listen(port, '0.0.0.0');
    return { status, close: () => server.close() };
  }
  let busy = false;
  async function update() {
    if (busy) return;
    busy = true;
    try { notify(await exchange(pair, directory)); }
    catch { /* Il dispositivo offline continua a salvare in locale. */ }
    finally { busy = false; }
  }
  const timer = setInterval(update, interval);
  timer.unref();
  void update();
  return { status, close: () => clearInterval(timer) };
}

module.exports = { start, exchange, openTV, local };
