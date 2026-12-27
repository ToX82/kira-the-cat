// Le voci: miagolii, fusa e il russare del cane, costruiti come li produce una gola vera.
// Sorgente: corde vocali (armoniche di una fondamentale che curva) più soffio. Filtro: la bocca, che aprendosi sposta le formanti.
import { between, clamp, curve, db, edges, Filter, level, mix, noise, ring, rng, TAU, wander, type Pt, type Rng } from './dsp';

export type Voice = 'kira' | 'ayumi';
export type Tone = 'chiama' | 'risponde' | 'curiosa' | 'paura' | 'felice' | 'sbadiglio';

type Vowel = 'm' | 'i' | 'e' | 'a' | 'o' | 'u';

/** Formanti di una gattina di quattro mesi (condotto vocale di 5–6 cm) per apertura della bocca, e quanto le labbra chiudono. */
const MOUTH: Record<Vowel, { f: readonly number[]; shut: number }> = {
    m: { f: [480, 2600, 5800, 8200], shut: 1 },
    i: { f: [760, 4300, 6500, 8600], shut: 0.1 },
    e: { f: [1150, 4300, 6800, 8800], shut: 0 },
    a: { f: [1750, 4400, 7200, 9000], shut: 0 },
    o: { f: [1150, 3200, 6400, 8500], shut: 0.12 },
    u: { f: [700, 2500, 5900, 8300], shut: 0.4 },
};
const WIDTH = [380, 520, 700, 900];

interface Character {
    /** Fondamentale di riposo, in hertz. */
    f0: number;
    /** Lunghezza del condotto vocale: sotto 1 è più lungo, quindi più scuro. */
    tract: number;
    length: number;
    tilt: number;
    rough: number;
}

/** Kira più scura e corta, Ayumi più acuta e lunga. */
export const CHARACTER: Record<Voice, Character> = {
    kira: { f0: 690, tract: 0.9, length: 0.8, tilt: 0.3, rough: 0.1 },
    ayumi: { f0: 885, tract: 1.07, length: 1.18, tilt: 0, rough: 0.04 },
};

interface Shape {
    len: number;
    /** Semitoni sopra la fondamentale di riposo. */
    pitch: Pt[];
    mouth: [number, Vowel][];
    /** Spinta della voce, 0–1. */
    push: Pt[];
    /** Soffio. */
    air: Pt[];
    /** 0 voce soffiata, 1 voce premuta e brillante. */
    tense: number;
    /** Profondità del trillo «prr». */
    trill?: Pt[];
    /** Tremito dell'intonazione, in semitoni. */
    shake?: number;
    rough?: number;
    gain: number;
}

