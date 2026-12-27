import type { Ground, Zone } from '../audio/sound';
import type { World } from './data';

const AREAS: [Zone, number, number, number, number][] = [
    ['bosco', 58, 104, 142, 186], ['cascina', -8, 388, 48, 456], ['parco', -52, 252, 104, 388], ['parco', -80, 456, 34, 606],
    ['campo', -68, -152, 2, -74], ['campo', 88, -132, 352, 152], ['campi', 130, 632, 330, 860], ['frutteto', 100, 404, 262, 632],
];

/** In che posto si è: lo usano ambiente, musica e Ayumi. */
export function zoneAt(world: World, x: number, z: number): Zone {
    const rail = world.rails[0]!;
    for (let i = 0; i + 3 < rail.length; i += 2) {
        const [ax, az, bx, bz] = [rail[i]!, rail[i + 1]!, rail[i + 2]!, rail[i + 3]!], dx = bx - ax, dz = bz - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 26) return 'ferrovia';
    }
    return AREAS.find(([, x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1)?.[0] ?? 'paese';
}

export type { Ground, Zone };
