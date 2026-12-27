import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { Walker, type Wish } from '../src/cats/walker';
import { sunAt } from '../src/render/mood';
import type { World } from '../src/world/data';
import { buildPhysics, STEP } from '../src/world/physics';
import { BODY, layout } from '../src/world/props-plan';
import { readModels, readWorld } from './helpers';

let world: World, physics: Awaited<ReturnType<typeof buildPhysics>>;
beforeAll(async () => {
    world = readWorld();
    physics = await buildPhysics(world);
}, 30000);

const still: Wish = { x: 0, z: 0, run: false, sneak: false, jump: false };
const at = (x: number, z: number): Vector3 => new Vector3(x, world.height(x, z), z);
const run = (w: Walker, seconds: number, wish: Partial<Wish>): void => {
    for (let t = 0; t < seconds; t += STEP) w.update(STEP, { ...still, ...wish });
};

describe('sole di metà settembre a Cuneo', () => {
    it('sorge a est verso le sette, culmina a sud, tramonta a ovest', () => {
        expect(sunAt(7.4).x).toBeGreaterThan(0.9);
        expect(Math.abs(sunAt(7.3).y)).toBeLessThan(0.1);
        const noon = sunAt(13.4);
        expect(noon.z).toBeGreaterThan(0.5);
        expect((Math.asin(noon.y) * 180) / Math.PI).toBeCloseTo(49, 0);
        expect(sunAt(19.4).x).toBeLessThan(-0.9);
        expect(sunAt(0).y).toBeLessThan(0);
    });
});

describe('mondo', () => {
    it('ha le quattro insegne con un ingresso ciascuna, senza alberi davanti', () => {
        const shops = world.buildings.filter((b) => b.sign);
        expect(shops.map((b) => b.sign).sort()).toEqual(['eurotrottola', 'insieme', 'lidol', 'mcmicio']);
        for (const { front } of shops) {
            const [ax, az, bx, bz, nx, nz] = front!;
            const door = [(ax + bx) / 2 + nx * 6, (az + bz) / 2 + nz * 6] as const;
            const nearest = Math.min(...world.trees.broad.map(([x, z]) => Math.hypot(x - door[0], z - door[1])));
            expect(nearest).toBeGreaterThan(5);
        }
    });
});

describe('camminata', () => {
    it('sta ferma dove la si posa e non affonda', () => {
        const w = new Walker(physics, at(-34, -112));
        run(w, 1, {});
        expect(Math.hypot(w.position.x + 34, w.position.z + 112)).toBeLessThan(0.02);
        expect(Math.abs(w.position.y - world.height(-34, -112))).toBeLessThan(0.04);
    });

    it('salta più in alto di un muretto e torna a terra', () => {
        const w = new Walker(physics, at(-30, -108)); // lontano dall'altra gatta: si urterebbero
        run(w, 0.3, {});
        const from = w.position.y;
        let top = from;
        w.update(STEP, { ...still, jump: true });
        for (let t = 0; t < 1.5; t += STEP) {
            w.update(STEP, still);
            top = Math.max(top, w.position.y);
        }
        expect(top - from).toBeGreaterThan(0.6);
        expect(top - from).toBeLessThan(1.2);
        expect(w.grounded).toBe(true);
        expect(Math.abs(w.position.y - from)).toBeLessThan(0.05);
    });

    it('sale sui marciapiedi senza fermarsi, camminando e correndo', () => {
        const shop = world.buildings.find((b) => b.sign === 'lidol')!, [ax, az, bx, bz, nx, nz] = shop.front!;
        for (const [side, fast] of [[8, false], [-8, true]] as const) {
            const long = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2 + ((bx - ax) / long) * side, mz = (az + bz) / 2 + ((bz - az) / long) * side;
            const w = new Walker(physics, at(mx + nx * 3, mz + nz * 3));
            run(w, fast ? 0.9 : 2.9, { x: -nx, z: -nz, run: fast });
            expect((w.position.x - mx) * nx + (w.position.z - mz) * nz).toBeLessThan(0.7);
            expect(w.position.y - world.height(w.position.x, w.position.z)).toBeGreaterThan(0.08);
        }
    });

    it('si ferma contro i muri', () => {
        const shop = world.buildings.find((b) => b.sign === 'lidol')!, [ax, az, bx, bz, nx, nz] = shop.front!;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, w = new Walker(physics, at(mx + nx * 3, mz + nz * 3));
        run(w, 3, { x: -nx, z: -nz, run: true });
        const inside = (w.position.x - mx) * nx + (w.position.z - mz) * nz;
        expect(inside).toBeGreaterThan(0.05);
        expect(inside).toBeLessThan(0.4);
    });
});

