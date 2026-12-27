// L'aria attorno: quali strati si sentono in ogni zona e a ogni ora, e come sono fatti.
import { between, clamp, edges, Filter, hiss, level, noise, pick, ring, rng, seamless, smooth, TAU, wander, type Rng } from './dsp';
import { whistle } from './effects';
import { call } from './voices';

export type Zone = 'paese' | 'campo' | 'bosco' | 'parco' | 'cascina' | 'frutteto' | 'ferrovia' | 'campi' | 'negozio';
export interface Air { hour: number; night: number; rain: number; wind: number; zone: Zone; speed: number; calm: number; indoors: number }

/** Strati continui (cicli) e strati a eventi sparsi (uccelli, rondini, stoviglie, tuoni lontani). */
export type Layer = 'cicale' | 'grilli' | 'vento' | 'foglie' | 'voci' | 'frigo' | 'pioggia' | 'uccelli' | 'rondini' | 'stoviglie' | 'tuoni';
export const LAYERS: Layer[] = ['cicale', 'grilli', 'vento', 'foglie', 'voci', 'frigo', 'pioggia', 'uccelli', 'rondini', 'stoviglie', 'tuoni'];
export const BEDS: Layer[] = ['cicale', 'grilli', 'vento', 'foglie', 'voci', 'frigo', 'pioggia'];

/** Quanto ogni zona lascia sentire ogni strato. */
const PLACE: Record<Zone, Partial<Record<Layer, number>>> = {
    paese: { cicale: 0.35, grilli: 0.3, uccelli: 0.5, rondini: 1, foglie: 0.3, voci: 1, stoviglie: 1 },
    campo: { cicale: 0.9, grilli: 1, uccelli: 0.5, rondini: 0.5, foglie: 0.5, voci: 0.12 },
    bosco: { cicale: 0.45, grilli: 0.6, uccelli: 1, rondini: 0.2, foglie: 1 },
    parco: { cicale: 0.6, grilli: 0.7, uccelli: 0.9, rondini: 0.5, foglie: 0.85, voci: 0.3 },
    cascina: { cicale: 0.7, grilli: 0.8, uccelli: 0.7, rondini: 0.85, foglie: 0.5, voci: 0.15, stoviglie: 0.3 },
    frutteto: { cicale: 0.85, grilli: 0.8, uccelli: 0.8, rondini: 0.4, foglie: 0.8 },
    ferrovia: { cicale: 0.8, grilli: 0.7, uccelli: 0.4, rondini: 0.3, foglie: 0.4 },
    campi: { cicale: 1, grilli: 1, uccelli: 0.45, rondini: 0.6, foglie: 0.35 },
    negozio: { frigo: 1, voci: 0.1 },
};

/** 1 dentro la fascia oraria, con bordi morbidi larghi `edge` ore. */
const span = (hour: number, from: number, to: number, edge = 1): number => smooth(from - edge, from, hour) * (1 - smooth(to, to + edge, hour));

/** Il livello voluto di ogni strato, tra 0 e 1. Funzione pura di ciò che il gioco dice dell'aria. */
export function layers(air: Air): Record<Layer, number> {
    const place = PLACE[air.zone], out = 1 - air.indoors, dry = (1 - clamp(air.rain * 1.6)) ** 2, h = air.hour;
    const meals = Math.max(span(h, 12, 14, 0.7), span(h, 19.2, 21.3, 0.7)), awake = span(h, 7.5, 22.5, 1);
    const want: Record<Layer, number> = {
        cicale: span(h, 10, 18.2, 1.3) * (1 - air.night) * dry,
        grilli: clamp(Math.max(air.night, span(h, 20.5, 29, 1), span(h, -5, 4.8, 1))) * dry,
        uccelli: (0.22 * span(h, 6, 19.5, 1) + 0.78 * span(h, 5.4, 8.6, 0.9)) * (1 - clamp(air.rain * 1.3)),
        rondini: span(h, 17.6, 20.4, 0.8) * dry,
        vento: 0.12 + 0.88 * air.wind,
        foglie: air.wind ** 0.8,
        voci: awake * (0.45 + 0.55 * meals) * (1 - 0.5 * air.rain),
        stoviglie: meals * awake,
        frigo: 1,
        pioggia: clamp(air.rain) ** 0.7,
        tuoni: smooth(0.5, 0.85, air.rain),
    };
    const levels = {} as Record<Layer, number>;
    for (const name of LAYERS) {
        // Vento e pioggia ci sono ovunque; al chiuso arrivano attutiti, il resto quasi sparisce
        const everywhere = name === 'vento' || name === 'pioggia' || name === 'tuoni';
        if (name === 'frigo') levels.frigo = clamp(Math.max(place.frigo ?? 0, air.indoors * 0.8));
        else levels[name] = clamp(want[name] * (everywhere ? 1 : place[name] ?? 0) * (everywhere ? 0.35 + 0.65 * out : out ** 1.5));
    }
    return levels;
}

