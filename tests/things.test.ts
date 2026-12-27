import { readFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { Walker, type Wish } from '../src/cats/walker';
import { STEP } from '../src/world/physics';
import { THINGS, type Thing } from '../src/world/things';
import SOLIDS from '../src/world/things.json';

type Seen = { points: Float32Array; index: Uint32Array };
const solids = SOLIDS as Partial<Record<string, number[][]>>;
/** Dal centro del corpo fisico alla suola (raggio e gioco di Walker). */
const BALL = 0.097;
const still: Wish = { x: 0, z: 0, run: false, sneak: false, jump: false };

/** I triangoli di things.glb così come si vedono, parti mobili comprese, ognuna sul suo perno. */
function readThings(): Map<string, { seen: Seen; parts: Map<string, [number, number, number]> }> {
    const file = readFileSync(new URL('../public/models/things.glb', import.meta.url)), long = file.readUInt32LE(12);
    const head = JSON.parse(file.subarray(20, 20 + long).toString()), bin = file.subarray(28 + long);
    const read = (i: number): Float32Array | Uint16Array | Uint32Array => {
        const a = head.accessors[i], v = head.bufferViews[a.bufferView], from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * (a.type === 'VEC3' ? 3 : 1);
        const Kind = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
        return new Kind(new Uint8Array(bin.subarray(from, from + n * Kind.BYTES_PER_ELEMENT)).buffer);
    };
    const whole = new Map<string, { points: number[]; index: number[]; parts: Map<string, [number, number, number]> }>();
    const nodes = [...head.nodes].sort((a, b) => a.name.length - b.name.length); // prima gli interi, poi le loro parti
    for (const node of nodes) {
        const [name, part] = node.name.split('__') as [string, string?], [mesh] = head.meshes[node.mesh].primitives, at: [number, number, number] = node.translation ?? [0, 0, 0];
        if (!whole.has(name)) whole.set(name, { points: [], index: [], parts: new Map() });
        const it = whole.get(name)!, base = it.points.length / 3, points = read(mesh.attributes.POSITION);
        if (part) it.parts.set(part, at);
        if (part && !solids[node.name]) continue; // acqua e fiamme non si toccano
        for (let i = 0; i < points.length; i += 3) it.points.push(points[i]! + at[0], points[i + 1]! + at[1], points[i + 2]! + at[2]);
        for (const i of read(mesh.indices)) it.index.push(base + i);
    }
    return new Map([...whole].map(([name, it]) => [name, { seen: { points: new Float32Array(it.points), index: new Uint32Array(it.index) }, parts: it.parts }]));
}

let models: ReturnType<typeof readThings>;
beforeAll(async () => {
    await RAPIER.init();
    models = readThings();
});

/** Un prato piano con l'oggetto posato nell'origine, urti compresi quelli delle parti mobili a riposo. */
function stage(name: Thing): RAPIER.World {
    const physics = new RAPIER.World({ x: 0, y: 0, z: 0 });
    physics.createCollider(RAPIER.ColliderDesc.cuboid(80, 1, 80).setTranslation(0, -1, 0));
    const add = (pieces: number[][], at: readonly [number, number, number]): void => {
        for (const piece of pieces) {
            const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(piece));
            expect(hull, `${name}: pezzo degenere`).not.toBeNull();
            physics.createCollider(hull!.setTranslation(...at));
        }
    };
    add(solids[name] ?? [], [0, 0, 0]);
    for (const [part, at] of models.get(name)!.parts) add(solids[`${name}__${part}`] ?? [], at);
    physics.step();
    return physics;
}

/** Lascia cadere la gatta finché non sta ferma. */
function settle(w: Walker): void {
    for (let t = 0, calm = 0, last = Infinity; t < 2 && calm < 12; t += STEP) {
        w.update(STEP, still);
        calm = w.grounded && Math.abs(w['now'].y - last) < 1e-4 ? calm + 1 : 0;
        last = w['now'].y;
    }
}

