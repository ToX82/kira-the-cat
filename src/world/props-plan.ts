import type { Building, World } from './data';
import { PLACES } from './places';
import { FENCES, HEDGES, ISLANDS, MANHOLES, MARKS, STALLS, WALLS } from './props-lots';

/** Numero casuale ripetibile da quattro interi: lo stesso per disegno, fisica e prove. */
export function hash(a: number, b = 0, c = 0, d = 0): number {
    let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul((b | 0) + 0x165667b1, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x9e3779b1) ^ Math.imul((d | 0) + 0x61c88647, 0x2c1b3c6d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}

export interface Entrance {
    /** Estremi della facciata e direzione lungo il muro. */
    ax: number;
    az: number;
    ux: number;
    uz: number;
    long: number;
    /** Tratto arretrato, in metri lungo la facciata, e di quanto rientra. */
    from: number;
    to: number;
    deep: number;
}

/** L'ingresso vetrato dei supermercati con insegna: una rientranza verso un capo della facciata. */
export function entrance(b: Building): Entrance | null {
    if (!b.front) return null;
    const [ax, az, bx, bz] = b.front, long = Math.hypot(bx - ax, bz - az), wide = Math.min(10, Math.max(6, long * 0.4));
    const to = long - 2.5;
    return { ax, az, ux: (bx - ax) / long, uz: (bz - az) / long, long, from: to - wide, to, deep: 1.4 };
}

const area = (p: number[]): number => {
    let a = 0;
    for (let i = 0; i < p.length; i += 2) a += p[i]! * p[(i + 3) % p.length]! - p[(i + 2) % p.length]! * p[i + 1]!;
    return a / 2;
};

/** Quanto la pianta riempie il rettangolo del tetto: sotto 0,93 gli angoli del tetto resterebbero per aria. */
const fit = (b: Building): number => (b.roof ? Math.abs(area(b.p) / area(b.roof)) : 0);

/** Ha un tetto a falde? I condomini dalla pianta articolata hanno il tetto piano. */
export const pitched = (b: Building): boolean => b.roof !== undefined && (b.use !== 'flats' || fit(b) >= 0.93);

/**
 * Il giro dei muri, in senso antiorario. Chi ha il tetto a falde si riduce al rettangolo del tetto,
 * che così poggia sempre sui muri. Disegno, fisica e prove usano questa.
 */
export function outline(b: Building): [number, number][] {
    const boxed = pitched(b), p = boxed ? b.roof! : b.p, ring: [number, number][] = [];
    for (let i = 0; i < p.length; i += 2) ring.push([p[i]!, p[i + 1]!]);
    return boxed && area(p) * area(b.p) < 0 ? ring.reverse() : ring;
}

/** Dove finisce una casa e comincia la vicina lungo una facciata: tratti larghi come case di paese, mai uguali. */
export function fronts(b: Building, edge: number, long: number): number[] {
    const n = b.use === 'house' || b.use === 'farm' || b.use === 'shed' ? 1 : Math.max(1, Math.round(long / (b.use === 'barracks' ? 17 : 8.2))), cuts = [0];
    for (let k = 1; k < n; k++) cuts.push((long * (k + (hash(b.id, edge, k, 61) - 0.5) * 0.42)) / n);
    return [...cuts, long];
}

/**
 * La quota del pianterreno. Di norma il punto più alto del terreno attorno; un supermercato, che ha la vetrina
 * a filo del marciapiede, sta alla quota dell'ingresso. Fa eccezione quello in cui si entra: lì il prato non deve spuntare dal pavimento.
 */
export function footing(world: World, b: Building): number {
    const e = b.sign === 'eurotrottola' ? null : entrance(b), mid = e && (e.from + e.to) / 2;
    if (e && mid) return world.height(e.ax + e.ux * mid, e.az + e.uz * mid) + 0.03;
    return Math.max(...outline(b).map(([x, z]) => world.height(x, z)));
}

/** Sotto i supermercati il terreno si abbassa: il pavimento è piano, il prato in salita no. Tocca solo i punti ben dentro i muri. */
export function dig(world: World): void {
    const cell = world.size / (world.grid - 1);
    for (const b of world.buildings) {
        if (!entrance(b)) continue;
        const ring = outline(b), floor = footing(world, b) - 0.12, xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
        for (let j = Math.floor((Math.min(...zs) - world.z0) / cell); j <= (Math.max(...zs) - world.z0) / cell; j++) {
            for (let i = Math.floor((Math.min(...xs) - world.x0) / cell); i <= (Math.max(...xs) - world.x0) / cell; i++) {
                const x = world.x0 + i * cell, z = world.z0 + j * cell, k = j * world.grid + i;
                // Dentro, e lontano dai muri almeno un quadretto e la sua diagonale: fuori non cambia niente
                let inside = false, near = Infinity;
                for (const [n, [ax, az]] of ring.entries()) {
                    const [bx, bz] = ring[(n + 1) % ring.length]!, dx = bx - ax, dz = bz - az;
                    if (az > z !== bz > z && x < ax + ((z - az) / dz) * dx) inside = !inside;
                    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
                    near = Math.min(near, Math.hypot(x - ax - dx * t, z - az - dz * t));
                }
                if (inside && near > cell * 1.42) world.heights[k] = Math.min(world.heights[k]!, floor);
            }
        }
    }
}

/** Pianta dei muri con la rientranza dell'ingresso. */
export function footprint(b: Building): [number, number][] {
    const ring: [number, number][] = [], e = entrance(b);
    for (const [x, z] of outline(b)) {
        ring.push([x, z]);
        if (!e || Math.hypot(x - e.ax, z - e.az) > 0.02) continue;
        const nx = e.uz, nz = -e.ux, at = (s: number, d: number): [number, number] => [e.ax + e.ux * s + nx * d, e.az + e.uz * s + nz * d];
        ring.push(at(e.from, 0), at(e.from, -e.deep), at(e.to, -e.deep), at(e.to, 0));
    }
    return ring;
}

export interface Dock {
    /** Lato della pianta e posizione lungo quel lato. */
    edge: number;
    s: number;
    ax: number;
    az: number;
    ux: number;
    uz: number;
}

/** Il portone di carico sta sul lato lungo più opposto all'ingresso. */
export function dock(b: Building): Dock | null {
    if (b.use !== 'shop' || b.h < 5) return null;
    const n = b.p.length / 2, at = (i: number): [number, number] => [b.p[(i % n) * 2]!, b.p[(i % n) * 2 + 1]!];
    const edges = Array.from({ length: n }, (_, i) => {
        const [ax, az] = at(i), [bx, bz] = at(i + 1), w = Math.hypot(bx - ax, bz - az) || 1;
        return { i, ax, az, w, ux: (bx - ax) / w, uz: (bz - az) / w };
    });
    const front = b.front ? edges.find((e) => Math.hypot(e.ax - b.front![0], e.az - b.front![1]) < 0.02) : edges.reduce((a, e) => (e.w > a.w ? e : a));
    if (!front) return null;
    let best: (typeof edges)[number] | null = null, score = -0.3;
    for (const e of edges) {
        const along = e.ux * front.ux + e.uz * front.uz;
        if (e.i !== front.i && e.w > 16 && along < score) (best = e), (score = along);
    }
    return best && { edge: best.i, s: Math.min(best.w / 2, best.w - 6.5), ax: best.ax, az: best.az, ux: best.ux, uz: best.uz };
}

export type Model = 'car_city' | 'car_estate' | 'car_van' | 'car_suv' | 'car_mini' | 'ape' | 'trolley' | 'bin' | 'bike' | 'scooter' | 'crate' | 'pallet';
export type Piece =
    | 'island' | 'lamp' | 'tub' | 'psign' | 'totem' | 'bollard' | 'shelter' | 'basket' | 'rack' | 'stop' | 'post' | 'table' | 'water' | 'charger' | 'cabinet'
    | 'manhole' | 'leaves' | 'bell' | 'bed' | 'pot';

export interface Placed<T extends string = Model | Piece> {
    what: T;
    x: number;
    /** Quota del piede. */
    y: number;
    z: number;
    /** Rotazione attorno alla verticale: il fronte dell'oggetto guarda verso (sin, cos). */
    yaw: number;
    /** Indice di tinta o variante. */
    tint: number;
    /** Inclinazione laterale (bici appoggiate) o lunghezza, secondo l'oggetto. */
    lean: number;
    /** Insegna, per i totem. */
    sign?: Building['sign'];
}

/** Collisore semplice: scatola ruotata attorno alla verticale, o cilindro se `round`. */
export interface Solid {
    x: number;
    y: number;
    z: number;
    hx: number;
    hy: number;
    hz: number;
    yaw: number;
    round?: boolean;
}

export interface Line {
    kind: 'hedge' | 'wall' | 'fence';
    /** Estremi di un tratto, quota del piede ai due capi, altezza. */
    ax: number;
    az: number;
    bx: number;
    bz: number;
    ay: number;
    by: number;
    h: number;
}

export type Species =
    | 'broad' | 'apple' | 'bush' | 'pine' | 'cypress' | 'olive' | 'citrus' | 'oleander' | 'oleander_white' | 'lavender' | 'climber' | 'climber_coral';

export interface Plant {
    what: Species;
    x: number;
    y: number;
    z: number;
    scale: number;
    /** Rotazione; per i rampicanti è il verso in cui guarda il muro. */
    turn: number;
    /** Raggio del tronco contro cui si sbatte, 0 se ci si passa attraverso. */
    trunk: number;
}

export interface Layout {
    plants: Plant[];
    models: Placed<Model>[];
    pieces: Placed<Piece>[];
    lines: Line[];
    /** Stalli dipinti: x, z, direzione. */
    stalls: [number, number, number][];
    solids: Solid[];
}

/** Ingombro in pianta: larghezza e lunghezza. Le forme vere, da urtare e da scalare, stanno in bodies.json, scritto da Blender. */
export const BODY: Record<Model, { w: number; l: number; low: number }> = {
    car_city: { w: 1.64, l: 3.6, low: 0.98 },
    car_estate: { w: 1.8, l: 4.45, low: 0.92 },
    car_van: { w: 1.88, l: 4.6, low: 1.1 },
    car_suv: { w: 1.82, l: 4.14, low: 1.08 },
    car_mini: { w: 1.4, l: 2.5, low: 0.98 },
    ape: { w: 1.26, l: 2.49, low: 0.6 },
    scooter: { w: 0.45, l: 1.6, low: 0.78 },
    bin: { w: 1.37, l: 1.07, low: 1.2 },
    trolley: { w: 0.56, l: 0.95, low: 1 },
    bike: { w: 0.2, l: 1.7, low: 0.9 },
    crate: { w: 0.6, l: 0.4, low: 0.24 },
    pallet: { w: 1.2, l: 0.8, low: 0.144 },
};

/** Dove le gatte compaiono o le prove partono: lì attorno non si parcheggia. */
const CLEAR: [number, number][] = [[-124, -92], [-34, -112], [27, -60], [27, -62], [215, 0], [88, 142], [172, 194], [36, 320], [30, 300], [10, 392], [-18, 492], ...Object.values(PLACES).map(([x, z]): [number, number] => [x, z])];

const layouts = new WeakMap<World, Layout>();

/** Quota del marciapiede in un punto, 0 dove non c'è. */
function slabs(world: World): (x: number, z: number) => number {
    const cells = new Map<string, { pos: Float32Array; index: Uint32Array }>();
    for (const c of world.slabs) cells.set(`${c.cell[0]} ${c.cell[1]}`, { pos: new Float32Array(world.slabData, c.at, c.vertices * 3), index: new Uint32Array(world.slabData, c.at + c.vertices * 16, c.indices) });
    return (x, z) => {
        const cell = cells.get(`${Math.floor(x / 100)} ${Math.floor(z / 100)}`);
        if (!cell) return 0;
        const { pos, index } = cell;
        let top = 0;
        for (let i = 0; i < index.length; i += 3) {
            const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
            if (pos[a + 1]! < 0.05 || pos[b + 1]! < 0.05 || pos[c + 1]! < 0.05) continue;
            const d1 = (x - pos[b]!) * (pos[a + 2]! - pos[b + 2]!) - (pos[a]! - pos[b]!) * (z - pos[b + 2]!);
            const d2 = (x - pos[c]!) * (pos[b + 2]! - pos[c + 2]!) - (pos[b]! - pos[c]!) * (z - pos[c + 2]!);
            const d3 = (x - pos[a]!) * (pos[c + 2]! - pos[a + 2]!) - (pos[c]! - pos[a]!) * (z - pos[a + 2]!);
            if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) top = Math.max(top, pos[a + 1]!);
        }
        return top;
    };
}

