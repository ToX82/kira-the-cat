import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh, LOD, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type Object3D } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { PaintMaterial } from '../render/paint';
import { signFace } from './buildings';
import { seeded, type World } from './data';
import { blend, Frame, GLASS, KIND, Mesher, rgb, shade, town, type P, type RGB } from './facade';
import type { Land } from './ground';
import { Greenery, TILE, type Look } from './trees';
import { hash, layout, type Line, type Model, type Piece, type Placed } from './props-plan';

const CELL = 200, NEAR = 50;
const UP: P = [0, 1, 0];

const C = {
    kerb: rgb('#ddd2ba'), soil: rgb('#a57f58'), iron: rgb('#3f5a50'), steel: rgb('#8fa39c'), dark: rgb('#4b5350'), zinc: rgb('#b5bab4'), lamp: rgb('#ffcf87'), concrete: rgb('#d3c6ac'),
    hedge: rgb('#6f9a48'), hedgeDeep: rgb('#527f42'), line: rgb('#f3ebd8'), blue: rgb('#3f7fc0'), white: rgb('#f7f1e2'),
    wood: rgb('#a57c54'), red: rgb('#cf4a3c'), green: rgb('#4d8a68'), ochre: rgb('#e6ae42'), wall: rgb('#ead9b8'), glass: rgb('#7da7b8'), roof: rgb('#cf7a50'),
    cabinet: rgb('#8fb09a'), pale: rgb('#efe7d4'), clay: rgb('#c8714c'), grate: rgb('#8a8272'),
};
const LEAVES = ['#d9a648', '#c9793c', '#b8b04c', '#e3bd58', '#a98a3c'].map(rgb);
const PETALS = ['#e2504a', '#ef7f9a', '#f6f0e6', '#f0a83c', '#b98ad0'].map(rgb);

/** Vernici di oggi scaldate dal sole: bianco perla, sabbia, carta da zucchero, salvia, blu, rosso. */
const TINTS: Record<Model, RGB[]> = {
    car_city: ['#f4efe4', '#9fc0cf', '#c8473c', '#a3b89a', '#e8c56a', '#d9c39a', '#4f7fa8', '#e3a59a'].map(rgb),
    car_estate: ['#cfcabd', '#f4efe4', '#4f7fa8', '#8fa98c', '#9fc0cf', '#b5483e'].map(rgb),
    car_van: ['#f6f1e6', '#f6f1e6', '#d9c39a', '#9fc0cf'].map(rgb),
    car_suv: ['#f4efe4', '#c8473c', '#4f7fa8', '#d9c39a', '#a3b89a', '#cfcabd', '#cf7a55'].map(rgb),
    car_mini: ['#e8c56a', '#9fc0cf', '#f4efe4', '#e07a5c', '#a3b89a'].map(rgb),
    ape: ['#74b3bf', '#8bbf7c', '#f2dfae', '#e07a5c'].map(rgb),
    scooter: ['#f0dfae', '#7fc0b8', '#e0685a', '#dfe6e2'].map(rgb),
    bin: ['#5f9a72', '#5f8fb8', '#e0b84c', '#5f9a72', '#9aa69c', '#d9b04c', '#5a8cb0'].map(rgb),
    bike: ['#7fc0cf', '#e07a5c', '#f0c766', '#8fc28a', '#f2e6c8', '#6f9cc4', '#e9a8a0', '#c98ab0'].map(rgb),
    crate: ['#6fa878', '#e07a5c', '#6f9cc4', '#f0c766'].map(rgb),
    trolley: [rgb('#ffffff')],
    pallet: [rgb('#ffffff')],
};