export const SHAPES: Record<Tone, Shape> = {
    // «Miaaau»: sale in fretta, tiene, poi scende mentre la bocca si richiude
    chiama: {
        len: 0.8, gain: 0, tense: 0.8,
        pitch: [[0, -4], [0.09, -1], [0.3, 2], [0.62, 0.6], [0.86, -2], [1, -6]],
        mouth: [[0, 'm'], [0.1, 'i'], [0.32, 'a'], [0.62, 'a'], [0.84, 'o'], [1, 'u']],
        push: [[0, 0], [0.06, 0.45], [0.3, 1], [0.66, 0.85], [0.9, 0.3], [1, 0]],
        air: [[0, 0.1], [0.3, 0.04], [0.8, 0.08], [1, 0.25]],
    },
    // «Meu» breve, a mezza voce
    risponde: {
        len: 0.44, gain: -4, tense: 0.5,
        pitch: [[0, -2.5], [0.22, 1], [0.5, 0], [1, -4.5]],
        mouth: [[0, 'm'], [0.14, 'e'], [0.42, 'a'], [0.75, 'o'], [1, 'u']],
        push: [[0, 0], [0.08, 0.6], [0.32, 1], [0.7, 0.55], [1, 0]],
        air: [[0, 0.08], [0.4, 0.05], [1, 0.2]],
    },
    // «Prr?» a bocca chiusa, che sale come una domanda
    curiosa: {
        len: 0.4, gain: -6, tense: 0.35,
        pitch: [[0, -8], [0.3, -5], [0.75, 0], [1, 3.5]],
        mouth: [[0, 'm'], [0.62, 'm'], [0.86, 'e'], [1, 'i']],
        push: [[0, 0], [0.08, 0.7], [0.8, 1], [1, 0]],
        air: [[0, 0.06], [1, 0.1]],
        trill: [[0, 0.9], [0.6, 0.8], [0.84, 0.15], [1, 0]],
    },
    // Uno strillo corto e teso, con la voce che trema
    paura: {
        len: 0.36, gain: -2, tense: 1, shake: 0.45, rough: 0.22,
        pitch: [[0, 4], [0.12, 6.5], [0.5, 5], [1, -1]],
        mouth: [[0, 'e'], [0.14, 'a'], [0.7, 'a'], [1, 'e']],
        push: [[0, 0], [0.04, 1], [0.6, 0.8], [1, 0]],
        air: [[0, 0.25], [0.3, 0.12], [1, 0.3]],
    },
    // «Mrr-au!»: un trillo che si apre e sale
    felice: {
        len: 0.52, gain: -3, tense: 0.62,
        pitch: [[0, -6], [0.3, -3], [0.6, 2], [0.82, 3.5], [1, 1]],
        mouth: [[0, 'm'], [0.3, 'm'], [0.5, 'e'], [0.76, 'a'], [1, 'e']],
        push: [[0, 0], [0.07, 0.6], [0.62, 1], [0.9, 0.55], [1, 0]],
        air: [[0, 0.06], [0.6, 0.05], [1, 0.15]],
        trill: [[0, 0.85], [0.3, 0.6], [0.5, 0], [1, 0]],
    },
    // Quasi solo fiato a bocca spalancata, con un filo di voce in cima
    sbadiglio: {
        len: 1.25, gain: -8, tense: 0.12,
        pitch: [[0, -3], [0.35, 3], [0.5, 2], [1, -9]],
        mouth: [[0, 'm'], [0.25, 'a'], [0.6, 'a'], [0.85, 'o'], [1, 'm']],
        push: [[0, 0], [0.2, 0.12], [0.4, 0.5], [0.55, 0.36], [0.8, 0.1], [1, 0]],
        air: [[0, 0.2], [0.2, 0.5], [0.45, 0.32], [0.8, 0.5], [1, 0.08]],
    },
};

const HARMONICS = 26, CONTROL = 48;

/** Guadagno di una formante alla frequenza `f` (risonatore a due poli). */
function resonance(f: number, centre: number, width: number): number {
    const h = (width / 2) ** 2;
    return (centre * centre + h) / Math.sqrt(((f - centre) ** 2 + h) * ((f + centre) ** 2 + h));
}

/** Formanti e chiusura delle labbra in un punto del miagolio, passando morbidamente da una vocale all'altra. */
function mouthAt(path: [number, Vowel][], x: number, into: number[]): number {
    let i = 1;
    while (i < path.length - 1 && path[i][0] < x) i++;
    const a = MOUTH[path[i - 1][1]], b = MOUTH[path[i][1]], span = path[i][0] - path[i - 1][0] || 1;
    const t = clamp((x - path[i - 1][0]) / span), s = t * t * (3 - 2 * t);
    for (let k = 0; k < 4; k++) into[k] = mix(a.f[k], b.f[k], s);
    return mix(a.shut, b.shut, s);
}

/** Sposta un poco i punti di una curva: ogni miagolio è diverso dal precedente. */
const vary = (points: Pt[], r: Rng, dx: number, dy: number): Pt[] =>
    points.map(([x, y], i) => [i === 0 || i === points.length - 1 ? x : clamp(x + between(r, -dx, dx), 0.02, 0.98), y + between(r, -dy, dy)] as const).sort((p, q) => p[0] - q[0]);

