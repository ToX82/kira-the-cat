import { Vector3 } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { Ayumi, type Around } from '../src/cats/ayumi';
import type { Act, Cat } from '../src/cats/cat';
import { Walker, type Wish } from '../src/cats/walker';
import type { World } from '../src/world/data';
import { buildPhysics, STEP } from '../src/world/physics';
import { BODY, layout } from '../src/world/props-plan';
import { readWorld } from './helpers';

let world: World, physics: Awaited<ReturnType<typeof buildPhysics>>;
beforeAll(async () => {
    world = readWorld();
    physics = await buildPhysics(world);
}, 30000);

/** Una gatta senza grafica: ricorda solo che cosa le è stato chiesto. */
class Puppet {
    acting: Act | null = null;
    curl = 0;
    sleeping = false;
    gazeAt: Vector3 | null = null;
    crouching: boolean | null = null;
    patience = 3.5;
    readonly acts: Act[] = [];
    heard = 0;
    act(name: Act): void {
        this.acts.push(name);
    }
    hear(): void {
        this.heard++;
    }
    update(): void {}
}

const still: Wish = { x: 0, z: 0, run: false, sneak: false, jump: false };
const at = (x: number, z: number): Vector3 => new Vector3(x, world.height(x, z), z);
const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Le due sorelle in un punto, Ayumi un metro dietro. */
function pair(x: number, z: number, dx = 0, dz = 1): { kira: Walker; ayumi: Ayumi; body: Puppet; voices: string[]; around: Around; run(seconds: number, wish?: Partial<Wish>, each?: () => void): void } {
    const kira = new Walker(physics, at(x, z)), body = new Puppet(), kiraBody = new Puppet(), voices: string[] = [];
    const ayumi = new Ayumi(new Walker(physics, at(x - dx, z - dz), { drives: false }), body as unknown as Cat);
    const around: Around = { kira, kiraCat: kiraBody as unknown as Cat, hour: 12, night: 0, rain: 0, floor: (px, pz) => world.height(px, pz), cover: () => 0, voice: (tone) => voices.push(tone) };
    const run = (seconds: number, wish: Partial<Wish> = {}, each?: () => void): void => {
        for (let t = 0; t < seconds; t += STEP) {
            kira.update(STEP, { ...still, ...wish });
            ayumi.update(STEP, around);
            each?.();
        }
    };
    return { kira, ayumi, body, voices, around, run };
}

