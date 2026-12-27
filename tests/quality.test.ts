import { describe, expect, it } from 'vitest';
import { Governor, guess, quality } from '../src/core/quality';

const seconds = (g: Governor, fps: number, time: number): void => {
    for (let t = 0; t < time; t += 1 / fps) g.frame(1 / fps);
};

describe('scelta del profilo', () => {
    it('riconosce le schede dedicate con e senza WebGPU', () => {
        expect(guess(true, 'nvidia')).toBe('alto');
        expect(guess(true, 'intel')).toBe('medio');
        expect(guess(false, 'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060)')).toBe('alto');
        expect(guess(false, 'ANGLE (Intel, Mesa Intel(R) Xe Graphics)')).toBe('compatibile');
        expect(guess(false, '')).toBe('compatibile');
    });
});

describe('regolatore della risoluzione', () => {
    const make = (): Governor => new Governor(quality('medio'), () => {});

    it('scende se è lento, senza passare il minimo', () => {
        const g = make();
        seconds(g, 30, 30);
        expect(g.scale).toBe(quality('medio').least);
    });

    it('risale piano quando torna fluido', () => {
        const g = make();
        seconds(g, 35, 4);
        const low = g.scale;
        seconds(g, 60, 12);
        expect(g.scale).toBeGreaterThan(low);
        expect(g.scale).toBeLessThanOrEqual(quality('medio').scale);
    });

    it('sul telefono sale oltre la partenza se c’è margine, e torna indietro se rallenta', () => {
        const q = quality('leggero'), g = new Governor(q, () => {});
        seconds(g, 115, 30);
        expect(g.scale).toBe(q.most);
        seconds(g, 50, 2.6); // la prima misura è ancora mista
        const kept = g.scale;
        expect(kept).toBeLessThan(q.most);
        seconds(g, 115, 30);
        expect(g.scale).toBeLessThanOrEqual(kept);
        expect(g.scale).toBeGreaterThanOrEqual(q.scale);
    });

    it('si riprende subito dopo che la finestra era coperta', () => {
        const g = make();
        seconds(g, 7, 20);
        expect(g.scale).toBeLessThan(quality('medio').scale);
        seconds(g, 60, 3);
        expect(g.scale).toBe(quality('medio').scale);
    });
});
