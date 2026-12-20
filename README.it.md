<p align="right"><a href="README.md">English</a> · <strong>Italiano</strong></p>

Ramo sperimentale: la **parola di attivazione Filow** è disattivata per
impostazione predefinita. Le Impostazioni offrono l'avviso sui modelli ufficiali
(35,3 MB), cinque registrazioni da accettare o ripetere, addestramento, prova dal
vivo, riaddestramento ed eliminazione. Strict richiede entrambi i rilevatori locali;
Balanced è predefinito; Sensitive usa solo il modello personale. L'indicatore di
ascolto resta visibile con un comando per disattivare con un clic. Pausa, occhio
chiuso, sessioni e presentazioni interrompono l'ascolto. La frase non interrompe
la voce e non apre finestre per domande successive. L'audio resta in memoria,
tranne le cinque registrazioni nel profilo dell'app. Il comando di eliminazione
rimuove registrazioni e modello personale. Vedi [prove e limiti](docs/okfilow/WAKE-WORD.md).
Di’ **Filow** da solo. Puoi anche dire OK Filow o Hey Filow. I profili esistenti mantengono la frase precedente finché non registri cinque nuovi esempi e ripeti l’addestramento. Dopo il nuovo addestramento, Filow elimina le vecchie registrazioni. Se le cinque registrazioni non superano la verifica del solo nome in modalità Balanced o Strict, le Impostazioni richiedono automaticamente OK Filow per quella sensibilità. Disattiva **Consenti Filow da solo** per richiedere OK o Hey prima del nome.

Il riaddestramento ora include esempi numerici di frasi simili ma diverse dalla
frase di attivazione. Puoi registrare anche due frasi negative facoltative, salvate
nello stesso profilo e rimosse dal pulsante di eliminazione. Dopo l'addestramento,
le Impostazioni riproducono le cinque prove e le frasi negative attraverso entrambi
i rilevatori e mostrano "Riconosciute N su 5". Per attivare servono almeno quattro
prove riconosciute e nessuna frase negativa accettata nella sensibilità scelta.
È una verifica sui dati di addestramento, non su nuove frasi. Il ramo non raggiunge
ancora gli obiettivi di false attivazioni e consumo CPU dell'intera app.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="brand/png/filow-primary-light.png" />
    <img src="brand/png/filow-primary-dark.png" width="520" alt="Filow" />
  </picture>
</p>

<p align="center"><strong>Parla liberamente. Resta sul punto.</strong><br/>
Filow è un compagno di parola dal vivo: ti ascolta mentre presenti, spunta i tuoi punti man mano che li tratti e ti mostra quelli che hai saltato. Non è un teleprompter che scorre.</p>

<p align="center">
  <a href="https://github.com/stefandsl/filow/releases/latest"><img alt="Ultima release" src="https://img.shields.io/github/v/release/stefandsl/filow?display_name=tag&label=download&color=FFB600" /></a>
  <a href=".github/workflows/desktop.yml"><img alt="Build desktop" src="https://img.shields.io/github/actions/workflow/status/stefandsl/filow/desktop.yml?label=build" /></a>
  <img alt="Piattaforme" src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-desktop-08090B" />
  <img alt="Mirror sul telefono" src="https://img.shields.io/badge/Android%20%7C%20iOS-phone%20mirror-08090B" />
  <img alt="PowerPoint" src="https://img.shields.io/badge/PowerPoint-add--in-b7472a" />
  <img alt="Lingue" src="https://img.shields.io/badge/UI-EN%20%7C%20IT%20%7C%20RU%20%7C%20RO%20%7C%20JA-4ad67a" />
  <a href="LICENSE"><img alt="Licenza" src="https://img.shields.io/badge/license-GPL--3.0-4ad67a" /></a>
</p>

<p align="center"><sub>Software libero, © 2026 Stefan Butnaru (VoidExploit), rilasciato sotto <a href="LICENSE">GNU General Public License v3.0 o successiva</a>. Gli installer precedenti alla v0.9.18 mostrano ancora il testo proprietario (o, fino alla v0.6.0, MIT) nella pagina della licenza; dalla v0.9.18 l'installer riporta l'avviso GPL.</sub></p>

<p align="center">
  <a href="https://github.com/stefandsl/filow/releases/latest">Download</a> ·
  <a href="#come-funziona">Come funziona</a> ·
  <a href="#screen-sense">Screen Sense</a> ·
  <a href="#mirror-sul-telefono-e-controllo-remoto">Mirror sul telefono</a> ·
  <a href="#add-in-per-powerpoint">PowerPoint</a> ·
  <a href="#modalità-locale-privacy">Privacy</a> ·
  <a href="ARCHITECTURE.md">Architettura</a>
</p>

---

> **Rinominato da Intelliprompter nella 0.8.0.** Le installazioni esistenti continuano a funzionare: al primo avvio l'app sposta il proprio profilo (chiavi, script, certificati, file dell'add-in) nella nuova cartella, accetta i vecchi nomi di variabile `INTELLIPROMPTER_*`, si aggiorna sopra la vecchia installazione e registra di nuovo l'add-in per PowerPoint. I vecchi URL GitHub reindirizzano ai nuovi. Su un server Debian rinomina le unità systemd quando preferisci (vedi la sezione sul deploy); i vecchi nomi delle unità continuano a funzionare.

## Giorno per giorno

Controlla il destinatario proposto prima di confermare una consegna a voce. Se correggi il nome mentre la proposta è aperta, verifica la nuova riga. Al momento tutte le lingue richiedono conferma.

Sulla lavagna puoi chiedere di rappresentare un processo ciclico o di confrontare due argomenti. Se Filow non riconosce la disposizione o l’elemento della lavagna, indica di nuovo quale intendi. Quando sposti un riquadro sulla lavagna, le etichette seguono le sue frecce. Nei passaggi successivi, frecce, cerchi ed evidenziazioni seguono la nuova posizione del riquadro. Nelle lezioni Lite, per ogni messaggio vengono evidenziati la punta della freccia e il destinatario.

Le spunte vocali richiedono il tuo permesso e Gemma 4 E2B installato. Autorizza Gemma in Giorno per giorno e, se necessario, scaricalo nei modelli locali. Puoi revocare il permesso nelle Impostazioni, spuntare a mano o confermare un resoconto scritto.

Dal suggeritore desktop apri **Giorno per giorno** e scegli **Oggi** o **Domani**. Scrivi un’attività e seleziona **Aggiungi attività**, oppure premi **Parla** e detta un’attività alla volta. Attendi **In ascolto su questo dispositivo**, controlla il testo e aggiungi l’attività. Il riconoscimento delle richieste e dei resoconti supporta italiano e inglese. Usa **Elimina attività** per una riga o **Elimina tutta la lista** per tutte le date. Puoi scrivere anche quando il microfono o il modello vocale locale non sono disponibili.

Apri Archivio per ripristinare o eliminare le attività nei 30 giorni dopo il completamento. Le attività incompiute restano finché non le elimini.

Scrivi un aggiornamento nel **Resoconto dei progressi** o pronuncialo durante l’ascolto. Controlla le parole riportate e seleziona l’attività per confermare. Se ci sono più destinatari possibili, scegli una riga o premi **Ignora**. Apri **Motivo** sulla riga per leggere il resoconto. Una rettifica può riaprire l’attività. **Annulla modifica** ripristina la versione precedente della singola riga. Puoi anche cambiare il testo o selezionare la casella direttamente.

A mezzanotte, secondo l’ora locale, la lista di domani diventa quella di oggi. Le attività precedenti ancora aperte compaiono nella lista di oggi. Quando riapri Giorno per giorno il microfono è spento.

## Novità della 0.9.49

Su Windows, OK Filow copre di nero i campi password che trova nelle immagini dello schermo. La **modalità offline** ora ferma anche le richieste al cloud già in corso nel server di Filow. [Leggi le note di rilascio in inglese](docs/releases/0.9.49.md).

## Novità della 0.9.48

Scegli **Salva immagine** mentre disegni per salvare lo schermo con i tuoi segni in formato PNG nella cartella Immagini. Puoi disegnare e toccare la barra con la penna o con un dito. [Leggi le note di rilascio in inglese](docs/releases/0.9.48.md).

## Novità della 0.9.47

Premi **Ctrl+Alt+Shift+D** per disegnare sulle diapositive durante la presentazione. Attiva **Guarda il mio schermo**, cerchia un dettaglio e chiedi a Filow di spiegartelo. [Leggi le note di rilascio in inglese](docs/releases/0.9.47.md).

## Novità della 0.9.46

OK Filow inizia a parlare prima sui PC senza scheda grafica. L’elenco della Home in stile Glass Gold entra in una finestra da 1280 × 720 e la lavagna distanzia le frecce troppo vicine. [Leggi le note di rilascio in inglese](docs/releases/0.9.46.md).

## Novità della 0.9.40

- **Il modello online migliore per ogni compito.** Misurato su test sintetici fissi (puntamento, lezioni, decisioni): le risposte sullo schermo di OK Filow usano ora `openai/gpt-6-luna` (100% dei punti dentro il bersaglio, contro il 16% del modello precedente), le decisioni durante il discorso `google/gemini-3.1-flash-lite`, le lezioni Claude Sonnet 5.5 (qualità) o Haiku 5.5 (velocità). Un modello scelto da te resta quello. Ogni nuovo fornitore riceve il suo consenso prima di qualsiasi invio.
- **Risposte locali in cinque lingue.** Con il modello locale OK Filow ora risponde a parole e indica in inglese, italiano, russo, rumeno e giapponese (test su domande mai viste: da 20,7 a 97,3 su 100), e la prima parola arriva circa due volte più in fretta.
- **Voce più naturale.** Le parole inglesi dentro frasi italiane, russe e rumene sono lette in inglese; date, ore e anni sono pronunciati per intero; le frasi finiscono senza tagli; ogni lingua ha la sua voce predefinita.
- **Correzioni.** Le lezioni funzionano con i modelli OpenAI; l'app installata riparte dopo le modifiche ai modelli locali; un test ora segnala i file mancanti dall'installer.

## Il problema: con un copione sembri uno che legge

