# Kira e Ayumi — piano di sviluppo

Un gioco open world rilassante nel browser. Kira, gattina nera di circa 4 mesi, esplora con la sorellina Ayumi la zona dei supermercati di Cuneo, fino ai primi campi. Niente dialoghi, niente punteggi, niente modo di perdere.

![Mappa delle zone](docs/mappa-zone.png)

---

## 1. L'idea in breve

**Tre regole che decidono tutto il resto**

1. **Si sa sempre che cosa fare.** Pochi pensieri di Kira dicono che cos'è una cosa e che cosa farne; annusando, zampette dorate portano fin lì. Niente mappa, niente elenchi di missioni, niente fretta. Chi preferisce il silenzio toglie i pensieri dalle Opzioni.
2. **Ayumi è la guida.** Quando c'è qualcosa di interessante, è lei che drizza le orecchie, si ferma a guardare, ci va incontro e si volta ad aspettare. Va dalla stessa parte delle zampette dorate.
3. **Niente può andare male.** Le auto frenano sempre, le cadute finiscono in piedi, Ayumi non si perde mai davvero.

**Arco della partita** (obiettivo: 45–60 minuti per il percorso principale, 2–3 ore per trovare tutto)

| Momento | Luogo | Cosa succede |
|---|---|---|
| Alba | Scatolone dietro l'In's | Le sorelle si svegliano. Lontano, il Monviso si accende di rosa. |
| Mattina | Lidl, campo, In's | Si impara giocando: correre, saltare, zampate, miagolii. |
| Mezzogiorno | Boschetto, Eurospin | Primo attraversamento, primi incontri. |
| Pomeriggio | Parco, Cascina Vecchia, Totò | La città si dirada. Il vecchio cane, le galline, i castagni. |
| Tramonto | Frutteto, campi | Si apre la bealera: il prato si allaga e diventa uno specchio delle Alpi. |
| Notte | Balla di fieno | Stelle, grilli, le due gatte acciambellate. Poi si continua liberi. |

La "Grande Acqua" è l'omaggio a *Flow*, ma è anche vera: nella pianura cuneese i prati si irrigano per scorrimento, facendo uscire l'acqua dai canali.

**Stagione:** settembre. Verde ancora pieno, luce dorata, mele nei frutteti, storni al tramonto.

---

## 2. Il luogo

Ho scaricato i dati OpenStreetMap della zona: Lidl (via Pertini), In's ed Eurospin stanno tutti entro 360 metri, quindi **possiamo usare la scala reale 1:1**. L'area è di 620 × 1080 m. Dal Lidl ai campi in linea d'aria sono circa 840 m: tre o quattro minuti di corsa per una gattina, molti di più curiosando.

| # | Zona | Dal vero | Nel gioco |
|---|---|---|---|
| 1 | **Lidl** | Parcheggio grande, vetrate | Carrelli, piccioni, tettoia per la pioggia, storni al tramonto |
| 2 | **Il campo tra i due** | Un campo agricolo vero, 76 × 72 m, chiuso tra Lidl e In's | Erba altissima: qui le gatte spariscono e si gioca a nascondino. **È la scena di prova del gioco.** |
| 3 | **In's** | Retro con piazzale | **La tana**: lo scatolone che si riempie dei tesori trovati |
| 4 | **Il prato del cantiere** | Grande area segnata come cantiere | Erba selvatica, pozzanghere, una gru ferma su cui salire |
| 5 | **Boschetto** | Macchia di alberi accanto all'Eurospin | Primo bosco: ombra, foglie, un riccio |
| 6 | **Eurospin** | Negozio e parcheggio | L'unico interno visitabile: di sera, luci basse e frigoriferi che ronzano |
| 7 | **El cit parc d'la Castagna** | Parco lungo 550 m | Castagni, ricci di castagna da far rotolare, panchine |
| 8 | **Cascina Vecchia** | Una cascina rimasta dentro la città | Galline, fienile a più livelli, un vecchio cane |
| 9 | **Statua di Totò** | C'è davvero ("ho fatto il militare a Cuneo") | Kira può sedersi sulla bombetta |
| 10 | **Frutteto** | Filari a sud-est | Mele che cadono, cassette, rami bassi |
| 11 | **Ferrovia Cuneo–Ventimiglia** | Binario con fascia di verde | Il treno che passa e solleva le foglie |
| 12 | **Campi e bealera** | Campi e strada sterrata | La Grande Acqua, il fieno, l'airone |

