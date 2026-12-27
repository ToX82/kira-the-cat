// Mattoni per sintetizzare i suoni campione per campione: nessuna dipendenza, gira anche fuori dal browser.

export type Rng = () => number;
export type Pt = readonly [number, number];
export type Kind = 'low' | 'high' | 'band' | 'peak';

export const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};
export const db = (d: number): number => 10 ** (d / 20);
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Numeri a caso ripetibili (mulberry32): lo stesso seme dà lo stesso suono. */
export function rng(seed: number): Rng {
    let a = seed >>> 0 || 1;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const between = (r: Rng, a: number, b: number): number => a + (b - a) * r();
export const pick = <T>(r: Rng, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(r() * list.length))];

/** Linea spezzata con raccordi morbidi tra i punti [posizione, valore]. */
export function curve(points: readonly Pt[], x: number): number {
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
        const [x1, y1] = points[i];
        if (x <= x1) {
            const [x0, y0] = points[i - 1];
            return mix(y0, y1, smooth(x0, x1, x));
        }
    }
    return points[points.length - 1][1];
}

/** Filtro a due poli (formule di Bristow-Johnson). `band` ha guadagno 1 al centro. */
export class Filter {
    private b0 = 1;
    private b1 = 0;
    private b2 = 0;
    private a1 = 0;
    private a2 = 0;
    private z1 = 0;
    private z2 = 0;

    constructor(kind?: Kind, f = 1000, q = 0.707, sr = 48000, gain = 0) {
        if (kind) this.set(kind, f, q, sr, gain);
    }

    set(kind: Kind, f: number, q: number, sr: number, gain = 0): this {
        const w = (TAU * clamp(f, 5, sr * 0.45)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q);
        let b0: number, b1: number, b2: number, a0 = 1 + al, a2 = 1 - al;
        if (kind === 'low') {
            b1 = 1 - c;
            b0 = b2 = b1 / 2;
        } else if (kind === 'high') {
            b1 = -(1 + c);
            b0 = b2 = (1 + c) / 2;
        } else if (kind === 'band') {
            b0 = al;
            b1 = 0;
            b2 = -al;
        } else {
            const A = 10 ** (gain / 40);
            b0 = 1 + al * A;
            b1 = -2 * c;
            b2 = 1 - al * A;
            a0 = 1 + al / A;
            a2 = 1 - al / A;
        }
        this.b0 = b0 / a0;
        this.b1 = b1 / a0;
        this.b2 = b2 / a0;
        this.a1 = (-2 * c) / a0;
        this.a2 = a2 / a0;
        return this;
    }

    run(x: number): number {
        const y = this.b0 * x + this.z1;
        this.z1 = this.b1 * x - this.a1 * y + this.z2;
        this.z2 = this.b2 * x - this.a2 * y;
        return y;
    }
}

/** Rumore bianco, rosa (−3 dB per ottava) o bruno (−6 dB per ottava), circa tra −1 e 1. */
export function noise(n: number, r: Rng, colour: 'white' | 'pink' | 'brown' = 'white'): Float32Array {
    const out = new Float32Array(n);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
        const w = r() * 2 - 1;
        if (colour === 'white') out[i] = w;
        else if (colour === 'pink') {
            b0 = 0.99765 * b0 + w * 0.099046;
            b1 = 0.963 * b1 + w * 0.2965164;
            b2 = 0.57 * b2 + w * 1.0526913;
            out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
        } else {
            b0 = 0.995 * b0 + w * 0.06;
            out[i] = b0 * 1.6;
        }
    }
    return out;
}

/** Passa il segnale nei filtri, sul posto. */
export function through(x: Float32Array, ...filters: Filter[]): Float32Array {
    for (const f of filters) for (let i = 0; i < x.length; i++) x[i] = f.run(x[i]);
    return x;
}

/** Rumore già filtrato: la base di fruscii, soffi e scrosci. */
export const hiss = (n: number, r: Rng, sr: number, kind: Kind, f: number, q = 0.707, colour: 'white' | 'pink' | 'brown' = 'white'): Float32Array =>
    through(noise(n, r, colour), new Filter(kind, f, q, sr));

/** Aggiunge una sinusoide che si spegne: la risonanza di qualcosa che è stato colpito. Con `wrap` rientra dall'inizio, per i cicli. */
export function ring(out: Float32Array, sr: number, at: number, f: number, tau: number, amp: number, wrap = false, attack = 0): void {
    if (f >= sr * 0.47) return;
    const w = (TAU * f) / sr, k = 2 * Math.cos(w), d = Math.exp(-1 / (tau * sr)), n = Math.floor(tau * sr * 7), from = Math.floor(at * sr), rise = Math.max(1, attack * sr);
    let y1 = 0, y2 = -Math.sin(w), e = amp;
    for (let i = 0; i < n; i++) {
        const y = k * y1 - y2;
        y2 = y1;
        y1 = y;
        let j = from + i;
        if (j >= out.length) {
            if (!wrap) break;
            j %= out.length;
        }
        out[j] += y * e * (i < rise ? i / rise : 1);
        e *= d;
    }
}

/** Somma `piece` in `out` a partire da `at` secondi. */
export function add(out: Float32Array, piece: Float32Array, sr: number, at: number, gain = 1, wrap = false): void {
    const from = Math.floor(at * sr);
    for (let i = 0; i < piece.length; i++) {
        let j = from + i;
        if (j >= out.length) {
            if (!wrap) break;
            j %= out.length;
        }
        out[j] += piece[i] * gain;
    }
}

/** Moltiplica per un inviluppo che sale in `a` secondi e scende con costante `d`: un colpetto. */
export function shape(x: Float32Array, sr: number, a: number, d: number): Float32Array {
    for (let i = 0; i < x.length; i++) {
        const t = i / sr;
        x[i] *= Math.min(1, t / a) * Math.exp(-Math.max(0, t - a) / d);
    }
    return x;
}

export function peak(x: Float32Array): number {
    let m = 0;
    for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
    return m;
}

/** Porta il picco al livello voluto. */
export function level(x: Float32Array, to: number): Float32Array {
    const m = peak(x);
    if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= to / m;
    return x;
}

/** Sfuma l'inizio e la fine, perché nessun suono parta o finisca con uno schiocco. */
export function edges(x: Float32Array, sr: number, a = 0.004, r = 0.02): Float32Array {
    const na = Math.min(x.length, Math.floor(a * sr)), nr = Math.min(x.length, Math.floor(r * sr));
    for (let i = 0; i < na; i++) x[i] *= i / na;
    for (let i = 0; i < nr; i++) x[x.length - 1 - i] *= i / nr;
    return x;
}

/** Ricava un ciclo senza giunta: la coda in più viene sfumata sopra l'inizio a potenza costante. */
export function seamless(x: Float32Array, n: number): Float32Array {
    const out = x.slice(0, n), over = x.length - n;
    for (let i = 0; i < over; i++) {
        const t = (i / over) * (Math.PI / 2);
        out[i] = out[i] * Math.sin(t) + x[n + i] * Math.cos(t);
    }
    return out;
}

/** Rumore lento tra −1 e 1 circa: tremiti, folate, respiri irregolari. `rate` in hertz. */
export function wander(r: Rng, sr: number, rate: number): () => number {
    const k = 1 - Math.exp((-TAU * rate) / sr), g = 1.2 / Math.sqrt(k);
    let a = 0, b = 0;
    return () => {
        a += k * ((r() * 2 - 1) * g - a);
        b += k * (a - b);
        return b;
    };
}
