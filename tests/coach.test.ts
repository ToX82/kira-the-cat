import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLUES, howFar, NAMES } from '../src/story/clues';
import { ALL, TREASURES } from '../src/story/memories';
import { BUTTONS } from '../src/core/touch';
import { fold, pieces } from '../src/ui/hud';
import { Floorplan } from '../src/world/paths';
import { PLACES } from '../src/world/places';
import { readWorld } from './helpers';

const world = readWorld(), plan = new Floorplan(world);
const long = (way: [number, number][]): number => way.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - way[i - 1]![0], p[1] - way[i - 1]![1]) : 0), 0);

describe('pensieri di Kira', () => {
    it('ogni ricordo ha un odore, una cosa da fare e un indovinello, con gesti che esistono', () => {
        for (const id of ALL) {
            const { smell, todo, riddle } = CLUES[id];
            for (const text of [smell, todo, riddle]) expect(text.length, id).toBeGreaterThan(8);
            expect(() => pieces(todo), id).not.toThrow();
            expect(smell.at(-1), `${id}: il punto lo mette chi parla`).not.toBe('.');
        }
    });

    it('i consigli scritti negli avvenimenti nominano solo gesti veri', () => {
        const folder = new URL('../src/story/', import.meta.url), said = readdirSync(folder).flatMap((f) => [...readFileSync(new URL(f, folder), 'utf8').matchAll(/(?<!\$)\{[a-z]+\}(?=[^'`\n]*['`])/g)].map((m) => m[0]));
        expect(said.length).toBeGreaterThan(20);
        expect(() => said.forEach(pieces)).not.toThrow();
    });

    it('ogni gesto senza parole sue ha un bottone sullo schermo', () => {
        for (const g of ['zampata', 'annusa', 'miagola', 'dormi', 'salta', 'acquatta']) expect(BUTTONS).toHaveProperty(g);
    });

    it('ogni tesoro ha un nome', () => expect(Object.keys(NAMES).sort()).toEqual([...TREASURES].sort()));

    it('divide i gesti dalle parole e rifiuta quelli inventati', () => {
        expect(pieces('Prendila {zampata}.')).toEqual(['Prendila ', { gesture: 'zampata' }, '.']);
        expect(() => pieces('Prova {volare}')).toThrow('volare');
    });

    it('spezza i pensieri lunghi alla fine di una frase', () => {
        expect(fold('Una ghianda! Prendila.')).not.toContain('\n');
        expect(fold('Ferro e gomma: un carrello dimenticato. A pochi passi: segui le zampette dorate.')).toBe('Ferro e gomma: un carrello dimenticato.\nA pochi passi: segui le zampette dorate.');
    });

    it('ogni pensiero sta in due righe', () => {
        for (const id of ALL) expect(Math.max(...fold(`${CLUES[id].smell}. Lontano, un bel giro: segui le zampette dorate.`).split('\n').map((l) => l.length)), id).toBeLessThan(75);
    });

    it('le distanze crescono', () => expect(new Set([3, 20, 100, 200, 900].map(howFar)).size).toBe(5));
});

describe('zampette dorate', () => {
    it('dalla tana portano a ogni luogo, senza attraversare muri', () => {
        const { tana, ...others } = PLACES;
        for (const [name, [x, z]] of Object.entries(others)) {
            const way = plan.way([tana[0], tana[1]], [x, z]), straight = Math.hypot(x - tana[0], z - tana[1]);
            expect(way.at(-1), name).toEqual([x, z]);
            expect(long(way), name).toBeLessThan(straight * 1.7 + 30);
            // Fuori dagli angoli stretti di partenza e d'arrivo nessun passo cade in una casella piena
            let inside = 0;
            for (const [i, b] of way.entries()) {
                const a = way[i - 1];
                if (!a) continue;
                const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
                for (let k = 0; k <= n; k++) {
                    const px = a[0] + ((b[0] - a[0]) * k) / n, pz = a[1] + ((b[1] - a[1]) * k) / n;
                    if (Math.hypot(px - x, pz - z) > 6 && Math.hypot(px - tana[0], pz - tana[1]) > 6 && plan.full[plan.cell(px, pz)]) inside++;
                }
            }
            expect(inside, name).toBeLessThan(3);
        }
    });

    it('sul posto la strada è un passo solo', () => expect(long(plan.way([12.6, -22.4], [12.9, -22.1]))).toBeLessThan(1));
});
