import RAPIER from '@dimforge/rapier3d-compat';
import type { World } from './data';
import BODIES from './bodies.json';
import { entrance, footprint, layout } from './props-plan';

export const STEP = 1 / 60;

const about = (yaw: number): RAPIER.Rotation => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Tutto ciò contro cui si può sbattere o su cui si può camminare. */
export async function buildPhysics(world: World): Promise<RAPIER.World> {
    await RAPIER.init();
    const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    physics.timestep = STEP;

    // Terreno: Rapier vuole le quote per colonne
    const n = world.grid, columns = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) columns[i * n + j] = world.heights[j * n + i]!;
    const field = RAPIER.ColliderDesc.heightfield(n - 1, n - 1, columns, { x: world.size, y: 1, z: world.size });
    field.setTranslation(world.x0 + world.size / 2, 0, world.z0 + world.size / 2);
    physics.createCollider(field);

    const [x0, z0, x1, z1] = world.play, margin = 60;
    const near = (x: number, z: number): boolean => x > x0 - margin && x < x1 + margin && z > z0 - margin && z < z1 + margin;

    for (const cell of world.slabs) {
        if (!near(cell.cell[0] * 100 + 50, cell.cell[1] * 100 + 50)) continue;
        const points = new Float32Array(world.slabData, cell.at, cell.vertices * 3).slice();
        for (let i = 0; i < points.length; i += 3) points[i + 1]! += world.height(points[i]!, points[i + 2]!);
        physics.createCollider(RAPIER.ColliderDesc.trimesh(points, new Uint32Array(world.slabData, cell.at + cell.vertices * 16, cell.indices)));
    }

    for (const b of world.buildings) {
        if (!near(b.p[0]!, b.p[1]!) || b.use === 'canopy') continue;
        const points: number[] = [], index: number[] = [], ring = footprint(b), count = ring.length, e = entrance(b);
        // Nell'unico negozio visitabile la vetrata è di vetri e porte veri: li mette shop.ts
        const gap = b.sign === 'eurotrottola' && e ? ring.findIndex(([x, z]) => Math.hypot(x - e.ax - e.ux * e.from + e.uz * e.deep, z - e.az - e.uz * e.from - e.ux * e.deep) < 0.02) : -1;
        for (const [i, [x, z]] of ring.entries()) {
            const y = world.height(x, z);
            points.push(x, y - 1, z, x, y + b.h, z);
            const k = i * 2, m = ((i + 1) % count) * 2;
            if (i !== gap) index.push(k, m, k + 1, m, m + 1, k + 1);
        }
        physics.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(index)));
    }

    // Auto, motorini, cassonetti: gli stessi pezzi con cui è costruito il modello, così si cammina dove si vede la lamiera e sotto si passa
    for (const { what, x, y, z, yaw } of layout(world).models) {
        for (const part of (BODIES as Partial<Record<string, number[][]>>)[what] ?? []) {
            const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(part));
            if (!hull) throw new Error(`bodies.json: pezzo degenere in ${what}`);
            physics.createCollider(hull.setTranslation(x, y, z).setRotation(about(yaw)));
        }
    }

    // Isole, banchine, muretti: scatole e cilindri semplici
    for (const s of layout(world).solids) {
        const shape = s.round ? RAPIER.ColliderDesc.cylinder(s.hy, s.hx) : RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz);
        physics.createCollider(shape.setTranslation(s.x, s.y, s.z).setRotation(about(s.yaw)));
    }

    for (const { x, y, z, trunk } of layout(world).plants) {
        if (trunk && near(x, z)) physics.createCollider(RAPIER.ColliderDesc.cylinder(1.6, trunk).setTranslation(x, y + 1.4, z));
    }

    // I confini sono morbidi per l'occhio ma invalicabili per le zampe
    for (const [x, z, w, d] of [[x0, (z0 + z1) / 2, 0.5, (z1 - z0) / 2], [x1, (z0 + z1) / 2, 0.5, (z1 - z0) / 2], [(x0 + x1) / 2, z0, (x1 - x0) / 2, 0.5], [(x0 + x1) / 2, z1, (x1 - x0) / 2, 0.5]] as const) {
        physics.createCollider(RAPIER.ColliderDesc.cuboid(w, 60, d).setTranslation(x, 0, z));
    }
    physics.step();
    return physics;
}
