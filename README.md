# AnyMine

> **Progetto indipendente di studio, senza scopo di lucro.** AnyMine consulta cataloghi di terzi. L’autore del progetto non rivendica diritti sui cataloghi o sulle opere che vi compaiono. Usa l’app solo con fonti autorizzate e contenuti che hai il diritto di guardare o scaricare. [Diritti, fonti e segnalazioni](AVVISO.md)

AnyMine riunisce anime, film e serie TV su macOS e Windows. La Home combina le uscite e la classifica del giorno. Ogni sezione ha la propria riga **Continua a guardare**. La ricerca riunisce le fonti e conserva i risultati disponibili anche se una fonte è temporaneamente offline.

- **Anime** usa AnimeUnity e AnimeSaturn. Puoi scaricare episodi e guardarli offline.
- **Film** e **Serie TV** usano solo StreamingCommunity per impostazione predefinita. L’aggiornamento conserva le preferenze esistenti.
- **Novità serie TV** mostra in Home e in Serie TV i titoli aggiunti di recente da StreamingCommunity.
- **Apri file** associa un video del dispositivo al film o alla puntata selezionata. Il progresso resta salvato. Al riavvio devi selezionare di nuovo il file.

### Indirizzi delle fonti desktop

Su Windows e macOS AnyMine verifica Cloudflare all'avvio e usa il suo servizio DNS su HTTPS per risolvere i nomi dei server delle fonti, delle immagini e dei video. Cloudflare riceve i nomi dei domini richiesti. Se la verifica fallisce o supera 1,5 secondi, l'app può usare il DNS di sistema. Non occorre modificare le impostazioni del computer o del router. La configurazione è interna all'app desktop e non si trasferisce alla TV con la libreria.

In **Fonti** scegli un servizio per vedere il dominio in uso, gli indirizzi di riserva e l’esito dell’ultimo controllo. **Verifica** riprova la fonte selezionata. **Aggiorna elenco** controlla tutte le fonti. Per aggiungere un dominio personale inserisci il suo indirizzo HTTPS e scegli **Verifica e usa**. Gli indirizzi manuali restano salvati anche quando cambia la lista condivisa.

Per eliminare un vecchio indirizzo, premi il **cestino** sulla sua riga e conferma con **Rimuovi**. Puoi togliere anche le riserve incluse nell’app o ricevute da GitHub. Se l’indirizzo è in uso o è l’unico rimasto, scegli prima **Usa** su un’altra riga oppure aggiungi un indirizzo valido. La rimozione vale solo sul dispositivo. AnyMine conserva il dominio tra le esclusioni locali e lo ignora anche dopo un riavvio, un aggiornamento dell’elenco o un reindirizzamento. Per riattivarlo inseriscilo di nuovo e scegli **Verifica e usa**.

