// Effetti, passi e cicli: ogni suono è una piccola ricetta che riempie un vettore di campioni.
import { add, between, clamp, curve, edges, Filter, hiss, level, noise, ring, rng, seamless, shape, TAU, through, wander, type Pt, type Rng } from './dsp';
import { call, snore } from './voices';

export type Ground = 'erba' | 'pietra' | 'terra' | 'legno' | 'lamiera' | 'acqua';
export type Effect = 'salto' | 'atterra' | 'zampata' | 'raccogli' | 'posa' | 'scoperta' | 'carrello' | 'urto' | 'porte' | 'tuono' | 'campana'
    | 'chiusa' | 'ali' | 'abbaio' | 'gallina' | 'corvo' | 'campanellino' | 'mela' | 'castagna' | 'bruciatore' | 'fischio' | 'pagina' | 'tocco';
export type Loop = 'treno' | 'acqua' | 'pioggia' | 'frigo' | 'storni' | 'fontana' | 'russa';

type Make = (sr: number, r: Rng) => Float32Array;

const blank = (seconds: number, sr: number): Float32Array => new Float32Array(Math.floor(seconds * sr));

/** Uno sbuffo di rumore filtrato, già sagomato. */
const puff = (sr: number, r: Rng, len: number, kind: 'low' | 'high' | 'band', f: number, q: number, a: number, d: number): Float32Array =>
    shape(hiss(Math.floor(len * sr), r, sr, kind, f, q), sr, a, d);

/** Rumore attraverso una banda che si sposta: fruscii, sventolii, soffi. */
function swoosh(sr: number, r: Rng, len: number, f: Pt[], q: number, env: Pt[]): Float32Array {
    const out = noise(Math.floor(len * sr), r), band = new Filter();
    for (let i = 0; i < out.length; i++) {
        const x = i / out.length;
        if (i % 32 === 0) band.set('band', curve(f, x), q, sr);
        out[i] = band.run(out[i]) * curve(env, x);
    }
    return out;
}

/** Un fischio che scivola da una frequenza all'altra: uccelli, gocce, bolle. */
export function whistle(out: Float32Array, sr: number, at: number, len: number, f: Pt[], amp: number, wrap = false, flutter = 0, flutterRate = 0): void {
    const n = Math.floor(len * sr), from = Math.floor(at * sr);
    let phase = 0;
    for (let i = 0; i < n; i++) {
        const x = i / n, env = Math.sin(Math.PI * x) ** 0.7 * (flutter ? 1 - flutter * (0.5 + 0.5 * Math.sin(TAU * flutterRate * (i / sr))) : 1);
        phase += (TAU * curve(f, x)) / sr;
        let j = from + i;
        if (j >= out.length) {
            if (!wrap) break;
            j %= out.length;
        }
        out[j] += (Math.sin(phase) + 0.12 * Math.sin(2 * phase)) * env * amp;
    }
}

/** Un tocco di metallo o di vetro: poche parziali non armoniche che si spengono in fretta. */
function clink(out: Float32Array, sr: number, r: Rng, at: number, f: number, tau: number, amp: number, wrap = false): void {
    for (const [ratio, a] of [[1, 1], [2.32, 0.6], [3.9, 0.4], [5.6, 0.22]]) ring(out, sr, at, f * ratio * between(r, 0.98, 1.02), tau / Math.sqrt(ratio), amp * a, wrap, 0.0006);
}

