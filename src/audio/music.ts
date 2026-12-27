// La musica che si scrive da sola: sceglie tonalità, accordi e frasi secondo l'ora, il luogo e la quiete, e lascia molte pause.
// Qui ci sono solo le scelte (note con tempo, altezza e forza): a suonarle pensa sound.ts.
import { between, clamp, mix, pick, rng, smooth, type Rng } from './dsp';
import type { Zone } from './ambience';
import type { Instrument } from './instruments';

export type Theme = 'scoperta' | 'acqua' | 'stelle' | 'temporale';
export interface Mood { hour: number; night: number; rain: number; zone: Zone; calm: number; theme: Theme | null }
export interface Note { at: number; inst: Instrument; midi: number; len: number; vel: number; pan: number }
export type Mode = 'ionio' | 'lidio' | 'misolidio' | 'dorico' | 'eolio';

const SCALES: Record<Mode, number[]> = {
    ionio: [0, 2, 4, 5, 7, 9, 11],
    lidio: [0, 2, 4, 6, 7, 9, 11],
    misolidio: [0, 2, 4, 5, 7, 9, 10],
    dorico: [0, 2, 3, 5, 7, 9, 10],
    eolio: [0, 2, 3, 5, 7, 8, 10],
};
const MINOR = (mode: Mode): boolean => mode === 'dorico' || mode === 'eolio';

/** Giri di accordi, come gradi della scala. Tutti finiscono dove si può riposare. */
const TURNS = {
    major: [[0, 5, 3, 4], [0, 3, 0, 4], [0, 2, 3, 0], [3, 0, 4, 5], [0, 4, 5, 3], [0, 3, 1, 4], [5, 3, 0, 4], [0, 5, 1, 4]],
    minor: [[0, 5, 2, 6], [0, 3, 6, 2], [0, 6, 5, 6], [0, 3, 0, 6], [0, 2, 5, 6], [0, 5, 3, 0]],
};
/** Gli accordi diminuiti suonano inquieti: ogni modo li scambia con il suo accordo più caratteristico. */
const SWEET: Partial<Record<Mode, [from: number, to: number]>> = { ionio: [6, 4], lidio: [3, 1], misolidio: [2, 6], dorico: [5, 3], eolio: [1, 3] };

/** Ritmi di una battuta in sei ottavi, in ottavi: cullanti, da barcarola e da siciliana. */
const CELLS = [[3, 3], [2, 1, 3], [2, 1, 2, 1], [1, 1, 1, 3], [3, 2, 1], [6], [1.5, 0.5, 1, 3], [4, 2], [3, 1, 2]];

/** La nota più bassa e la più alta che ogni strumento suona bene. */
const REACH: Record<Instrument, [number, number]> = { piano: [33, 92], corde: [40, 84], archi: [43, 76], campanelli: [72, 108] };

export type Texture = 'canto' | 'arpeggio' | 'respiro' | 'archi' | 'onda';

/** Le scelte di fondo per un momento del gioco. */
export interface Plan {
    /** Nota di base (do centrale = 60) e modo. */
    tonic: number;
    mode: Mode;
    /** Durata di un ottavo, in secondi. */
    beat: number;
    /** Quanto pesa ogni tessitura nella scelta della prossima frase. */
    textures: Record<Texture, number>;
    /** Presenza di ogni strumento, 0–1. */
    piano: number;
    archi: number;
    campanelli: number;
    corde: number;
    /** Battute di silenzio dopo una frase: minimo e massimo. */
    rest: [number, number];
    /** Ottave in più o in meno per il canto. */
    lift: number;
    loud: number;
}

/** Tonalità lungo la giornata: vicine tra loro per quinte, così il passaggio non si nota. */
function key(hour: number): [number, Mode] {
    if (hour < 5) return [63, 'lidio']; // notte fonda: mi bemolle, una ninna nanna
    if (hour < 8) return [62, 'ionio']; // alba in re
    if (hour < 12) return [55, 'ionio']; // mattina in sol
    if (hour < 16) return [60, 'misolidio']; // primo pomeriggio in do, con la settima abbassata dei canti del sud
    if (hour < 19) return [65, 'ionio']; // pomeriggio tardo in fa
    if (hour < 21.5) return [62, 'dorico']; // tramonto in re minore dolce
    return [63, 'ionio'];
}

