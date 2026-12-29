'use strict';

// Su queste combinazioni il secondo ingresso può bloccarsi dopo l'uscita
// dal video HTML. Mantieni il lettore nello stesso spazio di macOS.
function useSimpleFullscreen(runtime = process) {
  if (runtime.platform !== 'darwin') return false;
  const major = runtime.getSystemVersion?.().split('.')[0];
  return (runtime.arch === 'x64' && major === '26') || (runtime.arch === 'arm64' && major === '15');
}

function isFullscreen(win) {
  return win.isFullScreen() || !!win.isSimpleFullScreen?.();
}

// Con il ridimensionamento HTML automatico disabilitato, Electron continua
// a segnalare l'ingresso e l'uscita dal video. Muoviamo solo la finestra
// che il video ha portato a schermo intero.
function attachHtmlFullscreen(win, simple = useSimpleFullscreen()) {
  if (!simple) return;
  const set = createPlayerFullscreen(win, () => {}, true);
  win.on('enter-html-full-screen', () => set(true));
  win.on('leave-html-full-screen', () => set(false));
}

// La finestra può essere già a schermo intero prima dell'apertura del player.
// In tal caso cambia solo l'interfaccia, senza uscire dallo spazio di macOS.
function createPlayerFullscreen(win, onChange, simple = useSimpleFullscreen()) {
  let requested = false;
  let owned = false;
  let pending = null;

  function reconcile(fullscreen) {
    if (win.isDestroyed()) return;
    if (requested ? !fullscreen : owned && fullscreen) {
      if (simple) {
        // Questa modalità è sincrona e non invia gli eventi del cambio di spazio.
        win.setSimpleFullScreen(requested);
        requested = win.isSimpleFullScreen();
        owned = requested;
        onChange(requested);
        return;
      }
      // Su Windows l'evento può arrivare dentro setFullScreen. Su macOS
      // attendiamo l'evento prima di avviare un'eventuale transizione inversa.
      pending = requested;
      owned = true;
      win.setFullScreen(requested);
      return;
    }
    if (!requested) owned = false;
    onChange(requested);
  }

  win.on('enter-full-screen', () => {
    if (pending !== true) return; // Il pulsante verde non attiva da solo il player.
    pending = null;
    reconcile(true);
  });
  win.on('leave-full-screen', () => {
    if (pending === null && requested) requested = false; // Uscita manuale.
    else if (pending !== false) return;
    pending = null;
    owned = false;
    reconcile(false);
  });

  return function setFullscreen(enabled) {
    if (win.isDestroyed()) return false;
    if (requested === enabled) return requested;
    requested = enabled;
    if (pending === null) reconcile(isFullscreen(win));
    return requested;
  };
}

module.exports = { createPlayerFullscreen, isFullscreen, useSimpleFullscreen, attachHtmlFullscreen };