type Point = readonly [number, number, number];

/**
 * Segue i punti uno dopo l'altro come farebbe chi gioca: cammina verso il prossimo, e se è più alto di un gradino salta
 * quando è alla distanza giusta, o quando non avanza più. Dice dove si è fermata, o niente.
 */
function climb(w: Walker, route: readonly Point[], name: string): string | null {
    let highest = 0, from = w.position.y;
    for (const [i, [x, y, z]] of route.entries()) {
        let left = 5, stuck = 0;
        for (;;) {
            const dx = x - w.position.x, dz = z - w.position.z, far = Math.hypot(dx, dz), up = y - w['now'].y + BALL;
            if (far < 0.12 && Math.abs(up) < 0.12 && w.grounded) break;
            if (left <= 0) return `${name}: ferma prima del punto ${i} (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}), a ${w.position.toArray().map((v) => v.toFixed(2)).join(', ')}`;
            if (w.grounded) from = w['now'].y;
            highest = Math.max(highest, w['now'].y - from);
            const speed = Math.hypot(w.velocity.x, w.velocity.z);
            stuck = w.grounded && speed < 0.15 ? stuck + STEP : 0;
            const k = far > 0.02 ? Math.min(1, far / 0.2) / far : 0;
            w.update(STEP, { x: dx * k, z: dz * k, run: false, sneak: false, jump: w.grounded && up > 0.1 && (stuck > 0.35 || (up > 0.33 && far < 0.15 + speed * 0.5)) });
            left -= STEP;
        }
    }
    // Nessuna salita più alta di un salto con la presa delle zampe sul bordo
    return highest > 1.1 ? `${name}: un salto di ${highest.toFixed(2)} m` : null;
}

/** Il percorso della gru: la chiocciola attorno al traliccio, il braccio, la gradinata dei contrappesi fino al tetto della cabina. */
function craneRoute(): Point[] {
    const m = 0.825, corners = [[m, m], [-m, m], [-m, -m], [m, -m]] as const, route: Point[] = [];
    for (let i = 0; i < 12; i++) route.push([corners[(i + 1) % 4]![0], i + 1, corners[(i + 1) % 4]![1]]);
    route.push([0.33, 12, 0.9], [0.33, 12, -3.65], [-0.25, 12, -3.65]);
    for (let j = 1; j <= 8; j++) route.push([-0.25, 12 + 0.24 * j, -3.4 + 0.35 * (j - 0.5)]);
    route.push([-0.25, 13.92, 0]);
    return route;
}