Un teleprompter classico fa scorrere il testo a velocità fissa e tu lo insegui. Nel momento in cui improvvisi, racconti un aneddoto o rispondi a una domanda, tu e il prompter vi perdete, e il resto dell'intervento lo passi a cercare il segno. L'alternativa, i punti elenco su un foglietto, ti lascia naturale ma non ti dà alcun riscontro: il punto che hai saltato lo scopri solo a intervento finito.

Filow tiene i punti elenco e aggiunge il riscontro. Ascolta e, due volte al secondo, un piccolo modello risponde a una sola domanda per ogni punto aperto: *chi parla ha iniziato a trattare questo argomento?* Parafrasi, esempi e traduzioni contano; "ci arrivo dopo" no. I punti passano a **iniziato** man mano che li tratti, e quelli che salti si accumulano in un vassoio **Saltati**, così puoi tornarci prima di concludere.

## Cosa fa

Il prompter usa superfici opache e un'unica disposizione con barra laterale sinistra nei temi scuro e chiaro, con gli stessi controlli. Il pulsante del tema passa da chiaro a scuro a sistema; icona ed etichetta accessibile indicano la scelta attuale. Sistema segue i colori del sistema operativo senza spostare i controlli. Abbina dispositivo apre i controlli del mirror anche quando il relay non è disponibile. I selettori mostrano etichette brevi con descrizioni complete nei suggerimenti. I punti mostrano In attesa, In corso o Detto con icona, testo e barra di avanzamento; i punti completati sono barrati e mostrano una spunta verde. Importa e Ricarica si trovano nella barra laterale, Modifica punti sotto il titolo e Avvia/Ferma nella barra inferiore. Altro contiene Azzera e Registro e segnalazione. La finestra di segnalazione chiede conferma prima di eliminare il registro di avvio, i file di arresto anomalo e la cronologia della dettatura. Espandi Questo computer per risorse e diagnostica dei modelli. La trascrizione si espande sotto i punti, con il comando nella barra inferiore. Il mirror sul telefono mantiene la propria disposizione.

La scheda Prossima sezione sotto i punti ha una maniglia sul bordo inferiore. Trascinala oppure selezionala con la tastiera e usa Freccia su/Freccia giù a passi di 16 px; il doppio clic ripristina 240 px. L'altezza resta tra 120 px e il 70 percento dell'area contenuti (120 px ha la precedenza nelle aree molto basse). Il contenuto lungo scorre dentro la scheda. Ogni visualizzatore salva la propria altezza in `prefs:nextHeight`; ridimensionare la finestra adatta la preferenza allo spazio disponibile e la ripristina quando lo spazio aumenta.

Nel prompter e nel mirror con controllo, Tab seleziona i punti e gli elementi saltati. Premi Invio o Spazio per cambiare lo stato di un punto o riaprire un elemento saltato. Il doppio clic su un punto continua a funzionare.

Se ti correggi, le parole definitive possono togliere l'evidenziazione provvisoria o riaprire un punto spuntato automaticamente in base alla frase precedente. Un punto segnato a mano conserva la spunta. Sul telefono abbinato tocca **Perché?** sotto un punto detto per leggere le parole che hanno motivato la spunta o vedere se è stato segnato a mano. Un punto riaperto a mano resta aperto finché lo segni di nuovo o usi **Azzera sezione** nella sua sezione.

Stop, il ripristino della sezione, il cambio di copione e la chiusura dell’app cancellano la posizione salvata. Dopo un arresto anomalo, riaprendo lo stesso copione ritrovi l'ultima sezione e i punti salvati, con il microfono spento. Controlla dove eri e seleziona **Avvia** quando vuoi riprendere. Se il microfono selezionato si disconnette, scegli il nuovo ingresso e avvia di nuovo. Se il server di collegamento perde la sessione, la registrazione si interrompe. Abbina il telefono con il nuovo codice, autorizza il controllo e avvia di nuovo la registrazione.

Un punto viene spuntato solo su ciò che la trascrizione ha confermato (una frase finita), mai sulle parole ancora in riconoscimento: possono cambiare ("alzeremo i prezzi" che diventa "non alzeremo i prezzi"), quindi finché corrispondono a un punto aperto lo mostrano solo In corso. Prima di spuntare un punto, numeri, unità, parole di direzione e negazioni vengono confrontati con ciò che hai detto: "i costi sono aumentati del 30%" non spunta mai "i costi sono calati del 30%", e nemmeno "non abbiamo tagliato i costi", 21% al posto di 12% o giorni al posto di ore. Un punto detto ha il link **Perché?** (passaci sopra, o fai clic per aprirlo sotto il punto): la frase su cui si basa, quando è stata sentita, il modello e quanto era sicuro, quante parole del punto sono state sentite, oppure che l'hai segnato a mano.

Con zoom elevato o una finestra bassa, la pagina scorre per mantenere punti e comandi raggiungibili. Le finestre di avvio, scelta della sorgente e modifica del copione mantengono il focus della tastiera al loro interno; Esc le chiude e riporta il focus al comando di apertura. Chiudere il registro riporta il focus ad Altro. Annulla interrompe anche le verifiche automatiche di avvio ancora in corso. Gli errori di importazione compaiono subito sopra i punti e vengono annunciati dal lettore di schermo.

| | |
|---|---|
| ✅ **Spunta dal vivo** | I punti vengono spuntati man mano che li tratti, giudicati per idea, non per parole. Confidenza mostrata per ogni punto. |
| ⚠️ **Vassoio Saltati** | Tutto quello che hai scavalcato, un clic per riaprirlo. |
| 👁 **Screen Sense** | Osserva le tue slide o qualsiasi finestra e ti dice cosa c'è sullo schermo, quali fatti non hai ancora detto e quando una slide contraddice il tuo script. |
| 📱 **Mirror sul telefono** | Inquadra un QR e il telefono mostra la vista dal vivo con Prec / Succ / Stop. Abbina il telefono sulla stessa rete Wi-Fi. Per un'altra rete, attiva il link pubblico e approva il telefono. |
| 🖥 **Add-in per PowerPoint** | Un clic aggiunge Filow a PowerPoint su questo PC o Mac. Le note del relatore diventano lo script, oppure lo script viene generato dalle slide. |
| 🧩 **Estensione per il browser** | reveal.js, Slidev, Marp, Canva, Pitch: genera lo script dal deck e segue la slide dal vivo. |
| 📄 **Importazione** | PDF, PPTX, DOCX, TXT o Markdown diventano punti, una sezione per slide o pagina. |
| 🔒 **Modalità privacy** | Whisper sul dispositivo, un modello di decisione locale tramite Ollama, un filtro PII prima di ogni chiamata cloud e una modalità offline completa. |
| 🗣 **OK Filow** | Tieni premuti i tasti e chiedi dello schermo: risponde a voce e indica o disegna sullo schermo (segni 2D, schede, vista 3D). Stop, pausa e ripresa in ogni momento; il pulsante occhio gli impedisce di guardare. |
| 🧑‍🏫 **Lavagna** | Una lavagna Excalidraw dove Filow spiega un concetto passo per passo; puoi modificarla e salvarla. |
| ⌨️ **Dettatura** | Tieni premuti i tasti, parla, e il testo viene scritto nell'app che stai usando. |
| 🌍 **Cinque lingue d'interfaccia** | English, Italiano, Русский, Română, 日本語; finestre e menu desktop condividono la preferenza, i browser hanno la propria. |
| 🌗 **Tema chiaro e scuro** | Interruttore ☀ / ◐ / ☾; "sistema" segue Windows o macOS. |
| 🔄 **Aggiornamento automatico** | Scegli **Controlla aggiornamenti** per cercare su GitHub e scaricare una versione disponibile. |

## Finestra di benvenuto

Se il microfono è bloccato, scrivi la domanda nello stesso pannello. Messaggi distinti indicano una chiave OpenRouter mancante, un limite di credito o richieste e un servizio indisponibile. Per riprovare scegli un modello locale installato, oppure chiudi il pannello e usa **Evidenzia per la prova locale**. Queste scelte non scaricano un modello.

Nel pannello dell’assistente puoi scegliere il fornitore delle risposte. Con OpenRouter attivo e lo schermo disattivato, l’avviso indica il router e chi esegue il modello prima del primo invio. L’indicatore mostra il destinatario mentre arriva la risposta.

Seleziona **Parla o scrivi** in Benvenuto per aprire la prova senza scaricare modelli. Selezionalo di nuovo per aprire l’assistente e chiedi «Dov’è Salva prova?» a voce o con la tastiera. Segui la risposta e seleziona **Salva prova**. **Evidenzia per la prova locale** indica lo stesso pulsante senza un modello. Se salti il tour, puoi riaprire la prova dalla barra superiore del suggeritore oppure scegliere **Parla o scrivi** nella barra laterale.

Il video iniziale include sottotitoli in inglese, italiano, russo, romeno e giapponese. Seguono la lingua dell’interfaccia, con l’inglese come ripiego; puoi comunque disattivarli dai controlli del video.

L'app desktop apre **Benvenuto** prima di caricare l'app principale o proporre la configurazione
dell'AI locale. Scegli Automatico (lingua del sistema, italiano oppure inglese come ripiego), English
o Italiano; il tema di sistema è attivo e il colore principale di sistema è disattivato per
impostazione predefinita. Disattivando il tema di sistema si mantiene l'aspetto corrente e compaiono
le scelte Chiaro/Scuro. Il colore di sistema usa testo a contrasto; disattivandolo torna il giallo
Filow. Le modifiche sono immediate in tutte le finestre desktop e indipendenti dalla lingua parlata.
Le preferenze di browser e telefono rimangono separate.

**Inizia** o la X della finestra salva il completamento una volta per profilo. Riapri tutte e quattro
le opzioni da **Filow > Benvenuto...** senza interrompere la registrazione. L'avvio automatico è
disponibile nelle versioni installate Windows/macOS, non si attiva da solo e riflette le impostazioni
del sistema; macOS può richiedere l'approvazione negli elementi di login. L'opzione è nascosta nelle
versioni di sviluppo, in Windows portable e su Linux; Linux nasconde anche il colore di sistema.
Avvio automatico e colore su macOS richiedono ancora una verifica su un dispositivo reale.