export function plan(mood: Mood): Plan {
    const h = mood.hour, calm = clamp(mood.calm), noon = smooth(10, 13, h) * (1 - smooth(16, 18.5, h)), dusk = smooth(16.5, 19, h) * (1 - smooth(21, 22.5, h)), dawn = smooth(4.5, 6, h) * (1 - smooth(8, 9.5, h));
    const night = Math.max(clamp(mood.night), h >= 22 || h < 4.5 ? 1 : 0);
    let [tonic, mode] = key(h);
    const p: Plan = {
        tonic, mode,
        beat: mix(0.4, 0.47, calm) * (1 + 0.12 * night),
        textures: { canto: 0.25 + 0.5 * calm, arpeggio: 0.5 - 0.2 * calm, respiro: 0.3 + 0.3 * night, archi: 0.12 + 0.25 * dusk + 0.2 * night, onda: 0 },
        piano: 1 - 0.35 * noon,
        archi: 0.25 + 0.5 * dusk + 0.3 * night + 0.2 * calm,
        campanelli: 0.1 + 0.5 * dawn + 0.45 * night,
        corde: 0.15 + 0.6 * noon,
        rest: [1 + Math.round(night), 3 + Math.round(2 * night + 1 - calm)],
        lift: 0,
        loud: mix(0.8, 1, calm) * (1 - 0.25 * night),
    };
    // Il luogo colora: il paese ha le corde, il bosco è più scuro, il parco gioca, il negozio è un carillon
    if (mood.zone === 'paese' || mood.zone === 'cascina') p.corde = clamp(p.corde + 0.45);
    if (mood.zone === 'frutteto') p.corde = clamp(p.corde + 0.2);
    if (mood.zone === 'bosco') {
        if (!MINOR(mode)) [tonic, mode] = [tonic - 3, 'dorico'];
        p.tonic = tonic;
        p.mode = mode;
        p.archi = clamp(p.archi + 0.3);
        p.lift = -1;
    }
    if (mood.zone === 'parco') p.campanelli = clamp(p.campanelli + 0.25);
    if (mood.zone === 'campi' || mood.zone === 'campo') {
        if (mode === 'ionio') p.mode = 'lidio';
        p.rest[1] += 1;
    }
    if (mood.zone === 'ferrovia') p.rest = [p.rest[0] + 1, p.rest[1] + 2];
    if (mood.zone === 'negozio') {
        p.piano = 0.35;
        p.corde = 0;
        p.campanelli = 1;
        p.archi *= 0.5;
        p.lift = 1;
        p.textures = { canto: 0.2, arpeggio: 0.2, respiro: 0.6, archi: 0.1, onda: 0 };
    }
    // I temi dei momenti grandi
    if (mood.theme === 'scoperta') {
        if (!MINOR(p.mode)) p.mode = 'lidio';
        p.campanelli = clamp(p.campanelli + 0.4);
        p.textures.canto += 0.6;
        p.rest = [1, 2];
    } else if (mood.theme === 'acqua') {
        p.tonic = 55;
        p.mode = 'lidio';
        p.textures = { canto: 0.2, arpeggio: 0, respiro: 0, archi: 0.1, onda: 1 };
        p.archi = 1;
        p.piano = 1;
        p.rest = [0, 1];
        p.beat = 0.42;
    } else if (mood.theme === 'stelle') {
        p.tonic = 63;
        p.mode = 'lidio';
        p.textures = { canto: 0.15, arpeggio: 0.05, respiro: 0.8, archi: 0.5, onda: 0 };
        p.campanelli = 1;
        p.archi = 0.9;
        p.corde = 0;
        p.lift = 1;
        p.beat = 0.52;
        p.rest = [1, 3];
    } else if (mood.theme === 'temporale' || mood.rain > 0.6) {
        // Col temporale la musica si fa da parte: poche note basse e gli archi, senza mai minacciare
        p.tonic = 62;
        p.mode = 'dorico';
        p.textures = { canto: 0.05, arpeggio: 0.1, respiro: 0.6, archi: 0.7, onda: 0 };
        p.archi = 0.85;
        p.campanelli = 0;
        p.corde = 0;
        p.lift = -1;
        p.rest = [2, 5];
        p.loud *= 0.8;
    }
    return p;
}

export interface Phrase {
    notes: Note[];
    /** Secondi fino all'inizio della frase successiva, pausa compresa. */
    length: number;
    texture: Texture;
    plan: Plan;
}

const weighted = <T extends string>(r: Rng, weights: Record<T, number>, avoid?: T): T => {
    const names = Object.keys(weights) as T[];
    let total = 0;
    for (const n of names) total += n === avoid ? weights[n] * 0.35 : weights[n];
    let x = r() * total;
    for (const n of names) {
        x -= n === avoid ? weights[n] * 0.35 : weights[n];
        if (x <= 0) return n;
    }
    return names[0];
};

export class Composer {
    private readonly r: Rng;
    private lastTurn = -1;
    private lastTexture: Texture | undefined;
    /** Il motivo della frase prima, per riprenderlo variato. */
    private motif: { cell: number[]; steps: number[] } | null = null;

    constructor(seed: number) {
        this.r = rng(seed);
    }