/** Oggetti disegnati a mano con scatole e tubi, nel piano dell'oggetto: s di lato, d in avanti. */
const DRAW: Record<Exclude<Piece, 'manhole' | 'leaves' | 'totem'>, (m: Mesher, f: Frame, it: Placed<Piece>) => void> = {
    island: (m, f) => {
        m.box(f, -1.15, 1.15, -0.3, 0.14, -2.3, 2.3, C.kerb, KIND.concrete, 'u');
        m.box(f, -1.02, 1.02, 0.14, 0.17, -2.17, 2.17, C.soil, KIND.gravel, 'u');
    },
    // Lampione da passeggiata: ghisa verde e lanterna di vetro
    lamp: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 0.55, 0), 0.13, 8, C.iron, KIND.sheet, 0.07);
        m.tube(f.p(0, 0.55, 0), f.p(0, 3.3, 0), 0.05, 8, C.iron, KIND.sheet, 0.038);
        m.tube(f.p(0, 1.0, 0), f.p(0, 1.08, 0), 0.075, 8, C.iron, KIND.sheet);
        for (const s of [-1, 1]) {
            m.tube(f.p(0, 2.75, 0), f.p(s * 0.42, 3.2, 0), 0.022, 5, C.iron, KIND.sheet);
            m.tube(f.p(s * 0.42, 3.2, 0), f.p(s * 0.55, 3.05, 0), 0.018, 5, C.iron, KIND.sheet);
            m.box(f, s * 0.55 - 0.1, s * 0.55 + 0.1, 2.72, 3.02, -0.1, 0.1, C.lamp, KIND.sheet, '', 2);
            m.box(f, s * 0.55 - 0.13, s * 0.55 + 0.13, 3.02, 3.09, -0.13, 0.13, C.iron, KIND.sheet, '');
        }
        m.box(f, -0.12, 0.12, 3.3, 3.66, -0.12, 0.12, C.lamp, KIND.sheet, '', 2);
        m.box(f, -0.16, 0.16, 3.66, 3.75, -0.16, 0.16, C.iron, KIND.sheet, '');
        m.tube(f.p(0, 3.75, 0), f.p(0, 3.92, 0), 0.05, 6, C.iron, KIND.sheet, 0.008);
    },
    // Vasca di pietra traboccante di fiori (li pianta `tubFlowers`): la collisione è la stessa scatola
    tub: (m, f) => {
        m.box(f, -0.75, 0.75, 0, 0.45, -1.65, 1.65, C.concrete, KIND.concrete, 'u');
        m.box(f, -0.8, 0.8, 0.45, 0.52, -1.7, 1.7, C.white, KIND.concrete, 'u');
        m.flat(f, -0.7, 0.7, -1.6, 1.6, 0.525, true, C.soil, KIND.gravel);
    },
    // Aiuola lungo il muro: pietra chiara e terra scura, il verde lo mettono le piante
    bed: (m, f, it) => {
        const a = it.lean / 2;
        for (const d of [-0.3, 0.22]) m.box(f, -a, a, -0.2, 0.3, d, d + 0.08, C.kerb, KIND.concrete, 'u');
        for (const s of [-a, a - 0.08]) m.box(f, s, s + 0.08, -0.2, 0.3, -0.22, 0.22, C.kerb, KIND.concrete, 'u');
        m.flat(f, -a + 0.08, a - 0.08, -0.22, 0.22, 0.24, true, C.soil, KIND.gravel);
    },
    // Coccio tondo; `lean` lo allarga per i cipressi davanti ai mercati
    pot: (m, f, it) => {
        const k = 1 + it.lean * 0.7, h = 0.4 + it.lean * 0.3;
        m.tube(f.p(0, 0, 0), f.p(0, h - 0.07, 0), 0.14 * k, 12, C.clay, KIND.plaster, 0.2 * k);
        m.tube(f.p(0, h - 0.08, 0), f.p(0, h, 0), 0.225 * k, 12, shade(C.clay, 1.08), KIND.plaster, 0.23 * k);
        m.disc(f.p(0, h - 0.03, 0), 0.215 * k, 12, C.soil, KIND.gravel);
    },
    psign: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 2.5, 0), 0.03, 6, C.zinc, KIND.sheet);
        m.box(f, -0.3, 0.3, 1.9, 2.5, 0.03, 0.05, C.blue, KIND.sheet, '');
        m.wall(f, -0.11, -0.04, 2.0, 2.4, 0.052, C.white, KIND.sheet);
        m.wall(f, -0.04, 0.12, 2.33, 2.4, 0.052, C.white, KIND.sheet);
        m.wall(f, -0.04, 0.12, 2.18, 2.24, 0.052, C.white, KIND.sheet);
        m.wall(f, 0.07, 0.13, 2.24, 2.33, 0.052, C.white, KIND.sheet);
    },
    bollard: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 0.9, 0), 0.06, 8, C.steel, KIND.sheet);
        m.tube(f.p(0, 0.68, 0), f.p(0, 0.78, 0), 0.063, 8, C.pale, KIND.sheet);
        m.disc(f.p(0, 0.9, 0), 0.06, 8, C.dark, KIND.sheet);
    },
    // Ricovero dei carrelli: pergola di legno con tenda a righe
    shelter: (m, f, it) => {
        const a = it.lean / 2, back = -1.07, front = 1.05, dark = shade(C.wood, 0.75);
        for (const s of [-a, 0, a]) for (const [d, h] of [[back, 2.42], [front, 2.2]] as const) m.box(f, s - 0.055, s + 0.055, 0, h, d - 0.055, d + 0.055, C.wood, KIND.wood, 'u');
        for (const [d, h] of [[back, 2.42], [front, 2.2]] as const) m.box(f, -a - 0.2, a + 0.2, h, h + 0.12, d - 0.05, d + 0.05, dark, KIND.wood, '');
        const n = Math.round((a * 2 + 0.3) / 0.42), step = (a * 2 + 0.3) / n;
        for (let i = 0; i < n; i++) {
            const s = -a - 0.15 + i * step, tone = i % 2 ? C.white : C.roof, quad = [f.p(s, 2.56, back - 0.2), f.p(s + step, 2.56, back - 0.2), f.p(s + step, 2.3, front + 0.35), f.p(s, 2.3, front + 0.35)];
            m.slope(quad, UP, tone, KIND.plaster);
            m.slope(quad, [0, -1, 0], shade(tone, 0.8), KIND.plaster);
            m.face([f.p(s, 2.3, front + 0.35), f.p(s + step, 2.3, front + 0.35), f.p(s + step, 2.16, front + 0.35), f.p(s + step / 2, 2.1, front + 0.35), f.p(s, 2.16, front + 0.35)], f.n, tone, KIND.plaster);
        }
        // Un graticcio basso alle spalle e le guide a terra tra le file
        for (let s = -a + 0.2; s < a; s += 0.32) m.box(f, s - 0.02, s + 0.02, 0.15, 1.05, back - 0.02, back + 0.02, C.wood, KIND.wood, 'u');
        for (const y of [0.3, 0.95]) m.box(f, -a, a, y, y + 0.06, back - 0.03, back + 0.03, dark, KIND.wood, '');
        for (const d of [-0.07, 0.88]) m.tube(f.p(-a + 0.2, 0.22, d), f.p(a - 0.6, 0.22, d), 0.02, 4, C.iron, KIND.sheet);
    },
    basket: (m, f) => {
        m.tube(f.p(0, 0.08, 0), f.p(0, 0.82, 0), 0.19, 10, C.green, KIND.sheet, 0.21);
        m.tube(f.p(0, 0.82, 0), f.p(0, 0.88, 0), 0.225, 10, C.dark, KIND.sheet);
        m.disc(f.p(0, 0.84, 0), 0.2, 10, shade(C.iron, 0.5), KIND.sheet);
        m.tube(f.p(0, 0, 0), f.p(0, 0.08, 0), 0.08, 6, C.dark, KIND.sheet);
    },
    rack: (m, f) => {
        for (const d of [-0.7, 0, 0.7]) {
            m.tube(f.p(-0.32, 0, d), f.p(-0.32, 0.72, d), 0.022, 5, C.zinc, KIND.sheet);
            m.tube(f.p(0.32, 0, d), f.p(0.32, 0.72, d), 0.022, 5, C.zinc, KIND.sheet);
            m.tube(f.p(-0.33, 0.72, d), f.p(0.33, 0.72, d), 0.022, 5, C.zinc, KIND.sheet);
        }
    },
    stop: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 2.7, 0), 0.03, 6, C.zinc, KIND.sheet);
        m.box(f, -0.22, 0.22, 2.15, 2.7, 0.03, 0.05, C.ochre, KIND.sheet, '');
        m.box(f, -0.16, 0.16, 1.2, 1.7, 0.03, 0.06, C.pale, KIND.sheet, '');
    },
    post: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 1, 0), 0.045, 6, C.dark, KIND.sheet);
        m.box(f, -0.24, 0.24, 0.95, 1.5, -0.16, 0.16, C.red, KIND.sheet, '');
        m.box(f, -0.26, 0.26, 1.5, 1.54, -0.18, 0.2, shade(C.red, 0.8), KIND.sheet, '');
        m.wall(f, -0.14, 0.14, 1.32, 1.36, 0.162, C.iron, KIND.sheet);
    },
    table: (m, f) => {
        m.box(f, -0.9, 0.9, 0.7, 0.75, -0.38, 0.38, C.wood, KIND.wood, '');
        for (const d of [-0.62, 0.62]) m.box(f, -0.9, 0.9, 0.42, 0.46, d - 0.14, d + 0.14, C.wood, KIND.wood, '');
        for (const s of [-0.65, 0.65]) {
            m.box(f, s - 0.04, s + 0.04, 0, 0.7, -0.07, 0.07, shade(C.wood, 0.8), KIND.wood, 'tu');
            m.box(f, s - 0.04, s + 0.04, 0.34, 0.42, -0.74, 0.74, shade(C.wood, 0.8), KIND.wood, '');
            for (const d of [-0.66, 0.66]) m.box(f, s - 0.04, s + 0.04, 0, 0.34, d - 0.05, d + 0.05, shade(C.wood, 0.8), KIND.wood, 'tu');
        }
    },
    water: (m, f) => {
        m.tube(f.p(0, 0, 0), f.p(0, 0.95, 0), 0.13, 8, C.green, KIND.sheet, 0.1);
        m.tube(f.p(0, 0.95, 0), f.p(0, 1.05, 0), 0.13, 8, shade(C.green, 0.8), KIND.sheet, 0.02);
        m.tube(f.p(0, 0.72, 0.08), f.p(0, 0.66, 0.26), 0.02, 5, C.ochre, KIND.sheet);
        m.box(f, -0.22, 0.22, 0, 0.14, 0.08, 0.5, C.concrete, KIND.concrete, 'u');
    },
    charger: (m, f) => {
        m.box(f, -0.18, 0.18, 0, 1.45, -0.12, 0.12, C.pale, KIND.sheet, 'u');
        m.wall(f, -0.12, 0.12, 1.0, 1.3, 0.122, C.glass, GLASS, 0.5);
        m.tube(f.p(0.19, 0.9, 0), f.p(0.24, 0.3, 0.05), 0.018, 4, C.iron, KIND.asphalt);
    },
    cabinet: (m, f) => {
        m.box(f, -0.5, 0.5, 0.08, 1.2, -0.2, 0.2, C.cabinet, KIND.sheet, 'u');
        m.box(f, -0.54, 0.54, 0, 0.08, -0.24, 0.24, C.concrete, KIND.concrete, 'u');
        m.wall(f, -0.005, 0.005, 0.12, 1.16, 0.202, C.iron, KIND.sheet);
    },
    bell: () => undefined,
};