Con l’app aperta AnyMine controlla le fonti attive di Film e Serie TV ogni 15 minuti e al ritorno della connessione. All’avvio e ogni 4 ore controlla anche le fonti Anime e StreamingCommunity. Se una ricerca o una scheda riceve un errore di rete o del server, AnyMine prova le riserve e consulta anche [l’elenco condiviso](https://github.com/dnsmzztt/anymine/blob/main/source-pools.json). Dopo un cambio di dominio verificato, ripete la richiesta una sola volta. Un rifiuto di accesso o una ricerca senza risultati non avvia il cambio.

Il [controllo su GitHub](https://github.com/dnsmzztt/anymine/actions/workflows/refresh-source-pools.yml) è pianificato ogni 15 minuti. Controlla il primo indirizzo di ogni servizio. Se il risultato è inconcludente, esamina anche le riserve e, per Eurostreaming, il feed RSS pubblico. Se non può verificare lo spostamento, conserva la lista. Prima di proporre un nuovo dominio richiede due reindirizzamenti permanenti concordi a distanza di 15 secondi e verifica che la home e la sezione del catalogo abbiano titoli in comune. Il processo di pubblicazione può modificare solo `source-pools.json`. Per mantenere la compatibilità con la 1.2.2, l’elenco non accetta nuovi suffissi del nome abbreviato `evrstrmng`. Dalla 1.2.3 AnyMine può verificarli direttamente sul dispositivo.

Un reindirizzamento propone solo un nuovo dominio della stessa fonte. AnyMine controlla il catalogo prima di usarlo. Anche quando GitHub non può verificare il dominio, ogni app può seguire e confermare i reindirizzamenti. Dalla 1.2.4 riconosce inoltre la vecchia home di Eurostreaming che indica un nuovo indirizzo canonico, se almeno due schede puntano a quel dominio e ricompaiono sul nuovo catalogo. Il cambio resta sul dispositivo. Se tutti gli indirizzi sono irraggiungibili e manca un reindirizzamento valido, occorre aggiungere un indirizzo in **Fonti** oppure aggiornare una volta l’elenco condiviso su GitHub. Gli utenti ricevono la lista senza reinstallare l’app.

### Schede e riproduzione

Le scelte in **Fonti** valgono per la Home, la ricerca, le schede, le notifiche dei nuovi episodi e la riproduzione. Eurostreaming è disattivato per impostazione predefinita. Puoi riattivarlo da **Fonti → Eurostreaming → Serie TV**. Se disattivi tutte le fonti di una sezione, i preferiti, la cronologia e i file locali restano disponibili.

Dalla 1.2.4, quando la home di Eurostreaming offre l’elenco A–Z, AnyMine legge le due pagine pubbliche alla prima ricerca. Cerca sul dispositivo tra i titoli dell’elenco e conserva l’indice in memoria per un’ora. Una richiesta successiva ricrea l’indice se il dominio è cambiato o se l’ora è trascorsa. Se manca una pagina, AnyMine segnala che l’elenco è incompleto. L’elenco non fornisce locandine per tutte le serie. Se hai attivato anche StreamingCommunity, quella fonte continua a ricevere le sue ricerche.

Se attivi entrambe le fonti TV, puoi scegliere quale provare per prima con **Inverti**. Con **Tutte le fonti**, AnyMine può passare alla seconda se la prima non risponde. Il filtro del catalogo permette di limitare temporaneamente la scelta a una sola fonte. Il controllo delle fonti Anime resta ogni quattro ore.

I titoli della fonte precedente restano in libreria, con preferiti e progressi. Alla prima apertura AnyMine cerca una corrispondenza per titolo, tipo e anno nel nuovo catalogo. I file già scaricati restano disponibili offline.

La ricerca e le righe della Home aprono una pagina completa per ogni film e serie. **Indietro** ripristina i risultati. Per una serie puoi scegliere stagione e puntata o riprendere da dove eri rimasto.

Anime, Film e Serie TV usano lo stesso player, anche con **Apri file**. Puoi regolare il volume e la velocità, spostarti nella barra di avanzamento e passare a schermo intero. Usa **Spazio** per la pausa, **←** e **→** per saltare 10 secondi, **M** per l’audio e **F** per lo schermo intero. Nell’app desktop **↑** e **↓** regolano il volume (l’app lo ricorda per i video riprodotti nella pagina) e il doppio clic sul video attiva lo schermo intero. **P** e **N** passano all’episodio precedente e successivo, i numeri da **0** a **9** saltano a un punto del video e **I** apre il video in una finestra sempre visibile, quando la fonte lo permette. Il video può richiedere il contesto della fonte. In questo caso il processo desktop lo gestisce in una sessione isolata e nell’area di visione mostra solo il video, con i comandi di AnyMine. Se nessuna fonte fornisce un video compatibile, l’app segnala che il video non è disponibile.

### Libreria condivisa

Premi il **cuore** sul banner, sulla copertina o nella scheda per aggiungere o rimuovere un preferito. Il cuore pieno indica un titolo salvato. Anime, Film e Serie TV mostrano una riga **Preferiti** quando hai salvato almeno un titolo della sezione. Il cuore nella barra in alto apre la raccolta completa, divisa per categoria.

In **Continua a guardare**, la **×** nasconde un titolo dalla Home e dalla sua sezione. La cronologia conserva il punto di ripresa e la scheda torna nella riga quando riprendi la visione. La **✓** segna il film o la puntata come visti. Puoi annullare entrambe le operazioni dall’avviso.

Per eliminare anche il punto di ripresa, usa la **×** nella **Cronologia** del giorno o il menu **⋯** sulla scheda del titolo per azzerare l'intera serie. Dal menu della singola puntata puoi segnarla come vista, da vedere o segnare tutte le precedenti fino a quella. Per le stagioni con più di 24 puntate puoi usare **Vai all’episodio**.

La cronologia, le statistiche degli ultimi sette giorni e il backup dei preferiti e dei progressi includono le tre sezioni. Restano leggibili anche i backup precedenti. Per le serie TV preferite AnyMine controlla ogni 30 minuti se il catalogo ha pubblicato nuove puntate. Il primo controllo serve come riferimento e non invia notifiche per gli episodi già disponibili.

## Passaggio ad AnyMine 1.0.0

- **Mac con AnyMine 0.7.0 o 0.7.1**. Le versioni pubbliche verificano il vecchio identificativo e non possono installare la 1.0.0 dal pulsante. Chiudi l’app, scarica una volta lo [ZIP per il tuo Mac](https://github.com/dnsmzztt/anymine/releases/tag/v1.0.0) e sostituisci `AnyMine.app`. Dalla 1.0.0 puoi usare di nuovo il pulsante Aggiornamenti.
- **Windows con AnyMine 0.7.0 o 0.7.1**. Apri **Aggiornamenti di AnyMine**, poi **Scarica** e **Installa e riavvia**.
- **Versioni desktop precedenti alla 0.7.0**. Scarica una volta lo ZIP per il tuo sistema.

Al primo avvio AnyMine importa nel nuovo profilo la libreria e le preferenze esistenti e sposta i download interni. I volumi esterni vengono riconosciuti quando li ricolleghi. Il profilo di prova AnyMine Preview resta separato.

## Desktop macOS

Su macOS 13 o successivo scarica lo ZIP **macOS-arm64** per Apple Silicon o **macOS-x64** per Intel dalla [release di AnyMine](https://github.com/dnsmzztt/anymine/releases/latest), estrailo e trascina `AnyMine.app` in Applicazioni. Il pacchetto ha una firma ad hoc e non è notarizzato da Apple. macOS potrebbe bloccarne l'apertura. Puoi anche creare l'app dai sorgenti seguendo i passaggi qui sotto.

L'app include Electron e non richiede Node.js per l'uso. Premi **⌘F** per cercare un titolo. Alla chiusura dell'ultima finestra AnyMine salva i progressi ed esce, liberando la porta locale `127.0.0.1:18787`.

Per creare la build su un Mac con macOS 13 o successivo, installa gli strumenti da riga di comando di Xcode e Node.js 22.12 o successivo con npm. Dal terminale nella cartella del progetto esegui

```sh
npm ci
npm run build:mac
open dist/AnyMine.app
```

La build locale crea `dist/AnyMine.app` per l’architettura del Mac, anche se Node.js gira con Rosetta. Il profilo si trova in `~/Library/Application Support/AnyMine`.

Per preparare la versione Intel su Apple Silicon esegui `npm run build:mac-x64`. Otterrai `dist/AnyMine-<versione>-macOS-x64.zip`. Su un Mac Intel, `npm run build:mac-arm64` produce `dist/AnyMine-<versione>-macOS-arm64.zip`. La build controlla versione e architettura di Electron e scarica il runtime richiesto solo se quello locale non corrisponde. Verifica anche la firma e l’architettura dell’app estratta dallo ZIP in una cartella temporanea. In `dist` resta una sola app avviabile.

## Desktop Windows

Scarica lo ZIP per Windows dalla [release di AnyMine](https://github.com/dnsmzztt/anymine/releases/latest), estrai tutta la cartella e apri `AnyMine.exe`. L’app include il proprio runtime e gestisce il servizio su `127.0.0.1:18787` per tutta la durata della finestra.

## Aggiornamenti desktop

AnyMine cerca automaticamente l'ultima release stabile di GitHub all’avvio e ogni quattro ore. Il controllo non richiede un account GitHub.

1. Dalla Home premi **Aggiornamenti di AnyMine** accanto a **Fonti**. Il pulsante si evidenzia quando è disponibile un aggiornamento.
2. Scegli **Scarica**. Puoi chiudere il pannello durante il download. AnyMine verifica la dimensione, l’impronta SHA-256 e la versione del pacchetto per il tuo computer.
3. Premi **Installa e riavvia** quando vuoi chiudere l’app e passare alla versione nuova. Se scegli **Più tardi**, il pacchetto resta disponibile fino alla chiusura dell’app.

Tieni l’app in una posizione scrivibile. Su Windows conserva la cartella `AnyMine` dello ZIP separata dagli altri file. Su Mac sposta `AnyMine.app` in Applicazioni prima di aprirla. Preferiti e progressi sono nel profilo utente, fuori dalla cartella del programma. Il pulsante compare solo nelle app desktop distribuite.

**Se su Windows ricompare «Il sistema non ha avviato l’installazione»** dopo ogni clic, chiudi AnyMine e scarica lo ZIP Windows x64 dall’[ultima release](https://github.com/dnsmzztt/anymine/releases/latest). Estrai tutta la cartella `AnyMine` in una posizione nuova e apri il nuovo `AnyMine.exe`. Se usi un collegamento, aggiornalo. L’installazione manuale serve una volta perché è la versione già aperta ad avviare l’aggiornamento. La correzione è inclusa dalla 1.2.7.

## Sviluppare su Windows e macOS

Installa Git e Node.js 22.12 o successivo con npm. Apri un terminale nella cartella in cui vuoi tenere il progetto ed esegui

```powershell
git clone https://github.com/dnsmzztt/anymine.git
cd anymine
npm ci
npm run desktop
```

Il frontend è in `public/`, le integrazioni delle fonti in `sources.js` e `source-domains.js`, il server in `server.js` e la persistenza in `store.js`. L’avvio e la build desktop si trovano in `desktop/`.

Per riprendere su un PC dove hai già clonato il progetto, salva e pubblica prima le modifiche dal PC su cui hai lavorato. Nell’altro clone esegui `git pull --ff-only` con la copia di lavoro pulita, poi `npm ci` se sono cambiate le dipendenze.

Per lavorare sull’interfaccia senza contattare le fonti usa i titoli inventati della demo. `npm run demo` apre la versione desktop su `http://127.0.0.1:18990`. Con `npm run demo:android` vedi la pagina del telefono. Aggiungi `?tv=1` all’indirizzo per simulare il catalogo completo di Google TV in una finestra da 960 × 540. La variabile `ANYMINE_DEMO_VIDEO` indica un file MP4 da usare nel player.

Per verificare le modifiche esegui `npm test` su entrambi i sistemi. Su Mac, dopo la build, `npm run test:desktop:layout` controlla la navigazione, le classifiche e i menu offline. La build opzionale `npm run build:preview:mac` usa il profilo separato e crea `dist/preview/AnyMine.app` con i contenuti dimostrativi. Puoi creare la versione Windows anche da macOS. In questo caso il comando scarica e verifica il runtime Windows x64 senza sostituire quello per Mac.

```powershell
npm run build:windows
```

Trovi l’eseguibile in `dist/AnyMine/AnyMine.exe`. Per distribuirlo, comprimi l’intera cartella `dist/AnyMine/` insieme a DLL, licenze e risorse.

`npm run test:desktop:player` usa il video sintetico di 45 secondi incluso nel progetto e un profilo temporaneo. Controlla la riproduzione, i comandi, i caratteri e la riapertura della finestra. Su Mac mostra la finestra per provare anche lo schermo intero e, se disponibile, il Picture-in-Picture.

### Pubblicare aggiornamenti

Usa una versione numerica `X.Y.Z` nei file npm, nelle build e nel tag `vX.Y.Z`. Su Apple Silicon usa questi comandi per preparare i tre archivi. La build Intel crea e verifica direttamente il suo ZIP.

```sh
npm run build:mac-arm64
npm run build:mac-x64
npm run build:windows
version=$(node -p "require('./package.json').version")
cd dist
ditto -c -k --norsrc --keepParent AnyMine.app "AnyMine-${version}-macOS-arm64.zip"
zip -q -X -r "AnyMine-${version}-Windows-x64.zip" AnyMine -x '*/.DS_Store' '*/._*'
```

In alternativa, puoi compilare Windows sul PC e avviare le due build Mac con `gh workflow run build-macos.yml --ref main -f runner=macos-26-intel -f commit="$(git rev-parse HEAD)"`. Il Mac selezionato prova il player, crea entrambi gli archivi e li verifica con il programma di aggiornamento. Per provare il player anche su Apple Silicon ripeti il comando con `runner=macos-15` oppure `runner=macos-26`. Usa lo stesso commit per tutte le piattaforme e confronta le impronte SHA-256.

Per una release completa, allega i tre archivi e l’APK Google TV firmato alla stessa release di `dnsmzztt/anymine` e pubblicala come **Latest** dopo aver controllato gli hash. Il client seleziona il nome esatto per sistema e architettura e usa il campo `digest` di GitHub. Le bozze, le prerelease e le versioni già installate o più vecchie non vengono proposte.

Per una correzione solo TV, pubblica con `--latest=false` e aggiorna il link all’APK qui sotto. Tutte le app consultano la stessa release **Latest**, che deve mantenere i pacchetti per Windows e macOS. Le release solo TV si installano manualmente.

## Android e Google TV

Per Google TV e Android TV scarica [AnyMine 1.2.11 per Google TV](https://github.com/dnsmzztt/anymine/releases/download/v1.2.11/AnyMine-1.2.11-GoogleTV.apk). Se usi già la 1.2.9 o la 1.2.10 pubblica, puoi aggiornare direttamente dall’app. Lascia installata la versione precedente e scegli **Aggiorna** quando Android lo propone per conservare i tuoi dati.

L’edizione TV pubblica (`it.anymine.googletv`) si installa separatamente dalla 0.7.1 e dalla copia di prova (`it.anymine.tv`). Preferiti, progressi, download e abbinamenti restano nella copia precedente. Conservala se ti servono quei dati. Il pulsante di aggiornamento cerca l’APK Google TV nelle release complete e verifica versione e firma.

Su telefoni e tablet l’ultima versione pubblica resta [AnyMine 0.7.1](https://github.com/dnsmzztt/anymine/releases/tag/v0.7.1).

I sorgenti Android usano il nuovo identificativo `it.anymine.app`. Un APK con questo identificativo si installerà come app separata anche con la stessa firma. Tieni installata la 0.7.1 per conservare i suoi dati e i video offline. Android impedisce alla nuova app di leggere il profilo privato della precedente.

AnyMine per Android 7 o successivo usa [Node per Android](https://github.com/nodejs-mobile/nodejs-mobile). Il server locale ascolta su `127.0.0.1` e richiede una chiave generata a ogni avvio. Per installare la nuova build su Google TV o Android TV puoi usare `adb install -r app-release.apk`.

Su telefoni e tablet resta la pagina Anime. Su Google TV e Android TV trovi **Home, Anime, Film e Serie TV** con la stessa ricerca e le stesse sezioni del desktop. Per Film e Serie TV il lettore online supporta StreamingCommunity. Usa una WebView aggiornata per riprodurre il video in una vista separata. **Apri file** richiede un selettore di video installato sulla TV.

- Le frecce passano da un titolo all’altro e ogni riga ricorda la posizione. **OK** premuto a lungo apre le altre azioni, come **Segna come visto** o **Preferiti**.
- In **Continua a guardare**, quando rimuovi un titolo la selezione passa al successivo senza tornare in cima. Se rimuovi l’ultimo a destra, passa al precedente. Se svuoti la fila, passa alla sezione successiva disponibile.
- In **Cerca**, scrivi almeno due caratteri. Dalla prima fila di lettere premi **↑** per entrare nei suggerimenti. Usa **← →** per scorrerli e **OK** per aprire il titolo. **↓** torna all’ultimo tasto. Puoi anche scegliere **Tutti i risultati** o **Tastiera di sistema**.
- Il video parte a tutto schermo. **OK** mette in pausa. Premi **↓** per selezionare la barra di avanzamento, poi **←** o **→** per spostarti di 10 secondi. Tieni premuta la freccia per scorrere più velocemente e rilasciala per andare al punto indicato. Un altro **↓** raggiunge i pulsanti, **↑** torna dai pulsanti alla barra ed **Episodi** apre l’elenco.
- **Indietro** nasconde prima i comandi, poi torna alla scheda e alla Home.

I download continuano anche con lo schermo spento, con una notifica di avanzamento. Con **Cambia cartella** scegli la memoria del dispositivo o una chiavetta o un disco USB collegato. Android dà all'app una cartella propria su ogni disco: i download stanno in `Android/data/it.anymine.app/files/AnyMine-downloads` e vengono cancellati se disinstalli l'app.

Per creare l'APK servono il JDK 17, l'SDK Android con la piattaforma 35, l'NDK 27.0.12077973 e CMake. Scrivi i percorsi in `android/local.properties`:

```properties
sdk.dir=/percorso/android-sdk
cmake.dir=/percorso/cmake
```

Poi esegui

```sh
npm run build:android
```

Il primo comando scarica Node per Android (circa 57 MB) e ne verifica l'impronta. L'APK firmato si trova in `android/app/build/outputs/apk/release/app-release.apk` e prende la versione da `package.json`. La chiave di firma non sta nel repository: la build la legge da `~/.anymine/android/signing.properties` (con `storeFile`, `storePassword`, `keyAlias`, `keyPassword`) o dal file indicato in `ANYMINE_ANDROID_SIGNING`. Usa sempre la stessa chiave: Android installa un aggiornamento solo se è firmato come la versione già presente. Senza la chiave originale la build di rilascio si interrompe.

Per compilare l’edizione pubblica Google TV usa `node android/fetch-node.js` e poi, nella cartella `android/`, `./gradlew :app:assembleRelease -PtvRelease`. La configurazione della firma TV segue lo stesso formato in `~/.anymine/google-tv/signing.properties` oppure `ANYMINE_TV_SIGNING`. Con `-PtvRelease -PunsignedTv` la compilazione produce un APK intermedio da firmare localmente. Prima di pubblicare verifica la firma e il nome `AnyMine-<versione>-GoogleTV.apk`. Conserva una copia privata della chiave e della configurazione fuori dal repository.

Puoi avviare la compilazione da GitHub Actions con `gh workflow run build-google-tv.yml --ref main`. L’archivio `google-tv` contiene l’APK intermedio e la sua impronta SHA-256. Verifica l’impronta, firma l’APK sul PC e confronta il certificato con quello dell’ultima edizione TV pubblica prima di caricare il file firmato.

### Abbinare il PC alla TV per la prova locale

L’abbinamento tramite ADB richiede la versione TV di prova. L’APK pubblico non consente l’accesso di debug ai dati dell’app. La versione di prova TV si compila da `android/` con `./gradlew :app:assembleDebug -PtvDebug` e usa il pacchetto separato `it.anymine.tv`. Per gli aggiornamenti di questa copia conserva la stessa chiave di debug.

Con AnyMine chiusa su entrambi i dispositivi, installa la build di prova e autorizza il PC tramite ADB. Dal progetto esegui il comando seguente con l’indirizzo della TV, l’identificativo restituito da `adb devices` e il percorso assoluto della cartella `library` del profilo AnyMine su PC. Occorrono OpenSSL e ADB nel PATH oppure i percorsi degli eseguibili nelle variabili `OPENSSL` e `ADB`.

```sh
node scripts/pair-tv.js IP_TV DISPOSITIVO_ADB CARTELLA_LIBRERIA_PC
```

Il primo collegamento unisce i preferiti, i progressi e i titoli nascosti da **Continua a guardare** per Anime, Film e Serie TV. Poi si propagano anche le rimozioni. Se un episodio è cambiato su entrambi i dispositivi, prevale il salvataggio più recente. Video scaricati e impostazioni restano locali.

Con una delle due copie ancora alla prima versione di prova si sincronizzano solo gli Anime. Aggiornando entrambe le copie, l’abbinamento resta valido. La prima sincronizzazione completa importa anche la libreria Film e Serie TV del profilo desktop. Il file `catalog.json` nella cartella della libreria permette alla TV di ritrovarla anche quando la porta locale della WebView cambia.

Con entrambe le app aperte sulla stessa rete, il PC contatta la TV ogni 10 secondi. In **Preferiti** compare lo stato del collegamento. Se un dispositivo è spento, i dati si riallineano alla riconnessione. Il debug wireless si può disattivare dopo l’abbinamento.

Solo la TV abbinata apre un servizio HTTPS dedicato sulla porta 18791. Entrambi i dispositivi verificano il certificato dell’altro. Il file privato `tv-pair.json` in ciascuna libreria contiene una chiave personale. Non condividerlo. Se il router cambia indirizzo alla TV, aggiorna il campo `host` in quel file sul PC con l’app chiusa. Per scollegare i dispositivi rimuovi i rispettivi file `tv-pair.json` con le app chiuse.

## Versione web

Con Node installato, esegui `node server.js` e apri [AnyMine in locale](http://localhost:8787). La versione web include la sezione Anime. Il server web usa la cartella `data` del progetto. L’app desktop usa la cartella `library` nel profilo applicativo di AnyMine. Puoi scegliere una cartella dati con la variabile d’ambiente `ANYMINE_DATA_DIR`.

## Download e visione offline

Nella sezione Anime puoi scaricare gli episodi dal menu **⋯** di ogni episodio. **Scarica** prende quell'episodio, **Scarica 3 episodi da qui** anche i due successivi. Un'icona sulla riga indica gli episodi scaricati, in coda o con un errore. Gli episodi scaricati si riproducono dal disco anche senza rete, con gli stessi marcatori di sigle e recap.

Per **Film** e **Serie TV**, **Scarica** compare nel player quando la fonte offre un flusso pubblico MP4 o HLS compatibile. Le riproduzioni legate a una sessione della fonte non offrono questa opzione. La coda riparte al termine dello streaming. La scheda preferisce la copia locale e da **Download** puoi avviare un titolo anche senza rete. L’avanzamento automatico si ferma se manca la puntata successiva.

La sezione **Download** mostra lo spazio usato, il limite (10 GB all'inizio) e la cartella. Il pulsante **Libera spazio** elimina in un colpo gli episodi già visti, i download non riusciti o incompleti, oppure tutto; ogni voce dice quanto spazio libera. Con **Cambia cartella** puoi scegliere anche una chiavetta USB o un disco esterno, spostando i download esistenti o lasciandoli dove sono. Se il disco viene scollegato gli episodi restano in elenco come non disponibili e tornano riproducibili quando lo ricolleghi. Mentre guardi un episodio in streaming la coda si ferma, poi riprende da sola. Un download interrotto, anche chiudendo l'app, riparte dal punto raggiunto.

I download stanno nella cartella `downloads` del profilo di AnyMine, fuori dall'app, e sopravvivono agli aggiornamenti. Nella versione web i download sono spenti: si attivano avviando il server con `ANYMINE_DOWNLOADS_DIR` impostata su una cartella del computer che esegue il server. In quel caso la cartella non si può cambiare dalla pagina.

## Comandi della sezione Anime

In Anime, **Ultime uscite → Vedi tutte** apre gli episodi della fonte selezionata. Su AnimeUnity puoi caricare le pagine precedenti con **Carica altre uscite**. Su AnimeSaturn trovi gli episodi del feed RSS. Seleziona una copertina per aprire la puntata nell’edizione indicata. **Aggiorna** ricarica le uscite più recenti.

**Continua a guardare** raccoglie in Home le serie di entrambe le fonti con l’ultima puntata lasciata a metà. Quando finisci una puntata, la scheda passa da sola alla successiva con l’etichetta **Prossimo**. La serie esce dalla riga solo quando l’hai completata. Passando sopra una scheda puoi segnare la puntata come vista oppure toglierla dalla riga. In entrambi i casi l’avviso offre **Annulla**. Una serie tolta ricompare se la guardi di nuovo. Per i salvataggi più vecchi, AnyMine recupera il titolo dai preferiti o dal catalogo in Home.

AnyMine distingue sempre due tipi di progresso. Il progresso dell’episodio è una linea sotto l’immagine, accompagnata dai minuti che mancano alla fine. Il progresso della serie è una barra viola con un segmento per episodio, accompagnata dalla percentuale. La percentuale si riferisce quindi sempre alla serie.

Nella pagina di una serie, il pulsante ⋯ accanto a un episodio, o il clic destro, permette di segnarlo come visto o da vedere e di segnare come visti tutti gli episodi fino a quello.

La **Cronologia** raggruppa per giorno le serie che hai guardato, con gli episodi visti e il completamento della serie. Puoi cercare una serie e filtrare quelle in corso o completate. In alto trovi il tempo di visione e gli episodi degli ultimi 7 giorni, oltre alle serie completate. Dal menu ⋯ puoi esportare un backup di preferiti e progressi, importarlo su un altro computer o cancellare la cronologia. L’importazione unisce i dati e mantiene, per ogni episodio, il progresso più recente.

Quando una serie nei preferiti ha un episodio nuovo, su **Preferiti** compare un pallino rosso e la scheda mostra il numero dell’episodio. L’app desktop invia anche una notifica di sistema. AnyMine controlla le ultime uscite della fonte attiva ogni 30 minuti.

Nelle serie con più di 24 voci, digita il numero in **Vai all’episodio**. Premi Invio per raggiungere la puntata e ancora Invio per riprodurla. Puoi indicare anche una puntata speciale come `4,5` o un numero incluso in un episodio doppio.

Nella libreria puoi spostare il focus con le frecce e aprire un titolo con Invio. Nel player, con il focus sul video, le frecce orizzontali spostano la riproduzione di dieci secondi. Nell’app desktop le frecce verticali regolano il volume e Tab raggiunge i controlli; nella versione web e su Android ci si arriva con la freccia verso il basso. Spazio e K comandano la riproduzione, M l’audio e F il fullscreen. S salta l’intro quando compare il pulsante e N passa all’episodio successivo. Esc torna alla serie. Premi `?` per vedere tutte le scorciatoie.

Sul desktop trovi l’elenco degli episodi accanto al video. Sul telefono in verticale è sotto il player. Ogni riga indica se una puntata è in visione, è stata completata o ha un punto di ripresa. Puoi regolare la velocità dalla barra video e l’avanzamento automatico dal pannello Episodi.

## Sigle e recap

Durante la riproduzione, **Salta recap** e **Salta intro** restano visibili nel tratto corrispondente anche quando scompare la barra del player. Per saltarli automaticamente, apri **Sigle e recap** dal pannello Episodi o in alto a destra a schermo intero e attiva **Salta intro e recap in automatico**.

Con **Avanzamento automatico** attivo, all’inizio dell’outro parte un conto alla rovescia di 8 secondi. Premi **Prossima puntata** per passare subito alla successiva oppure **Resta** per guardare anche le scene dopo la sigla. La pausa ferma il conto. Se vai oltre la fine dell’outro, il timer scompare e la riproduzione continua fino alla fine della puntata. Se la sigla non è identificata, il conto parte negli ultimi 8 secondi del video. Sull’ultima puntata **Salta outro** porta alla fine della sigla.

Per le serie TV puoi impostare manualmente i tempi o usare il salto dell’intro di 90 secondi. Il conto alla rovescia usa l’outro quando è noto. La ricerca tramite AniSkip e la scelta fra doppiaggio e sottotitoli dipendono dai dati disponibili nella sezione Anime.

Per gli Anime, AnyMine usa prima i tempi dell’episodio forniti dalla fonte. Per cercare quelli mancanti su [AniSkip](https://api.aniskip.com/docs) invia l’ID MyAnimeList della serie, il numero dell’episodio e la durata del video. Puoi disattivare la ricerca in **Sigle e recap**. Se manca il tempo dell’intro puoi avanzare manualmente di 90 secondi con **Salta intro · +1:30**.

Per una serie senza tempi precisi puoi indicare l’inizio e la fine dell’intro o del recap e dell’outro in **Sigle e recap**. Inserisci il minuto e il secondo della puntata oppure usa **Qui** nel punto desiderato. Ad esempio, se la sigla va da `21:00` a `22:30` e poi la storia continua, inserisci entrambi i tempi. Se la sigla arriva fino alla fine del video basta **Inizio outro**. AnyMine salva questi tempi sul dispositivo e li usa solo per completare quelli mancanti in puntate della stessa edizione con durata simile.

## Verifica dei progressi

Le icone vengono da [Tabler Icons](https://tabler.io/icons) (licenza MIT). Dopo aver aggiunto un nome in `scripts/build-icons.js`, esegui `npm run icons` per rigenerare `public/icons.svg`.

Esegui `npm test` per verificare anche la selezione dei tempi delle sigle e il conto alla rovescia, oltre ai feed delle uscite, ai domini delle fonti, alla lettura dei dati precedenti e all’ordine dei salvataggi.