**Skyline con posizioni vere.** Direzioni e distanze calcolate dalle coordinate reali: Monviso a nord-ovest (313°, 48 km), Bisalta a sud-sud-est (151°, 13 km), Argentera a sud-ovest (219°, 28 km). La Bisalta è in fondo ai campi, quindi la passeggiata verso la campagna punta sempre alla montagna.

**Insegne semi-inventate.** In questo piano uso i nomi veri per capirci; nel gioco compaiono questi, senza loghi originali:

| Dal vero | Nel gioco | Insegna |
|---|---|---|
| Lidl | **Lidol** | Un sole giallo su fondo blu |
| In's | **In'sieme** | Due code intrecciate: è la casa delle sorelle |
| Eurospin | **Eurotrottola** | Una trottola che gira davvero |
| McDonald's | **McMicio** | Due orecchie da gatto al posto degli archi |

**Licenze poetiche dichiarate**
- La bealera è spostata: il fosso segnato sulla mappa scorre circa 700 m più a ovest.
- La caserma Vian resta un muro di cinta con gli alberi dietro: è area militare e non serve ricostruirla.
- Le altezze degli edifici vanno stimate: OSM le riporta solo per una minima parte.
- Gli esseri umani si intuiscono soltanto: finestre accese, qualche auto, una mano che posa una ciotola.

---

## 3. Lo stile visivo

**Il modello è *Luca*, della Pixar** (scelto il 27/12/2026; prima era *Flow*, con le pennellate). Forme tonde e leggibili, superfici pulite, colori pieni, occhi grandi ed espressivi, pelo morbido, luce calda con ombre colorate, sfondo appena sfocato come in un vero obiettivo. Niente contorni neri e niente pennellate.

**Il paese.** Mai periferia spoglia, né di giorno né di notte: un posto mediterraneo, piacevole e rilassante. Intonaci albicocca, rosa e ocra, archi, tetti di coppi, persiane verdi e azzurre, vasi e rampicanti; la notte è blu, con lampioni caldi e finestre accese. Niente tralicci né blocchi grigi.

### Come lo otteniamo

| Elemento | Tecnica |
|---|---|
| **Superfici** | Una funzione comune a tutti i materiali: tinta quasi uniforme, un rilievo leggero e una ruvidezza propria. Smalto, vetro e occhi riflettono il cielo dell'ora. |
| **Luce** | Sole caldo con ombre morbide, luce del cielo, rimbalzo caldo dal suolo. Ombre verso l'indaco, mai nere. |
| **Aria** | Foschia per altezza e distanza, raggi tra gli alberi, pulviscolo e semi in controluce. |
| **Cielo** | Cumuli tondi modellati con grappoli di sfere (`tools/world/clouds.py`) e illuminati dal sole di quel momento. |
| **Piazze** | Porfido ad archi davanti a ogni negozio, chiuso da una fascia di pietra chiara. |
| **Erba** | Centinaia di migliaia di fili vicino alla camera, ciuffi a media distanza, colore uniforme lontano. Un solo campo di vento muove tutto; le gatte lasciano una scia. |
| **Alberi** | Chiome a "nuvola" di foglie con normali sferiche, per masse di luce morbide. |
| **Pelo** | Gusci sovrapposti attorno al corpo: di più sulle schede potenti, nessuno sul profilo minimo. |
| **Acqua** | Riflesso planare, colore secondo la profondità, increspature vere attorno alle zampe. |
| **Finitura** | Occlusione ambientale, bagliore leggero, sfocato da obiettivo sullo sfondo, colore diverso per ogni ora. |