/** Porta i livelli verso quelli voluti poco per volta: passando da una zona all'altra gli strati si dissolvono. */
export class Blend {
    readonly now = {} as Record<Layer, number>;

    constructor(private readonly seconds = 2.5) {
        for (const name of LAYERS) this.now[name] = 0;
    }

    step(dt: number, want: Record<Layer, number>): Record<Layer, number> {
        const k = 1 - Math.exp(-dt / this.seconds);
        for (const name of LAYERS) this.now[name] += (want[name] - this.now[name]) * k;
        return this.now;
    }
}

/** Ogni quanti secondi, in media, capita un evento di uno strato sparso al suo massimo. */
export const EVERY: Partial<Record<Layer, number>> = { uccelli: 1.6, rondini: 2.4, stoviglie: 4.5, tuoni: 22 };
export const VARIANTS: Partial<Record<Layer, number>> = { uccelli: 9, rondini: 5, stoviglie: 5 };

type Bed = (sr: number, r: Rng) => Float32Array;

/** Cicale: un coro di insetti, ognuno col suo ritmo. C'è chi fa «zi-zi-zi» e chi cresce piano e poi tace. */
function cicadas(sr: number, r: Rng): Float32Array {
    const n = Math.floor(8 * sr), over = sr, out = new Float32Array(n + over);
    for (let k = 0; k < 7; k++) {
        const steady = k % 3 === 2, tone = hiss(n + over, r, sr, 'band', between(r, 3900, 6200), between(r, 5, 9)), buzz = between(r, 150, 210), far = between(r, 0.15, 1) ** 1.5;
        const beat = between(r, 0.16, 0.24), duty = between(r, 0.4, 0.6), rise = between(r, 4, 7), shift = r() * 8, soft = new Filter('low', 3500 + 6000 * far, 0.7, sr);
        for (let i = 0; i < n + over; i++) {
            const t = i / sr + shift, rasp = 0.55 + 0.45 * Math.sign(Math.sin(TAU * buzz * t));
            const env = steady ? smooth(0, 0.75, (t % rise) / rise) * (1 - smooth(0.86, 0.97, (t % rise) / rise)) : smooth(0, 0.2, ((t / beat) % 1) / duty) * (1 - smooth(0.8, 1, ((t / beat) % 1) / duty));
            out[i] += soft.run(tone[i] * rasp * env) * far;
        }
    }
    return seamless(out, n);
}

/** Grilli: quelli dei campi a colpetti di tre o quattro, e il grillo degli alberi col suo «trüü» dolce. */
function crickets(sr: number, r: Rng): Float32Array {
    const n = Math.floor(9 * sr), out = new Float32Array(n);
    for (let k = 0; k < 7; k++) {
        const tree = k < 3, f = tree ? between(r, 2500, 3100) : between(r, 4300, 5100), far = between(r, 0.12, 1) ** 1.4, gap = tree ? between(r, 0.5, 0.75) : between(r, 0.33, 0.6);
        for (let t = r() * gap; t < 9; t += gap * between(r, 0.97, 1.03)) {
            if (r() < 0.06) t += gap * 3; // ogni tanto uno tace
            if (tree) whistle(out, sr, t, between(r, 0.26, 0.34), [[0, f * 0.985], [0.3, f], [1, f * 0.99]], far * 0.5, true, 0.75, between(r, 42, 50));
            else for (let p = 0, pulses = 3 + Math.floor(r() * 2); p < pulses; p++) whistle(out, sr, t + p * 0.034, 0.02, [[0, f * 0.97], [0.5, f], [1, f]], far * (0.5 + 0.17 * p), true);
        }
    }
    return out;
}

