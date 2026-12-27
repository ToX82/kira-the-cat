import { describe, expect, it } from 'vitest';
import { ALL, MEMORIES, TREASURES } from '../src/story/memories';
import { PLACES, type Place } from '../src/world/places';
import { outline } from '../src/world/props-plan';
import { zoneAt } from '../src/world/zones';
import { readWorld, router, ZONES } from './helpers';

const world = readWorld();
/** Distanza dal muro più vicino, negativa se si è dentro un edificio. */
function wall(x: number, z: number): number {
    let best = Infinity;
    for (const b of world.buildings) {
        if (b.use === 'canopy') continue;
        const ring = outline(b);
        let inside = false, near = Infinity;
        for (const [n, [ax, az]] of ring.entries()) {
            const [bx, bz] = ring[(n + 1) % ring.length]!, dx = bx - ax, dz = bz - az;
            if (az > z !== bz > z && x < ax + ((z - az) / dz) * dx) inside = !inside;
            const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
            near = Math.min(near, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
        best = Math.min(best, inside ? -near : near);
    }
    return best;
}

describe('racconto', () => {
    it('trentaquattro ricordi: dieci avventure, otto tesori, sedici incontri luoghi e momenti', () => {
        expect(ALL).toHaveLength(34);
        expect(ALL.filter((m) => MEMORIES[m][0] === 'avventura')).toHaveLength(10);
        expect(TREASURES).toHaveLength(8);
    });

    it('nessun luogo è dentro un muro', () => {
        const wrong = (Object.keys(PLACES) as Place[]).map((name) => ({ name, d: wall(PLACES[name][0], PLACES[name][1]) })).filter(({ d }) => d < 0.35);
        expect(wrong).toEqual([]);
    });

    it('ogni luogo si raggiunge a piedi dalla tana', () => {
        const go = router(world), lost: string[] = [], { tana, ...others } = PLACES;
        for (const [name, [x, z]] of Object.entries(others)) if (!go([12.6, -22.4], [x, z])) lost.push(name);
        expect(lost).toEqual([]);
        // Lo scatolone sta in un angolo riparato, troppo stretto per la griglia: ci si va in linea retta
        for (let t = 0; t <= 1; t += 0.05) expect(wall(12.6 + (tana[0] - 12.6) * t, -22.4 + (tana[1] + 22.4) * t)).toBeGreaterThan(0.3);
    }, 40000);

    it('ogni zona ha il suo nome', () => {
        const names = Object.fromEntries(Object.entries(ZONES).map(([k, [x, z]]) => [k, zoneAt(world, x, z)]));
        expect(names).toMatchObject({ insieme: 'paese', campo: 'campo', boschetto: 'bosco', parco: 'parco', cascina: 'cascina', frutteto: 'frutteto', ferrovia: 'ferrovia', campi: 'campi' });
    });
});
