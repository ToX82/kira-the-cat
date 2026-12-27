// Gli strumenti della musica, resi una volta come campioni: pianoforte col feltro, archi, campanelli, corde pizzicate.
import { between, edges, hiss, hz, level, ring, rng, shape, TAU } from './dsp';

interface Struck {
    /** Parziali più acuti di così non suonano. */
    top: number;
    /** Quanto il colpo è morbido: frequenza oltre cui le parziali si spengono. */
    soft: number;
    /** Punto in cui la corda è colpita o pizzicata, come frazione della lunghezza. */
    where: number;
    /** Secondi di risonanza della fondamentale, e quanto in fretta muoiono le parziali alte. */
    tau: number;
    damp: number;
    stiff: number;
    attack: number;
    /** Scordatura in cent della seconda corda. */
    pair: number;
    roll: number;
}

function struck(midi: number, sr: number, o: Struck): Float32Array {
    const f0 = hz(midi), len = Math.min(5, o.tau * 2.5 + 0.5), out = new Float32Array(Math.floor(len * sr)), second = 2 ** (o.pair / 1200);
    for (let n = 1; n <= 40; n++) {
        const f = n * f0 * Math.sqrt(1 + o.stiff * n * n);
        if (f > o.top || f > sr * 0.45) break;
        const a = (Math.abs(Math.sin(Math.PI * n * o.where)) + 0.12) * n ** -o.roll * Math.exp(-((f / o.soft) ** 2)), tau = o.tau / (1 + o.damp * (n - 1) ** 1.25);
        // Due tempi, come nelle corde vere: un attacco che cala presto e una coda lunga, che batte piano con la corda gemella
        ring(out, sr, 0, f, tau * 0.2, a * 0.62, false, o.attack);
        ring(out, sr, 0, f, tau, a * 0.24, false, o.attack);
        ring(out, sr, 0.002, f * second, tau, a * 0.22, false, o.attack * 1.5);
    }
    return out;
}

/** Pianoforte ovattato: martelletto col feltro, pochi armonici, il tonfo leggero del tasto. */
export function piano(midi: number, sr: number): Float32Array {
    const up = (midi - 36) / 12, out = struck(midi, sr, {
        top: 6500, soft: 1500 + 420 * up, where: 1 / 7.6, tau: 5.2 * 2 ** (-up / 2.3), damp: 0.16, stiff: 0.00009 * 2 ** (up * 0.8), attack: 0.007, pair: 1.6, roll: 1.05,
    });
    const r = rng(midi), thump = shape(hiss(Math.floor(0.12 * sr), r, sr, 'low', 260, 0.8), sr, 0.004, 0.022);
    const m = Math.max(...out.subarray(0, Math.floor(0.05 * sr)).map(Math.abs)) || 1;
    for (let i = 0; i < thump.length; i++) out[i] += thump[i] * m * 0.5;
    ring(out, sr, 0, 92, 0.03, m * 0.1);
    return edges(level(out, 0.8), sr, 0.001, 0.6);
}

/** Corda pizzicata col polpastrello, a coppie come sul mandolino. */
export function pluck(midi: number, sr: number): Float32Array {
    const up = (midi - 40) / 12;
    return edges(level(struck(midi, sr, { top: 7000, soft: 2600 + 500 * up, where: 0.19, tau: 2.6 * 2 ** (-up / 2), damp: 0.3, stiff: 0.00003, attack: 0.002, pair: 4, roll: 0.9 }), 0.8), sr, 0.001, 0.6);
}

/** Campanello: tra carillon e celesta. */
export function bell(sr: number): Float32Array {
    const f = hz(84), out = new Float32Array(Math.floor(3.2 * sr));
    const parts = [[0.5, 0.12, 1.2], [1, 1, 1.05], [2.756, 0.42, 0.5], [5.404, 0.2, 0.26], [8.933, 0.07, 0.13]];
    for (const [ratio, a, tau] of parts) ring(out, sr, 0, f * ratio, tau, a, false, 0.002);
    return edges(level(out, 0.8), sr, 0.0005, 0.2);
}

/** Archi lontani e con la sordina, in ciclo: tante voci appena scordate, intonate in modo che il giro si chiuda esatto. */
export function strings(midi: number, sr: number): Float32Array {
    const f0 = hz(midi), T = 4, n = T * sr, out = new Float32Array(n), r = rng(midi * 31);
    for (let h = 1; h * f0 < Math.min(5200, sr * 0.45); h++) {
        const f = h * f0, body = 1 + 0.8 * Math.exp(-(((f - 520) / 220) ** 2)) + 0.45 * Math.exp(-(((f - 2500) / 800) ** 2));
        const a = (h ** -1.3 * body) / (1 + (f / 2600) ** 2) / Math.sqrt(6);
        for (let v = 0; v < 6; v++) {
            const exact = Math.round(f * 2 ** (between(r, -9, 9) / 1200) * T) / T, w = (TAU * exact) / sr, k = 2 * Math.cos(w), p = r() * TAU, g = a * between(r, 0.6, 1.2);
            let y1 = Math.sin(p - w), y2 = Math.sin(p - 2 * w);
            for (let i = 0; i < n; i++) {
                const y = k * y1 - y2;
                y2 = y1;
                y1 = y;
                out[i] += y * g;
            }
        }
    }
    return level(out, 0.8);
}

/** Note campionate: una ogni quattro semitoni basta, le altre si ottengono cambiando la velocità di lettura. */
export const SAMPLED = {
    piano: [33, 37, 41, 45, 49, 53, 57, 61, 65, 69, 73, 77, 81, 85, 89],
    corde: [40, 45, 50, 55, 60, 65, 70, 75, 80],
    archi: [43, 48, 53, 58, 63, 68, 73],
    campanelli: [84],
} as const;

export type Instrument = keyof typeof SAMPLED;

/** Il campione da usare per una nota e di quanto accelerarlo. */
export function sampleFor(inst: Instrument, midi: number): { key: string; rate: number } {
    const list = SAMPLED[inst];
    let best: number = list[0];
    for (const s of list) if (Math.abs(s - midi) < Math.abs(best - midi)) best = s;
    return { key: `${inst}/${best}`, rate: 2 ** ((midi - best) / 12) };
}