### Kira: il problema del gatto nero

Una gatta nera rischia di diventare una macchia senza forma. Quindi:
- il pelo non è nero ma **bruno-blu molto scuro**, con riflessi rossicci al sole;
- il cielo le disegna sempre un **bordo di luce** lungo la schiena;
- la sagoma è ammorbidita da ciuffi di pelo su guance, petto e coda;
- orecchie traslucide in controluce e occhi grandi, che sono il punto più luminoso;
- le scene mettono sempre qualcosa di più chiaro dietro di lei.

Proporzioni da 4 mesi: orecchie e zampe troppo grandi, corpo sottile, circa 20 cm alla spalla. Da ritarare sulle foto.

### Ayumi: il problema opposto

Ayumi è **bianca con chiazze grigie**; una le copre la testa da un lato, compresi un occhio e un orecchio. Il bianco al sole rischia di bruciarsi e perdere forma. Quindi:
- il bianco non è mai puro: **avorio al sole, azzurro in ombra**, e raccoglie i colori di ciò che ha vicino (verde nell'erba, arancio al tramonto);
- le chiazze sono disegnate a mano sulla texture, con il bordo sfrangiato dal pelo, non generate a caso;
- la chiazza sull'occhio la rende riconoscibile da lontano, anche solo dal muso che spunta dall'erba.

**Il contrasto tra le due diventa gioco.** Di notte Kira svanisce e Ayumi è il punto chiaro da seguire; nella nebbia succede il contrario, e per ritrovare la sorella bisogna miagolare. Acciambellate insieme formano uno **yin e yang**: è l'immagine del titolo e del salvataggio.

---

## 4. Le gatte

### Movimento

Animazione **procedurale**, non clip registrate: si adatta a gradini, muretti e pendenze senza scivolare.
- Passo, trotto e galoppo come cicli di appoggio delle quattro zampe, con cinematica inversa sul terreno.
- Schiena elastica, coda a catena fisica, respiro, battito di ciglia.
- **Le orecchie si girano verso i suoni prima della testa.** È una regola usata anche dagli animatori di *Flow*.
- Goffaggine da cucciola: frenate lunghe, salti presi male, scatti improvvisi senza motivo.

### Comandi

| Azione | Tastiera e mouse | Gamepad |
|---|---|---|
| Muoversi / guardare | WASD o frecce / mouse | Levette |
| Correre | Shift | Grilletto destro |
| Saltare, arrampicarsi | Spazio | A |
| Acquattarsi e agguato | C | B |
| Zampata, prendere in bocca | F o clic sinistro | X |
| Miagolare | E | Y |
| Annusare (gli odori diventano scie di colore) | Q o clic destro | Grilletto sinistro |
| Acciambellarsi (con Ayumi: salva e fa passare il tempo) | Tieni R | Tieni giù sulla croce |
| Cambiare visuale: media, lontana, con gli occhi di Kira, vicina | V | Select |

### Ayumi

Segue le **tracce** di Kira: il gioco registra il percorso, salti compresi, e lei lo rifà a modo suo. Così può andare ovunque vada Kira, senza una mappa di navigazione da calcolare.

| Stato | Che cosa fa |
|---|---|
| Segue | A 1–4 m, tagliando le curve, a volte sorpassando |
| Curiosa | Si stacca, annusa, gioca con ciò che trova |
| **Invita** | Punta la prossima scoperta, ci va, si volta ad aspettare |
| Imita | Se Kira si siede, dopo un po' si siede anche lei |
| Gioca | Agguati, rincorse, lotta finta |
| Ha paura | Tuono, treno, cane: si nasconde dietro Kira |
| Ha sonno | Rallenta e sbadiglia: è ora della tana |

Miagolando, Ayumi risponde sempre, e il suono viene da dove si trova: serve davvero nella nebbia e nell'erba alta. Se resta troppo indietro, rientra fuori campo.

### Camera

A 35–45 cm da terra, grandangolare, con leggero ritardo e respiro da macchina a mano. Dopo qualche secondo di immobilità parte la **regia**: un lento piano sequenza attorno alle gatte. Il movimento a mano si può disattivare.

---

## 5. Eventi e scoperte

### Eventi grandi

| Evento | Come parte | Che cosa si vede |
|---|---|---|
| **Il carrello ribelle** | Zampata a un carrello | Parte piano, attraversa il parcheggio, i piccioni si alzano |
| **Le porte magiche** | Sedersi davanti al sensore dell'Eurospin | Le porte si aprono: esplorazione notturna tra gli scaffali |
| **Il temporale** | Una volta, nel pomeriggio | Riparo sotto la tettoia, poi pozzanghere e arcobaleno |
| **Gli storni** | Tramonto al Lidl | Migliaia di uccelli disegnano forme nel cielo |
| **La nebbia** | Mattina nei campi | Ayumi, bianca, scompare: resta la chiazza grigia. Ci si ritrova miagolando |
| **Il treno** | A orari fissi | Prima vibrano le orecchie, poi foglie ovunque |
| **Il vecchio cane** | Cascina Vecchia | Fa paura, poi si addormenta con le gatte sulla schiena |
| **La mongolfiera** | Una mattina limpida | Passa lenta e silenziosa, la sua ombra attraversa i campi |
| **La Grande Acqua** | Tramonto, chiusa della bealera | Il prato si allaga e riflette le montagne |
| **La notte di stelle** | Dormire sulla balla di fieno | Finale, poi esplorazione libera |

### Scoperte piccole (24 previste)

- **Tesori per la tana:** piuma, tappo, scontrino che vola, ghianda, nastro, riccio di castagna, mela, campanellino. Si portano in bocca e restano visibili nello scatolone.
- **Incontri:** riccio, airone, galline, lucertola, corvo che ruba le patatine, gatto anziano sul muretto.
- **Luoghi:** cima della gru, bombetta di Totò, pilone votivo con il lumino, tetto del fienile, nido nel lampione.
- **Momenti:** ombre cinesi sul muro dell'In's, riflesso nella vetrina, vapore caldo dalla grata, prima mela rubata, cartello del veterinario davanti al quale entrambe abbassano le orecchie (l'ambulatorio c'è davvero, poco fuori mappa).

### Come si capisce che cosa fare

- **Annusare** dice che odore c'è nell'aria e quanto è lontano, e fa comparire le zampette dorate: girano attorno agli edifici e restano finché si arriva.
- **All'arrivo** un pensiero di Kira dice che cosa si può fare lì, e cambia con ciò che succede (il cane che abbaia, le zampate che mancano al volantino).
- **Accanto a una cosa** che si può toccare compare il gesto, con il tasto o il bottone di chi gioca.
- **I tesori** si portano nello scatolone della tana. Appena se ne prende uno le zampette mostrano la strada di casa; ognuno accende una delle otto lucine sopra lo scatolone.
- **L'album** ha un indovinello per ogni ricordo che manca.

I testi stanno tutti in `src/story/clues.ts`; una prova controlla che ogni ricordo abbia i suoi.

---

## 6. Suono

- **Ambiente** a strati per zona e ora: traffico lontano, frigoriferi, grilli, campane, vento, acqua.
- **Voci delle gatte:** l'ideale è registrare **le vere Kira e Ayumi**, come si fece per *Flow* con animali veri. Bastano il telefono e qualche minuto. In alternativa, registrazioni con licenza libera.
- **Musica generativa:** pianoforte ovattato, archi leggeri, campanelli, con molte pause. Cambia con luogo, ora e quiete, e non ricomincia mai uguale. Nessun problema di diritti.
- Le fusa si sentono quando le gatte sono vicine e ferme.

---

## 7. Tecnologia

Versioni controllate su npm il 26/12/2026. È la stessa base di `../snowboard` (Vite 8, TypeScript 7, Vitest).

| Scelta | Versione | Perché |
|---|---|---|
| **three.js** con `WebGPURenderer` e TSL | 0.188.0 | Leggero, enorme base di esempi, effetti già pronti: occlusione, raggi di luce, profondità di campo, antialiasing temporale, sonde di luce, sole a cascata |
| **Rapier** | 0.21.0 | Fisica in WASM: controllo del personaggio, oggetti da spingere, raggi per la camera |
| **Web Audio** | nel browser | Suoni, voci e musica generativa sintetizzati dal gioco: niente file da scaricare e nessun diritto di terzi. Tone.js si è rivelato superfluo |
| **Vite + TypeScript** | 8.4.6 / 7.1.2 | Sviluppo rapido, risultato in file statici |
| **Vitest + Playwright** | — | Prove della logica e fotogrammi di confronto |

**Scartate**
- *Babylon.js*: ottimo, ma più pesante e con meno materiale per uno stile pittorico su misura.
- *Unity e Godot per il web*: scaricamenti grandi e meno controllo sul rendering nel browser.
- *React Three Fiber, motori a entità, navmesh*: complessità che questo gioco non richiede.

**Il punto delicato.** Il manuale di three.js definisce ancora `WebGPURenderer` sperimentale, anche se molto maturato. Lo scelgo perché alcuni effetti che ci servono (illuminazione globale, profondità di campo migliore) esistono solo lì, ed è lì che si concentra lo sviluppo. Dove manca WebGPU passa da solo a WebGL 2. Ci tuteliamo bloccando la versione esatta e provando entrambe le modalità a ogni fase.

### Struttura

```
akira-the-cat/
├── PIANO.md
├── docs/                 mappa e riferimenti
├── tools/                script eseguiti a mano, non nel gioco
│   ├── world             mappa reale → public/world
│   ├── skyline           montagne da dati altimetrici
│   ├── textures          pennellate, foglie, rumore
│   ├── shots             fotogrammi di controllo e velocità
│   └── cat               modello delle gatte → .glb
├── public/               modelli, texture, suoni
├── src/
│   ├── main.ts
│   ├── core/             ciclo, input, salvataggio, qualità
│   ├── render/           renderer, pittura, luce, cielo, finitura
│   ├── world/            terreno, edifici, erba, alberi, acqua, meteo
│   ├── cats/             corpo, andatura, pelo, Kira, Ayumi
│   ├── camera/
│   ├── events/           un file per evento, stessa interfaccia
│   ├── audio/
│   └── ui/               titolo, pausa, album
└── tests/
```

**Il mondo nasce dai dati.** Uno script trasforma la mappa in edifici, strade, parcheggi, filari e siepi; un secondo file, scritto a mano, aggiunge i dettagli e le correzioni. Rigenerando la mappa le modifiche manuali non si perdono.

### Obiettivi di prestazioni

| Profilo | Riferimento | Obiettivo |
|---|---|---|
| Alto | RTX 3060 (questo PC) | 60 fps a 1440p |
| Medio | Intel Iris Xe (questo PC) | Almeno 30 fps a 1080p con risoluzione adattiva |
| Compatibile | WebGL 2 | 30 fps, erba ed effetti ridotti |

Primo caricamento sotto i 25 MB, totale sotto gli 80 MB. La qualità si regola da sola. Telefoni e tablet partono da un profilo leggero.

---

## 8. Fasi

Tutte le fasi sono costruite (27/12/2026). Manca il tuo giudizio, soprattutto su ciò che da qui non si può valutare.

| Fase | Che cosa c'è | Che cosa resta debole |
|---|---|---|
| 0 Fondamenta | Mappa vera di Cuneo, WebGPU con ripiego su WebGL 2, telefoni e tablet, ripartenza automatica se la grafica cade | — |
| 1 Kira | Modello, manto, andature, salti misurati, presa al bordo, passaggio sotto le auto | Somiglianza con la Kira vera (servono le foto); in primissimo piano il pelo sembra peluche |
| 2 Il fotogramma | Paese mediterraneo: intonaci caldi, portici, coppi, persiane, bouganville, pini e cipressi, tende a righe | Cespugli e cipressi, con la camera a meno di un metro, mostrano il cuore scuro |
| 3 Ayumi | Segue, invita, imita, gioca, si spaventa, risponde, dorme addosso a Kira | — |
| 4 Il mondo intero | Dieci zone, ciclo del giorno, pioggia, nebbia, arcobaleno, interno di Eurotrottola | — |
| 5 Eventi | 34 ricordi, dieci specie di animali, tesori da portare nello scatolone, album con le foto, salvataggio, consigli e zampette dorate | — |
| 6 Suono | Ambienti, voci, musica generativa, fusa, tutto sintetizzato | Misurato, mai giudicato a orecchio |
| 7 Rifinitura | Titolo, pausa, album, opzioni, comandi, crediti, gamepad | Provato solo con Chrome |

**A ogni fase controllo:** compilazione e test puliti, nessun errore in console, fotogrammi da punti fissi confrontati con i precedenti, velocità misurata nei profili.

---

## 9. Rischi

| Rischio | Contromisura |
|---|---|
| **Le gatte non convincono** (il più serio) | Si affrontano per prime. Se il modello fatto da noi non regge alla fine della fase 1, si parte da un modello già pronto con licenza adatta e si tengono pelo e movimento nostri |
| Kira illeggibile al buio | Bordo di luce, occhi, sfondi più chiari: provato in fase 2 a tutte le ore |
| Erba troppo pesante | Tre livelli di dettaglio e densità legata al profilo |
| Cambi in three.js | Versione bloccata, aggiornamenti solo tra una fase e l'altra |
| Sonde di luce non all'altezza | Le provo in fase 2; riserva: luce del cielo più occlusione |
| Mondo grande ma vuoto | Una cosa da scoprire ogni 30–40 metri; se serve si restringe l'area |

---

## 10. Diritti e licenze

- **Mappa:** serve la dicitura "© OpenStreetMap contributors" nei crediti; il file del mondo ricavato dai dati resta sotto licenza ODbL.
- **Insegne:** nomi semi-inventati e disegni nostri, senza loghi veri. Stanno in un solo file, quindi si cambiano in un attimo.
- ***Luca* e *Flow*:** ne riprendiamo l'atmosfera, non personaggi, scene o musiche.

---

## 11. Che cosa non facciamo

Combattimenti, inventario, valuta, livelli, multigiocatore, minimappa, interni per tutti i negozi, versione per telefoni al lancio.

---

## 12. Che cosa mi serve da te

**Già deciso:** aspetto di Ayumi, insegne semi-inventate.

1. **Foto di Kira e Ayumi**, di lato, di fronte e da sedute, in `docs/foto/`. *Molto utili dalla fase 1.* Per Ayumi servono anche a sapere da che lato è la chiazza sul muso, dove sono le altre e il colore degli occhi. Senza foto: chiazza a sinistra, occhi verdi.
2. **Carattere di Ayumi:** più prudente o più spericolata di Kira? *Entro la fase 3.* Senza indicazioni: prudente, ma golosa e giocherellona.
3. **Registrazioni** di miagolii e fusa, se ti va: ora le voci sono sintetizzate.

Il nome "Kira" è quello del tuo messaggio, anche se la cartella si chiama `akira-the-cat`: se il nome completo è Akira, lo metto nel titolo.

---

## Fonti

- Mappa, cime e statua: [OpenStreetMap](https://www.openstreetmap.org/copyright)
- Stile, camera, suono di *Flow*: [VFX Voice](https://vfxvoice.com/?p=13143691), [Creative Bloq](https://www.creativebloq.com/entertainment/movies-tv-shows/how-blender-helped-gints-zilbalodis-make-oscar-nominated-flow), [80.lv](https://80.lv/articles/behind-the-scenes-blender-water-development-in-animated-movie-flow)
- Stato del renderer: [manuale di three.js](https://github.com/mrdoob/three.js/blob/r188/manual/pages/webgpurenderer.html), [note di versione](https://github.com/mrdoob/three.js/releases)