/**
 * Tutto l'arredo del mondo: dove sta ogni oggetto e contro che cosa si sbatte.
 * Funzione pura di `world`: la usano disegno, fisica e prove.
 */
export function layout(world: World): Layout {
    const known = layouts.get(world);
    if (known) return known;
    const out: Layout = { plants: [], models: [], pieces: [], lines: [], stalls: [], solids: [] }, slab = slabs(world);
    const [x0, z0, x1, z1] = world.play, inside = (x: number, z: number, m = 0): boolean => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
    const foot = (x: number, z: number): number => world.height(x, z) + slab(x, z);
    const put = <T extends Model | Piece>(list: Placed<T>[], what: T, x: number, z: number, yaw = 0, tint = 0, lean = 0, y = foot(x, z)): Placed<T> => {
        const item: Placed<T> = { what, x, y, z, yaw, tint, lean };
        list.push(item);
        return item;
    };
    const box = (x: number, y0: number, y1: number, z: number, hx: number, hz: number, yaw = 0): void => void out.solids.push({ x, y: (y0 + y1) / 2, z, hx, hy: (y1 - y0) / 2, hz, yaw });
    const pole = (x: number, y: number, z: number, r: number, h: number): void => void out.solids.push({ x, y: y + h / 2, z, hx: r, hy: h / 2, hz: r, yaw: 0, round: true });
    const model = (what: Model, x: number, z: number, yaw: number, tint = 0, lean = 0, y = foot(x, z)): void => void put(out.models, what, x, z, yaw, tint, lean, y);

    const shops = world.buildings.filter((b) => b.sign), fronts = shops.map((b) => [(b.front![0] + b.front![2]) / 2, (b.front![1] + b.front![3]) / 2] as const);
    const toShop = (x: number, z: number): number => Math.min(...fronts.map(([fx, fz]) => Math.hypot(x - fx, z - fz)));

    // Parcheggi: stalli dipinti e una cinquantina di auto, più fitte davanti ai supermercati
    const CARS: Model[] = ['car_city', 'car_city', 'car_city', 'car_estate', 'car_estate', 'car_van', 'car_suv', 'car_suv', 'ape', 'car_mini', 'car_estate', 'car_suv', 'scooter'];
    const wanted: [number, number][] = [];
    for (const [i, [x, z, heading]] of STALLS.entries()) {
        if (!inside(x, z, 20)) continue;
        out.stalls.push([x, z, heading]);
        if (!inside(x, z, -3) || CLEAR.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 4.5)) continue;
        wanted.push([hash(i, 51) / (toShop(x, z) < 75 ? 1 : 0.1), i]);
    }
    wanted.sort((a, b) => a[0] - b[0]);
    for (const [, i] of wanted.slice(0, 60)) {
        const [x, z, heading] = STALLS[i]!, what = CARS[Math.floor(hash(i, 52) * CARS.length)]!, back = hash(i, 53) < 0.35 ? Math.PI : 0;
        const side = (hash(i, 54) - 0.5) * 0.3, along = (hash(i, 55) - 0.5) * 0.4 + (4.6 - BODY[what].l) * 0.3;
        model(what, x + Math.cos(heading) * side + Math.sin(heading) * along, z - Math.sin(heading) * side + Math.cos(heading) * along, heading + back + (hash(i, 56) - 0.5) * 0.07, Math.floor(hash(i, 57) * 64));
    }

    // Isole in testa alle file: lampione, vasca con siepe, cartello; quella più lontana da ogni ingresso regge il totem
    const totems = new Map<number, Building>();
    for (const [k, b] of shops.entries()) {
        let best = -1, far = 0;
        for (const [i, [x, z]] of ISLANDS.entries()) {
            const d = Math.hypot(x - fronts[k]![0], z - fronts[k]![1]), ahead = (x - fronts[k]![0]) * b.front![4] + (z - fronts[k]![1]) * b.front![5];
            if (d < 75 && ahead > 6 && d > far && !totems.has(i) && inside(x, z)) (best = i), (far = d);
        }
        if (best >= 0) totems.set(best, b);
    }
    for (const [i, [x, z, heading]] of ISLANDS.entries()) {
        if (!inside(x, z, 20)) continue;
        const y = foot(x, z), h = hash(i, 61), s = Math.sin(heading), c = Math.cos(heading);
        put(out.pieces, 'island', x, z, heading, 0, 0, y);
        box(x, y - 0.3, y + 0.14, z, 1.15, 2.3, heading);
        const shop = totems.get(i);
        if (shop) {
            put(out.pieces, 'totem', x, z, heading, 0, 0, y + 0.14).sign = shop.sign;
            for (const k of [-1.3, 1.3]) pole(x + c * k, y, z - s * k, 0.1, 3.4);
        } else if (h < 0.5) {
            put(out.pieces, 'lamp', x, z, heading, i % 2, 0, y + 0.14);
            pole(x, y, z, 0.1, 3);
        } else if (h < 0.85) {
            put(out.pieces, 'tub', x, z, heading, Math.floor(h * 100) % 3, 0, y + 0.14);
            box(x, y, y + 0.95, z, 0.75, 1.65, heading);
        } else {
            put(out.pieces, 'psign', x + s * 1.2, z + c * 1.2, heading + Math.PI, 0, 0, y + 0.14);
            pole(x + s * 1.2, y, z + c * 1.2, 0.05, 2.4);
        }
        put(out.pieces, 'leaves', x - c * 1.3, z + s * 1.3, heading, i, 2.2, y - slab(x, z));
    }

    // Davanti e dietro ai supermercati
    for (const b of world.buildings) {
        const e = entrance(b), bay = dock(b);
        const base = footing(world, b);
        if (e) {
            const nx = e.uz, nz = -e.ux, at = (s: number, d: number): [number, number] => [e.ax + e.ux * s + nx * d, e.az + e.uz * s + nz * d];
            const out0 = Math.atan2(nx, nz), along = Math.atan2(e.ux, e.uz), mid = (e.from + e.to) / 2;
            box(...mid3(at(mid, -e.deep / 2), base - 0.5, base + 0.11), (e.to - e.from) / 2, e.deep / 2, along + Math.PI / 2);
            for (const s of [e.from - 0.6, e.to + 0.6]) pole(at(s, 2.1)[0], base - 0.3, at(s, 2.1)[1], 0.1, 3.6);
            for (let s = e.from + 0.5; s < e.to; s += 1.5) {
                const [x, z] = at(s, 3.1);
                put(out.pieces, 'bollard', x, z, out0);
                pole(x, foot(x, z), z, 0.07, 0.9);
            }
            // Tettoia dei carrelli: due file infilate
            const [sx, sz] = at(e.from - 4.4, 1.45);
            put(out.pieces, 'shelter', sx, sz, out0, 0, 5.6);
            for (const s of [e.from - 7.2, e.from - 4.4, e.from - 1.6]) for (const d of [0.38, 2.5]) pole(...at3(at(s, d), base), 0.06, 2.3);
            box(...mid3(at(e.from - 4.4, 0.38), base, base + 1), 2.8, 0.04, along + Math.PI / 2);
            for (const [r, d] of [0.9, 1.85].entries()) {
                const n = 5 + Math.floor(hash(b.id, 71, r) * 4), from = e.from - 6.7;
                for (let i = 0; i < n; i++) put(out.models, 'trolley', ...at(from + 0.48 + i * 0.26, d), along, r, 0, foot(...at(from + 0.48 + i * 0.26, d)));
                const long = 0.96 + (n - 1) * 0.26;
                box(...mid3(at(from + long / 2, d), base, base + 0.9), long / 2, 0.27, along + Math.PI / 2);
            }
            put(out.pieces, 'basket', ...at(e.to + 0.8, 0.5), out0);
            pole(...at3(at(e.to + 0.8, 0.5), foot(...at(e.to + 0.8, 0.5))), 0.2, 0.85);
            put(out.pieces, 'rack', ...at(e.to + 1.9, 0.55), along);
            model('bike', ...at(e.to + 1.9, 0.52), along + Math.PI, 3 + (b.id % 5), 0.1);
            // Cassette impilate accanto alla porta
            for (const [k, n] of [3, 2, 4].entries()) for (let j = 0; j < n; j++) {
                const [x, z] = at(e.from - 0.35 - k * 0.46, 0.44), y = foot(x, z) + j * 0.225;
                put(out.models, 'crate', x, z, along + (hash(b.id, 72, k * 8 + j) - 0.5) * 0.12, Math.floor(hash(b.id, 73, k) * 4), 0, y);
                if (j === n - 1) box(x, y - 0.5, y + 0.24, z, 0.2, 0.3, along + Math.PI / 2);
            }
        }
        if (bay) {
            const nx = bay.uz, nz = -bay.ux, at = (s: number, d: number): [number, number] => [bay.ax + bay.ux * s + nx * d, bay.az + bay.uz * s + nz * d];
            const along = Math.atan2(bay.ux, bay.uz), side = along + Math.PI / 2, s = bay.s;
            if (!inside(...at(s, 0), 30)) continue;
            box(...mid3(at(s, 1.1), base - 0.6, base + 1.1), 2.6, 1.1, side);
            for (const k of [-1.78, 1.78]) box(...mid3(at(s + k, 0.25), base + 1.1, base + 4.6), 0.18, 0.25, side);
            for (let j = 0; j < 3; j++) box(...mid3(at(s + 2.6 + (3 - j) * 0.2, 0.5), base - 0.6, base + (j + 1) * 0.275), (3 - j) * 0.2, 0.5, side);
            box(...mid3(at(s + 4.6, 0.27), base - 0.6, base + 0.14), 0.75, 0.27, side);
            for (const [k, n] of [5, 3].entries()) for (let j = 0; j < n; j++) {
                const [x, z] = at(s - 3.5 - k * 1.5, 0.75 + k * 0.5);
                put(out.models, 'pallet', x, z, side + (hash(b.id, 74, k * 8 + j) - 0.5) * 0.1, 0, 0, foot(x, z) + j * 0.144);
                if (j === n - 1) box(x, foot(x, z) - 0.3, foot(x, z) + n * 0.144, z, 0.4, 0.6, side - Math.PI / 2);
            }
            for (const k of [0, 1]) if (b.sign || k === 0) model('bin', ...at(s - 7.2 - k * 1.6, 0.85), Math.atan2(nx, nz) + (hash(b.id, 75, k) - 0.5) * 0.2, 4 + ((b.id + k) % 3));
        }
    }

    // Arredo segnato sulla mappa
    for (const [i, [name, x, z, yaw]] of MARKS.entries()) {
        const y = foot(x, z);
        if (name === 'recycling') {
            for (const k of [-1, 0, 1]) model('bin', x + Math.cos(yaw) * k * 1.55, z - Math.sin(yaw) * k * 1.55, yaw, 4 + ((k + 4) % 3));
            continue;
        }
        if (!['basket', 'stop', 'post', 'table', 'water', 'charger', 'cabinet'].includes(name)) continue;
        put(out.pieces, name as Piece, x, z, yaw, i, 0, y);
        if (name === 'table') box(x, y, y + 0.74, z, 0.9, 0.75, yaw);
        else if (name === 'cabinet') box(x, y, y + 1.2, z, 0.5, 0.2, yaw);
        else pole(x, y, z, name === 'stop' ? 0.05 : 0.2, name === 'stop' ? 2.6 : 0.9);
    }

    // Siepi, muri e recinzioni della mappa, a tratti
    for (const [kind, rows, h] of [['hedge', HEDGES, 1.05], ['wall', WALLS, 1.25], ['fence', FENCES, 1.5]] as const) {
        for (const row of rows) for (let i = 0; i + 3 < row.length; i += 2) {
            const [ax, az, bx, bz] = [row[i]!, row[i + 1]!, row[i + 2]!, row[i + 3]!], long = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(long / 6));
            for (let k = 0; k < n; k++) {
                const [px, pz, qx, qz] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, ax + ((bx - ax) * (k + 1)) / n, az + ((bz - az) * (k + 1)) / n];
                if (!inside((px + qx) / 2, (pz + qz) / 2, 10)) continue;
                const ay = foot(px, pz), by = foot(qx, qz), tall = kind === 'wall' ? h - 0.45 * (hash(i, k, 81) < 0.4 ? 1 : 0) : h;
                out.lines.push({ kind, ax: px, az: pz, bx: qx, bz: qz, ay, by, h: tall });
                box((px + qx) / 2, Math.min(ay, by) - 0.3, Math.max(ay, by) + tall, (pz + qz) / 2, long / n / 2, kind === 'hedge' ? 0.4 : kind === 'wall' ? 0.13 : 0.04, Math.atan2(qx - px, qz - pz) - Math.PI / 2);
            }
        }
    }

    for (const [x, z] of MANHOLES) if (inside(x, z)) put(out.pieces, 'manhole', x, z, hash(Math.round(x), Math.round(z)) * 6, 0, 0, world.height(x, z));

    // Davanti ai condomini lungo il percorso: una bici, un motorino, due cassonetti
    for (const b of world.buildings) {
        if (b.use !== 'flats' && b.use !== 'house') continue;
        const ring = outline(b), h = hash(b.id, 91);
        if (!inside(ring[0]![0], ring[0]![1], -6) || h > 0.5) continue;
        let k = 0, best = 0;
        for (const [i, [ax, az]] of ring.entries()) {
            const [bx, bz] = ring[(i + 1) % ring.length]!, w = Math.hypot(bx - ax, bz - az);
            if (w > best) (best = w), (k = i);
        }
        const [ax, az] = ring[k]!, [bx, bz] = ring[(k + 1) % ring.length]!, ux = (bx - ax) / best, uz = (bz - az) / best, nx = uz, nz = -ux;
        if (best < 8) continue;
        const s = best * (0.18 + hash(b.id, 92) * 0.12), [x, z] = [ax + ux * s + nx * 0.42, az + uz * s + nz * 0.42], along = Math.atan2(ux, uz);
        if (h < 0.2) model('bike', x, z, along, Math.floor(hash(b.id, 93) * 8), 0.14);
        else if (h < 0.32) model('scooter', x + nx * 0.5, z + nz * 0.5, along + 0.3, Math.floor(hash(b.id, 93) * 8));
        else if (b.use === 'flats') for (const j of [0, 1]) model('bin', ax + ux * (s + j * 1.6) + nx * 1.9, az + uz * (s + j * 1.6) + nz * 1.9, Math.atan2(nx, nz), 4 + ((b.id + j) % 3));
    }
    garden(world, out, slab, inside);
    layouts.set(world, out);
    return out;
}