/** Vento: un soffio basso a folate. */
function wind(sr: number, r: Rng): Float32Array {
    const n = Math.floor(12 * sr), over = 2 * sr, out = noise(n + over, r, 'pink'), gust = wander(r, sr, 0.35), band = new Filter(), low = new Filter('low', 900, 0.7, sr);
    for (let i = 0; i < n + over; i++) {
        const g = gust();
        if (i % 64 === 0) band.set('band', 330 + 170 * g, 0.9, sr);
        out[i] = low.run(band.run(out[i])) * (0.75 + 0.5 * g);
    }
    return seamless(out, n);
}

/** Foglie: il fruscio fatto di mille piccoli tocchi. */
function leaves(sr: number, r: Rng): Float32Array {
    const n = Math.floor(10 * sr), over = 2 * sr, out = hiss(n + over, r, sr, 'band', 4200, 0.5), gust = wander(r, sr, 0.5), grain = wander(r, sr, 140);
    for (let i = 0; i < n + over; i++) out[i] *= (0.45 + 0.55 * clamp(0.5 + gust())) * (0.5 + 1.2 * Math.abs(grain()));
    return seamless(out, n);
}

/** Voci lontane: si capisce che qualcuno parla e ride a tavola, non che cosa dice. */
function voices(sr: number, r: Rng): Float32Array {
    const n = Math.floor(14 * sr), out = new Float32Array(n + sr);
    for (let k = 0; k < 6; k++) {
        const base = pick(r, [105, 125, 185, 205, 230]), far = between(r, 0.4, 1);
        for (let t = between(r, 0, 3); t < 14; t += between(r, 0.4, 3.5)) {
            // Una frase: qualche sillaba con l'intonazione che ondeggia e cala
            for (let syllables = 2 + Math.floor(r() * 6), s = 0; s < syllables && t < 14.6; s++) {
                const len = between(r, 0.11, 0.24), f = base * between(r, 0.9, 1.25) * (1 - 0.03 * s);
                const piece = call({
                    len, f0: [[0, f], [0.5, f * between(r, 0.95, 1.12)], [1, f * between(r, 0.86, 1)]], formants: [between(r, 350, 850), between(r, 1000, 2100), 2700], tilt: 1.5, air: 0.03,
                    push: [[0, 0], [0.25, 1], [0.7, 0.8], [1, 0]],
                }, r, sr);
                const from = Math.floor(t * sr);
                for (let i = 0; i < piece.length && from + i < out.length; i++) out[from + i] += piece[i] * far * between(r, 0.5, 1);
                t += len * between(r, 0.9, 1.3);
            }
        }
    }
    // La distanza: via gli acuti, e un alone che impasta le parole
    const low = new Filter('low', 1100, 0.6, sr), high = new Filter('high', 180, 0.7, sr), echo = new Float32Array(Math.floor(0.083 * sr)), echo2 = new Float32Array(Math.floor(0.127 * sr));
    for (let i = 0; i < out.length; i++) {
        const x = high.run(low.run(out[i])), a = echo[i % echo.length], b = echo2[i % echo2.length];
        echo[i % echo.length] = x + a * 0.55;
        echo2[i % echo2.length] = x + b * 0.5;
        out[i] = x * 0.5 + a * 0.4 + b * 0.4;
    }
    return seamless(out, n);
}