describe('oggetti di scena', () => {
    it('ci sono tutti, coi solidi ben formati e dentro la sagoma che si vede', () => {
        for (const name of THINGS) {
            const model = models.get(name);
            expect(model, name).toBeDefined();
            const { points } = model!.seen, lo = [9, 9, 9].map(() => Infinity), hi = lo.map(() => -Infinity);
            for (let i = 0; i < points.length; i++) {
                lo[i % 3] = Math.min(lo[i % 3]!, points[i]!);
                hi[i % 3] = Math.max(hi[i % 3]!, points[i]!);
            }
            for (const piece of solids[name] ?? []) {
                expect(piece.length % 3, name).toBe(0);
                for (let i = 0; i < piece.length; i++) {
                    expect(piece[i]!, `${name}: solido fuori sagoma`).toBeGreaterThan(lo[i % 3]! - 0.05);
                    expect(piece[i]!, `${name}: solido fuori sagoma`).toBeLessThan(hi[i % 3]! + 0.05);
                }
            }
        }
    });

    it('dove ci si posa sopra, le zampe toccano quello che si vede', () => {
        const climbable: Thing[] = ['scatolone', 'tavolino', 'sedia', 'panchina', 'cassetta_mele', 'carretto', 'balla', 'cuccia', 'pollaio', 'scala', 'pilone', 'barchetta', 'statua', 'gru', 'treno', 'mongolfiera', 'scaffale', 'frigo', 'cassa', 'porta', 'chiusa', 'fontanella'];
        const wrong: string[] = [];
        for (const name of climbable) {
            const { seen } = models.get(name)!, physics = stage(name), eye = new RAPIER.World({ x: 0, y: 0, z: 0 });
            eye.createCollider(RAPIER.ColliderDesc.trimesh(seen.points, seen.index));
            eye.step();
            const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
            for (let i = 0; i < seen.points.length; i++) {
                lo[i % 3] = Math.min(lo[i % 3]!, seen.points[i]!);
                hi[i % 3] = Math.max(hi[i % 3]!, seen.points[i]!);
            }
            const pace = Math.max(0.11, Math.max(hi[0]! - lo[0]!, hi[2]! - lo[2]!) / 40), w = new Walker(physics, new Vector3(0, hi[1]! + 0.2, 0));
            let stood = 0;
            for (let x = lo[0]! + 0.04; x < hi[0]!; x += pace) for (let z = lo[2]! + 0.04; z < hi[2]!; z += pace) {
              // Dall'alto e poi da ogni quota libera più in basso: così si provano anche i piani coperti, come i gradini sotto un pianerottolo
              const tried: number[] = [];
              for (let top = hi[1]! + 0.15; top > 0.3; top -= Math.max(0.55, hi[1]! / 7)) {
                const room = new RAPIER.Ball(BALL + 0.01), here = { x, y: top + BALL, z };
                if (top < hi[1]! && physics.intersectionWithShape(here, { x: 0, y: 0, z: 0, w: 1 }, room, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)) continue;
                // Se sotto c'è solo il prato non serve lasciarla cadere
                const below = [[0, 0], [0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08]].map(([p, q]) => here.y - (physics.castRay(new RAPIER.Ray({ x: x + p!, y: here.y, z: z + q! }, { x: 0, y: -1, z: 0 }), 99, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)?.timeOfImpact ?? 99));
                const floor = Math.max(...below);
                if (floor < 0.02 || tried.some((y) => Math.abs(y - floor) < 0.03)) continue;
                tried.push(floor);
                w.place(new Vector3(x, top, z));
                settle(w);
                if (w['now'].y - BALL < 0.04 || !w.grounded) continue; // scivolata a terra: va bene
                stood++;
                // Il corpo è una palla: da qualche parte deve toccare quello che si vede, anche se è il bordo di un'asse
                const centre = w['now'], near = eye.projectPoint(centre, false)!.point;
                const off = Math.hypot(near.x - centre.x, near.y - centre.y, near.z - centre.z) - BALL;
                if (Math.abs(off) > 0.05) wrong.push(`${name} ${w.position.x.toFixed(2)} ${w.position.y.toFixed(2)} ${w.position.z.toFixed(2)}: ${off.toFixed(3)}`);
              }
            }
            expect(stood, `${name}: non ci si sta sopra da nessuna parte`).toBeGreaterThan(0);
        }
        expect(wrong).toEqual([]);
    }, 120000);

    it('una gattina arriva in cima alla gru e sulla bombetta della statua', () => {
        const crane = new Walker(stage('gru'), new Vector3(0.825, 0, 0.825));
        settle(crane);
        expect(climb(crane, craneRoute(), 'gru')).toBeNull();
        expect(crane.position.y).toBeGreaterThan(13.85);

        const statue = new Walker(stage('statua'), new Vector3(1.7, 0, 0.9));
        settle(statue);
        // Gradini del basamento, valigia, soprabito sul braccio piegato, spalla, bombetta
        expect(climb(statue, [[1.1, 0.22, 0.6], [0.7, 0.5, 0.6], [0.68, 1.06, 0.05], [0.68, 1.06, -0.25], [0.36, 1.72, 0.15], [0.33, 2.0, 0], [0, 2.5, 0]], 'statua')).toBeNull();
        expect(statue.position.y).toBeGreaterThan(2.45);
    }, 60000);
});