const GREEN = { geranium: rgb('#5f9648'), daisy: rgb('#6f9c52'), sage: rgb('#8ea689') };

/** I fiori di una vasca: cespi tondi di gerani, cuscini di margherite, ciuffi di lavanda; qualcuno trabocca dal bordo. */
function tubFlowers(g: Greenery, f: Frame, it: Placed<Piece>): void {
    const petal = (k: number): RGB => PETALS[(it.tint + k) % PETALS.length]!;
    for (let i = 0; i < 17; i++) {
        const row = i % 3, d = -1.42 + (i / 16) * 2.84 + (hash(it.tint, i, 4) - 0.5) * 0.14, s = (row - 1) * 0.42 + (hash(it.tint, i, 3) - 0.5) * 0.16;
        const r = 0.25 + hash(it.tint, i, 5) * 0.1, kind = Math.floor(hash(it.tint, i, 6) * 5), tone = 0.88 + hash(it.tint, i, 7) * 0.26;
        const look: Look = kind === 0
            ? { tile: TILE.round, dye: shade(GREEN.daisy, tone), cards: 24, size: 0.3, flat: 0.7, bloom: { dye: C.white, share: 0.5, tile: TILE.daisy, size: 0.3 }, core: 0 }
            : kind === 1
                ? { tile: TILE.lance, dye: shade(GREEN.sage, tone), cards: 24, size: 0.26, flat: 0.75, bloom: { dye: rgb('#9a80d6'), share: 0.6, tile: TILE.spike, spike: true, size: 0.3 }, core: 0 }
                : { tile: TILE.round, dye: shade(GREEN.geranium, tone), cards: 24, size: 0.3, flat: 0.8, bloom: { dye: shade(petal(kind % 2), 0.95 + hash(it.tint, i, 8) * 0.12), share: 0.42, tile: TILE.blossom, size: 0.3 }, core: 0 };
        g.puff(f.p(s, 0.56 + r * 0.55, d), r, look);
        // Dai lati lunghi qualche cespo scende oltre la pietra
        if (row !== 1 && i % 2) g.puff(f.p((row - 1) * 0.8, 0.46, d + 0.1), 0.17, { ...look, cards: 9, core: 0 });
    }
}

