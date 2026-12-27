import { readFileSync } from 'node:fs';
import { Vector3 } from 'three/webgpu';
import { expect } from 'vitest';
import { Walker } from '../src/cats/walker';
import { sampler, type World } from '../src/world/data';
import { buildPhysics, STEP } from '../src/world/physics';
import { Floorplan } from '../src/world/paths';
import { dig } from '../src/world/props-plan';

const read = (name: string): Buffer => readFileSync(new URL(`../public/world/${name}`, import.meta.url));
const bytes = (b: Buffer): ArrayBuffer => new Uint8Array(b).buffer;

export function readWorld(): World {
    const file = JSON.parse(read('world.json').toString()) as World, heights = new Float32Array(bytes(read('heights.bin')));
    const world = { ...file, heights, slabData: bytes(read('slabs.bin')), height: sampler(heights, file.grid, file.x0, file.z0, file.size) };
    dig(world);
    return world;
}

/** I triangoli dei modelli così come si vedono, per confrontarli con le forme da urtare. */
export function readModels(): Map<string, { points: Float32Array; index: Uint32Array }> {
    const file = readFileSync(new URL('../public/models/props.glb', import.meta.url)), long = file.readUInt32LE(12);
    const head = JSON.parse(file.subarray(20, 20 + long).toString()), bin = file.subarray(28 + long), out = new Map<string, { points: Float32Array; index: Uint32Array }>();
    const read = (i: number): Float32Array | Uint16Array | Uint32Array => {
        const a = head.accessors[i], v = head.bufferViews[a.bufferView], from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * (a.type === 'VEC3' ? 3 : 1);
        const Kind = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
        return new Kind(bytes(bin.subarray(from, from + n * Kind.BYTES_PER_ELEMENT)));
    };
    for (const mesh of head.meshes) {
        const [part] = mesh.primitives;
        out.set(mesh.name, { points: read(part.attributes.POSITION) as Float32Array, index: Uint32Array.from(read(part.indices)) });
    }
    return out;
}

/** Le zone del piano, con un punto raggiungibile a piedi in ciascuna. */
export const ZONES: Record<string, [number, number]> = {
    lidol: [-124, -92], campo: [-34, -112], insieme: [27, -60], cantiere: [215, 0], boschetto: [88, 142], eurotrottola: [172, 194],
    parco: [36, 320], cascina: [10, 392], toto: [-18, 492], frutteto: [150, 560], ferrovia: [285, 480], campi: [205, 690],
};

/** Percorre a piedi una zona dopo l'altra e dice dove si è impuntata. */
export async function tour(names: string[]): Promise<string[]> {
    const world = readWorld(), physics = await buildPhysics(world), go = router(world);
    const at = (x: number, z: number): Vector3 => new Vector3(x, world.height(x, z), z);
    const w = new Walker(physics, at(...ZONES[names[0]!]!)), late: string[] = [];
    for (const [i, name] of names.entries()) {
        if (!i) continue;
        const path = go(ZONES[names[i - 1]!]!, ZONES[name]!);
        expect(path, `nessun passaggio verso ${name}`).not.toBeNull();
        for (const [x, z] of path!) {
            let left = 6;
            while (Math.hypot(x - w.position.x, z - w.position.z) > 0.9 && left > 0) {
                const d = Math.hypot(x - w.position.x, z - w.position.z);
                w.update(STEP, { x: (x - w.position.x) / d, z: (z - w.position.z) / d, run: true, sneak: false, jump: false });
                left -= STEP;
            }
            if (left <= 0) {
                late.push(`${name}: ferma a ${w.position.x.toFixed(1)}, ${w.position.z.toFixed(1)}`);
                w.place(at(x, z));
            }
        }
        expect(w.position.y - world.height(w.position.x, w.position.z), name).toBeGreaterThan(-0.1);
    }
    return late;
}

/** Percorso a caselle, senza diagonali, sulla stessa pianta che usa il gioco. */
export function router(w: World): (a: [number, number], b: [number, number]) => [number, number][] | null {
    const plan = new Floorplan(w), { nx, full } = plan;
    return (a, b) => {
        const from = plan.cell(...a), to = plan.cell(...b), back = new Int32Array(full.length).fill(-1), queue = [from];
        full[from] = full[to] = 0;
        back[from] = from;
        for (let q = 0; q < queue.length && back[to]! < 0; q++) {
            const c = queue[q]!, cx = c % nx;
            for (const d of [1, -1, nx, -nx]) {
                const m = c + d;
                if (m < 0 || m >= full.length || (d === 1 && cx === nx - 1) || (d === -1 && cx === 0) || full[m] || back[m]! >= 0) continue;
                back[m] = c;
                queue.push(m);
            }
        }
        if (back[to]! < 0) return null;
        const path: [number, number][] = [];
        for (let c = to; c !== from; c = back[c]!) path.push(plan.centre(c));
        return path.reverse();
    };
}
