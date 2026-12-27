import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import { beforeAll, expect, it } from 'vitest';
import { Follow, type Seen, type View, VIEWS } from '../src/camera/follow';
import { buildPhysics } from '../src/world/physics';
import { layout } from '../src/world/props-plan';
import { readWorld } from './helpers';

const world = readWorld();
let physics: RAPIER.World;
beforeAll(async () => {
    physics = await buildPhysics(world);
});

const seen = (x: number, z: number, more: Partial<Seen> = {}): Seen => {
    const y = world.height(x, z);
    return { position: new Vector3(x, y, z), velocity: new Vector3(), eyes: y + 0.19, cover: 0, covered: false, curled: false, ...more };
};
/** La camera dopo qualche secondo fermi lì. */
function settle(kira: Seen, view: View, yaw: number, pitch: number): { follow: Follow; far: number } {
    const follow = new Follow(physics, world.height);
    Object.assign(follow, { view, yaw, pitch, handheld: 0 });
    follow.snap(kira.position);
    for (let i = 0; i < 240; i++) follow.update(1 / 60, kira, { x: 0, y: 0 });
    return { follow, far: follow.camera.position.distanceTo(kira.position) };
}
const MEADOW: [number, number] = [36, 320];

it('guardando in su resta indietro invece di finire addosso a Kira', () => {
    for (const view of ['vicina', 'media', 'lontana'] as const) {
        const { follow, far } = settle(seen(...MEADOW), view, 0.5, -0.45);
        expect(far, view).toBeGreaterThan(VIEWS[view] * 0.85);
        expect(follow.camera.getWorldDirection(new Vector3()).y, view).toBeGreaterThan(0.25);
        expect(follow.sees(seen(...MEADOW).position.setY(follow.camera.position.y)), view).toBe(true);
    }
});

it('V gira tra tutte le visuali e torna alla prima', () => {
    const { follow } = settle(seen(...MEADOW), 'media', 0, 0.16), met: View[] = [];
    for (let i = 0; i < Object.keys(VIEWS).length; i++) {
        met.push(follow.view);
        follow.next();
    }
    expect(new Set(met)).toEqual(new Set(Object.keys(VIEWS)));
    expect(follow.view).toBe('media');
});

it('con gli occhi di Kira sta sul suo muso, e quando si acciambella la si rivede da fuori', () => {
    const { follow, far } = settle(seen(...MEADOW), 'occhi', 0, 0);
    expect(follow.inside).toBe(true);
    expect(far).toBeLessThan(0.25);
    const kira = seen(...MEADOW, { curled: true });
    for (let i = 0; i < 180; i++) follow.update(1 / 60, kira, { x: 0, y: 0 });
    expect(follow.inside).toBe(false);
    expect(follow.camera.position.distanceTo(kira.position)).toBeGreaterThan(1.2);
});

it('tra auto e muri trova quasi sempre spazio alle spalle', () => {
    const cars = layout(world).models.filter((m) => m.what.startsWith('car_')).slice(0, 14);
    let tight = 0, all = 0;
    for (const car of cars) {
        for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4, kira = seen(car.x + Math.sin(a) * 3, car.z + Math.cos(a) * 3), { x, y, z } = kira.position;
            // Dentro un'altra auto o un muro non ci può stare nemmeno lei
            if (physics.intersectionWithShape({ x, y: y + 0.17, z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(0.08))) continue;
            const { far } = settle(kira, 'media', a * 2.3, 0.16);
            all++;
            if (far < 0.9) tight++;
        }
    }
    expect(all).toBeGreaterThan(60);
    expect(tight / all).toBeLessThan(0.1);
});
