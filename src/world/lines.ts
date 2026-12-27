import { BoxGeometry, BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { KIND, surface, tint } from '../render/surface';
import type { Land } from './ground';

const up = new Vector3(0, 1, 0);

function rod(a: Vector3, b: Vector3, thick: number): Matrix4 {
    const d = b.clone().sub(a), l = d.length();
    return new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(up, d.divideScalar(l)), new Vector3(thick, l, thick));
}

/** La ferrovia Cuneo–Ventimiglia: massicciata, traversine, rotaie. */
export function addRailway(land: Land): Group {
    const group = new Group(), { world, tex } = land;
    const stones = surface(tex, { kind: KIND.gravel, colour: tint('#8b8175'), relief: 0.5 });
    const iron = surface(tex, { kind: KIND.sheet, colour: tint('#7d685b') }), wood = surface(tex, { kind: KIND.wood, colour: tint('#77634f') });
    const sleepers: Matrix4[] = [], rails: Matrix4[] = [];
    for (const flat of world.rails) {
        const line: Vector3[] = [];
        for (let i = 0; i < flat.length - 2; i += 2) {
            const [ax, az, bx, bz] = [flat[i]!, flat[i + 1]!, flat[i + 2]!, flat[i + 3]!];
            const parts = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 6));
            for (let k = 0; k < parts; k++) line.push(new Vector3(ax + ((bx - ax) * k) / parts, 0, az + ((bz - az) * k) / parts));
        }
        for (const p of line) p.y = world.height(p.x, p.z) + 0.42;
        const pos: number[] = [], index: number[] = [];
        for (const [i, p] of line.entries()) {
            const d = line[Math.min(i + 1, line.length - 1)]!.clone().sub(line[Math.max(i - 1, 0)]!).setY(0).normalize();
            for (const [side, y] of [[-2.7, -0.55], [-1.6, 0], [1.6, 0], [2.7, -0.55]] as const) pos.push(p.x - d.z * side, p.y + y, p.z + d.x * side);
            if (i === line.length - 1) break;
            for (let c = 0; c < 3; c++) {
                const k = i * 4 + c;
                index.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
            }
            const next = line[i + 1]!, n = 10;
            for (const side of [-0.72, 0.72]) {
                const off = new Vector3(-d.z * side, 0.15, d.x * side);
                rails.push(rod(p.clone().add(off), next.clone().add(off), 0.07));
            }
            for (let k = 0; k < n; k++) {
                const at = p.clone().lerp(next, k / n).add(new Vector3(0, 0.04, 0));
                sleepers.push(new Matrix4().compose(at, new Quaternion().setFromAxisAngle(up, Math.atan2(d.x, d.z)), new Vector3(2.4, 0.13, 0.24)));
            }
        }
        const bed = new BufferGeometry();
        bed.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
        bed.setIndex(index);
        bed.computeVertexNormals();
        if (bed.getAttribute('normal').getY(1) < 0) {
            bed.setIndex(index.map((_, i) => index[i - (i % 3) + [0, 2, 1][i % 3]!]!));
            bed.computeVertexNormals();
        }
        const mesh = new Mesh(bed, stones);
        mesh.receiveShadow = true;
        group.add(mesh);
    }
    const box = new BoxGeometry(1, 1, 1);
    for (const [list, material] of [[sleepers, wood], [rails, iron]] as const) {
        const mesh = new InstancedMesh(box, material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.receiveShadow = true;
        group.add(mesh);
    }
    return group;
}
