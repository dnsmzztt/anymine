'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

test('Windows completa la sostituzione e il riavvio dopo che il processo principale è uscito', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anymine prova aggiornamento '));
  t.after(() => fs.rmSync(root, { force: true, recursive: true, maxRetries: 10 }));
  const options = { cwd: root, windowsHide: true, timeout: 80000 };
  const app = path.join(root, 'AnyMine');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'AnyMine.exe'), 'versione precedente');

  // Un programma senza finestre conferma l'avvio come farebbe Electron.
  const source = `
    using System.IO;
    [assembly: System.Reflection.AssemblyInformationalVersion("1.2.3")]
    class Prova {
      static void Main(string[] args) {
        string prefix = "--anymine-update=";
        if (args.Length != 1 || !args[0].StartsWith(prefix)) return;
        string stage = Path.Combine("..", args[0].Substring(prefix.Length));
        File.WriteAllText(Path.Combine(stage, "started"), "1.2.3");
        System.Threading.Thread.Sleep(1000);
      }
    }`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Add-Type -TypeDefinition @'
${source}
'@ -OutputType WindowsApplication -OutputAssembly (Join-Path $PWD 'prova.exe')`], options);

  // Il programma di installazione deve sopravvivere al processo che lo avvia.
  const installer = require.resolve('../desktop/update-installer');
  const helper = path.resolve(__dirname, '../desktop/install-windows.ps1');
  execFileSync(process.execPath, ['-e', `
    const fs = require('node:fs');
    const path = require('node:path');
    const { createInstaller } = require(process.argv[1]);
    const installer = createInstaller(path.resolve('AnyMine/AnyMine.exe'));
    const stage = fs.readdirSync('.').find(name => name.startsWith('.anymine-update-'));
    fs.mkdirSync(path.join(stage, 'AnyMine'));
    fs.copyFileSync('prova.exe', path.join(stage, 'AnyMine', 'AnyMine.exe'));
    fs.copyFileSync(process.argv[2], path.join(stage, 'install-windows.ps1'));
    installer.start().catch(error => { console.error(error); process.exitCode = 1; });
  `, installer, helper], options);

  const inProgress = () => fs.readdirSync(root).some(name => name.startsWith('.anymine-update-'));
  for (let i = 0; i < 200 && inProgress(); i++) await wait(100);
  assert.equal(inProgress(), false, 'Installazione incompleta');
  assert.deepEqual(fs.readFileSync(path.join(app, 'AnyMine.exe')), fs.readFileSync(path.join(root, 'prova.exe')));
});
