# Guida di stile

**Correzione dell'utente, 26/12/2026: vince su tutto il resto.** La prima resa fedele al fotogramma sembrava «un'ambientazione sovietica», di giorno come di notte. Il gioco deve essere piacevole, rilassante, mediterraneo: luce piena e calda, cielo azzurro, case in fila colorate con coppi e persiane, fiori, notti blu con lampioni caldi. Da *Flow* restano la pittura morbida, le superfici calme e gli animali credibili; non restano la foschia verde, i valori bassi, il cemento, la ruggine e le crepe. I numeri qui sotto valgono per la calma delle superfici, non per la luminosità: di giorno la luminanza mediana sta attorno a 0,55–0,70.

Obiettivo: la resa del film *Flow* (`docs/riferimenti/obiettivo.webp`, solo per confronto: non si pubblica). `docs/riferimenti/prima.webp` è il nostro punto di partenza, giudicato «incredibilmente lontano».

## Che cosa rende tale quel fotogramma

1. **Superfici calme.** Un materiale è una campitura larga e morbida, con variazioni lente di tono. Sopra ci sono pochi segni scuri dal bordo netto (scheggiature, venature, giunti, ruggine) raccolti dove hanno senso: spigoli, basi, colature. Mai una grana uniforme. Il nostro errore: la stessa pennellata corta ripetuta ovunque, che rende asfalto e muri uguali alla paglia.
2. **Ogni materiale ha la sua pittura.** Legno a fiammate orizzontali, vernice che si stacca e lascia vedere il fondo, pietra a macchie.
3. **Forma vera.** Cornici, archi, spessori, corde: la pittura appoggia su geometria modellata. Una scatola dipinta resta una scatola.
4. **Valori bassi e ordinati.** Primo piano scuro (luminanza 0,07–0,20), soggetto scuro e leggibile per contorno, fondo a mezza luce (0,35–0,50). Quasi nulla sopra 0,55. Neri veri, ma mai larghi e vuoti.
5. **Aria.** Foschia verde-azzurra che mangia il basso e il lontano; la luce calda resta solo dove colpisce il sole. Fondo #606f73, #4f5d5e; luci calde #937e71, #75645b; ombre #252728, #121617; accento #2d5161.
6. **Animali senza trucco.** Anatomia credibile, pelo dipinto a masse, niente peli singoli, niente occhioni da cartone.

## Misure da raggiungere

Luminanza (sRGB 0–1) ai percentili 5/25/50/75/95: 0,08 / 0,18 / 0,34 / 0,42 / 0,50, al tramonto e con foschia. Di giorno si può salire a 0,65 al 95°.

## Contratti tra i pezzi

- Unità: metri. Mondo: x est, y alto, z sud. Un oggetto guarda verso +z.
- Materiali: `surface(tex, { kind, colour, under?, at? })` in `src/render/surface.ts`. `kind` è un indice di `KIND` (numero o nodo), `colour` il colore steso, `under` quello che affiora dove la vernice è saltata, `at` le coordinate in metri sulla faccia (predefinite: ricavate dalla posizione).
- Trame: `public/tex/surface/<nome>.png`, 1024×1024 RGB senza alfa, ripetibili. **R** tono (0,5 = neutro, moltiplica il colore), **G** quanto affiora lo strato sotto (0 = vernice intera, 1 = fondo), **B** altezza (0,5 = piano). Il lato in metri è in `METRES`.
- Colori in `src/render/palette.ts`. Commenti in italiano, nomi in inglese.