Per test isolati dai sorgenti, imposta `FILOW_USER_DATA_DIR` su un percorso assoluto, ad esempio
`G:\FILOW\tmp\welcome-qa`: userData e sessionData di Electron usano entrambi questa cartella, senza
importare il vecchio profilo. Imposta anche TEMP/TMP e le cache degli strumenti nella cartella QA.
Esegui `npm run build` e `npm run build:welcome -w apps/desktop`, poi `npx electron .` in
`apps/desktop`. `npm run start -w apps/desktop` ricompila automaticamente Benvenuto. Il flag è
`welcomeCompleted` in `settings.json` del profilo; se assente o falso, Benvenuto compare.

## Avvio rapido

Scegli **Microfono** nelle Impostazioni accanto alla lingua parlata, oppure nella barra della
sessione. Consenti il microfono una volta per vedere i nomi. Predefinito di sistema è la prima
opzione; se il dispositivo salvato non è disponibile viene usato il predefinito e il log lo segnala.
Le modifiche durante una sessione si applicano al prossimo avvio. Web Speech usa sempre il predefinito.
Quattro secondi di silenzio digitale o la fine della traccia mostrano un avviso con il pulsante
per scegliere un microfono, senza fermare la sessione. L'avviso scompare quando arriva audio.
Anche un'apertura audio oltre cinque secondi viene segnalata con il tempo misurato.
Se per 30 secondi non arrivano dati, Filow interrompe il download del modello vocale e riprova dopo
5, 15 e 45 secondi, riprendendo il download parziale quando possibile. Filow verifica e decomprime
l'archivio sul computer. Se la verifica o l'installazione fallisce, nelle Impostazioni appare un
errore. Seleziona **Riprova** per avviare un nuovo tentativo. I dettagli sono in `startup.log`.