const EFFECTS: Record<Effect, [number, Make]> = {
    // Lo stacco: unghie e cuscinetti che spingono, poi aria
    salto: [0.22, (sr, r) => {
        const out = blank(0.22, sr);
        add(out, puff(sr, r, 0.06, 'band', 900, 1.2, 0.004, 0.014), sr, 0, 0.8);
        add(out, swoosh(sr, r, 0.2, [[0, 500], [1, 1500]], 1.5, [[0, 0], [0.3, 1], [1, 0]]), sr, 0.01, 0.5);
        return out;
    }],
    // Quattro zampe morbide, quasi insieme
    atterra: [0.3, (sr, r) => {
        const out = blank(0.3, sr);
        for (let p = 0; p < 4; p++) {
            const at = p < 2 ? p * 0.012 : 0.045 + p * 0.011;
            ring(out, sr, at, between(r, 95, 140), 0.022, 0.6, false, 0.003);
            add(out, puff(sr, r, 0.05, 'low', 600, 0.7, 0.003, 0.012), sr, at, 0.7);
        }
        return out;
    }],
    zampata: [0.2, (sr, r) => {
        const out = swoosh(sr, r, 0.2, [[0, 700], [0.5, 2600], [1, 1400]], 2, [[0, 0], [0.35, 1], [0.6, 0.3], [1, 0]]);
        add(out, puff(sr, r, 0.05, 'band', 1500, 1.5, 0.002, 0.008), sr, 0.085, 0.9);
        ring(out, sr, 0.085, 210, 0.015, 0.5, false, 0.002);
        return out;
    }],
    // Prendere in bocca: un piccolo «tac» di legno che sale, e un fruscio
    raccogli: [0.3, (sr, r) => {
        const out = blank(0.3, sr);
        ring(out, sr, 0, 620, 0.03, 0.7, false, 0.002);
        ring(out, sr, 0.06, 930, 0.05, 0.6, false, 0.002);
        add(out, puff(sr, r, 0.12, 'band', 3200, 1, 0.01, 0.03), sr, 0, 0.25);
        return out;
    }],
    posa: [0.3, (sr, r) => {
        const out = blank(0.3, sr);
        ring(out, sr, 0, 520, 0.035, 0.6, false, 0.002);
        ring(out, sr, 0.07, 330, 0.06, 0.7, false, 0.003);
        add(out, puff(sr, r, 0.1, 'low', 500, 0.7, 0.004, 0.02), sr, 0.07, 0.5);
        return out;
    }],
    // Tre campanelli che salgono e restano nell'aria
    scoperta: [2.6, (sr) => {
        const out = blank(2.6, sr);
        [[0, 76], [0.13, 81], [0.27, 83], [0.44, 88]].forEach(([at, midi], i) => {
            const f = 440 * 2 ** ((midi - 69) / 12);
            ring(out, sr, at, f, 0.75 + i * 0.12, 0.6, false, 0.004);
            ring(out, sr, at, f * 2.756, 0.3, 0.2, false, 0.002);
            ring(out, sr, at, f * 2.003, 0.5, 0.1, false, 0.01);
        });
        return out;
    }],
    // Il carrello che parte: ferraglia sottile e ruotine
    carrello: [1.5, (sr, r) => {
        const out = blank(1.5, sr), wheels = hiss(out.length, r, sr, 'band', 420, 1.2, 'pink');
        for (let i = 0; i < out.length; i++) out[i] = wheels[i] * 2.5 * Math.sin((Math.PI * i) / out.length) ** 0.5 * (0.7 + 0.3 * Math.sin(TAU * 13 * (i / sr)));
        for (let t = 0; t < 1.35; t += between(r, 0.02, 0.09)) clink(out, sr, r, t, between(r, 1900, 4200), between(r, 0.012, 0.04), between(r, 0.08, 0.3) * (1 - t / 1.6));
        return out;
    }],
    urto: [0.35, (sr, r) => {
        const out = blank(0.35, sr);
        ring(out, sr, 0, 82, 0.045, 1, false, 0.003);
        ring(out, sr, 0, 171, 0.03, 0.5, false, 0.003);
        add(out, puff(sr, r, 0.08, 'low', 900, 0.7, 0.002, 0.016), sr, 0, 0.8);
        return out;
    }],
    // Porte scorrevoli: motorino, guarnizioni che strisciano, battuta finale
    porte: [1.7, (sr, r) => {
        const out = swoosh(sr, r, 1.7, [[0, 900], [0.5, 1500], [1, 800]], 0.8, [[0, 0], [0.12, 0.8], [0.75, 0.7], [0.9, 0.1], [1, 0]]);
        let phase = 0;
        for (let i = 0; i < out.length; i++) {
            const x = i / out.length;
            phase += (TAU * curve([[0, 90], [0.15, 185], [0.7, 185], [0.88, 70]], x)) / sr;
            out[i] = out[i] * 0.6 + (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase)) * 0.09 * curve([[0, 0], [0.1, 1], [0.8, 1], [0.9, 0]], x);
        }
        ring(out, sr, 1.5, 110, 0.04, 0.35, false, 0.004);
        add(out, puff(sr, r, 0.06, 'low', 700, 0.7, 0.003, 0.012), sr, 1.5, 0.3);
        return out;
    }],
    // Tuono: lo schianto arriva già smussato, poi rotola via a lungo
    tuono: [7, (sr, r) => {
        const out = hiss(Math.floor(7 * sr), r, sr, 'low', 160, 0.7, 'brown'), crack = hiss(out.length, r, sr, 'low', 700, 0.7, 'pink'), roll = wander(r, sr, 2.5);
        for (let i = 0; i < out.length; i++) {
            const t = i / sr, far = Math.min(1, t / 0.08) * Math.exp(-t / 2.4) * (1 + 1.6 * clamp(roll() + 0.3, 0, 2));
            out[i] = out[i] * far * 2 + crack[i] * Math.min(1, t / 0.03) * Math.exp(-t / 0.35) * 1.4;
        }
        return out;
    }],
    // Campana di paese: nominale, terza minore, quinta, e il ronzio un'ottava sotto
    campana: [7, (sr) => {
        const out = blank(7, sr), f = 392;
        for (const [ratio, a, tau] of [[0.5, 0.5, 3.6], [1, 1, 2.6], [1.2, 0.55, 1.8], [1.5, 0.3, 1.3], [2, 0.5, 1.1], [2.52, 0.18, 0.7], [3.01, 0.14, 0.5], [4.1, 0.08, 0.3]])
            for (const off of [-0.6, 0.7]) ring(out, sr, 0, f * ratio + off, tau, a * 0.5, false, 0.004);
        return out;
    }],
    // La chiusa della bealera: legno che cigola, il fermo che scatta, l'acqua che parte
    chiusa: [2.6, (sr, r) => {
        const out = blank(2.6, sr), n = Math.floor(0.9 * sr), stick = wander(r, sr, 9);
        let phase = 0;
        for (let i = 0; i < n; i++) {
            const x = i / n;
            phase += (TAU * (190 + 90 * x + 60 * stick())) / sr;
            out[i] += Math.sign(Math.sin(phase)) * Math.abs(Math.sin(phase)) ** 3 * 0.25 * Math.sin(Math.PI * x) * (0.5 + 0.5 * Math.sin(TAU * 31 * (i / sr)));
        }
        through(out.subarray(0, n), new Filter('band', 900, 1.2, sr));
        for (const at of [0.2, 0.45, 0.72]) clink(out, sr, r, at, 1250, 0.03, 0.25);
        ring(out, sr, 0.95, 120, 0.06, 0.6, false, 0.004);
        add(out, swoosh(sr, r, 1.7, [[0, 500], [0.4, 1400], [1, 1000]], 0.6, [[0, 0], [0.3, 1], [0.7, 0.7], [1, 0]]), sr, 0.9, 1.4);
        return out;
    }],
    // Ali che partono: battiti fitti che accelerano e si allontanano
    ali: [1.1, (sr, r) => {
        const out = blank(1.1, sr);
        let t = 0.01, gap = 0.11;
        for (let i = 0; t < 0.95; i++) {
            add(out, puff(sr, r, 0.07, 'band', between(r, 500, 900), 0.9, 0.012, 0.016), sr, t, (1 - t * 0.7) * between(r, 0.7, 1));
            add(out, puff(sr, r, 0.03, 'band', 2500, 1.2, 0.004, 0.006), sr, t + 0.02, 0.2 * (1 - t));
            t += gap;
            gap = Math.max(0.07, gap * 0.94);
        }
        return out;
    }],
    // Il vecchio cane: due «wof» bassi e rochi, senza cattiveria
    abbaio: [0.8, (sr, r) => {
        const out = blank(0.8, sr);
        [0, 0.38].forEach((at, i) => add(out, call({
            len: 0.26, f0: [[0, 150], [0.15, 185 - i * 12], [1, 105]], formants: [520, 1150, 2500], widths: [140, 220, 400], tilt: 1.15, rough: 0.35, roughRate: 55, air: 0.12,
            push: [[0, 0], [0.08, 1], [0.5, 0.7], [1, 0]],
        }, r, sr), sr, at, i ? 0.8 : 1));
        return out;
    }],
    // «Co-co-co-coodè»
    gallina: [1, (sr, r) => {
        const out = blank(1, sr);
        [0, 0.16, 0.31].forEach((at) => add(out, call({
            len: 0.085, f0: [[0, 400], [0.3, 520], [1, 430]], formants: [1250, 2600, 4200], tilt: 0.9, rough: 0.15, push: [[0, 0], [0.15, 1], [1, 0]],
        }, r, sr), sr, at, 0.7));
        add(out, call({ len: 0.36, f0: [[0, 480], [0.25, 760], [1, 520]], formants: [1400, 2800, 4300], tilt: 0.85, rough: 0.2, roughRate: 45, push: [[0, 0], [0.1, 0.8], [0.4, 1], [1, 0]] }, r, sr), sr, 0.5, 1);
        return out;
    }],
    // «Craa, craa»: voce rotta e nasale
    corvo: [0.95, (sr, r) => {
        const out = blank(0.95, sr);
        [0, 0.5].forEach((at) => add(out, call({
            len: 0.34, f0: [[0, 520], [0.2, 600], [1, 470]], formants: [1500, 2700, 3900], widths: [200, 260, 400], tilt: 0.75, rough: 0.5, roughRate: 110, air: 0.15,
            push: [[0, 0], [0.08, 1], [0.7, 0.8], [1, 0]],
        }, r, sr), sr, at, 1));
        return out;
    }],
    // Il campanellino del collare che rotola
    campanellino: [0.9, (sr, r) => {
        const out = blank(0.9, sr);
        for (const at of [0, 0.07, 0.19, 0.24, 0.4]) clink(out, sr, r, at, between(r, 2750, 2850), 0.11, between(r, 0.3, 0.7));
        return out;
    }],
    // Una mela nell'erba: tonfo, rimbalzo, foglie
    mela: [0.7, (sr, r) => {
        const out = blank(0.7, sr);
        [[0, 1], [0.21, 0.35], [0.33, 0.12]].forEach(([at, a]) => {
            ring(out, sr, at, between(r, 105, 125), 0.03, a, false, 0.003);
            add(out, puff(sr, r, 0.07, 'low', 800, 0.7, 0.003, 0.014), sr, at, a * 0.8);
        });
        add(out, puff(sr, r, 0.3, 'band', 4200, 0.8, 0.02, 0.08), sr, 0.02, 0.2);
        return out;
    }],
    // Una castagna sul sentiero: ticchettio di legno che rimbalza sempre più fitto
    castagna: [0.8, (sr, r) => {
        const out = blank(0.8, sr);
        let t = 0, gap = 0.19, a = 1;
        while (t < 0.7 && gap > 0.012) {
            ring(out, sr, t, between(r, 1050, 1250), 0.008, a, false, 0.0008);
            ring(out, sr, t, between(r, 2300, 2700), 0.004, a * 0.5, false, 0.0005);
            t += gap;
            gap *= 0.62;
            a *= 0.68;
        }
        return out;
    }],
    // Il bruciatore della mongolfiera, lontano
    bruciatore: [2.4, (sr, r) => {
        const out = hiss(Math.floor(2.4 * sr), r, sr, 'band', 700, 0.5, 'pink'), flutter = wander(r, sr, 28);
        for (let i = 0; i < out.length; i++) out[i] *= curve([[0, 0], [0.06, 1], [0.8, 0.85], [1, 0]], i / out.length) * (1 + 0.5 * flutter());
        return out;
    }],
    // Il treno che fischia da lontano: due note insieme
    fischio: [2.2, (sr, r) => {
        const out = blank(2.2, sr), waver = wander(r, sr, 5);
        let a = 0, b = 0;
        for (let i = 0; i < out.length; i++) {
            const x = i / out.length, bend = 1 + 0.002 * waver() - 0.012 * x;
            a += (TAU * 370 * bend) / sr;
            b += (TAU * 466 * bend) / sr;
            const tone = Math.sin(a) + 0.5 * Math.sin(2 * a) + 0.25 * Math.sin(3 * a) + Math.sin(b) * 0.9 + 0.45 * Math.sin(2 * b) + 0.2 * Math.sin(3 * b);
            out[i] = tone * curve([[0, 0], [0.07, 1], [0.8, 0.9], [1, 0]], x);
        }
        add(out, swoosh(sr, r, 2.2, [[0, 1800], [1, 1800]], 0.7, [[0, 0], [0.07, 1], [0.8, 0.9], [1, 0]]), sr, 0, 0.5);
        return out;
    }],
    pagina: [0.5, (sr, r) => {
        const out = swoosh(sr, r, 0.5, [[0, 2200], [0.5, 5200], [1, 3000]], 0.8, [[0, 0], [0.25, 0.7], [0.55, 1], [0.7, 0.25], [1, 0]]), crisp = wander(r, sr, 90);
        for (let i = 0; i < out.length; i++) out[i] *= 0.6 + 0.9 * Math.abs(crisp());
        add(out, puff(sr, r, 0.05, 'band', 1800, 1, 0.002, 0.01), sr, 0.36, 0.5);
        return out;
    }],
    tocco: [0.12, (sr) => {
        const out = blank(0.12, sr);
        ring(out, sr, 0, 880, 0.02, 0.7, false, 0.002);
        ring(out, sr, 0, 1320, 0.012, 0.3, false, 0.002);
        return out;
    }],
};