/** Pioggia: lo scroscio fitto e, sopra, le gocce più vicine. */
function rain(sr: number, r: Rng): Float32Array {
    const n = Math.floor(7 * sr), over = sr, out = hiss(n + over, r, sr, 'band', 5200, 0.35), body = hiss(n + over, r, sr, 'band', 1300, 0.5, 'pink'), patter = wander(r, sr, 220), swell = wander(r, sr, 0.6);
    for (let i = 0; i < n + over; i++) out[i] = (out[i] * (0.5 + 1.4 * Math.abs(patter())) + body[i] * 0.7) * (1 + 0.15 * swell());
    const loop = seamless(out, n);
    for (let t = 0; t < 7; t += between(r, 0.004, 0.05)) ring(loop, sr, t, between(r, 1800, 5200), between(r, 0.0015, 0.005), between(r, 0.05, 0.5) ** 2 * 0.9, true, 0.0003);
    return loop;
}

const MAKERS: Partial<Record<Layer, Bed>> = { cicale: cicadas, grilli: crickets, vento: wind, foglie: leaves, voci: voices, pioggia: rain };

/** Strati a due canali: lo stesso paesaggio visto da due orecchie. */
export const WIDE: Layer[] = ['cicale', 'grilli', 'pioggia', 'foglie'];
export const DULL_BEDS: Layer[] = ['vento', 'voci', 'foglie'];

export function bed(name: Layer, sr: number): Float32Array[] {
    const make = MAKERS[name];
    if (!make) throw new Error(`Strato senza ciclo: ${name}`);
    return (WIDE.includes(name) ? [1, 2] : [1]).map((side) => level(make(sr, rng(name.length * 313 + name.charCodeAt(0) + side * 7717)), 0.8));
}

/** Il canto di un uccellino: nove specie di fantasia, ma con i modi di quelle vere. */
export function bird(variant: number, seed: number, sr: number): Float32Array {
    const r = rng(seed * 17 + variant * 1009), out = new Float32Array(Math.floor(2.6 * sr)), kind = variant % 9;
    let t = 0.02;
    if (kind === 0) {
        // Cinciallegra: due note alternate, «ti-ta ti-ta»
        const hi = between(r, 4300, 4900), lo = hi * between(r, 0.74, 0.82);
        for (let k = 0, times = 3 + Math.floor(r() * 3); k < times; k++, t += 0.3) {
            whistle(out, sr, t, 0.11, [[0, hi], [1, hi * 0.99]], 0.8);
            whistle(out, sr, t + 0.14, 0.12, [[0, lo], [1, lo]], 0.7);
        }
    } else if (kind === 1 || kind === 2) {
        // Merlo: frasi flautate e lente, che finiscono con un ghirigoro
        for (let k = 0, notes = 4 + Math.floor(r() * 3); k < notes; k++) {
            const f = between(r, 1700, 2900), len = between(r, 0.16, 0.32);
            whistle(out, sr, t, len, [[0, f], [0.5, f * between(r, 0.88, 1.18)], [1, f * between(r, 0.9, 1.1)]], 0.8);
            t += len + between(r, 0.02, 0.1);
        }
        if (kind === 2) for (let k = 0; k < 5; k++, t += 0.05) whistle(out, sr, t, 0.04, [[0, between(r, 4000, 6500)], [1, between(r, 3500, 6000)]], 0.3);
    } else if (kind === 3) {
        // Fringuello: una cascata che scende e si chiude con uno svolazzo
        let f = between(r, 5200, 5800);
        for (let k = 0; k < 9; k++, t += 0.085, f *= 0.93) whistle(out, sr, t, 0.06, [[0, f * 1.1], [1, f * 0.85]], 0.7);
        whistle(out, sr, t, 0.16, [[0, 3000], [0.5, 4600], [1, 2600]], 0.8);
    } else if (kind === 4) {
        // Passero: «cip», «cip-cip»
        for (let k = 0, times = 1 + Math.floor(r() * 4); k < times; k++, t += between(r, 0.16, 0.4)) whistle(out, sr, t, 0.07, [[0, between(r, 3000, 3600)], [0.4, between(r, 4400, 5200)], [1, between(r, 2800, 3400)]], 0.8, false, 0.5, 70);
    } else if (kind === 5) {
        // Verzellino: un trillo fitto e argentino
        const len = between(r, 0.9, 1.6);
        for (; t < len; t += 0.031) whistle(out, sr, t, 0.026, [[0, between(r, 5600, 7400)], [1, between(r, 5200, 7000)]], 0.5);
    } else if (kind === 6) {
        // Pettirosso: note alte e sottili che ricadono
        for (let k = 0, notes = 5 + Math.floor(r() * 4); k < notes; k++) {
            const f = between(r, 3200, 6200), len = between(r, 0.07, 0.2);
            whistle(out, sr, t, len, [[0, f], [1, f * between(r, 0.7, 1.05)]], 0.6, false, r() < 0.4 ? 0.6 : 0, 38);
            t += len + between(r, 0.01, 0.07);
        }
    } else if (kind === 7) {
        // Tortora: «cu-cuuu-cu», bassa e tonda
        const f = between(r, 480, 540);
        [[0.16, 0.9], [0.42, 1], [0.2, 0.85]].forEach(([len, a]) => {
            whistle(out, sr, t, len, [[0, f * 0.96], [0.3, f * 1.03], [1, f * 0.97]], a, false, 0.25, 26);
            t += len + 0.09;
        });
    } else {
        // Cinciarella: due note alte e un trillo
        const f = between(r, 6200, 7000);
        whistle(out, sr, t, 0.09, [[0, f], [1, f]], 0.6);
        whistle(out, sr, t + 0.14, 0.09, [[0, f], [1, f]], 0.6);
        for (let k = 0; k < 8; k++) whistle(out, sr, t + 0.3 + k * 0.045, 0.035, [[0, f * 0.72], [1, f * 0.68]], 0.5);
        t += 0.7;
    }
    return edges(level(out.subarray(0, Math.min(out.length, Math.floor((t + 0.5) * sr))).slice(), 0.8), sr);
}