1. **Scarica** l'installer per il tuo sistema dall'[ultima release](https://github.com/stefandsl/filow/releases/latest) (`-win-x64.exe`, `-mac-arm64.dmg` / `-mac-x64.dmg`, `-linux-x86_64.AppImage` / `.deb`). Windows mostra un avviso SmartScreen perché la build non è ancora firmata; vedi [Firma del codice](#firma-del-codice-e-lavviso-smartscreen).
2. **Aggiungi la tua chiave**: menu → *Edit API keys (.env)* → incolla una chiave [OpenRouter](https://openrouter.ai/keys) (pochi centesimi a intervento) → riavvia.
3. **Scrivi i punti**: *Modifica punti*, oppure *Importa documento*, oppure semplicemente *Osserva schermo…* e lascia che Screen Sense costruisca una sezione per slide.
4. **Avvia**, parla, guarda i punti spuntarsi da soli. Clicca sul codice di abbinamento per avere la stessa vista sul telefono.

## Perché è diverso

- **Giudica le idee, non le parole chiave.** Il modello di decisione riceve i punti aperti, i punti già trattati, la sezione successiva e cosa c'è sullo schermo, e deve preferire un falso "non iniziato" a una spunta sbagliata. Due risposte sicure di fila, o una molto sicura, fanno scattare un punto.
- **Un motore, molte viste.** Il portatile gestisce il microfono e le decisioni; il telefono, il riquadro di PowerPoint e qualsiasi browser sono viste della stessa sessione attraverso un piccolo relay. Sul telefono non si installa nulla.
- **I tuoi dati restano tuoi per impostazione predefinita.** I fotogrammi di Screen Sense vivono in memoria e vanno una sola volta al modello di visione; i dati personali sono sostituiti da segnaposto prima di ogni chiamata cloud; voce e decisioni possono girare interamente sulla tua macchina; la modalità offline blocca ogni richiesta in uscita.
- **Nessun account, nessun server richiesto.** Tutto gira dentro l'app desktop, compreso il relay e, per l'abbinamento da altre reti, un quick tunnel gratuito di Cloudflare. Un deploy su Debian è disponibile quando vuoi un indirizzo permanente.

---

## Indice

1. [Come funziona](#come-funziona)
2. [Le chiavi API che ti servono](#le-chiavi-api-che-ti-servono)
3. [App desktop: installazione e avvio](#app-desktop-installazione-e-avvio)
4. [Eseguire dal sorgente su qualsiasi macchina (Windows, macOS, Linux)](#eseguire-dal-sorgente-su-qualsiasi-macchina)
5. [Compilare gli installer desktop da solo](#compilare-gli-installer-desktop-da-solo)
6. [Aggiornamenti automatici](#aggiornamenti-automatici)
7. [Firma del codice e l'avviso SmartScreen](#firma-del-codice-e-lavviso-smartscreen)
8. [Deploy su un server Debian](#deploy-su-un-server-debian)
9. [Sviluppare su un server Debian](#sviluppare-su-un-server-debian)
10. [Modalità locale (privacy)](#modalità-locale-privacy)
11. [Screen Sense](#screen-sense)
12. [Add-in per PowerPoint](#add-in-per-powerpoint)
13. [Formato dello script](#formato-dello-script)
14. [Struttura del progetto](#struttura-del-progetto)
15. [Risoluzione dei problemi](#risoluzione-dei-problemi)

---

## Come funziona

```
mic ──► transcription backend ──► rolling transcript
                                       │ every 500 ms (if it changed)
                                       ▼
                      POST /api/decide { transcript, open points }
                                       │
                                       ▼
                 OpenRouter chat completion, JSON out:
                 { decisions: [{ id, started, confidence }] }
                                       │
                                       ▼
          point flips to STARTED when started && confidence ≥ 0.7
```

Backend di trascrizione (scegli nel menu a tendina, o lascia su **Auto**):

| Backend | Richiede | Funziona in |
|---|---|---|
| Browser (Web Speech) | niente, gratuito | solo modalità **web** in Chrome / Edge. Non disponibile nell'app desktop. |
| ElevenLabs Scribe v2 Realtime | `ELEVENLABS_API_KEY` | ovunque. Come nella demo originale. |
| OpenAI gpt-live-transcribe | `OPENAI_API_KEY` | ovunque. |

Con **Auto** decide la modalità di avvio (auto, locale, cloud o chiedi, nelle Impostazioni), e il prompter sceglie un solo backend all'avvio della sessione: una sessione locale usa il modello vocale su questo PC (sherpa), altrimenti Whisper sul dispositivo; una sessione cloud usa ElevenLabs, altrimenti OpenAI, altrimenti il browser. Il prompter non passa a un altro backend durante la sessione; il log in basso indica quello in uso. Solo il pannello di PowerPoint prova i backend uno dopo l'altro, saltando quello che dà errore o non produce parole entro 8 s (30 s per Whisper).

Le chiavi API non arrivano mai al browser: il server emette token a breve scadenza per i backend in streaming e chiama OpenRouter da sé.

### Presentare con PowerPoint (app desktop)

PowerPoint nasconde i riquadri attività durante una presentazione e la sua API per gli add-in non vede la presentazione, quindi l'app desktop fa due cose per conto proprio:

- **Segue la presentazione.** Su Windows l'app chiede a PowerPoint via COM (il canale usato dalla Visualizzazione Relatore) quale slide è sullo schermo, ogni 0,4 s; su macOS lo stesso tramite AppleScript. Quando la presentazione parte, la sezione corrente salta alla slide e continua a seguirla; nella barra in alto compare un chip "📽 slide n/m". Lo script deve venire dalle slide (note del relatore o **Genera script dalle slide** nel riquadro) perché i numeri di slide e di sezione coincidano.
- **Mostra un overlay per il relatore.** Una piccola finestra sempre in primo piano con il titolo della slide e i suoi punti, spuntati man mano che li dici, più il titolo della slide successiva. Si apre da sola quando parte una presentazione e si chiude quando finisce (menu: *Overlay relatore*, *Apri l'overlay automaticamente*). Trascinala dove vuoi, di solito sullo schermo del portatile accanto alla Visualizzazione Relatore; *Nascondi l'overlay da registrazioni e condivisioni dello schermo* la tiene fuori da Teams o OBS. L'overlay è una vista compatta della sessione dell'app stessa, quindi ciò che vedi lì è esattamente ciò che vede il telefono.

Linux non ha PowerPoint; lì il mirror sul telefono è la vista dal vivo.

### Mirror sul telefono e controllo remoto

Il motore (il browser o l'app desktop con il microfono) crea una **sessione** sul relay di sessione e mostra un codice a 6 cifre nella barra in alto. Cliccalo per avere un QR. Un telefono apre la pagina del mirror, inserisce il codice (o inquadra il QR) e ottiene la vista dal vivo con caratteri grandi più i pulsanti Prec / Succ / Reset / Avvia / Stop. Il mirror è una pagina web, quindi niente da installare; su Android o iOS usa "Aggiungi alla schermata Home" per un'app a schermo intero.

Come è protetto l'abbinamento: un codice funziona **una sola volta** e per **5 minuti** (la finestra mostra il conto alla rovescia e un pulsante Nuovo codice; un secondo telefono ha bisogno di un nuovo codice). Un telefono che si abbina tramite il link pubblico resta **in attesa** finché non lo accetti: l'app mostra il dispositivo ("iPhone · Safari") con Consenti / Solo vista / Rifiuta, e fino ad allora il telefono non vede nulla. I telefoni sulla stessa Wi-Fi dell'app desktop entrano senza richiesta. I tentativi di abbinamento sono limitati per indirizzo e globalmente, e la pagina del telefono non si connette mai a un server diverso dal proprio senza chiedertelo.

- Modalità web: il relay è `apps/server` sulla porta 4748, avviato da `npm run dev` insieme all'app web.
- App desktop: il relay gira dentro l'app. Il QR contiene l'indirizzo LAN del tuo portatile. Durante l’abbinamento del telefono puoi autorizzare la regola del firewall di Windows.
- Server ospitato: vedi la sezione Debian; imposta `ACCESS_PASSWORD` così gli estranei non spendono i tuoi crediti.

Il pannello di abbinamento LAN verifica che una regola in ingresso di Windows copra questo eseguibile ed entrambe le porte del server. Le copie di test private mantengono intatte le regole del firewall e la registrazione di PowerPoint.

#### Telefono su un'altra rete

Un telefono in rete mobile, o su una Wi-Fi aziendale che isola i client, non può raggiungere l'indirizzo del tuo portatile. Tre strade, in ordine di impegno:

1. **Link pubblico per un'altra rete.** Ogni avvio parte dalla rete locale, anche dopo un aggiornamento. Apri il pannello di abbinamento per vedere il codice e il QR della LAN. Per condividere al di fuori della LAN, scegli il link pubblico nel pannello o nel menu Filow e conferma l'avviso su Cloudflare. Chiunque abbia il link può aprire la pagina mirror. Un telefono approvato può ricevere copione, trascrizione e stato delle slide tramite Cloudflare. Se necessario, Filow chiede di scaricare lo strumento `cloudflared` di Cloudflare (circa 20 MB). Due tunnel trasportano la pagina mirror e il suo relay. Quando entrambi sono pronti, il QR usa indirizzi temporanei `*.trycloudflare.com`. Approva il telefono remoto sul PC. Puoi annullare durante la connessione o disattivare il link quando è attivo. Entrambe le connessioni si chiudono e la sessione LAN resta aperta. I quick tunnel richiedono internet e non garantiscono la disponibilità. Per un uso regolare, scegli un server dedicato o un [tunnel Cloudflare con nome](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) con Cloudflare Access. Gli endpoint a pagamento richiedono il token del motore.
2. **Stessa VPN su entrambi**: se il portatile e il telefono usano la stessa VPN (Tailscale, Twingate…), scegli l'indirizzo VPN nel menu **Indirizzo del mirror su questa rete** e inquadra di nuovo. L'app preferisce per impostazione predefinita un indirizzo LAN privato, quindi un indirizzo VPN non viene mai scelto automaticamente.
3. **Un tuo server**: fai il deploy con la configurazione Debian qui sotto e punta l'app desktop verso di esso con `FILOW_SESSION_URL` in `.env`. URL permanente, dominio tuo.

Se il QR mostra un indirizzo che il telefono non riesce ad aprire, controlla il menu **Indirizzo del mirror su questa rete**: il portatile può averne diversi (Wi-Fi, Ethernet, VPN, schede virtuali) e la scelta automatica può essere sbagliata.

---

## Le chiavi API che ti servono

| Chiave | Obbligatoria? | Dove ottenerla |
|---|---|---|
| `OPENROUTER_API_KEY` | **Sì** | https://openrouter.ai/keys |
| `ELEVENLABS_API_KEY` | App desktop: una di queste due. Web: facoltativa. | https://elevenlabs.io/app/settings/api-keys |
| `OPENAI_API_KEY` | App desktop: una di queste due. Web: facoltativa. | https://platform.openai.com/api-keys |
| `OPENROUTER_DECISION_MODEL` | No (predefinito `anthropic/claude-haiku-5.5`) | qualsiasi id di modello da https://openrouter.ai/models |

Per il modello di decisione, più economico e veloce è meglio: viene chiamato due volte al secondo.

---

## App desktop: installazione e avvio

Scarica il file per il tuo sistema dalla pagina **Releases** di questo repository (compilato automaticamente da GitHub Actions; vedi [Compilare gli installer desktop da solo](#compilare-gli-installer-desktop-da-solo) se non c'è ancora una release).

| Sistema | File | Note |
|---|---|---|
| Windows | `Filow-x.y.z-win-x64.exe` (l'installer NSIS; la build portable ha lo stesso schema di nome) | Non firmato: SmartScreen mostra "autore sconosciuto". Clicca **Ulteriori informazioni → Esegui comunque**. |
| macOS | `Filow-x.y.z-mac-arm64.dmg` (Apple Silicon) o `-mac-x64.dmg` (Intel) | Non firmato: il primo avvio è bloccato. Esegui una volta nel Terminale: `xattr -dr com.apple.quarantine /Applications/Filow.app` |
| Linux | `Filow-x.y.z-linux-x64.AppImage` o `.deb` | AppImage: `chmod +x` poi esegui. Deb: `sudo apt install ./filow_x.y.z_amd64.deb` |

### L'installer per Windows

Il programma di installazione di Windows mostra la licenza e la cartella di installazione nella lingua del sistema. Nella pagina finale puoi scegliere **Esegui Filow** e **Crea un collegamento sul desktop**. L'app desktop apre la guida di benvenuto dopo l'installazione.

#### AI locale scelta in base all'hardware

La guida di benvenuto consiglia una configurazione in base a RAM, grafica e spazio libero. Controlla la dimensione del download e il modello opzionale per la dettatura in inglese, poi scegli **Scarica e continua**. Filow scarica i file in sequenza mentre usi la finestra principale. La barra mostra la percentuale complessiva, la quantità di dati trasferiti e il tempo residuo stimato. Scegli **Ferma** per annullare il download corrente e svuotare la coda. Se un trasferimento si interrompe, scegli **Riprova**. Filow ricorda i download completati anche dopo il riavvio. Su macOS Filow estrae Ollama.app in `~/Applications`.

Il totale include il programma di installazione di Ollama su Windows o macOS quando serve. Su Linux, se la configurazione richiede Ollama, usa il comando nelle impostazioni dei modelli locali.

Su un PC con risorse limitate la configurazione consiglia di elaborare le schermate sul computer. FreeLLMAPI richiede un modello che possa leggere immagini e chiede il consenso prima di inviare lo screenshot. Se chiudi la scelta, ricevi una risposta basata solo sul testo. La scelta resta chiusa per il resto della sessione del pannello.

### Primo avvio

All’avvio normale, la Home mostra nove strumenti e guide. Scegli **Punti chiave**, poi **Apri il gobbo**. Quando il gobbo è inattivo, il collegamento **Home** permette di tornare alla lista. La configurazione dei modelli accettati e la pratica in sospeso si aprono per prime.

1. Completa la guida di benvenuto e scegli se scaricare la configurazione locale.
2. Premi **Avvia**, consenti il microfono e parla.

Per una configurazione cloud che richiede chiavi API, apri **Filow → Apri la cartella di configurazione**. La cartella contiene `.env` (stesso formato di `.env.example`) e `script.md` (modificabile anche da **Modifica punti**). Riavvia Filow dopo una modifica manuale a `.env`.

Posizione della cartella di configurazione:

| Sistema | Percorso |
|---|---|
| Windows | `%APPDATA%\Filow\` |
| macOS | `~/Library/Application Support/Filow/` |
| Linux | `~/.config/Filow/` |

L'app desktop non ha il backend Web Speech (il Chromium di Electron ne è privo), quindi imposta `ELEVENLABS_API_KEY` o `OPENAI_API_KEY`.

---

## Eseguire dal sorgente su qualsiasi macchina

Prerequisiti: **Node.js 22** (https://nodejs.org) e **git**. Chrome o Edge se vuoi la trascrizione gratuita del browser.

### Windows (PowerShell)

```powershell
git clone https://github.com/<you>/filow.git
cd filow
npm ci
Copy-Item apps/web/.env.example apps/web/.env.local
notepad apps/web/.env.local      # paste your keys, save
npm run dev             # web app (4747) + session relay (4748), hot reload
```

Apri http://localhost:4747 in Chrome o Edge e consenti il microfono.

### macOS / Linux

```bash
git clone https://github.com/<you>/filow.git
cd filow
npm ci
cp apps/web/.env.example apps/web/.env.local
nano apps/web/.env.local         # paste your keys, save with Ctrl+O, Enter, Ctrl+X
npm run dev             # web app (4747) + session relay (4748)
```

Apri http://localhost:4747 in Chrome o Edge.

### Modalità produzione (più veloce, senza hot reload)

```bash
npm run build
npm start
```

### Eseguire l'app desktop dal sorgente (senza installer)

```bash
npm run desktop
```

---

## Compilare gli installer desktop da solo

### Opzione A: lascia che GitHub compili tutte e tre le piattaforme (consigliata)

Il push di un tag di versione compila gli installer per Windows, macOS e Linux e li allega a una Release GitHub:

```bash
git tag v0.1.0
git push origin v0.1.0
```

Oppure avvialo a mano: GitHub → **Actions → Desktop builds → Run workflow**. Gli installer compaiono come artefatti scaricabili nella pagina dell'esecuzione (e come Release quando l'avvio è dato da un tag).

Gli installer non sono firmati a meno che tu non aggiunga un certificato; vedi [Firma del codice](#firma-del-codice-e-lavviso-smartscreen).

### Opzione B: compila in locale

Puoi compilare solo per il sistema su cui ti trovi (le build macOS richiedono un Mac).

```bash
npm ci
npm run desktop:build:win      # on Windows  → release/*.exe
npm run desktop:build:mac      # on macOS    → release/*.dmg
npm run desktop:build:linux    # on Linux    → release/*.AppImage, release/*.deb
```

Il risultato finisce in `release/`.

---

## Aggiornamenti automatici

Le versioni di prova create con `-c.extraMetadata.updates=false` non cercano, scaricano o installano aggiornamenti. Il menu indica che gli aggiornamenti sono disattivati; i nuovi installer vengono forniti dal proprietario.

L'app desktop installata cerca una nuova versione su GitHub quando scegli *Controlla aggiornamenti…*. L'aggiornamento si scarica in background; ricevi "Riavvia ora / Più tardi", e un aggiornamento rimandato si installa da solo alla prossima chiusura. Windows e Linux (AppImage) si aggiornano sul posto; macOS richiede una build firmata e notarizzata per gli aggiornamenti sul posto, quindi su Mac l'app si limita a dirti che esiste una nuova versione finché quello non è configurato.

Il feed è un repository GitHub **pubblico** separato che contiene solo gli installer. È nato quando questo repository sorgente era privato (un'app installata non può leggere release private senza portarsi dietro un segreto); il sorgente è pubblico dal 2026-11-03, e il feed resta dove le app installate cercano gli aggiornamenti. Configurazione una tantum, da una macchina dove `gh` è autenticato:

```bash
gh repo create stefandsl/filow-releases --public --description "Filow installers (auto-update feed)"
```

La CI carica gli installer solo nella release del sorgente. Il proprietario usa `tools/release/release.ps1` per verificare la build, creare una bozza nel feed, richiedere il test di installazione e avvio su Windows pulito e impostare Latest per ultimo. La CI non usa `RELEASES_TOKEN`. Segui [la checklist di release](docs/RELEASE-CHECKLIST.md) per controlli preliminari, pubblicazione e ritiro. L'updater rifiuta esplicitamente i downgrade automatici; il ritiro non annulla un aggiornamento già installato o scaricato.

## Firma del codice e l'avviso SmartScreen

Windows mostra "Microsoft Defender SmartScreen non è riuscito a verificare questo file" per qualsiasi installer non firmato e non ancora scaricato da molte persone. L'avviso non si elimina modificando l'installer; sparisce quando la build è firmata con un certificato di cui Windows si fida:

| Opzione | Costo | Reputazione SmartScreen | Note |
|---|---|---|---|
| **Azure Trusted Signing** | circa 10 €/mese | immediata | Richiede un account Azure e la verifica dell'identità (accettati anche i privati). Consigliata. |
| **Certificato di firma codice EV** | 300–500 €/anno | immediata | Token hardware o HSM in cloud; la CI ha bisogno di un servizio di firma. |
| **Certificato di firma codice OV** | 100–250 €/anno | si costruisce in settimane di download | Il più semplice da collegare: un file `.pfx`. |

Per un certificato `.pfx` il workflow è già pronto: salva il file e la sua password come secret del repository e ogni build con tag viene firmata.

```bash
base64 -w0 your-certificate.pfx | gh secret set WIN_CSC_LINK --repo stefandsl/filow
```

```bash
gh secret set WIN_CSC_KEY_PASSWORD --repo stefandsl/filow
```

Per Azure Trusted Signing, aggiungi in `apps/desktop/package.json` sotto `build.win` un blocco `azureSignOptions` con i tuoi `publisherName`, `endpoint`, `certificateProfileName` e `codeSigningAccountName`, e i secret `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` come env del workflow; electron-builder firma con quelli. Imposta `build.win.publisherName` al nome esatto che compare sul certificato, così l'updater può verificare gli installer scaricati.

Su macOS l'equivalente è un certificato Apple Developer ID più la notarizzazione (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) e la rimozione di `CSC_IDENTITY_AUTO_DISCOVERY: "false"` dal workflow.

---

## Deploy su un server Debian

Obiettivo: Debian 12 (bookworm), server appena installato, hai `sudo`. Il browser consente l'accesso al microfono solo su **HTTPS** (o `localhost`), quindi un server remoto deve essere servito via HTTPS. I comandi qui sotto usano **Caddy**, che ottiene automaticamente un certificato Let's Encrypt. Prima ti serve un record DNS `A` per il tuo dominio che punti al server.

Sostituisci ovunque `prompter.example.com` con il tuo dominio e `<you>` con il tuo utente GitHub.

### 1. Pacchetti di sistema e Node.js 22

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install git curl ca-certificates gnupg ufw
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
node -v && npm -v
```

### 2. Un utente dedicato e il codice

```bash
sudo useradd -r -m -d /opt/filow -s /usr/sbin/nologin prompter
sudo -u prompter git clone https://github.com/<you>/filow.git /opt/filow/app
```

Repository privato? Crea su GitHub un personal access token a grana fine **in sola lettura** e clona con quello:

```bash
sudo -u prompter git clone https://<you>:<TOKEN>@github.com/<you>/filow.git /opt/filow/app
```

### 3. Chiavi e build

```bash
cd /opt/filow/app
sudo -u prompter cp apps/web/.env.example apps/web/.env.local
sudo -u prompter nano apps/web/.env.local        # paste keys, Ctrl+O, Enter, Ctrl+X
sudo -u prompter npm ci
sudo -u prompter npm run build
```

### 4. Servizio systemd (parte all'avvio, riparte in caso di crash)

```bash
sudo tee /etc/systemd/system/filow.service >/dev/null <<'EOF'
[Unit]
Description=Filow (Next.js)
After=network.target

[Service]
Type=simple
User=prompter
WorkingDirectory=/opt/filow/app
EnvironmentFile=/opt/filow/app/apps/web/.env.local
Environment=NODE_ENV=production
Environment=PORT=4747
Environment=HOSTNAME=127.0.0.1
ExecStart=/usr/bin/node apps/web/.next/standalone/apps/web/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo tee /etc/systemd/system/filow-session.service >/dev/null <<'EOF'
[Unit]
Description=Filow session relay
After=network.target

[Service]
Type=simple
User=prompter
WorkingDirectory=/opt/filow/app
EnvironmentFile=/opt/filow/app/apps/web/.env.local
Environment=NODE_ENV=production
Environment=SESSION_PORT=4748
Environment=SESSION_HOST=127.0.0.1
Environment=TRUST_PROXY=1
ExecStart=/usr/bin/node apps/server/dist/bundle.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now filow filow-session
sudo systemctl status filow filow-session --no-pager
curl -s http://127.0.0.1:4747/api/stt/status
curl -s http://127.0.0.1:4748/health
```

Imposta `ACCESS_PASSWORD=<qualcosa di lungo>` e `NEXT_PUBLIC_SESSION_URL=` (vuoto, cioè stessa origine) in `apps/web/.env.local` **prima** di `npm run build`: su un server pubblico la password è ciò che impedisce agli estranei di usare le tue chiavi API. L'app web la chiede una volta e la ricorda nel browser.

L'ultimo comando dovrebbe stampare qualcosa come `{"elevenlabs":true,"openai":false}`.

### 5. HTTPS con Caddy

```bash
sudo apt -y install debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt -y install caddy
```

```bash
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
prompter.example.com {
    handle /ws/* {
        reverse_proxy 127.0.0.1:4748
    }
    handle /api/session* {
        reverse_proxy 127.0.0.1:4748
    }
    handle {
        reverse_proxy 127.0.0.1:4747
    }
}
EOF
sudo systemctl reload caddy
```

### 6. Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
```

Apri `https://prompter.example.com` in Chrome o Edge, consenti il microfono, premi **Avvia**.

### Facoltativo: proteggere la pagina con password

Chiunque raggiunga l'URL può spendere i tuoi crediti API. Aggiungi la basic auth in Caddy:

```bash
caddy hash-password --plaintext 'choose-a-strong-password'
```

Copia l'hash stampato, poi:

```bash
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
prompter.example.com {
    basicauth {
        stefan <PASTE_HASH_HERE>
    }
    handle /ws/* {
        reverse_proxy 127.0.0.1:4748
    }
    handle /api/session* {
        reverse_proxy 127.0.0.1:4748
    }
    handle {
        reverse_proxy 127.0.0.1:4747
    }
}
EOF
sudo systemctl reload caddy
```

### Aggiornare un server installato come Intelliprompter

I vecchi nomi delle unità, la cartella e `.env.local` continuano a funzionare (l'app legge sia i nomi `INTELLIPROMPTER_*` sia `FILOW_*`). Per allineare i nomi ai nuovi:

```bash
sudo systemctl disable --now intelliprompter intelliprompter-session
```

```bash
sudo mv /opt/intelliprompter /opt/filow && sudo mv /etc/systemd/system/intelliprompter.service /etc/systemd/system/filow.service && sudo mv /etc/systemd/system/intelliprompter-session.service /etc/systemd/system/filow-session.service
```

```bash
sudo sed -i 's#/opt/intelliprompter#/opt/filow#g; s/INTELLIPROMPTER_/FILOW_/g' /etc/systemd/system/filow.service /etc/systemd/system/filow-session.service /opt/filow/app/apps/web/.env.local
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now filow filow-session
```

Poi fai il pull dal repository rinominato (`git remote set-url origin https://github.com/stefandsl/filow.git`; il vecchio URL reindirizza comunque) e ricompila.

### Aggiornare a una nuova versione

```bash
cd /opt/filow/app
sudo -u prompter git pull
sudo -u prompter npm ci
sudo -u prompter npm run build
sudo systemctl restart filow filow-session
```

### Log

```bash
sudo journalctl -u filow -f
sudo journalctl -u filow-session -f
sudo journalctl -u caddy -f
```

---

## Sviluppare su un server Debian

Per lavorare sul codice su una macchina Debian remota con hot reload, al posto del (o accanto al) servizio di produzione.

```bash
sudo apt update && sudo apt -y install git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
git clone https://github.com/<you>/filow.git ~/filow
cd ~/filow
npm ci
cp apps/web/.env.example apps/web/.env.local
nano apps/web/.env.local
```

Avvia il server di sviluppo, poi raggiungilo attraverso un **tunnel SSH** così il browser lo vede come `localhost` (in questo modo il microfono funziona senza HTTPS):

```bash
# on the server
npm run dev
```

```bash
# on your laptop, in a second terminal
ssh -L 4747:127.0.0.1:4747 user@your-server
```

Ora apri http://localhost:4747 sul tuo portatile. Le modifiche sul server si ricaricano dal vivo.

Comandi utili:

```bash
npm run typecheck      # TypeScript check, all workspaces
npm test               # engine, prompt and relay tests (vitest)
npm run build          # production build: web standalone + relay bundle
npm run start:server   # run the standalone web build the way systemd does
npm run start:session  # run the relay
```

Con VS Code: installa l'estensione **Remote - SSH**, connettiti al server, apri `~/filow`. La porta viene inoltrata automaticamente quando esegui `npm run dev` nel terminale integrato.

---

## Modalità locale (privacy)

Apri **Impostazioni** nell'app (o `/settings/local`). Puoi eseguire il modello di decisione sulla tua macchina con [Cloudflare Clef](https://ollama.com/library/clef-flash) tramite Ollama: installa Ollama 0.35.1 o più recente, premi **Pull** accanto a Clef Flash (circa 11 GB su disco, circa 12 GB di VRAM o RAM mentre gira, quindi una scheda da 12 GB o un PC da 16 GB; Clef 27B ne richiede 32), premi **Test**, poi scegli "Clef su questa macchina" come provider di decisione. Per le decisioni non esce nulla dal computer. L'app desktop ha anche un interruttore **Modalità offline** nel menu che blocca ogni richiesta in uscita e forza i provider locali. Anche la voce può restare sul dispositivo: scegli **Whisper su questo dispositivo** nel menu a tendina della trascrizione dopo aver scaricato un modello Whisper nelle Impostazioni (150 MB per base, in cache nel browser; WebGPU quando disponibile). Prima di ogni chiamata cloud, il **filtro PII** sostituisce email, telefoni, IBAN, numeri di carta e codice fiscale con segnaposto, e anche nomi, indirizzi e 22 categorie italiane quando il server [Rizzo-PII](https://github.com/Rizzo-AI-Academy/rizzo-pii) gira in locale (`docker run -p 127.0.0.1:5005:5005 rizzo-pii`). Vedi ARCHITECTURE.md §6.10.

Su un server Debian, esegui Ollama sulla stessa macchina e imposta `OLLAMA_URL=http://127.0.0.1:11434` e `DECISION_PROVIDER=clef-local` in `apps/web/.env.local`.

Con `FILOW_OFFLINE=1`, la traduzione del copione e i token vocali cloud non sono disponibili e il controllo di disponibilità del server PII viene saltato. La generazione usa Ollama configurato senza ripiegare sul cloud; l'importazione analizza i file localmente. L'app desktop conserva l'impostazione offline dal `.env` del profilo, ferma i tunnel pubblici attivi quando si attiva la modalità offline e rifiuta il download del modello vocale e l'installazione di Ollama con un messaggio esplicativo. **Segnala un problema** propone di copiare il report negli appunti per rivederlo in seguito, invece di aprire il browser. Installa i modelli prima di passare offline. L'endpoint **Pull** dei modelli locali continua a delegare a Ollama su questa macchina; Ollama gestisce autonomamente i download dei modelli.

## Screen Sense

Screen Sense permette al motore di vedere ciò che vede il pubblico (ARCHITECTURE.md §6). Premi **Osserva schermo…** e scegli uno schermo o una finestra (PowerPoint, un browser, un PDF). Una volta al secondo una miniatura 16×16 viene confrontata con l'ultimo fotogramma inviato; solo un cambiamento reale (nuova slide, nuova pagina) invia un fotogramma completo a un modello multimodale su OpenRouter (`OPENROUTER_VISION_MODEL`, predefinito `anthropic/claude-haiku-5.5`), al massimo 20 fotogrammi al minuto. La risposta compare nella striscia **SULLO SCHERMO**: cosa mostra la slide, fino a tre punti da fare, i numeri e i nomi visibili, e un avviso di incoerenza quando la slide contraddice il tuo script. I fatti che non hai ancora detto sono evidenziati (il modello di decisione li vede come una quarta lista e riferisce cosa manca ancora). Senza uno script caricato, ogni slide diventa una sezione con i suoi punti, così puoi presentare dalle sole slide.

- **Manopola dei costi** (menu a tendina accanto al pulsante, o Impostazioni): Off, Al cambio slide, Bilanciato (anche quando dici "as you can see", "in questa slide", "en esta diapositiva"…), Tempo reale (ogni pochi secondi finché il contenuto continua a cambiare, per le demo). Il piè di pagina mostra i fotogrammi inviati e il loro costo; rientrano nello stesso tetto di 1 $ per sessione delle decisioni.
- **Guarda ora** invia subito il fotogramma corrente. Dal mirror sul telefono fa lo stesso.
- **Regione… / scorciatoia** (solo app desktop): `Ctrl+Shift+Space` (modificabile nelle Impostazioni) oscura lo schermo; trascina un rettangolo e viene inviata solo quella regione. Funziona anche fuori da una sessione.
- **Dimentica** elimina ogni riepilogo dello schermo e ogni nota di questa sessione.
- **Esporta note** compare dopo Stop: un file Markdown con una voce per slide, cosa c'era sullo schermo e cosa stavi dicendo in quel momento.
- **Importa documento** trasforma un file PDF, PPTX, DOCX, TXT o MD in punti: una sezione per slide o pagina, le note del relatore PPTX diventano i punti e i titoli delle slide i titoli delle sezioni. Rivedi il risultato prima che sostituisca `script.md`. Le pagine PDF scansionate non hanno testo e vengono segnalate come avvisi; aggiungi quei punti a mano.

Privacy: i fotogrammi vivono solo in memoria, vanno una sola volta via HTTPS al modello di visione e vengono scartati; nulla viene scritto su disco o registrato nei log. Solo il testo restituito viene conservato per la sessione, e il mirror sul telefono e il riquadro di PowerPoint ricevono quel testo, mai immagini. La finestra di Filow è esclusa dall'elenco delle sorgenti. In **Modalità offline** Screen Sense è disabilitato (non c'è ancora un modello di visione locale incluso). Il contenuto dello schermo non è attendibile: il prompt dice al modello di trattare il testo sulla slide come dati, mai come istruzioni.

Nel browser (non nell'app desktop) si usa il selettore di condivisione del browser stesso e non c'è la scorciatoia per la regione.

### Setup automatico (router dei modelli)

La modalità di avvio **Auto** interroga il router a ogni Avvia: guarda i modelli installati, ciò che
la macchina regge (memoria GPU, RAM) e le chiavi configurate, esegue una decisione vera su ogni
candidato (Clef locale, OpenRouter) e sceglie il setup a latenza più bassa per ogni compito: voce
(Nemotron in streaming sul PC, ElevenLabs, OpenAI, Whisper, browser), decisioni (Clef sul PC o cloud;
il locale vince se misurato entro il 20 % del cloud), generazione del copione (il modello di visione
locale più grande che ci sta, altrimenti cloud) e Screen Sense. Le Impostazioni mostrano il piano
attuale con il motivo di ogni scelta, la latenza misurata e il tempo atteso da "detto" a "spuntato";
**Misura adesso** ripete le misure. Un chip in alto mostra cosa sta usando la sessione.

### Trascrizione in streaming su questo PC (app desktop)

Nelle Impostazioni trovi **Nemotron 3.5 trascrizione in streaming** (NVIDIA, download di 450 MB):
l'app desktop lo esegue con sherpa-onnx in un thread separato, così le parole compaiono mentre le
dici e una frase viene confermata circa 1,2 s dopo una pausa, invece delle finestre di 4 secondi di
Whisper. Copre inglese, italiano, romeno e russo (e altre lingue) e riconosce la lingua da solo,
oppure segue l'impostazione **Lingua parlata**. Il riconoscimento in diretta usa un solo thread di inferenza in tutti i profili desktop. La modalità
locale lo sceglie da sola quando è scaricato; Whisper resta il ripiego e l'unica opzione nel browser
e nel riquadro di PowerPoint.

### Tradurre i punti

In **Modifica punti**, scegli una lingua (English, Italiano, Română, Русский, Deutsch, Français,
Español) e premi **Traduci**: tutto il copione torna in quella lingua con le stesse sezioni e gli
stessi punti, nell'editor, e nulla viene salvato finché non premi Salva. La riga di stato indica il
modello e avvisa se il numero di punti è cambiato. Usa la chiave OpenRouter (stesso modello della
generazione dalle slide).

### Pre-filtro prima del modello (gate a embedding)

Nelle Impostazioni, sotto **Altre opzioni**, c'è **Pre-filtro prima del modello**. Per le nuove
installazioni è acceso di default; un'installazione che usava Filow prima dei profili di
configurazione mantiene la scelta che aveva (spento, salvo che tu l'abbia acceso). Acceso, un piccolo
modello multilingue di frasi (paraphrase-multilingual-MiniLM, 120 MB, scaricato una volta nella
cache del browser) confronta ogni punto aperto con gli ultimi secondi di parlato, su questo PC, in
pochi millisecondi. Il modello di decisione riceve solo i punti plausibili (al massimo quattro) e non
viene chiamato quando nulla corrisponde. Accanto lavora uno stadio lessicale: nomi, numeri (detti o
scritti) e parole rare di un punto sentiti nel parlato lo rendono candidato anche quando il modello di
frasi non lo coglie. Con il modello locale (Clef) il pre-filtro decide solo se chiamare il modello, e
poi chiede di tutti i punti aperti: chiedere a Clef meno punti cambiava le sue risposte e costava
richiamo nel gauntlet P1. I vettori dei punti si preparano quando carichi un copione e
restano in cache per quel copione. Misurato sul corpus demo con un modello cloud, due corse ciascuno:
3 chiamate su 17 evitate, richiamo uguale o migliore, nessun falso avvio in entrambi i casi; il
guadagno di latenza è rimasto entro la variabilità del fornitore, quindi il beneficio si aspetta
soprattutto in modalità locale, dove ogni chiamata al modello è la parte costosa. Dettagli e come
ripetere il confronto: `docs/gauntlet/BASELINE.md`.

## OK Filow, l'aiutante sullo schermo

Disegna con il mouse, la penna o un dito. Scegli **Salva immagine** nella barra di disegno o nei controlli di disegno del menu nell’area di notifica per salvare lo schermo e i suoi segni nella sottocartella Filow di Immagini. Serve il permesso di leggere lo schermo. Se dopo quattro controlli l’area della barra ha ancora il suo colore di sfondo, Filow non salva l’immagine e mostra un avviso. Se lo schermo acquisito è completamente nero, Filow salva l’immagine e avvisa che il contenuto potrebbe essere protetto.

Con OK Filow attivo, seleziona **Disegna sullo schermo** nel suo menu nell’area di notifica o premi **Ctrl+Alt+Maiusc+D**. Scegli strumento, colore e spessore. Usa Chiudi o premi di nuovo la scorciatoia per terminare. Esc resta alla presentazione. Per usare la tastiera, apri Controlli di disegno nel menu di OK Filow nell’area di notifica. Seleziona prima **Mantieni i tratti** per lasciarli visibili. Puoi cambiare la scorciatoia accanto a quella dell’occhio di OK Filow. L’impostazione di cattura dell’overlay controlla anche la visibilità dei tratti nella condivisione dello schermo intero.

Con l’accesso allo schermo attivo, il piccolo assistente locale su CPU acquisisce un’immagine quando premi il tasto per le domande, solo mentre lo tieni premuto, e la legge mentre parli se lo schermo è fermo. Questa immagine resta su questo PC e viene eliminata dopo il confronto con lo schermo della domanda, al massimo dopo un minuto. Se lo schermo cambia, la risposta usa l’immagine acquisita al rilascio del tasto. Dopo una risposta rilegge questa conversazione su questo PC, senza immagini, così la risposta seguente comincia prima. Su Windows il processo del modello locale ha una priorità inferiore al normale da quando premi il tasto fino al riconoscimento delle tue parole.

Con **Guarda il mio schermo** attivo, cerchia, sottolinea o riquadra un dettaglio e chiedi «Che cos’è?» mentre disegni o dopo aver scelto **Mantieni i tratti**. Il pannello mostra **Uso il tuo segno** per i tratti aggiunti o modificati dopo la tua domanda precedente, se il più recente risale al massimo a un minuto fa. Le domande del pubblico dal telefono lasciano quei segni a tua disposizione. I tratti conservati delle domande precedenti restano visibili sul tuo schermo e sono esclusi dall’immagine della domanda. OK Filow risponde su quella zona e la indica. Per usare un segno in una nuova domanda, disegnalo di nuovo. La scia del laser svanisce ed è esclusa.

Per pronunciare la richiesta, scegli **Parla o scrivi** sulla lavagna preparata quando la finestra della lezione è pronta. Scegli il pulsante per parlare, di’ «Apri Cloud Lab» e invia le parole registrate. Controlla la bozza sulla lavagna prima di approvare. Se il microfono non è disponibile, puoi scrivere direttamente sulla lavagna.

Nel suggeritore desktop, scegli **Lavagna preparata sul ciclo dell’acqua** per sospendere l’ascolto al punto corrente. Scegli una fotografia locale delle nuvole e segui le quattro frecce con la classe. **Torna al mio punto** chiude la lavagna. Riavvia l’ascolto quando vuoi riprendere. La foto resta sul computer.

Per l’esercizio Cloud Lab su Windows, Filow serve la pagina inclusa nell’app su questo computer. Scegli **Prepara una finestra di Edge per la lezione**, torna a Filow e inserisci **Apri Cloud Lab**. Attiva il riconoscimento personale nelle impostazioni e pronuncia la frase registrata quando richiesto. Verifica la finestra, il turno e l’indirizzo esatto prima di scegliere **Apri una volta**. L’alunno sposta il cursore evidenziato della temperatura. Filow legge la temperatura e il punto di rugiada dalla pagina e spiega il cambiamento. Scegli **Ferma la lezione** o premi Ctrl+Shift+F12 per interrompere. Dopo un arresto imprevisto, riapri la lavagna e controlla l’azione interrotta. Se manca un’osservazione, l’esercizio resta in pausa.

Trascina l'angolo di un elemento per ridimensionarlo in tempo reale: vista 3D,
schede con immagini, galleria, video, slide e fumetto della risposta seguono il
puntatore prima del rilascio. La maniglia a puntini sposta l'elemento.
L'altezza minima della galleria lascia spazio a ogni immagine, alla sua
didascalia e ai comandi. Fai doppio clic su una maniglia per ripristinare la disposizione.

I segnaposto inseriti dal filtro privacy del fornitore vengono rimossi dai titoli delle schede e dalle etichette dei disegni, salvo quelli scritti nella domanda. Il testo della risposta e l?avviso sui nomi nascosti restano invariati.

OK Filow è un aiutante dell'app desktop che vede lo schermo sotto il mouse e risponde a voce, con un
puntino che può indicare ciò di cui parla. Gesti (un altro tasto premuto mentre tieni una
combinazione la annulla):

- **Tieni Ctrl+Alt** e parla per chiedere di ciò che è sullo schermo (la combinazione si cambia nelle sue impostazioni). Un puntino tenue conferma la pressione dei tasti. Attendi il segnale di ascolto prima di parlare. Se rilasci subito i tasti o usi un’altra scorciatoia, l’indicatore scompare. Dopo un clic con un modificatore premuto o dopo aver aggiunto Maiusc, rilascia tutti i modificatori prima di riprovare. Su Windows la digitazione con AltGr lascia chiuso il microfono.
- **Tieni Ctrl+Win** per dettare nel campo attivo, in qualsiasi app; **tocca Ctrl+Win due volte** per il vivavoce.
- **Tocca Ctrl due volte** per aprire una casella e scrivere la domanda.

Di default le risposte vengono dal modello su questo PC. Nulla esce dal PC senza il tuo sì: la prima
volta che uno screenshot, la tua voce o le tue parole andrebbero a un servizio, un avviso dice cosa va
dove, e ogni invio mostra "Esce dal PC" finché dura ([docs/okfilow/OUTBOUND.md](docs/okfilow/OUTBOUND.md)).
Parla con una voce naturale che gira su questo PC, con la voce di sistema come riserva
([docs/okfilow/VOICE.md](docs/okfilow/VOICE.md)). Il parlato funziona in inglese, italiano, russo,
rumeno e giapponese ([docs/stt/LANGUAGES.md](docs/stt/LANGUAGES.md)).
La voce locale può iniziare dalla prima proposizione mentre arriva la risposta. La voce online avvia una registrazione appena è disponibile una frase completa.
Sui PC con almeno 6 GiB di RAM totale e 2 GiB liberi, quando è inattivo, OK Filow precarica il riconoscitore installato per le domande e poi la voce naturale, se selezionata. Il pannello carica l’elenco delle voci di sistema all’inizio di una domanda. Stop, Riprendi e la frase evidenziata mantengono la loro posizione.
Nelle impostazioni della voce naturale, Automatico sceglie una voce per la lingua della risposta,
seguendo le preferenze di un solo ascoltatore in un confronto alla cieca. Il giapponese mantiene la voce precedente e parla a velocità 1,0.
Puoi comunque scegliere una delle dieci voci; una scelta esplicita già salvata viene mantenuta.
La velocità della voce (da 0,8x a 1,3x) vale per la voce naturale, quella di sistema e quella online;
Anteprima dice una breve frase nella lingua dell'interfaccia a quella velocità. 1,0x è il ritmo
abituale di ogni lingua.
"Ricorda cose su di me" (spento all'inizio) tiene, dopo ogni risposta, fino a 3 brevi preferenze o
fatti che dici su di te, solo su questo PC, e ne aggiunge fino a 5 pertinenti alle domande successive;
l'elenco mostra quando e da quale domanda è stato appreso ognuno, con Elimina ed Elimina tutto. Online
chiede prima, nominando "le tue preferenze salvate" ([docs/okfilow/MEMORY.md](docs/okfilow/MEMORY.md)).
La voce locale pronuncia in inglese i termini comuni dell'interfaccia e le etichette inglesi
citate dallo schermo, mantenendo la stessa voce. Espande date, orari, anni, importi e versioni
prima di parlare e conserva una breve coda silenziosa. Le forme numeriche russe, rumene e
giapponesi richiedono ancora una revisione madrelingua.

Avvicina il mouse al fumetto di OK Filow per fermare sia il fumetto sia il puntatore. Fai clic sulla X, premi Esc, scuoti il mouse in orizzontale oppure tieni premuti i tasti per parlare e di’ «chiudi». Esc raggiunge anche l'app in primo piano e interrompe la risposta vocale. Facendo clic sul fumetto o sulla X, il focus della tastiera resta in quell'app. Puoi disattivare il gesto nel pannello di OK Filow. Avvisi ed errori scompaiono dopo 6-20 secondi di lettura. OK Filow risponde nella lingua della domanda e usa la lingua dell’interfaccia quando non riesce a riconoscerla. Se sul PC manca una voce per la lingua della risposta, OK Filow prova la voce naturale installata e poi una voce di sistema disponibile. Con la sola voce di sistema inglese, le risposte in russo e giapponese restano sullo schermo. Il fumetto spiega una volta per lingua come aggiungere la voce desiderata. Per leggere le risposte concluse o interrotte sono previsti 0,4 secondi a parola e almeno sei secondi. Se ci sono schede, contenuti multimediali o il comando Riprendi, la risposta resta aperta. Il passaggio del mouse sospende il conto alla rovescia.

I segni sullo schermo seguono le frasi pronunciate e mantengono le posizioni precedenti mentre la risposta cresce. Il puntatore e la sua etichetta si muovono insieme nello spazio libero; se il percorso è occupato, il puntatore viene nascosto per non coprire il testo rilevato. Il fumetto cresce gradualmente (senza animare le dimensioni quando è attiva la riduzione del movimento). La vista 3D usa punti sulle superfici e linee distanziate, con etichette leggibili in entrambi i temi; i margini vuoti lasciano passare i clic.

Per una domanda iniziale in inglese come «Where is the Archive button?», Filow chiede al piccolo modello locale di indicare il centro del controllo quando dispone di una sola schermata e non ha né un bersaglio individuato da Windows né informazioni richiamate dalla memoria. Il benchmark copre questa formulazione.

Quando fai una domanda su una tabella visibile, l’assistente schermo sul dispositivo può leggere fino a 60 celle visibili in ordine di riga insieme alla schermata.

Il puntatore raggiunge un riquadro con etichetta sul bersaglio. Con il movimento ridotto appare subito. La risposta si dispone accanto al bersaglio e segnala se Filow non riesce a trovarlo. Le linee del modello usano corsie più ampie e preferiscono punti interni alla superficie visibile di ogni parte. Nel tema chiaro il modello ha uno sfondo grigio-azzurro, bordi del rivestimento più definiti e un'ombra compatta.

## Add-in per PowerPoint

Un riquadro attività per PowerPoint vive in [apps/powerpoint](apps/powerpoint/README.md). Le note del relatore diventano lo script (una slide per sezione, le righe `-` sono i punti), il riquadro segue la slide selezionata mentre modifichi, e gestisce da sé il microfono su Windows e in PowerPoint per il web, oppure altrove rispecchia una sessione tramite codice. PowerPoint nasconde i riquadri durante una presentazione e non offre un'API per seguirla, quindi sul palco la vista dal vivo è il mirror sul telefono o l'app desktop. Compila con `npm run build -w apps/powerpoint`; il riquadro viene poi servito dall'app web sotto `/powerpoint/`.

**Windows e macOS, un clic.** Scegli la voce per aggiungere Filow a PowerPoint nel menu desktop. Filow crea un certificato per localhost e lo rende attendibile per il tuo utente (Windows: una finestra di conferma; macOS: la password del portachiavi di login una volta), avvia un proxy HTTPS sulla porta 4749 davanti all'app e registra l'add-in per PowerPoint: tramite la chiave di sideload per sviluppatori di Office su Windows (HKCU, senza admin) o la cartella `wef` del container di PowerPoint su macOS. Riavvia PowerPoint e Filow è nella scheda Home (Mac: Inserisci → Miei componenti aggiuntivi). Il riquadro parla con l'app su questo computer, quindi tieni Filow in esecuzione mentre presenti; su Mac il riquadro è una vista (Office per Mac non dà il microfono agli add-in), quindi avvia la sessione nell'app o dal telefono. Il menu ha "Rimuovi Filow da PowerPoint su questo PC" per annullare.

**Altri computer.** PowerPoint carica gli add-in solo via HTTPS e non ne mostra mai uno da solo: ha bisogno di un file manifest. Dall'app desktop: attiva **Condividi sul telefono da qualsiasi rete**, poi menu → **Add-in PowerPoint: salva il manifest per un altro computer…**; il file punta all'URL del tunnel pubblico. Caricalo in PowerPoint per il web (Home → Componenti aggiuntivi → Altri componenti aggiuntivi → Miei componenti aggiuntivi → Carica il mio componente aggiuntivo) oppure, su Windows, tramite una cartella condivisa attendibile (passaggi nel README dell'add-in). L'URL del tunnel cambia ogni volta che la condivisione riparte, quindi questo serve per provare; per un'installazione permanente fai il deploy sul tuo server con HTTPS, imposta `PUBLIC_ORIGIN=https://your-domain` in `.env`, e la stessa voce di menu scrive un manifest per quel dominio.

### Script dalle slide senza note

Nel riquadro, **Genera script dalle slide** legge ogni slide (titoli, testo, tabelle, testo alternativo, note dove l'host le espone) e chiede al server 3–5 punti parlati per slide; le slide con note mantengono le note. Le slide con poco testo o con un'immagine inviano anche una piccola immagine della slide così grafici e numeri vengono letti. Rivedi il risultato in un editor prima che sostituisca lo script. Online usa Claude Haiku 5.5 tramite OpenRouter (testo attraverso il filtro PII); con la Modalità offline o `GENERATE_PROVIDER=ollama` usa Gemma 4 E2B tramite Ollama (scaricalo in Impostazioni > Modelli locali; E4B su 16 GB, Qwen3-VL 2B come opzione leggera). Su questo PC il riquadro entra da solo nella sessione dell'app desktop; su un altro computer inserisci il codice di abbinamento.

## Estensione per il browser (deck di slide HTML)

Per deck reveal.js, Slidev, Marp, impress.js, Canva e Pitch nel browser: il pannello laterale dell'estensione si abbina alla tua sessione Filow, **genera lo script dal deck** (scorre le slide al posto tuo) e **segue** la slide dal vivo così il prompter, il telefono e la spunta restano sincronizzati. Installazione: scarica `Filow-extension-<version>.zip` dalla release, decomprimilo, apri `chrome://extensions` (o `edge://extensions`), attiva la Modalità sviluppatore, **Carica estensione non pacchettizzata** → la cartella decompressa. Firefox: `about:debugging` → Questo Firefox → Carica componente aggiuntivo temporaneo → `manifest.json`. Clicca l'icona nella barra degli strumenti, inserisci il codice di abbinamento mostrato dall'app (i valori predefiniti puntano all'app desktop su questo PC), poi "Usa questa scheda come deck". Nessuna chiave API vive nell'estensione.

## Formato dello script

`script.md` (modificabile anche dal pulsante **Modifica punti** nell'app):

```md
# Section title
- first talking point
- second talking point

# Next section
- another point
```

La modalità web legge `script.md` nella cartella del progetto. L'app desktop lo legge dalla sua cartella di configurazione. Puoi sovrascriverlo con la variabile d'ambiente `FILOW_SCRIPT` (percorso assoluto).

---

## Struttura del progetto

La [mappa del repository](AGENTS.md#repository) elenca le app e i pacchetti condivisi. Il documento di [architettura](ARCHITECTURE.md) descrive il protocollo di sessione e come si collegano le viste.

---

## Risoluzione dei problemi

**"OPENROUTER_API_KEY is not set"** – web: compila `.env.local` e riavvia `npm run dev` / il servizio systemd. Desktop: modifica `.env` nella cartella di configurazione (menu → Apri la cartella di configurazione) e riavvia.

**Il microfono non chiede mai il permesso sul deploy server** – sei in HTTP semplice. I browser espongono il microfono solo su HTTPS o `localhost`. Usa i passaggi con Caddy o un tunnel SSH.

**La modalità Auto dice "skipped: not-allowed"** – il browser ha bloccato il microfono. Clicca l'icona fotocamera/microfono nella barra degli indirizzi e consentilo, poi premi di nuovo Avvia.

**App desktop: "no transcription backend available"** – aggiungi una chiave ElevenLabs o OpenAI in `.env`. Web Speech non esiste dentro l'app desktop.

**I punti non passano mai a STARTED** – controlla il piè di pagina: **Chiamate** dovrebbe salire. Se è 0, la route decide sta fallendo; il chip di errore in alto mostra il perché. Se le chiamate salgono ma nulla scatta, esprimi l'idea in modo più diretto o passa un `threshold` (predefinito 0.7) / `sureThreshold` (predefinito 0.85) più basso dove viene creato l'Engine: `new Engine({ decide })` in `apps/web/components/useEngine.ts` (riga 70), e in `apps/powerpoint/src/taskpane.tsx` per il pannello di PowerPoint.

**Porta 4747 già in uso** – web: cambia `-p 4747` negli script di `package.json`. Desktop: imposta la variabile d'ambiente `FILOW_PORT` prima dell'avvio.

**Windows SmartScreen / macOS Gatekeeper blocca l'app** – le build non sono firmate. Vedi le note in [App desktop: installazione e avvio](#app-desktop-installazione-e-avvio).

Il volo del puntatore dura al massimo 900 ms. Le etichette in arrivo mantengono 8 px dal testo e dai divisori rilevati. Gli accenti di arrivo nel tema chiaro hanno contorni scuri. Numeri e colonne delle parti del modello restano fissi durante rotazione e trascinamento. Le righe possono spostarsi quando una posizione fissa richiederebbe una curva all'indietro; righe e linee cambiano gradualmente in 160 ms. Il calcolo dei percorsi avviene in un worker per non bloccare l'animazione. Il puntatore avanza senza inversioni con una partenza graduale; nel tema chiaro le linee e l'anello di arrivo a grandezza piena hanno un contorno scuro.

Le risposte di OK Filow, le lezioni sulla lavagna e i lavori degli agenti ricevono la data locale e il giorno della settimana. Non vengono aggiunte altre informazioni su di te o sul PC.

All'arrivo, la punta resta sull'angolo del bersaglio. L'anello lascia libero il quadrante rivolto al testo e l'ombra della freccia scompare. Accelerazione e frenata mantengono continuo il movimento del puntatore.

### Tempi di risposta di OK Filow

OK Filow prepara il modello locale delle risposte prima della domanda quando la
memoria lo consente. Su una scheda grafica piccola può attendere la domanda per
non rimuovere dalla memoria il modello usato per la presentazione. Il microfono
si chiude quando rilasci i tasti; Filow completa quindi il riconoscimento delle
parole prima di rispondere. Il puntatore distingue l'apertura del microfono
dall'ascolto e dall'elaborazione della risposta.
Le risposte locali usano un'immagine dello schermo più piccola per ridurre il
tempo di elaborazione. Le risposte online mantengono la stessa dimensione.
I controlli riconosciuti sullo schermo conservano le posizioni originali per
le indicazioni del puntatore.

Quando la fatturazione è disattivata, la pagina account indica che gli abbonamenti non sono ancora disponibili. Le funzioni locali restano disponibili e gli abbonati possono ancora gestire il proprio abbonamento.

## Protezioni per risposte locali e rimozione

Una risposta locale viene riprovata una volta solo se non contiene parole né segni validi sullo schermo. Un puntatore senza testo conta come risposta: Filow aggiunge una breve frase dalla sua etichetta nella lingua dell’interfaccia, oppure "Proprio qui." se manca, e registra che le parole sono state aggiunte dall’app. I tag BOX con due coordinate diventano punti, con il normale allineamento agli elementi dello schermo. Se entrambi i tentativi sono davvero vuoti, Filow spiega il problema. Le richieste interne di disegni e puntamento mantengono la propria verifica separata.

Le risposte locali richiedono Ollama 0.9.0 o successivo per le API, oltre all'eventuale versione minima superiore richiesta dal modello scelto. La configurazione e le risposte controllano il server in esecuzione; una versione vecchia o un runtime irraggiungibile ricevono una spiegazione con le istruzioni per risolvere.

Le Impostazioni offrono la cancellazione dei modelli solo per download completati e registrati da Filow nel profilo corrente, con server e digest corrispondenti. I modelli preesistenti, modificati o di proprietà non verificata vengono conservati. Il profilo registra anche l'avvio e il completamento dell'installazione del runtime; disinstallare Filow continua a conservare runtime e modelli per impostazione predefinita. Queste protezioni non automatizzano la rimozione del runtime o la pulizia tramite il programma di disinstallazione.

Il modello di confronto facoltativo richiede i file mancanti a Hugging Face solo dopo la tua autorizzazione. La prova privata funziona anche senza il modello.

Quando Giorno per giorno verifica un resoconto, mostra un messaggio durante il caricamento del modello locale. Se il modello non è disponibile, spunta manualmente l’attività.

Il programma di installazione per Windows esclude le funzioni sperimentali di controllo del computer e nasconde la relativa impostazione. Il download apparirà nelle impostazioni di OK Filow quando Filow pubblicherà una versione firmata. In una copia di sviluppo con il driver già installato, chi presenta può selezionarlo o rimuoverlo dalle stesse impostazioni.

La funzione sperimentale chiede conferma per scorciatoie come Alt+F4, Ctrl+W e Maiusc+Canc e quando il testo del controllo cliccato o della sua finestra di dialogo indica che il passaggio elimina un elemento, lo sposta nel Cestino, scarta le modifiche, disconnette l’utente, esce da un’app o chiude una finestra o una scheda. Legge il nome del controllo, non il titolo della finestra né il testo che digita, e non legge mai il testo di un campo password.