/** Siepe: una fila di masse tonde di foglioline, potata a onde morbide. Occupa la stessa scatola contro cui si urta. */
function hedge(g: Greenery, f: Frame, l: Line, long: number, id: number): void {
    const n = Math.max(2, Math.round(long / 0.46)), rise = l.by - l.ay;
    for (let i = 0; i < n; i++) {
        const s = ((i + 0.5) / n) * long + (hash(id, i, 1) - 0.5) * 0.1, r = 0.4 + hash(id, i, 2) * 0.07, tall = l.h - 0.1 + hash(id, i, 3) * 0.2;
        const look: Look = { tile: TILE.round, dye: blend(C.hedgeDeep, C.hedge, hash(id, i, 4)), cards: 15, size: 0.42, flat: (tall * 0.52) / r, core: 0.86 };
        g.puff(f.p(s, (rise * s) / long + tall * 0.5, (hash(id, i, 5) - 0.5) * 0.08), r, look);
    }
}

/** Muretti e recinzioni a rete lungo le linee della mappa; le siepi le fa `hedge`. */
function barrier(m: Mesher, l: Line): void {
    const long = Math.hypot(l.bx - l.ax, l.bz - l.az), f = new Frame(l.ax, l.ay, l.az, (l.bx - l.ax) / long, (l.bz - l.az) / long), rise = l.by - l.ay;
    const y = (s: number): number => (rise * s) / long;
    if (l.kind === 'hedge') return;
    if (l.kind === 'wall') {
        const low = Math.min(0, rise) - 0.3;
        m.box(f, 0, long, low, Math.max(0, rise) + l.h, -0.13, 0.13, C.wall, KIND.plaster, 'u');
        m.box(f, -0.02, long + 0.02, Math.max(0, rise) + l.h, Math.max(0, rise) + l.h + 0.07, -0.18, 0.18, C.kerb, KIND.concrete, '');
    } else {
        m.box(f, 0, long, Math.min(0, rise) - 0.3, Math.max(0, rise) + 0.22, -0.1, 0.1, C.concrete, KIND.concrete, 'u');
        const posts = Math.max(1, Math.round(long / 2.5));
        for (let i = 0; i <= posts; i++) m.tube(f.p((i / posts) * long, y((i / posts) * long) + 0.2, 0), f.p((i / posts) * long, y((i / posts) * long) + l.h, 0), 0.025, 5, C.green, KIND.sheet);
        for (const h of [0.26, l.h - 0.04]) m.tube(f.p(0, h, 0), f.p(long, rise + h, 0), 0.008, 3, C.green, KIND.sheet);
        // Rete a maglia sciolta: fili incrociati
        const tall = l.h - 0.3, n = Math.round(long / 0.28);
        for (let i = -Math.ceil(tall / 0.28); i < n; i++) for (const lean of [1, -1]) {
            let s0 = i * 0.28 + (lean < 0 ? tall : 0), s1 = s0 + tall * lean, h0 = 0.26, h1 = 0.26 + tall;
            if (s0 < 0) (h0 += -s0), (s0 = 0);
            if (s1 < 0) (h1 -= -s1), (s1 = 0);
            if (s0 > long) (h0 += s0 - long), (s0 = long);
            if (s1 > long) (h1 -= s1 - long), (s1 = long);
            if (h1 - h0 > 0.05) m.tube(f.p(s0, y(s0) + h0, 0), f.p(s1, y(s1) + h1, 0), 0.004, 3, shade(C.green, 1.2), KIND.sheet);
        }
    }
}