    /** Altezza del grado `degree` (può uscire dall'ottava) nella scala del piano. */
    private pitch(p: Plan, degree: number): number {
        const scale = SCALES[p.mode], octave = Math.floor(degree / 7);
        return p.tonic + octave * 12 + scale[degree - octave * 7];
    }

    private turn(p: Plan): number[] {
        const list = MINOR(p.mode) ? TURNS.minor : TURNS.major;
        let i = Math.floor(this.r() * list.length);
        if (i === this.lastTurn) i = (i + 1) % list.length;
        this.lastTurn = i;
        const [from, to] = SWEET[p.mode] ?? [-1, -1];
        return list[i].map((degree) => (degree === from ? to : degree));
    }

    /** La prossima frase, con la sua pausa. Mai due volte uguale. */
    next(mood: Mood): Phrase {
        const r = this.r, p = plan(mood), texture = weighted(r, p.textures, this.lastTexture), notes: Note[] = [];
        this.lastTexture = texture;
        const bar = 6 * p.beat, chords = this.turn(p), bars = texture === 'respiro' ? 2 : 4, low = p.tonic >= 62 ? -14 : -7;
        // Un respiro può posarsi su qualunque accordo del giro
        const shift = texture === 'respiro' ? Math.floor(r() * 4) : 0;
        const put = (inst: Instrument, at: number, degree: number, len: number, vel: number, pan = 0): void => {
            if (at < 0) at = 0;
            let midi = this.pitch(p, degree);
            while (midi > REACH[inst][1]) midi -= 12;
            while (midi < REACH[inst][0]) midi += 12;
            notes.push({ at: at + between(r, -0.008, 0.012), inst, midi, len, vel: clamp(vel * p.loud * between(r, 0.88, 1.08), 0.05, 1), pan });
        };
        // L'ultima battuta rallenta appena
        const start = (b: number, eighths: number): number => b * bar + eighths * p.beat * (b === bars - 1 ? 1 + 0.035 * eighths : 1);
        const swell = (b: number): number => [0.85, 0.95, 1, 0.8][b % 4];
        const plucked = r() < p.corde, strings = texture === 'archi' || texture === 'onda' || r() < p.archi * 0.7;

        for (let b = 0; b < bars; b++) {
            const root = chords[(b + shift) % 4], tones = [root, root + 2, root + 4];
            // Accompagnamento
            if (texture === 'canto' || texture === 'arpeggio') {
                const inst: Instrument = plucked ? 'corde' : 'piano', shape = Math.floor(r() * 3), v = (plucked ? 0.42 : 0.36) * swell(b);
                if (shape === 0) {
                    // Barcarola: basso, poi due volte la coppia alta
                    put(inst, start(b, 0), root + low, bar * 0.95, v * 1.1, -0.2);
                    for (const e of [2, 5]) if (r() < 0.85) {
                        put(inst, start(b, e), root + low + 7 + 2, p.beat * 2, v * 0.7, 0.1);
                        put(inst, start(b, e) + 0.02, root + low + 7 + 4, p.beat * 2, v * 0.7, 0.2);
                    }
                    if (r() < 0.6) put(inst, start(b, 3), root + low + 4, p.beat * 2.5, v * 0.8, -0.1);
                } else if (shape === 1) {
                    // Arpeggio che sale e ridiscende
                    [0, 4, 7, 9, 7, 4].forEach((d, e) => {
                        if (e === 0 || r() < 0.82) put(inst, start(b, e), root + low + d, p.beat * (e === 0 ? 5 : 2.2), v * (e === 0 ? 1.1 : 0.72), -0.2 + e * 0.07);
                    });
                } else {
                    // Solo il basso e la quinta, larghi
                    put(inst, start(b, 0), root + low, bar, v * 1.1, -0.2);
                    put(inst, start(b, 3), root + low + 4, bar * 0.5, v * 0.8, 0);
                    if (r() < 0.5) put(inst, start(b, 4.5), root + low + 9, p.beat * 1.5, v * 0.6, 0.15);
                }
            } else if (texture === 'respiro') {
                // Un accordo sgranato che resta nell'aria
                if (b === 0) [0, 4, 7 + 2, 7 + 4, r() < 0.5 ? 14 : 14 + 1].forEach((d, i) => {
                    if (i < 2 || r() < 0.7) put('piano', i * between(r, 0.09, 0.16), root + low + d, bar * 1.8, 0.4 - i * 0.03, -0.2 + i * 0.1);
                });
            } else if (texture === 'onda') {
                // L'acqua: sedicesimi che salgono e scendono su due ottave
                const wave = [0, 4, 7, 9, 11, 14, 16, 14, 11, 9, 7, 4];
                wave.forEach((d, i) => put('piano', start(b, i * 0.5), root + low + d, p.beat * 1.6, (0.3 + 0.1 * Math.sin((Math.PI * i) / 12)) * swell(b), -0.3 + (0.6 * d) / 16));
            }
            // Archi: due o tre voci lunghe ogni due battute
            if (strings && b % 2 === 0) {
                const span = Math.min(2, bars - b) * bar, v = 0.3 * (0.5 + 0.5 * p.archi) * swell(b);
                put('archi', start(b, 0), root - 7, span * 1.08, v, -0.3);
                put('archi', start(b, 0) + 0.2, root - 7 + 4, span * 1.08, v * 0.9, 0.3);
                if (r() < 0.6) put('archi', start(b, 0) + 0.4, root + (r() < 0.5 ? 2 : 6), span * 1.05, v * 0.75, 0);
            }
            // Canto
            if (texture === 'canto' || (texture === 'onda' && b % 2 === 1) || (texture === 'respiro' && b === 1 && r() < 0.7)) {
                const again = this.motif && b > 0 && b < 3 && r() < 0.65, last = b === bars - 1;
                const cell = last ? pick(r, [[6], [3, 3], [2, 4]]) : again ? this.motif!.cell : pick(r, CELLS);
                const steps = again ? this.motif!.steps : cell.map(() => pick(r, [-2, -1, -1, 0, 1, 1, 2]));
                if (!again && !last) this.motif = { cell, steps };
                const inst: Instrument = plucked && texture === 'canto' && r() < 0.5 ? 'corde' : 'piano', third = (mood.zone === 'paese' || mood.zone === 'cascina' || mood.zone === 'frutteto') && r() < 0.45;
                let at = 0, degree = pick(r, tones) + (r() < 0.5 ? 7 : 0) + p.lift * 7;
                cell.forEach((len, i) => {
                    // Sui tempi forti una nota dell'accordo, in mezzo si cammina per gradi
                    if (at === 0 || at === 3) degree = nearest(degree, tones);
                    else degree += steps[i] ?? 1;
                    if (last && i === cell.length - 1) degree = nearest(degree, [root, root + 2]);
                    degree = clamp(degree, -2 + p.lift * 7, 13 + p.lift * 7);
                    const v = (0.5 + (at === 0 ? 0.08 : 0)) * swell(b), long = len * p.beat * (last ? 1.6 : 1.15);
                    put(inst, start(b, at) + 0.015, degree, long, v, 0.12);
                    if (third && len >= 1) put(inst, start(b, at) + 0.03, degree - 2, long, v * 0.6, 0.3);
                    at += len;
                });
            }
        }
        // Campanelli: poche note alte, come lucciole o stelle
        if (r() < p.campanelli) {
            const five = MINOR(p.mode) ? [0, 2, 3, 4, 6] : [0, 1, 2, 4, 5];
            for (let k = 0, count = 1 + Math.floor(r() * 3 * p.campanelli + (mood.theme === 'stelle' ? 2 : 0)); k < count; k++)
                put('campanelli', between(r, 0.2, bars * bar * 1.1), pick(r, five) + 14 + (r() < 0.3 ? 7 : 0), 2, between(r, 0.14, 0.3), between(r, -0.6, 0.6));
        }
        notes.sort((a, b) => a.at - b.at);
        const rest = p.rest[0] + Math.floor(r() * (p.rest[1] - p.rest[0] + 1));
        // Il rallentando allunga l'ultima battuta: la frase dopo non deve entrarle sopra
        const last = start(bars - 1, 6) + p.beat;
        return { notes, length: Math.max(last, bars * bar) + rest * bar + between(r, 0, 1.5), texture, plan: p };
    }