/** Rondini e rondoni: strida sottili che passano, e cinguettii fitti. */
export function swallow(variant: number, seed: number, sr: number): Float32Array {
    const r = rng(seed * 29 + variant * 733), out = new Float32Array(Math.floor(1.8 * sr));
    if (variant % 5 < 2) {
        // Rondone: «sriiii», che cala passando
        for (let k = 0, t = 0.02, times = 1 + Math.floor(r() * 3); k < times; k++) {
            const f = between(r, 5200, 6400), len = between(r, 0.3, 0.6);
            whistle(out, sr, t, len, [[0, f * 0.9], [0.2, f], [1, f * between(r, 0.78, 0.9)]], between(r, 0.4, 0.9), false, 0.7, between(r, 55, 80));
            t += len * between(r, 0.6, 1.2);
        }
    } else {
        // Rondine: un chiacchiericcio rapido che finisce in un ronzio
        let t = 0.02;
        for (let k = 0, notes = 8 + Math.floor(r() * 8); k < notes; k++) {
            const f = between(r, 2800, 6500), len = between(r, 0.03, 0.08);
            whistle(out, sr, t, len, [[0, f], [0.5, f * between(r, 0.8, 1.3)], [1, f * between(r, 0.8, 1.2)]], between(r, 0.4, 0.8));
            t += len + between(r, 0, 0.03);
        }
        whistle(out, sr, t, 0.22, [[0, 3600], [1, 3200]], 0.5, false, 0.9, 62);
    }
    return edges(level(out, 0.8), sr);
}

/** Piatti, posate e bicchieri da una finestra aperta. */
export function dishes(variant: number, seed: number, sr: number): Float32Array {
    const r = rng(seed * 43 + variant * 577), out = new Float32Array(Math.floor(1.2 * sr));
    for (let k = 0, t = 0.01, hits = 1 + Math.floor(r() * 4); k < hits; k++, t += between(r, 0.07, 0.3)) {
        const f = pick(r, [1450, 1900, 2350, 2900, 3600]) * between(r, 0.95, 1.05), tau = between(r, 0.03, 0.14), a = between(r, 0.3, 1);
        for (const [ratio, g] of [[1, 1], [2.4, 0.55], [4.1, 0.3], [6.3, 0.12]]) ring(out, sr, t, f * ratio, tau / Math.sqrt(ratio), a * g, false, 0.0006);
    }
    return edges(level(out, 0.8), sr);
}
