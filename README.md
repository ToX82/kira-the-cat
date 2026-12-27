# Kira e Ayumi

Gioco di esplorazione nel browser, ambientato a Cuneo. Il progetto completo è in [PIANO.md](PIANO.md).

## Avvio

```bash
npm install
npm run dev
```

Poi apri <http://127.0.0.1:5190>. Un clic sulla scena blocca il mouse, Esc lo libera.

| Tasto | Azione |
|---|---|
| WASD o frecce | muoversi |
| Shift | correre |
| Spazio | saltare |
| C | acquattarsi |
| E | miagolare |
| F o clic | zampata, prendere in bocca |
| Q o clic destro | annusare |
| R (tenuto) | acciambellarsi: passa il tempo e si salva |
| V | cambiare visuale: media, lontana, con gli occhi di Kira, vicina |
| P o Esc | pausa |

Su telefono e tablet: a sinistra si trascina per camminare (oltre il cerchio Kira corre), a destra per guardarsi attorno; ogni altra azione ha il suo bottone, con il nome scritto, e la pagina Comandi dice che cosa fa. Funziona anche il gamepad.

Non sai che cosa fare? Annusa e segui le zampette dorate. I pensieri di Kira si tolgono da Opzioni, Aiuto.

### Da altri dispositivi

```bash
npm run rete
```

Il gioco resta raggiungibile da chi è collegato alla stessa rete, all'indirizzo `http://<indirizzo del computer>:5191`, finché il comando è acceso.

Parametri utili nell'indirizzo: `?ora=19` sceglie l'ora, `?fermo` ferma il tempo, `?q=alto|medio|compatibile|leggero|minimo` forza la qualità, `?gl` forza WebGL 2.

Se la grafica cade o l'immagine resta nera, il gioco riparte da solo più leggero (`?prudenza=1`, poi `2`). Con `npm run rete` annota in `registro/dispositivi.log`, solo su questo computer, browser, scheda grafica e punto raggiunto da ogni dispositivo.

### Su GitHub Pages

A ogni caricamento su `main`, [pages.yml](.github/workflows/pages.yml) esegue le prove, costruisce il gioco e lo pubblica. Serve una sola impostazione nel repository: Settings, Pages, Source: «GitHub Actions».

## Qualità

Il gioco sceglie da solo il profilo in base alla scheda grafica e regola la risoluzione per restare fluido. Sui portatili con due schede il browser usa di solito quella integrata; su Linux con NVIDIA, per vederlo al massimo:

```bash
__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia google-chrome --user-data-dir="$HOME/.cache/kira-chrome" --ignore-gpu-blocklist --use-angle=gl http://127.0.0.1:5190
```

## Comandi

| Comando | Che cosa fa |
|---|---|
| `npm run build` | crea `dist/`, da pubblicare così com'è |
| `npm test` | sole, collisioni, salti, percorso a piedi tra tutte le zone, Ayumi, animali, oggetti, storia, suono |
| `npm run shots -- nvidia` | fotogrammi di controllo in `shots/` (`nvidia`, `intel` o `webgl`; `--misura` per la velocità a 1080p); richiede `npm run dev` attivo |
| `node tools/shots/title.mjs [indirizzo]` | dal titolo al gioco con mouse e dita: gioca, pausa, riprendi, ricarica, continua |
| `node tools/shots/story.mjs [ricordo …]` | gioca da solo tutta la storia e dice quali ricordi si ottengono; richiede `npm run dev` attivo |
| `node tools/shots/hud.mjs cartella [situazione …]` | fotografa pensieri, gesti e zampette (`DITA=1` per il telefono, `IN_PIEDI=1` per tenerlo dritto) |

## Rigenerare il mondo

Serve solo se cambiano la mappa o le scelte in `tools/world/manual.py`.

```bash
python3 -m venv tools/.venv
```

```bash
tools/.venv/bin/pip install -r tools/requirements.txt
```

```bash
npm run world
```

## Rigenerare modelli e trame

I modelli si costruiscono con Blender 5.3.1, le trame con Python.

```bash
blender -b -P tools/blender/kira.py
```

```bash
blender -b -P tools/blender/props.py
```

```bash
blender -b -P tools/blender/things.py
```

```bash
blender -b -P tools/blender/animals.py
```

```bash
tools/.venv/bin/python tools/textures/surfaces.py
```

```bash
tools/.venv/bin/python tools/world/clouds.py
```

Con `npm run dev` attivo, <http://127.0.0.1:5190/tools/viewer/kira.html> mostra Kira da sola, con tutte le andature. Nella stessa cartella ci sono `animals.html?animale=cane` e `things.html?cosa=gru`; i suoni si ascoltano uno per uno in <http://127.0.0.1:5190/tools/audio/ascolta.html>.

## Fonti

- Mappa: © OpenStreetMap contributors, licenza ODbL 1.0. I file in `public/world/` ricavati dalla mappa restano sotto la stessa licenza.
- Rilievo: Terrain Tiles (Mapzen/Tilezen), da dati pubblici tra cui SRTM ed EU-DEM.