/** Un miagolio. `seed` diverso, suono diverso. */
export function meow(who: Voice, tone: Tone, seed: number, sr: number): Float32Array {
    const r = rng(seed * 7919 + who.length * 131 + tone.length), cat = CHARACTER[who], s = SHAPES[tone];
    const len = s.len * cat.length * between(r, 0.86, 1.16), n = Math.floor(len * sr), out = new Float32Array(n);
    const base = cat.f0 * 2 ** (between(r, -0.8, 0.8) / 12), tract = cat.tract * between(r, 0.97, 1.03);
    const pitch = vary(s.pitch, r, 0.035, 0.7), push = vary(s.push, r, 0.03, 0).map(([x, y]) => [x, clamp(y)] as const);
    const rough = (s.rough ?? 0) + cat.rough * r(), rate = between(r, 23, 29), shakeRate = between(r, 11, 15);
    const jitter = wander(r, sr, 45), drift = wander(r, sr, 3.5), shimmer = wander(r, sr, 30);
    const breath = noise(n, r), f = [0, 0, 0, 0];
    const bands = [new Filter(), new Filter(), new Filter()], top = new Filter('high', 3000, 0.7, sr);

    const amp = new Float64Array(HARMONICS + 1), slope = new Float64Array(HARMONICS + 1);
    let phase = r() * TAU, f0 = base, drive = 0, air = 0, trill = 0;

    for (let i = 0; i < n; i++) {
        const x = i / n, t = i / sr;
        if (i % CONTROL === 0) {
            // A passi di un millesimo di secondo: dove sta la bocca e quanto pesa ogni armonica
            const shut = mouthAt(s.mouth, x, f);
            drive = curve(push, x);
            air = curve(s.air, x);
            trill = s.trill ? curve(s.trill, x) : 0;
            const tilt = 1.25 - 0.9 * s.tense * (0.35 + 0.65 * drive) + cat.tilt;
            for (let k = 0; k < 3; k++) bands[k].set('band', f[k] * tract, 3.5 + k, sr);
            for (let k = 1; k <= HARMONICS; k++) {
                const fk = k * f0;
                let a = 0;
                if (fk < sr * 0.45 && fk < 16000) {
                    a = k ** -tilt;
                    for (let q = 0; q < 4; q++) a *= resonance(fk, f[q] * tract, WIDTH[q] * (1.6 - 0.6 * s.tense));
                    a /= 1 + shut * (fk / 1100) ** 2;
                }
                slope[k] = (a - amp[k]) / CONTROL;
            }
        }
        // Intonazione: la curva, più le piccole incertezze di una gola vera
        const roll = trill ? 0.5 - 0.5 * Math.cos(TAU * rate * t) : 0;
        let st = curve(pitch, x) + drift() * 0.25 - trill * roll * 0.7;
        if (s.shake) st += s.shake * Math.sin(TAU * shakeRate * t);
        f0 = base * 2 ** (st / 12) * (1 + 0.009 * jitter());
        phase += (TAU * f0) / sr;
        if (phase > TAU * 2) phase -= TAU * 2;

        // Armoniche in fase tra loro: sin(kφ) per ricorrenza
        const c2 = 2 * Math.cos(phase);
        let s1 = Math.sin(phase), s0 = 0, voiced = 0;
        for (let k = 1; k <= HARMONICS; k++) {
            amp[k] += slope[k];
            voiced += amp[k] * s1;
            const next = c2 * s1 - s0;
            s0 = s1;
            s1 = next;
        }
        // Ai bordi la voce si incrina un poco: una vibrazione ogni due
        const edge = 1 - smooth01(x / 0.14) * smooth01((1 - x) / 0.18);
        voiced *= 1 + rough * (0.35 + 0.65 * edge) * Math.sin(phase / 2);
        voiced *= drive * (1 + 0.07 * shimmer()) * (1 - trill * roll) ** 1.6;

        // Soffio: rumore che passa dalla stessa bocca, a sbuffi con le corde vocali
        const w = breath[i], pulse = 0.55 + 0.45 * Math.cos(phase) * Math.min(1, drive * 3);
        const blown = (bands[0].run(w) * 1.1 + bands[1].run(w) * 0.9 + bands[2].run(w) * 0.5 + top.run(w) * 0.12) * air * pulse;
        out[i] = voiced * 0.2 + blown * 0.5;
    }
    const clean = new Filter('high', 220, 0.7, sr);
    for (let i = 0; i < n; i++) out[i] = clean.run(out[i]);
    return edges(level(out, 0.85 * db(s.gain)), sr, 0.006, 0.03);
}