/** Effetti cupi: bastano metà dei campioni. */
export const DULL_EFFECTS: Effect[] = ['tuono', 'campana', 'urto', 'atterra', 'abbaio', 'bruciatore', 'fischio', 'porte'];

export function effect(name: Effect, seed: number, sr: number): Float32Array {
    const [, make] = EFFECTS[name];
    return edges(level(make(sr, rng(seed * 101 + name.length * 7 + name.charCodeAt(0))), 0.8), sr, 0.002, 0.03);
}

export const EFFECT_NAMES = Object.keys(EFFECTS) as Effect[];

/** Un passo di gattina: leggerissimo, diverso per ogni terreno e ogni volta. */
export function step(on: Ground, seed: number, sr: number): Float32Array {
    const r = rng(seed * 53 + on.length * 11 + on.charCodeAt(1)), out = blank(on === 'acqua' ? 0.28 : 0.16, sr);
    if (on === 'erba') {
        add(out, swoosh(sr, r, 0.14, [[0, between(r, 2500, 3800)], [1, between(r, 4500, 6500)]], 0.9, [[0, 0], [0.3, 1], [1, 0]]), sr, 0, 1);
        add(out, puff(sr, r, 0.04, 'low', 400, 0.7, 0.004, 0.01), sr, 0.01, 0.5);
    } else if (on === 'pietra') {
        add(out, puff(sr, r, 0.03, 'band', between(r, 1500, 2300), 1.4, 0.0015, 0.005), sr, 0, 0.8);
        ring(out, sr, 0, between(r, 170, 230), 0.008, 0.6, false, 0.002);
    } else if (on === 'terra') {
        add(out, puff(sr, r, 0.06, 'low', between(r, 380, 560), 0.8, 0.004, 0.013), sr, 0, 1);
        add(out, puff(sr, r, 0.05, 'band', 2600, 0.8, 0.004, 0.012), sr, 0.005, 0.12);
    } else if (on === 'legno') {
        ring(out, sr, 0, between(r, 250, 330), 0.018, 1, false, 0.002);
        ring(out, sr, 0, between(r, 600, 760), 0.008, 0.35, false, 0.002);
        add(out, puff(sr, r, 0.02, 'band', 1900, 1, 0.001, 0.004), sr, 0, 0.3);
    } else if (on === 'lamiera') {
        ring(out, sr, 0, between(r, 150, 190), 0.035, 0.7, false, 0.003);
        clink(out, sr, r, 0, between(r, 880, 1150), 0.03, 0.4);
        add(out, puff(sr, r, 0.02, 'band', 3200, 1, 0.001, 0.004), sr, 0, 0.3);
    } else {
        whistle(out, sr, 0.01, 0.05, [[0, between(r, 500, 800)], [1, between(r, 1100, 1600)]], 0.7);
        add(out, puff(sr, r, 0.2, 'band', between(r, 1600, 2600), 0.7, 0.006, 0.05), sr, 0, 0.6);
    }
    return edges(level(out, 0.8), sr, 0.001, 0.02);
}

