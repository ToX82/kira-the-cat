// Dal nome di un suono ai suoi campioni. Funzione pura: la usano il lavoratore in background, il banco di prova e i test.
import { bed, bird, dishes, DULL_BEDS, swallow, type Layer } from './ambience';
import { rng } from './dsp';
import { DULL_EFFECTS, DULL_LOOPS, effect, loop, step, type Effect, type Ground, type Loop } from './effects';
import { bell, piano, pluck, strings } from './instruments';
import { meow, purr, type Tone, type Voice } from './voices';

export interface Baked {
    channels: Float32Array[];
    rate: number;
}

/** La sala: l'unico riverbero, una coda di rumore che si spegne e si scurisce. */
function hall(sr: number, light: boolean): Float32Array[] {
    const seconds = light ? 1.5 : 2.6, n = Math.floor(seconds * sr);
    return (light ? [11] : [11, 23]).map((seed) => {
        const r = rng(seed), out = new Float32Array(n), early = Math.floor(0.012 * sr);
        let low = 0;
        for (let i = early; i < n; i++) {
            const t = i / sr, k = 0.75 * Math.exp(-t * 2.2) + 0.1;
            low += k * ((r() * 2 - 1) - low);
            out[i] = low * Math.exp(-t / (light ? 0.3 : 0.42)) * Math.min(1, (i - early) / (0.004 * sr)) * 0.5;
        }
        return out;
    });
}

/** Ricette: [funzione, vero se bastano metà dei campioni al secondo]. */
const MAKERS: Record<string, (args: string[], sr: number) => [Float32Array | Float32Array[], boolean?]> = {
    voce: ([who, tone, seed], sr) => [meow(who as Voice, tone as Tone, Number(seed), sr)],
    fusa: ([seed], sr) => [purr(Number(seed ?? 1), sr)],
    effetto: ([name, seed], sr) => {
        const dull = DULL_EFFECTS.includes(name as Effect);
        return [effect(name as Effect, Number(seed ?? 0), dull ? sr / 2 : sr), dull];
    },
    passo: ([on, seed], sr) => [step(on as Ground, Number(seed ?? 0), sr)],
    ciclo: ([name], sr) => {
        const dull = DULL_LOOPS.includes(name as Loop);
        return [loop(name as Loop, dull ? sr / 2 : sr), dull];
    },
    strato: ([name], sr) => {
        const dull = DULL_BEDS.includes(name as Layer);
        return [bed(name as Layer, dull ? sr / 2 : sr), dull];
    },
    uccelli: ([variant, seed], sr) => [bird(Number(variant), Number(seed ?? 1), sr)],
    rondini: ([variant, seed], sr) => [swallow(Number(variant), Number(seed ?? 1), sr)],
    stoviglie: ([variant, seed], sr) => [dishes(Number(variant), Number(seed ?? 1), sr)],
    piano: ([midi], sr) => [piano(Number(midi), sr / 2), true],
    corde: ([midi], sr) => [pluck(Number(midi), sr / 2), true],
    archi: ([midi], sr) => [strings(Number(midi), sr / 2), true],
    campanelli: (_, sr) => [bell(sr)],
    sala: ([size], sr) => [hall(sr, size === 'piccola')],
};

/** `key` è fatto di parti separate da barre: la prima sceglie la ricetta, le altre sono i suoi argomenti. */
export function bake(key: string, sr: number): Baked {
    const [name, ...args] = key.split('/'), make = MAKERS[name];
    if (!make) throw new Error(`Suono sconosciuto: ${key}`);
    const [made, half] = make(args, sr);
    return { channels: Array.isArray(made) ? made : [made], rate: half ? sr / 2 : sr };
}