const smooth01 = (x: number): number => {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
};

/**
 * Fusa in ciclo: la laringe scatta circa 25 volte al secondo sia inspirando sia espirando.
 * L'inspiro è più forte, più chiaro e un filo più lento; tra i due il suono cala per un istante.
 */
export function purr(seed: number, sr: number): Float32Array {
    const r = rng(seed), breaths = 5, spans: number[] = [];
    for (let b = 0; b < breaths; b++) spans.push(between(r, 0.5, 0.62), between(r, 0.68, 0.84));
    const total = spans.reduce((a, b) => a + b, 0), n = Math.floor(total * sr), out = new Float32Array(n), flow = new Float32Array(n);
    const puff = noise(Math.floor(0.012 * sr), r);
    let start = 0;
    spans.forEach((span, index) => {
        const inhale = index % 2 === 0, rateAt = inhale ? between(r, 22.5, 24) : between(r, 25.5, 27.5), loud = (inhale ? 1 : 0.62) * between(r, 0.88, 1.08);
        for (let t = 0.02; t < span - 0.03; t += (1 / rateAt) * between(r, 0.96, 1.04)) {
            const swell = smooth01(t / 0.1) * smooth01((span - t) / 0.12), a = loud * swell * between(r, 0.82, 1.12), at = start + t;
            // Ogni scatto fa risuonare petto e gola
            ring(out, sr, at, between(r, 96, 112), 0.02, a * 0.6, true);
            ring(out, sr, at, between(r, 180, 205), 0.014, a * 0.8, true);
            ring(out, sr, at, between(r, 310, 350), 0.009, a * (inhale ? 0.8 : 0.55), true);
            ring(out, sr, at, between(r, 640, 760), 0.005, a * (inhale ? 0.6 : 0.32), true);
            ring(out, sr, at, between(r, 1250, 1500), 0.003, a * (inhale ? 0.3 : 0.12), true);
            // e lascia passare uno sbuffo d'aria
            const from = Math.floor(at * sr);
            for (let i = 0; i < puff.length; i++) flow[(from + i) % n] += puff[(i + index * 97) % puff.length] * a * (1 - i / puff.length) * (inhale ? 0.5 : 0.3);
        }
        // Il fiato sotto gli scatti
        const air = noise(Math.floor(span * sr), r);
        for (let i = 0; i < air.length; i++) {
            const t = i / sr;
            flow[(Math.floor(start * sr) + i) % n] += air[i] * smooth01(t / 0.15) * smooth01((span - t) / 0.15) * (inhale ? 0.05 : 0.035);
        }
        start += span;
    });
    // Il soffio passa dalla gola: due giri, perché il filtro sia già a regime alla giunta
    const throat = new Filter('band', 1100, 0.9, sr), dark = new Filter('low', 2600, 0.7, sr);
    for (let turn = 0; turn < 2; turn++) for (let i = 0; i < n; i++) {
        const y = dark.run(throat.run(flow[i]));
        if (turn) out[i] += y;
    }
    return level(out, 0.8);
}

/**
 * Il vecchio cane che russa, in ciclo: inspiro lungo col palato che vibra, pausa, espiro soffiato tra le labbra.
 */