/** Segni a terra: strisce degli stalli consumate, tombini, foglie contro i cordoli. */
function decals(m: Mesher, world: World, key: (x: number, z: number) => string, mine: string): void {
    const plan = layout(world), drawn = new Set<string>(), lift = 0.018;
    for (const [i, [x, z, heading]] of plan.stalls.entries()) {
        const s = Math.sin(heading), c = Math.cos(heading);
        for (const side of [-1.25, 1.25]) {
            const lx = x + c * side, lz = z - s * side, id = `${Math.round(lx * 3)} ${Math.round(lz * 3)}`;
            if (key(x, z) !== mine || drawn.has(id)) continue;
            drawn.add(id);
            for (let k = 0; k < 4; k++) {
                const wear = hash(i, k, side > 0 ? 1 : 2);
                if (wear < 0.1) continue;
                const a = -2.4 + k * 1.2, b = a + 1.2, tone = blend(C.line, rgb('#a39c92'), (1 - wear) * 0.6), pts: P[] = [];
                for (const [t, w] of [[a, -0.06], [b, -0.06], [b, 0.06], [a, 0.06]] as const) {
                    const px = lx + s * t + c * w, pz = lz + c * t - s * w;
                    pts.push([px, world.height(px, pz) + lift, pz]);
                }
                m.face(pts, UP, tone, KIND.asphalt);
            }
        }
    }
    for (const it of plan.pieces) {
        if (key(it.x, it.z) !== mine) continue;
        if (it.what === 'manhole') {
            m.disc([it.x, it.y + lift, it.z], 0.36, 14, C.grate, KIND.sheet);
            m.disc([it.x, it.y + lift * 1.5, it.z], 0.3, 14, shade(C.grate, 1.25), KIND.concrete);
        } else if (it.what === 'leaves') {
            const s = Math.sin(it.yaw), c = Math.cos(it.yaw);
            for (let k = 0; k < 34; k++) {
                const t = (hash(it.tint, k, 1) - 0.5) * it.lean * 2, w = hash(it.tint, k, 2) ** 2 * 0.7, x = it.x + s * t - c * w, z = it.z + c * t + s * w, a = hash(it.tint, k, 3) * 6.3, r = 0.035 + hash(it.tint, k, 4) * 0.04;
                const y = world.height(x, z) + lift + k * 0.0004;
                m.face([[x + Math.cos(a) * r, y, z + Math.sin(a) * r], [x + Math.cos(a + 2.2) * r * 0.7, y, z + Math.sin(a + 2.2) * r * 0.7], [x + Math.cos(a + 4.1) * r * 0.7, y, z + Math.sin(a + 4.1) * r * 0.7]], UP, LEAVES[k % LEAVES.length]!, KIND.wood);
            }
        }
    }
}