/** Archi ciechi lungo un muro di mercato: centro, mezza larghezza e un numero che decide che cosa contengono. */
export function blinds(id: number, s0: number, s1: number): { s: number; hw: number; k: number }[] {
    const w = s1 - s0, n = Math.max(1, Math.round(w / 4.4)), pw = w / n, hw = Math.min(1.35, pw / 2 - 0.55);
    return w < 2.4 || hw < 0.5 ? [] : Array.from({ length: n }, (_, i) => ({ s: s0 + (i + 0.5) * pw, hw, k: hash(id, i, 31) }));
}

/** Oltre questa soglia l'arco cieco è coperto da un rampicante. */
export const CLIMBS = 0.55;

/** Il verde di casa: specie del sud tra gli alberi della mappa, aiuole e vasi lungo i muri, rampicanti, lampioni sui marciapiedi. */
function garden(world: World, out: Layout, slab: (x: number, z: number) => number, inside: (x: number, z: number, m?: number) => boolean): void {
    const plant = (what: Species, x: number, z: number, scale = 1, turn = 0, trunk = 0, y = world.height(x, z) + slab(x, z)): void => void out.plants.push({ what, x, y, z, scale, turn, trunk });
    const walls: [number, number, number, number, Building][] = [], [x0, , x1] = world.play;
    for (const b of world.buildings) for (const [i, [ax, az]] of outline(b).entries()) {
        const ring = outline(b), [bx, bz] = ring[(i + 1) % ring.length]!;
        if (inside(ax, az, 40)) walls.push([ax, az, bx, bz, b]);
    }
    const toWall = (x: number, z: number): number => {
        let best = 1e9;
        for (const [ax, az, bx, bz] of walls) {
            const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
        return best;
    };

    // Gli alberi della mappa: vicino alle case diventano pini, cipressi e ulivi; boschi e parco restano di latifoglie
    for (const [i, [x, z, scale]] of world.trees.broad.entries()) {
        const near = inside(x, z, 60) ? toWall(x, z) : 0, h = hash(i, 301), wood = (x > 60 && x < 140 && z > 110 && z < 180) || (x > x0 && x < 70 && z > 270 && z < 560 && near > 16) || x > x1 - 190 && z > 260;
        if (wood || !inside(x, z, 60) || h > 0.62) plant('broad', x, z, scale, hash(i, 302) * 6.283, 0.24 * scale, world.height(x, z));
        else if (h < 0.24 && near > 6) plant('pine', x, z, scale, hash(i, 302) * 6.283, 0.24 * scale, world.height(x, z));
        else if (h < 0.42) plant('cypress', x, z, scale * (0.8 + hash(i, 303) * 0.4), hash(i, 302) * 6.283, 0.2 * scale, world.height(x, z));
        else plant('olive', x, z, scale, hash(i, 302) * 6.283, 0.2 * scale, world.height(x, z));
    }
    for (const [i, [x, z, scale]] of world.trees.apple.entries()) plant('apple', x, z, scale, hash(i, 304) * 6.283, 0.11 * scale, world.height(x, z));
    for (const [i, [x, z, scale]] of world.trees.bush.entries()) {
        const h = hash(i, 305);
        plant(h < 0.16 ? 'oleander' : h < 0.24 ? 'oleander_white' : 'bush', x, z, scale, hash(i, 306) * 6.283, 0, world.height(x, z));
    }

    // Ciò che già occupa posto: niente aiuole sopra bici, cassonetti e banchine
    const taken = [...out.solids.map((s) => [s.x, s.z, Math.min(3, Math.hypot(s.hx, s.hz))] as const), ...out.models.map((m) => [m.x, m.z, BODY[m.what].l / 2] as const)].filter(([x, z]) => inside(x, z, 10));
    const free = (x: number, z: number, r: number): boolean => !taken.some(([a, b, q]) => Math.hypot(x - a, z - b) < r + q) && !CLEAR.some(([a, b]) => Math.hypot(x - a, z - b) < 2.5);
    const box = (x: number, y0: number, y1: number, z: number, hx: number, hz: number, yaw: number): void => void out.solids.push({ x, y: (y0 + y1) / 2, z, hx, hy: (y1 - y0) / 2, hz, yaw });

    for (const b of world.buildings) {
        const ring = outline(b), e = entrance(b);
        if (!inside(ring[0]![0], ring[0]![1], 15) || b.use === 'canopy') continue;
        const base = footing(world, b);
        for (const [i, [ax, az]] of ring.entries()) {
            const [bx, bz] = ring[(i + 1) % ring.length]!, long = Math.hypot(bx - ax, bz - az);
            if (long < 5) continue;
            const ux = (bx - ax) / long, uz = (bz - az) / long, nx = uz, nz = -ux, yaw = Math.atan2(nx, nz), front = e !== null && Math.hypot(ax - e.ax, az - e.az) < 0.02;
            const at = (s: number, d: number): [number, number] => [ax + ux * s + nx * d, az + uz * s + nz * d];
            if (b.sign) {
                const spans = front ? blinds(b.id, 0, e!.from) : blinds(b.id + i, 0, long);
                for (const { s, hw, k } of spans) if (k > CLIMBS && free(...at(s, 0.4), 0.2)) plant(k > 0.8 ? 'climber_coral' : 'climber', ...at(s, 0.1), hw / 1.3, yaw, 0, base);
            } else {
                // Tra una casa e l'altra il muro è cieco: lì salgono buganvillee e glicini
                const cuts = long > 6 ? fronts(b, i, long) : [0, long];
                for (const [k, s] of cuts.entries()) {
                    const h = hash(b.id, i, k, 310), x = Math.min(long - 0.7, Math.max(0.7, s));
                    if (h < 0.2) plant(h < 0.09 ? 'climber_coral' : 'climber', ...at(x, 0.1), 0.95 + h * 1.6, yaw, 0, base);
                }
            }
            // Aiuole di pietra lungo il muro: lavanda bassa o oleandri, di rado un limone in vaso
            for (let s = 2.4, k = 0; s < long - 2; s += 3.4, k++) {
                const h = hash(b.id, i, k, 311), [x, z] = at(s, 0.62);
                if (h > (b.sign ? 0.42 : 0.34) || (front && s > e!.from - 9) || !free(x, z, 1.2)) continue;
                const y = world.height(x, z) + slab(x, z);
                if (h < 0.07) {
                    out.pieces.push({ what: 'pot', x, y, z, yaw, tint: k, lean: 0 });
                    plant('citrus', x, z, 0.9 + h * 3, h * 60, 0, y + 0.34);
                    box(x, y, y + 0.42, z, 0.2, 0.2, yaw);
                    continue;
                }
                out.pieces.push({ what: 'bed', x, y, z, yaw, tint: k, lean: 2.2 });
                box(x, y - 0.2, y + 0.3, z, 1.1, 0.3, yaw);
                const tall = h > 0.24;
                for (let j = 0; j < (tall ? 3 : 4); j++) {
                    const [px, pz] = at(s - 0.78 + j * (tall ? 0.78 : 0.52), 0.62);
                    plant(tall ? (h > 0.31 ? 'oleander_white' : 'oleander') : 'lavender', px, pz, tall ? 0.55 + hash(b.id, k, j, 312) * 0.2 : 0.8 + hash(b.id, k, j, 312) * 0.35, j * 2.1 + h * 9, 0, y + 0.22);
                }
            }
            // Lampioni sul bordo del marciapiede, uno ogni ventina di metri
            for (let s = 6 + hash(b.id, i, 313) * 5; s < long - 3 && !b.sign; s += 21) for (const d of [4.2, 3.4, 2.6]) {
                const [x, z] = at(s, d);
                if (slab(x, z) < 0.05 || !free(x, z, 0.8) || out.pieces.some((p) => p.what === 'lamp' && Math.hypot(p.x - x, p.z - z) < 13)) continue;
                const y = world.height(x, z) + slab(x, z);
                out.pieces.push({ what: 'lamp', x, y, z, yaw, tint: 0, lean: 0 });
                out.solids.push({ x, y: y + 1.5, z, hx: 0.1, hy: 1.5, hz: 0.1, yaw: 0, round: true });
                break;
            }
        }
        // Due cipressi in vaso accanto all'ingresso dei mercati
        if (e) for (const s of [e.from - 1.35, e.to + 1.55]) {
            const nx = e.uz, nz = -e.ux, x = e.ax + e.ux * s + nx * 2.3, z = e.az + e.uz * s + nz * 2.3, y = world.height(x, z) + slab(x, z);
            out.pieces.push({ what: 'pot', x, y, z, yaw: 0, tint: 1, lean: 0.4 });
            plant('cypress', x, z, 0.36, s, 0, y + 0.4);
            box(x, y, y + 0.52, z, 0.27, 0.27, 0);
        }
    }

    // Viale di cipressi verso la cascina
    for (let k = 0; k < 9; k++) for (const side of [-1, 1]) {
        const x = 34 + k * 5.2 + side * 2.2, z = 428 + k * 6.4 - side * 1.8;
        if (toWall(x, z) > 3.5 && free(x, z, 1)) plant('cypress', x, z, 0.95 + hash(k, side + 2, 314) * 0.25, k, 0.2, world.height(x, z));
    }
}

const mid3 = (p: [number, number], y0: number, y1: number): [number, number, number, number] => [p[0], y0, y1, p[1]];
const at3 = (p: [number, number], y: number): [number, number, number] => [p[0], y, p[1]];

/** Il muro più vicino a un punto: dove lo tocca e verso dove guarda. */
export function wallBy(world: World, x: number, z: number): { x: number; z: number; nx: number; nz: number } {
    let best = { x, z, nx: 0, nz: 1 }, near = Infinity;
    for (const b of world.buildings) {
        const ring = outline(b);
        for (const [n, [ax, az]] of ring.entries()) {
            const [bx, bz] = ring[(n + 1) % ring.length]!, dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            const wx = ax + dx * t, wz = az + dz * t, d = Math.hypot(x - wx, z - wz);
            if (d < near && d > 1e-6) (near = d), (best = { x: wx, z: wz, nx: (x - wx) / d, nz: (z - wz) / d });
        }
    }
    return best;
}

/** Punti in pianta coperti da ostacoli più alti di un gradino: per chi cerca la strada. */
export function obstacles(world: World, step = 0.6): [number, number][] {
    const points: [number, number][] = [], plan = layout(world), blocks: Pick<Solid, 'x' | 'z' | 'hx' | 'hz' | 'yaw'>[] = plan.solids.filter((s) => s.y + s.hy - world.height(s.x, s.z) >= 0.34);
    for (const { what, x, z, yaw } of plan.models) if (!['trolley', 'bike', 'crate', 'pallet'].includes(what)) blocks.push({ x, z, yaw, hx: BODY[what].w / 2, hz: BODY[what].l / 2 });
    for (const s of blocks) {
        const c = Math.cos(s.yaw), k = Math.sin(s.yaw);
        for (let a = -s.hx; a <= s.hx + step; a += step) for (let b = -s.hz; b <= s.hz + step; b += step) {
            const u = Math.min(a, s.hx), v = Math.min(b, s.hz);
            points.push([s.x + c * u + k * v, s.z - k * u + c * v]);
        }
    }
    return points;
}
