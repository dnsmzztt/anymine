'use strict';

/* global api, refreshProgressViews */

// Su Windows la libreria Film e Serie TV esiste già nel profilo Chromium.
// Invia solo i campi esportabili, senza percorsi dei file o indirizzi video.
(() => {
  const key = 'anymine:catalog-sync:v1';
  const snapshot = () => ({ favorites: window.anyCatalog.exportData(), progress: window.anyProgress.exportData() });
  let base = null, active = false, applying = false, pending, again = false, retry;

  function remember(data) {
    base = data;
    try { localStorage.setItem(key, JSON.stringify(base)); }
    catch {
      // Se il profilo è pieno, al riavvio è più sicuro riunire i dati.
      try { localStorage.removeItem(key); } catch { /* Il profilo è in sola lettura. */ }
    }
  }

  async function send() {
    const catalog = snapshot();
    const next = await api('/api/library-catalog', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base, catalog }), keepalive: document.hidden,
    });
    if (!Array.isArray(next.favorites) || !Array.isArray(next.progress)) throw new Error('Libreria incompleta');
    // Un clic o un salvataggio durante la richiesta ha la precedenza.
    if (JSON.stringify(catalog) !== JSON.stringify(snapshot())) {
      remember(catalog);
      again = true;
      return;
    }
    const favorites = JSON.stringify(catalog.favorites) !== JSON.stringify(next.favorites);
    const progress = JSON.stringify(catalog.progress) !== JSON.stringify(next.progress);
    applying = true;
    try {
      if (progress) window.anyProgress.replaceData(next.progress);
      if (favorites) window.anyCatalog.replaceData(next.favorites);
      remember(snapshot());
      if (progress) refreshProgressViews();
    } finally { applying = false; }
  }

  function refresh() {
    if (!active || applying) return;
    if (pending) { again = true; return pending; }
    clearTimeout(retry);
    pending = (async () => {
      do { again = false; await send(); } while (again);
    })().catch(error => {
      retry = setTimeout(changed, 5000);
      throw error;
    }).finally(() => { pending = null; });
    return pending;
  }

  function changed() {
    // La copia locale resta valida anche se il servizio è momentaneamente occupato.
    refresh()?.catch(() => {});
  }

  function start() {
    if (active) return;
    active = true;
    try {
      const last = JSON.parse(localStorage.getItem(key));
      // Se un archivio è mancante o illeggibile, riunisci solo quella parte.
      // Una lista vuota salvata esplicitamente resta una rimozione volontaria.
      if (Array.isArray(last?.favorites) && Array.isArray(last?.progress)) {
        base = {
          favorites: window.anyCatalog.restoredFavorites ? last.favorites : [],
          progress: window.anyProgress.restoredProgress ? last.progress : [],
        };
      }
    } catch { /* Primo avvio con questa origine. */ }
    document.addEventListener('anymine:favorites-changed', changed);
    document.addEventListener('visibilitychange', changed);
    changed();
  }

  window.anyCatalogSync = { start, changed, refresh };
})();