export function snore(seed: number, sr: number): Float32Array {
    const r = rng(seed), cycles = 2, plan: number[][] = [];
    for (let c = 0; c < cycles; c++) plan.push([between(r, 1.3, 1.55), between(r, 0.25, 0.4), between(r, 1.3, 1.6), between(r, 0.7, 1)]);
    const total = plan.flat().reduce((a, b) => a + b, 0), n = Math.floor(total * sr), out = new Float32Array(n), flow = new Float32Array(n);
    let start = 0;
    for (const [inhale, hold, exhale, rest] of plan) {
        const loud = between(r, 0.85, 1.05);
        let rate = between(r, 27, 31);
        for (let t = 0.05; t < inhale - 0.05; t += (1 / rate) * between(r, 0.86, 1.16)) {
            rate += between(r, -0.4, 0.7);
            const swell = smooth01(t / 0.35) * smooth01((inhale - t) / 0.25), a = loud * swell * between(r, 0.6, 1.15), at = start + t;
            ring(out, sr, at, between(r, 120, 150), 0.028, a, true);
            ring(out, sr, at, between(r, 230, 280), 0.017, a * 0.75, true);
            ring(out, sr, at, between(r, 470, 560), 0.008, a * 0.4, true);
            ring(out, sr, at, between(r, 950, 1150), 0.004, a * 0.14, true);
        }
        const inAir = noise(Math.floor(inhale * sr), r);
        for (let i = 0; i < inAir.length; i++) {
            const t = i / sr;
            flow[(Math.floor(start * sr) + i) % n] += inAir[i] * smooth01(t / 0.3) * smooth01((inhale - t) / 0.2) * 0.1;
        }
        // «Pfff»: le labbra molli che si gonfiano
        const outAt = start + inhale + hold, outAir = noise(Math.floor(exhale * sr), r), flap = between(r, 9, 12);
        for (let i = 0; i < outAir.length; i++) {
            const t = i / sr, lips = t < 0.5 ? 0.7 + 0.3 * Math.sin(TAU * flap * t) : 1;
            flow[(Math.floor(outAt * sr) + i) % n] += outAir[i] * smooth01(t / 0.12) * (1 - smooth01((t - 0.15) / (exhale - 0.15))) * lips * 0.3;
        }
        start += inhale + hold + exhale + rest;
    }
    const mouth = new Filter('band', 620, 0.8, sr), dark = new Filter('low', 1700, 0.7, sr);
    for (let turn = 0; turn < 2; turn++) for (let i = 0; i < n; i++) {
        const y = dark.run(mouth.run(flow[i]));
        if (turn) out[i] += y;
    }
    return level(out, 0.8);
}

export interface Call {
    len: number;
    /** Fondamentale in hertz lungo il verso. */
    f0: Pt[];
    formants: number[];
    widths?: number[];
    tilt: number;
    /** Spinta lungo il verso. */
    push: Pt[];
    /** Raucedine: quanto la voce è rotta, e a che ritmo. */
    rough?: number;
    roughRate?: number;
    air?: number;
}

/** Un verso qualunque (cane, gallina, corvo, voci lontane): armoniche di una gola con formanti ferme. */
export function call(c: Call, r: Rng, sr: number): Float32Array {
    const n = Math.floor(c.len * sr), out = new Float32Array(n), widths = c.widths ?? c.formants.map((f) => 80 + f * 0.09);
    const most = 40, amp = new Float64Array(most + 1), jitter = wander(r, sr, 40), crack = wander(r, sr, c.roughRate ?? 60), breath = noise(n, r);
    const bands = c.formants.slice(0, 2).map((f, k) => new Filter('band', f, 3 + k, sr));
    let phase = 0, drive = 0;
    for (let i = 0; i < n; i++) {
        const x = i / n, f0 = curve(c.f0, x) * (1 + 0.012 * jitter());
        if (i % 64 === 0) {
            drive = curve(c.push, x);
            for (let k = 1; k <= most; k++) {
                const fk = k * f0;
                let a = fk < Math.min(sr * 0.45, 9000) ? k ** -c.tilt : 0;
                if (a) for (let q = 0; q < c.formants.length; q++) a *= resonance(fk, c.formants[q], widths[q]);
                amp[k] = a;
            }
        }
        phase += (TAU * f0) / sr;
        const c2 = 2 * Math.cos(phase);
        let s1 = Math.sin(phase), s0 = 0, v = 0;
        for (let k = 1; k <= most; k++) {
            if (amp[k] === 0) break;
            v += amp[k] * s1;
            const next = c2 * s1 - s0;
            s0 = s1;
            s1 = next;
        }
        const broken = c.rough ? clamp(1 + c.rough * 2.2 * crack(), 0, 2) : 1;
        let blown = 0;
        for (const b of bands) blown += b.run(breath[i]);
        out[i] = (v * broken + blown * (c.air ?? 0.05) * 6) * drive;
    }
    return edges(level(out, 0.8), sr, 0.004, 0.02);
}
