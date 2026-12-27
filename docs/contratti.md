# Contratti tra i pezzi

Chi scrive un pezzo rispetta questi nomi; chi lo usa non guarda dentro. Unità: metri e secondi. Mondo: x est, y alto, z sud; un modello guarda verso +z. Commenti in italiano, nomi in inglese, valori visibili o udibili in italiano. Codice minimo, tipizzato, senza dipendenze nuove salvo dove scritto qui.

## Tono (deciso dall'utente il 26/12/2026)

Piacevole, rilassante, **mediterraneo**. Sole color miele, cielo azzurro, case in fila ocra, albicocca e rosa, persiane verdi, coppi, archi, gerani, tende a righe, cipressi. Notti blu con luci calde. Vietato tutto ciò che sembra cupo, sporco, industriale o «sovietico»: niente cemento a vista, ruggine, crepe, grigi. Resta la pittura morbida di *Flow*: forme semplici ma modellate, superfici calme, niente contorni neri, animali con anatomia credibile e senza occhioni.

Il gioco non usa parole durante l'esplorazione e niente può andare male.

## Gatte — `src/cats/`

- `cat.ts`: `class Cat extends Group` (era `Kira`): `static load(tex, look?: { coat?: Texture; eyes?: [string, string]; size?: number })`, `update(dt, walker, time)`, `crouching`, `patience`, `planted(leg)`. In più:
  - `act(name: Act, seconds?)` con `Act = 'zampata' | 'miagola' | 'annusa' | 'stira' | 'sbadiglia' | 'lava' | 'dondola' | 'spavento' | 'rotola'`; `acting: Act | null`.
  - `curl: number` 0–1, acciambellata; `sleeping: boolean`.
  - `gazeAt: Vector3 | null` e `hear(at: Vector3)`: le orecchie si girano prima della testa.
  - `mouth: Object3D`: ciò che vi si aggancia resta tra i denti.
- `ayumi.ts`: `class Ayumi { readonly walker: Walker; readonly cat: Cat; state: AyumiState; update(dt, around: Around): void; invite(at: Vector3, look?: Vector3): void; release(): void; scare(from: Vector3, seconds?: number): void; answer(): void; place(at: Vector3): void; hold: Vector3 | null }`.
  - `Around = { kira: Walker; kiraCat: Cat; hour: number; night: number; rain: number; floor(x, z): number; cover(x, z): number; voice(tone: Tone): void }`.

## Suono — `src/audio/sound.ts`

```ts
export type Voice = 'kira' | 'ayumi';
export type Tone = 'chiama' | 'risponde' | 'curiosa' | 'paura' | 'felice' | 'sbadiglio';
export type Zone = 'paese' | 'campo' | 'bosco' | 'parco' | 'cascina' | 'frutteto' | 'ferrovia' | 'campi' | 'negozio';
export type Ground = 'erba' | 'pietra' | 'terra' | 'legno' | 'lamiera' | 'acqua';
export type Effect = 'salto' | 'atterra' | 'zampata' | 'raccogli' | 'posa' | 'scoperta' | 'carrello' | 'urto' | 'porte' | 'tuono' | 'campana'
    | 'chiusa' | 'ali' | 'abbaio' | 'gallina' | 'corvo' | 'campanellino' | 'mela' | 'castagna' | 'bruciatore' | 'fischio' | 'pagina' | 'tocco';
export type Loop = 'treno' | 'acqua' | 'pioggia' | 'frigo' | 'storni' | 'fontana' | 'russa';
export interface Air { hour: number; night: number; rain: number; wind: number; zone: Zone; speed: number; calm: number; indoors: number }
export class Sound {
    volume: { tutto: number; musica: number; effetti: number };   // 0–1, modificabili in ogni momento
    wake(): void;                                                  // dopo il primo gesto; prima, tutto è muto e sicuro
    pause(on: boolean): void;
    update(dt: number, camera: Camera, air: Air): void;
    voice(who: Voice, tone: Tone, at: Vector3): void;
    play(what: Effect, at?: Vector3, strength?: number): void;
    step(on: Ground, at: Vector3, strength: number): void;
    loop(what: Loop, at: Vector3 | null, level: number): void;     // level 0 = si spegne
    purr(level: number, at: Vector3): void;
    theme(name: 'scoperta' | 'acqua' | 'stelle' | 'temporale' | null): void;
}
```

## Animali — `src/animals/`

`loadAnimals(tex): Promise<Animals>`; ogni animale è un `Group` con `update(dt, near: Near): void`, dove `Near = { kira: Vector3; ayumi: Vector3; fast: number; hour: number; night: number; rain: number; time: number; floor(x, z): number }` (`fast` = velocità di Kira). Si collocano con `place(x, y, z, yaw)`.

## Oggetti — `src/world/things.ts`

`loadThings(tex): Promise<Things>` con `make(name: Thing): Group` (parti mobili come figli con nome) e `solids(name): number[][]`, pezzi convessi nello spazio del modello come in `bodies.json`.