describe('Ayumi', () => {
    it('segue Kira sul marciapiede, sul cofano di un’auto e sotto un’altra', () => {
        // Marciapiede davanti al negozio
        const shop = world.buildings.find((b) => b.sign === 'lidol')!, [ax, az, bx, bz, nx, nz] = shop.front!;
        const long = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2 + ((bx - ax) / long) * 8, mz = (az + bz) / 2 + ((bz - az) / long) * 8;
        const kerb = pair(mx + nx * 4, mz + nz * 4, -nx, -nz);
        kerb.run(3, { x: -nx, z: -nz });
        // Poi Kira cammina lungo la vetrina: Ayumi deve salire anche lei
        kerb.run(5, { x: (bx - ax) / long, z: (bz - az) / long });
        kerb.run(2);
        expect(kerb.kira.position.y - world.height(kerb.kira.position.x, kerb.kira.position.z)).toBeGreaterThan(0.08);
        expect(kerb.ayumi.walker.position.y - world.height(kerb.ayumi.walker.position.x, kerb.ayumi.walker.position.z)).toBeGreaterThan(0.08);
        expect(flat(kerb.kira.position, kerb.ayumi.walker.position)).toBeLessThan(4.5);

        // Cofano: rincorsa e salto, come nella prova del mondo
        const car = layout(world).models.find((m) => m.what === 'car_suv')!, { l, low } = BODY.car_suv;
        const dx = Math.sin(car.yaw), dz = Math.cos(car.yaw), from = l / 2 + 2.4;
        const hood = pair(car.x + dx * from, car.z + dz * from, -dx, -dz);
        hood.run(0.3, { x: -dx, z: -dz, run: true });
        hood.run(STEP, { x: -dx, z: -dz, run: true, jump: true });
        hood.run(0.5, { x: -dx, z: -dz, run: true });
        expect(hood.kira.position.y - car.y).toBeGreaterThan(low - 0.12);
        // Kira prosegue sul tetto e scende dall'altra parte: Ayumi deve salire sul cofano per starle dietro
        let top = 0;
        hood.run(2.2, { x: -dx, z: -dz }, () => (top = Math.max(top, hood.ayumi.walker.position.y - car.y)));
        hood.run(4, {}, () => (top = Math.max(top, hood.ayumi.walker.position.y - car.y)));
        expect(top).toBeGreaterThan(low - 0.12);
        expect(flat(hood.kira.position, hood.ayumi.walker.position)).toBeLessThan(4.5);

        // Sotto un'auto, da una fiancata all'altra
        const other = layout(world).models.find((m) => m.what === 'car_estate')!, sx = Math.cos(other.yaw), sz = -Math.sin(other.yaw), far = BODY.car_estate.w / 2 + 0.35;
        const under = pair(other.x - sx * (far + 1), other.z - sz * (far + 1), sx, sz);
        let ducked = 0;
        under.run(9, { x: sx, z: sz }, () => (ducked += under.ayumi.walker.ducking ? 1 : 0));
        under.run(3);
        const across = (p: Vector3): number => (p.x - other.x) * sx + (p.z - other.z) * sz;
        expect(across(under.kira.position)).toBeGreaterThan(far);
        expect(ducked).toBeGreaterThan(10);
        expect(across(under.ayumi.walker.position)).toBeGreaterThan(far - 0.2);
        for (const p of [kerb, hood, under]) for (const w of [p.kira, p.ayumi.walker]) w.place(at(-60 + Math.random() * 4, -100));
    }, 30000);

    it('invita: va avanti, si volta, aspetta e chiama; se Kira arriva la porta fino al posto', () => {
        const p = pair(-34, -112), goal = at(-34, -98);
        p.ayumi.invite(goal, at(-34, -96));
        p.run(12);
        // Kira non si è mossa: Ayumi è andata avanti ma non oltre, e l'ha chiamata
        expect(p.ayumi.state).toBe('invita');
        const gone = flat(p.kira.position, p.ayumi.walker.position);
        expect(gone).toBeGreaterThan(1.5);
        expect(gone).toBeLessThan(9);
        expect(p.voices).toContain('chiama');
        // Ora Kira la segue fino al posto
        for (let t = 0; t < 25 && flat(p.kira.position, goal) > 1.2; t += STEP) {
            const d = flat(p.kira.position, goal);
            p.run(STEP, { x: (goal.x - p.kira.position.x) / d, z: (goal.z - p.kira.position.z) / d });
        }
        p.run(2);
        expect(flat(p.ayumi.walker.position, goal)).toBeLessThan(1.2);
        p.ayumi.release();
        p.run(0.5);
        expect(p.ayumi.state).not.toBe('invita');
        for (const w of [p.kira, p.ayumi.walker]) w.place(at(-62, -104));
    }, 30000);

    it('non blocca Kira: le passa attraverso senza fermarla', () => {
        const p = pair(-34, -112, 0, -1.2); // Ayumi è davanti, sulla strada di Kira
        p.ayumi.hold = p.ayumi.walker.position.clone().setY(world.height(-34, -110.8));
        p.run(3, { z: 1 });
        expect(p.kira.position.z + 112).toBeGreaterThan(3 * 1.15 - 0.5);
        expect(Math.abs(p.kira.position.x + 34)).toBeLessThan(0.05);
        for (const w of [p.kira, p.ayumi.walker]) w.place(at(-64, -108));
    });

    it('risponde al miagolio, ha paura dietro Kira, si acciambella contro di lei', () => {
        const p = pair(-30, -108);
        p.ayumi.answer();
        p.run(1);
        expect(p.voices).toContain('risponde');
        expect(p.body.acts).toContain('miagola');
        // Uno spavento da nord: finisce a sud di Kira
        p.ayumi.scare(at(-30, -112), 3);
        p.run(2);
        expect(p.ayumi.state).toBe('paura');
        expect(p.body.acts).toContain('spavento');
        expect(p.ayumi.walker.position.z).toBeGreaterThan(p.kira.position.z);
        p.run(2);
        expect(p.ayumi.state).not.toBe('paura');
        p.around.kiraCat.curl = 1;
        p.run(4);
        expect(p.body.curl).toBe(1);
        expect(flat(p.kira.position, p.ayumi.walker.position)).toBeLessThan(0.25);
        p.ayumi.place(at(-40, -108));
        p.run(0.2);
        expect(flat(p.ayumi.walker.position, at(-40, -108))).toBeLessThan(1);
    });
});