describe('arredo', () => {
    it('è lo stesso a ogni lettura e riempie i parcheggi senza esagerare', () => {
        const plan = layout(world), again = layout(readWorld());
        expect(again.models).toEqual(plan.models);
        const cars = plan.models.filter((m) => m.what.startsWith('car_') || m.what === 'ape');
        expect(cars.length).toBeGreaterThanOrEqual(25);
        expect(cars.length).toBeLessThanOrEqual(60);
        expect(plan.models.filter((m) => m.what === 'trolley').length).toBeGreaterThan(30);
    });

    it('le auto fermano la gatta, che però sale sul cofano con un salto in corsa', () => {
        const car = layout(world).models.find((m) => m.what === 'car_suv')!, { l, low } = BODY.car_suv;
        const dx = Math.sin(car.yaw), dz = Math.cos(car.yaw), from = l / 2 + 2.4;
        const w = new Walker(physics, at(car.x + dx * from, car.z + dz * from));
        run(w, 1.2, { x: -dx, z: -dz });
        const ahead = (): number => (w.position.x - car.x) * dx + (w.position.z - car.z) * dz;
        expect(ahead()).toBeGreaterThan(l / 2);
        expect(w.position.y - car.y).toBeLessThan(0.2);
        w.place(at(car.x + dx * from, car.z + dz * from));
        run(w, 0.3, { x: -dx, z: -dz, run: true });
        w.update(STEP, { ...still, x: -dx, z: -dz, run: true, jump: true });
        run(w, 0.5, { x: -dx, z: -dz, run: true });
        run(w, 0.6, {});
        expect(w.position.y - car.y).toBeGreaterThan(low - 0.12);
        expect(Math.abs(ahead())).toBeLessThan(l / 2);
        w.place(at(-60, -100)); // libera il cofano: la prova dopo ci atterra sopra
    });

    it('sopra le auto le zampe toccano la carrozzeria che si vede, dovunque ci si posi', () => {
        const models = readModels();
        for (const what of ['car_city', 'car_estate', 'car_van', 'car_suv', 'car_mini', 'ape'] as const) {
            const car = layout(world).models.find((m) => m.what === what)!, { points, index } = models.get(what)!, seen = new RAPIER.World({ x: 0, y: 0, z: 0 });
            seen.createCollider(RAPIER.ColliderDesc.trimesh(points, index));
            seen.step();
            const s = Math.sin(car.yaw), c = Math.cos(car.yaw), { l, w: wide } = BODY[what], wrong: string[] = [];
            const w = new Walker(physics, at(car.x, car.z));
            for (let a = -l / 2 + 0.25; a < l / 2 - 0.2; a += 0.3) for (const b of [-0.6, 0, 0.6].map((k) => k * wide * 0.5)) {
                w.place(new Vector3(car.x + s * a + c * b, car.y + 2.1, car.z + c * a - s * b));
                run(w, 0.8, {});
                const dx = w.position.x - car.x, dz = w.position.z - car.z, x = dx * c - dz * s, z = dx * s + dz * c;
                if (w.position.y - car.y < 0.3) continue; // scivolata a terra: va bene
                // Sul bordo il corpo sporge: basta che poggi entro una zampa. Un filo di lato, o sulla mezzeria si passerebbe tra due triangoli
                const under = [[0, 0], [0.09, 0], [-0.09, 0], [0, 0.09], [0, -0.09]].map(([p, q]) => seen.castRay(new RAPIER.Ray({ x: x + p! + 0.004, y: 3, z: z + q! }, { x: 0, y: -1, z: 0 }), 4, true)?.timeOfImpact ?? 9);
                const off = under.map((t) => w.position.y - car.y - (3 - t)).reduce((a, b) => (Math.abs(a) < Math.abs(b) ? a : b));
                if (Math.abs(off) > 0.06) wrong.push(`${what} ${a.toFixed(1)} ${b.toFixed(1)}: ${off.toFixed(3)}`);
            }
            expect(wrong).toEqual([]);
        }
    }, 40000);

    it('sotto le auto ci passa acquattandosi, da una fiancata all’altra', () => {
        for (const what of ['car_city', 'car_estate', 'car_van', 'car_suv', 'car_mini'] as const) {
            const car = layout(world).models.find((m) => m.what === what)!, dx = Math.cos(car.yaw), dz = -Math.sin(car.yaw), far = BODY[what].w / 2 + 0.35;
            const w = new Walker(physics, at(car.x - dx * far, car.z - dz * far)), across = (): number => (w.position.x - car.x) * dx + (w.position.z - car.z) * dz;
            let ducked = 0;
            run(w, 0.2, {});
            for (let t = 0; t < 5 && across() < far; t += STEP) {
                w.update(STEP, { ...still, x: dx, z: dz });
                if (Math.abs(across()) < 0.4) ducked += w.ducking ? 1 : -1;
            }
            expect(across(), what).toBeGreaterThanOrEqual(far);
            expect(ducked, what).toBeGreaterThan(10);
            expect(w.position.y - car.y).toBeLessThan(0.1);
        }
    });
});