    /** Lo svolazzo di una scoperta: un arpeggio che sale veloce e finisce in un campanello. */
    flourish(mood: Mood): Note[] {
        const p = plan(mood), r = this.r, notes: Note[] = [];
        let at = 0.05;
        [0, 4, 7 + 1, 7 + 2, 7 + 4, 14 + 1, 14 + 4].forEach((d, i) => {
            notes.push({ at, inst: i > 4 ? 'campanelli' : 'piano', midi: this.pitch(p, d), len: 2.5, vel: 0.34 + i * 0.02, pan: -0.3 + i * 0.1 });
            if (i > 2) notes.push({ at: at + 0.01, inst: 'campanelli', midi: this.pitch(p, d + 7), len: 2, vel: 0.14, pan: 0.3 });
            at += between(r, 0.1, 0.14) * (1 + i * 0.07);
        });
        return notes;
    }
}

/** Il grado più vicino a `from` tra quelli dell'accordo, in qualunque ottava. */
function nearest(from: number, tones: number[]): number {
    let best = from, far = 99;
    for (const t of tones) for (let o = -2; o <= 3; o++) {
        const d = t - Math.floor(t / 7) * 7 + o * 7, gap = Math.abs(d - from);
        if (gap < far) {
            far = gap;
            best = d;
        }
    }
    return best;
}