/** Bolle e gocce sparse lungo un ciclo. */
function drops(out: Float32Array, sr: number, r: Rng, each: number, low: number, high: number, amp: number): void {
    for (let t = 0; t < out.length / sr; t += between(r, 0.2, 1.8) * each) {
        const f = between(r, low, high), len = between(r, 0.015, 0.06);
        whistle(out, sr, t, len, [[0, f], [1, f * between(r, 1.15, 1.6)]], amp * between(r, 0.2, 1) * (low / f) ** 0.5, true);
    }
}

const LOOPS: Record<Loop, Make> = {
    // Rombo, e il «ta-tam» delle ruote sui giunti
    treno: (sr, r) => {
        const n = Math.floor(6 * sr), bed = seamless(hiss(n + sr, r, sr, 'low', 140, 0.7, 'brown'), n), rail = seamless(hiss(n + sr, r, sr, 'band', 1900, 0.6, 'pink'), n);
        for (let i = 0; i < n; i++) bed[i] = bed[i] * 1.6 + rail[i] * 0.5;
        for (let beat = 0; beat < 8; beat++) for (const off of [0, 0.15]) {
            const at = beat * 0.75 + off;
            ring(bed, sr, at, between(r, 78, 96), 0.05, 0.5, true, 0.003);
            add(bed, puff(sr, r, 0.07, 'band', 1300, 1, 0.002, 0.016), sr, at, 0.6, true);
        }
        return bed;
    },
    // La bealera che scorre
    acqua: (sr, r) => {
        const n = Math.floor(6 * sr), out = seamless(hiss(n + sr, r, sr, 'band', 1100, 0.45, 'pink'), n), bright = seamless(hiss(n + sr, r, sr, 'band', 3600, 0.7), n);
        for (let i = 0; i < n; i++) out[i] = out[i] * 1.2 + bright[i] * 0.16;
        drops(out, sr, r, 0.045, 450, 1700, 0.3);
        return out;
    },
    // Pioggia su una tettoia di lamiera
    pioggia: (sr, r) => {
        const n = Math.floor(6 * sr), out = seamless(hiss(n + sr, r, sr, 'band', 2600, 0.5), n);
        for (let i = 0; i < n; i++) out[i] *= 0.35;
        for (let t = 0; t < 6; t += between(r, 0.001, 0.014)) {
            const a = between(r, 0.05, 0.5) ** 2 * 2;
            ring(out, sr, t, between(r, 1500, 4200), between(r, 0.002, 0.007), a, true, 0.0004);
            if (a > 0.25) ring(out, sr, t, between(r, 260, 480), 0.014, a * 0.6, true, 0.001);
        }
        return out;
    },
    // Il banco frigo: rete elettrica, compressore, ventola
    frigo: (sr, r) => {
        const n = 4 * sr, out = seamless(hiss(n + sr, r, sr, 'band', 1400, 0.5, 'pink'), n), fan = seamless(hiss(n + sr, r, sr, 'band', 236, 14), n);
        for (let i = 0; i < n; i++) {
            const t = i / sr, slow = 1 + 0.12 * Math.sin(TAU * 0.5 * t);
            out[i] = out[i] * 0.12 + fan[i] * 0.5
                + (Math.sin(TAU * 50 * t) * 0.25 + Math.sin(TAU * 100 * t) * 0.5 + Math.sin(TAU * 150 * t + 1) * 0.18 + Math.sin(TAU * 200 * t + 2) * 0.22 + Math.sin(TAU * 300 * t) * 0.07) * 0.3 * slow;
        }
        return out;
    },
    // Migliaia di storni: un cicaleccio fitto
    storni: (sr, r) => {
        const n = Math.floor(7 * sr), out = new Float32Array(n);
        for (let k = 0; k < 1300; k++) {
            const f = between(r, 2200, 6500), len = between(r, 0.02, 0.11);
            whistle(out, sr, between(r, 0, 7), len, [[0, f], [0.5, f * between(r, 0.75, 1.35)], [1, f * between(r, 0.8, 1.25)]], between(r, 0.05, 1) ** 2, true, r() < 0.3 ? 0.8 : 0, between(r, 40, 90));
        }
        return out;
    },
    // Lo zampillo che ricade nella vasca
    fontana: (sr, r) => {
        const n = Math.floor(5 * sr), out = seamless(hiss(n + sr, r, sr, 'band', 2400, 0.5), n), splash = seamless(hiss(n + sr, r, sr, 'high', 4500, 0.7), n), swell = wander(r, sr, 6);
        for (let i = 0; i < n; i++) out[i] = out[i] * (0.8 + 0.25 * swell()) + splash[i] * 0.2;
        drops(out, sr, r, 0.018, 700, 2600, 0.35);
        return out;
    },
    russa: (sr) => snore(3, sr),
};

export const DULL_LOOPS: Loop[] = ['treno', 'frigo', 'russa'];
export const LOOP_NAMES = Object.keys(LOOPS) as Loop[];

export function loop(name: Loop, sr: number): Float32Array {
    return level(LOOPS[name](sr, rng(name.length * 977 + name.charCodeAt(0))), 0.8);
}

