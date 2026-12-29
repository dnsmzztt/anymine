'use strict';

// Abbinamento iniziale della build di prova via ADB già autorizzato sulla TV.
// I due certificati sono indipendenti dalla firma Android e non entrano negli APK.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { local } = require('../library-link');

function createPair(host, openssl = 'openssl') {
  if (!local(host)) throw new Error('Indica un indirizzo IPv4 della rete di casa.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine-pair-'));
  function identity(name) {
    // Non ereditare le estensioni della configurazione OpenSSL del computer.
    // Ciascun certificato identifica un solo dispositivo e non è una CA.
    const config = [
      '[req]', 'prompt = no', 'distinguished_name = identity', 'x509_extensions = device',
      '[identity]', 'CN = ' + name + '.anymine.invalid',
      '[device]', 'basicConstraints = critical,CA:FALSE', 'subjectKeyIdentifier = hash',
      'authorityKeyIdentifier = keyid:always', 'subjectAltName = DNS:' + name + '.anymine.invalid',
      'extendedKeyUsage = ' + (name === 'tv' ? 'serverAuth' : 'clientAuth'), '',
    ];
    fs.writeFileSync(path.join(tmp, 'device.cnf'), config.join('\n'), { mode: 0o600 });
    const cert = execFileSync(openssl, ['req', '-new', '-x509', '-newkey', 'rsa:2048',
      '-nodes', '-keyout', name + '.pem', '-days', '3650', '-sha256', '-config', 'device.cnf'],
    { cwd: tmp, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const key = fs.readFileSync(path.join(tmp, name + '.pem'), 'utf8');
    return { cert, key };
  }
  try {
    const pc = identity('pc'), tv = identity('tv');
    return {
      desktop: { build: 'desktop', host, ...pc, peer: tv.cert },
      android: { build: 'android', ...tv, peer: pc.cert },
    };
  } finally {
    for (const name of ['pc.pem', 'tv.pem', 'device.cnf']) fs.rmSync(path.join(tmp, name), { force: true });
    fs.rmdirSync(tmp);
  }
}

function pairTV(host, device, folder) {
  if (!device || !folder || !path.isAbsolute(folder) || !fs.statSync(folder).isDirectory()) {
    throw new Error('Uso: node scripts/pair-tv.js IP_TV DISPOSITIVO_ADB CARTELLA_LIBRERIA_PC');
  }
  const adb = (args, input) => execFileSync(process.env.ADB || 'adb', ['-s', device, ...args],
    { input, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  const destination = path.join(folder, 'tv-pair.json');
  if (fs.existsSync(destination)) throw new Error('Il PC ha già una TV abbinata.');
  if (!adb(['shell', 'pm', 'path', 'it.anymine.tv']).startsWith('package:')) throw new Error('Installa prima AnyMine TV.');
  const pair = createPair(host, process.env.OPENSSL || 'openssl');
  const payload = JSON.stringify(pair.android);
  const filename = 'files/library/tv-pair.json';
  // Passaggio su standard input, mai nella riga di comando o in una cartella condivisa.
  const command = 'umask 077 && mkdir -p files/library && set -C && cat > ' + filename;
  adb(['shell', '-T', "run-as it.anymine.tv sh -c '" + command + "'"], payload);
  const sum = adb(['exec-out', 'run-as', 'it.anymine.tv', 'sha256sum', filename]).split(/\s+/)[0];
  if (sum !== createHash('sha256').update(payload).digest('hex')) throw new Error('Abbinamento TV incompleto.');
  fs.writeFileSync(destination, JSON.stringify(pair.desktop), { mode: 0o600, flag: 'wx' });
  console.log('Abbinamento riuscito. Avvia AnyMine sul PC e sulla TV.');
}

if (require.main === module) {
  try { pairTV(...process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { createPair };