interface Shapes {
    geometry: BufferGeometry;
    tinted: boolean;
}

/** Legge i modelli fatti in Blender: colore e tipo di superficie stanno nei vertici. */
async function loadModels(): Promise<Map<string, Shapes>> {
    const file = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/props.glb`), found = new Map<string, Shapes>();
    file.scene.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const from = mesh.geometry, n = from.attributes.position!.count, colour = from.attributes.color, kinds = from.attributes._kind;
        if (!colour || !kinds) throw new Error(`props.glb: ${mesh.name} senza colore o tipo di superficie`);
        const paint = new Float32Array(n * 3), info = new Float32Array(n * 2);
        let tinted = false;
        for (let i = 0; i < n; i++) {
            paint.set([colour.getX(i), colour.getY(i), colour.getZ(i)], i * 3);
            const kind = kinds.getX(i);
            info[i * 2] = kind >= 16 ? kind - 16 : kind;
            info[i * 2 + 1] = kind >= 16 ? 1 : 0;
            tinted ||= kind >= 16;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', from.attributes.position!);
        geometry.setAttribute('normal', from.attributes.normal!);
        geometry.setAttribute('paint', new BufferAttribute(paint, 3));
        geometry.setAttribute('info', new BufferAttribute(info, 2));
        geometry.setIndex(from.index);
        found.set(mesh.name, { geometry, tinted });
    });
    return found;
}

let shapes: Promise<Map<string, Shapes>> | null = null;
const models = (): Promise<Map<string, Shapes>> => (shapes ??= loadModels());

/** Un modello sciolto dagli altri, da muovere: il carrello ribelle. */
export async function loose(land: Land, what: Model): Promise<Mesh> {
    const it: Placed<Model> = { what, x: 0, y: 0, z: 0, yaw: 0, tint: 0, lean: 0 };
    return flock((await models()).get(what)!, [it], town(land.tex, true));
}

/** Un gruppo di oggetti uguali in una sola chiamata di disegno: la geometria è condivisa, la tinta è di ogni istanza. */
function flock(shape: Shapes, list: Placed<Model>[], material: PaintMaterial): InstancedMesh {
    const matrix = new Matrix4(), turn = new Quaternion(), lean = new Quaternion(), at = new Vector3(), one = new Vector3(1, 1, 1), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
    const geometry = new BufferGeometry(), tints = new Float32Array(list.length * 3), palette = TINTS[list[0]!.what];
    for (const name of ['position', 'normal', 'paint', 'info']) geometry.setAttribute(name, shape.geometry.attributes[name]!);
    geometry.setIndex(shape.geometry.index);
    const mesh = new InstancedMesh(geometry, material, list.length);
    for (const [i, it] of list.entries()) {
        turn.setFromAxisAngle(Y, it.yaw).multiply(lean.setFromAxisAngle(Z, it.lean));
        mesh.setMatrixAt(i, matrix.compose(at.set(it.x, it.y, it.z), turn, one));
        tints.set(palette[it.tint % palette.length]!, i * 3);
    }
    geometry.setAttribute('tint', new InstancedBufferAttribute(tints, 3));
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
}

/** Gli oggetti modellati, a istanze per tipo e per riquadro. I veicoli hanno una forma leggera per quando sono lontani: riquadri piccoli, così cambia solo chi è lontano davvero. */
function instances(shapes: Map<string, Shapes>, items: Placed<Model>[], material: PaintMaterial): Object3D[] {
    const groups = new Map<string, Placed<Model>[]>(), out: Object3D[] = [];
    for (const it of items) {
        const cell = shapes.has(`${it.what}_far`) ? NEAR : CELL, key = `${it.what} ${Math.floor(it.x / cell)} ${Math.floor(it.z / cell)}`;
        groups.set(key, [...(groups.get(key) ?? []), it]);
    }
    for (const list of groups.values()) {
        const what = list[0]!.what, shape = shapes.get(what), far = shapes.get(`${what}_far`);
        if (!shape) throw new Error(`props.glb: manca ${what}`);
        const mesh = flock(shape, list, material);
        if (!far) {
            out.push(mesh);
            continue;
        }
        const lod = new LOD(), { center, radius } = mesh.boundingSphere!;
        lod.position.copy(center);
        for (const [level, from] of [[mesh, 0], [flock(far, list, material), radius + 40]] as const) {
            level.position.copy(center).negate();
            lod.addLevel(level, from);
        }
        out.push(lod);
    }
    return out;
}

/** Arredo del mondo: parcheggi con auto, carrelli, lampioni, cassonetti, siepi e i piccoli segni ad altezza di gatto. */
export async function addProps(land: Land): Promise<Group> {
    const { world, tex } = land, group = new Group(), plan = layout(world), material = town(tex);
    const key = (x: number, z: number): string => `${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`;
    const cells = new Map<string, Mesher>(), cell = (x: number, z: number): Mesher => {
        const k = key(x, z);
        let m = cells.get(k);
        if (!m) cells.set(k, (m = new Mesher()));
        return m;
    };
    // Il verde fermo sta in riquadri più piccoli, così fuori campo non si disegna
    const greens = new Map<string, Greenery>(), green = (x: number, z: number): Greenery => {
        const k = `${Math.floor(x / NEAR)} ${Math.floor(z / NEAR)}`;
        let g = greens.get(k);
        if (!g) greens.set(k, (g = new Greenery(seeded(700 + greens.size))));
        return g;
    };
    for (const it of plan.pieces) {
        const f = Frame.facing(it.x, it.y, it.z, it.yaw);
        if (it.what === 'totem') {
            const m = cell(it.x, it.z);
            for (const s of [-1.3, 1.3]) m.box(f, s - 0.09, s + 0.09, -0.3, 3.5, -0.09, 0.09, C.wood, KIND.wood, 'u');
            m.box(f, -1.65, 1.65, 2.4, 3.5, -0.2, 0.2, C.wood, KIND.wood, 'fb');
            m.box(f, -1.8, 1.8, 3.5, 3.62, -0.32, 0.32, C.roof, KIND.tile, '');
            for (const d of [1, -1]) {
                const face = new Mesh(new PlaneGeometry(3.3, 1.1), signFace(it.sign!));
                face.position.set(...f.p(0, 2.95, 0.2 * d));
                face.rotation.y = it.yaw + (d < 0 ? Math.PI : 0);
                group.add(face);
            }
        } else if (it.what !== 'manhole' && it.what !== 'leaves') DRAW[it.what](cell(it.x, it.z), f, it);
        if (it.what === 'tub') tubFlowers(green(it.x, it.z), f, it);
    }
    for (const [i, l] of plan.lines.entries()) {
        const long = Math.hypot(l.bx - l.ax, l.bz - l.az);
        if (l.kind === 'hedge') hedge(green(l.ax, l.az), new Frame(l.ax, l.ay, l.az, (l.bx - l.ax) / long, (l.bz - l.az) / long), l, long, i);
        else barrier(cell(l.ax, l.az), l);
    }
    for (const m of cells.values()) {
        const mesh = m.build(material);
        if (mesh) group.add(mesh);
    }
    for (const g of greens.values()) {
        const mesh = g.still(land);
        if (mesh) group.add(mesh);
    }

    // I segni a terra stanno un filo sopra l'asfalto: un materiale a parte li tiene davanti senza sfarfallio
    const flat = material.clone() as PaintMaterial;
    flat.polygonOffset = true;
    flat.polygonOffsetFactor = -2;
    flat.polygonOffsetUnits = -6;
    const wide = (x: number, z: number): string => `${Math.floor(x / 400)} ${Math.floor(z / 400)}`;
    const marked = new Set([...plan.stalls.map(([x, z]) => wide(x, z)), ...plan.pieces.map((p) => wide(p.x, p.z))]);
    for (const mine of marked) {
        const m = new Mesher();
        decals(m, world, wide, mine);
        const mesh = m.build(flat, false);
        if (mesh) group.add(mesh);
    }

    group.add(...instances(await models(), plan.models, town(tex, true)));
    return group;
}
