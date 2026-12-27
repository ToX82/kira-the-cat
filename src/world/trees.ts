import {
    BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector3, type Camera, type Node,
} from 'three/webgpu';
import {
    abs, attribute, cameraPosition, cameraViewMatrix, color, cos, cross, dFdx, dFdy, float, Fn, fract, mix, normalize, positionGeometry, positionView, positionViewDirection,
    positionWorld, saturate, sin, smoothstep, step, texture, uv,
    varyingProperty, vec2, vec3,
} from 'three/tsl';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { tinge } from '../render/palette';
import { seeded } from './data';
import { rgb, type RGB } from './facade';
import type { Land } from './ground';
import { hash, layout, type Species } from './props-plan';

type V3 = Node<'vec3'>;
type Triple = readonly [number, number, number];

/** Caselle dell'atlante delle foglie (tools/textures/build.py): quattro fogliami e quattro fiori. */
export const TILE = { ovate: 0, round: 1, lance: 2, needle: 3, blossom: 4, spike: 5, daisy: 6, bract: 7 } as const;
/** Che cosa è un vertice: carta di foglie, legno, cuore pieno di una massa, frutto. */
const WOOD = 1, CORE = 2, FRUIT = 3;

/** Come è fatta una massa di foglie. */
export interface Look {
    tile: number;
    /** Verde della specie: luci e ombre ne discendono. */
    dye: RGB;
    cards: number;
    /** Lato di una carta, in metri. */
    size: number;
    /** Quanto la massa è alta e profonda rispetto al raggio. */
    flat?: number;
    thin?: number;
    /** Fiori: colore, quante carte su cento, casella. `spike` li tiene ritti in cima (lavanda). */
    bloom?: { dye: RGB; share: number; tile: number; spike?: boolean; size?: number };
    /** La chioma di cui la massa fa parte: le luci seguono l'insieme. */
    crown?: { c: Triple; r: Triple };
    /** Raggio del cuore pieno rispetto alla massa; 0 lo toglie. */
    core?: number;
}

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const ICO: Triple[] = ([[-1, GOLDEN, 0], [1, GOLDEN, 0], [-1, -GOLDEN, 0], [1, -GOLDEN, 0], [0, -1, GOLDEN], [0, 1, GOLDEN], [0, -1, -GOLDEN], [0, 1, -GOLDEN], [GOLDEN, 0, -1], [GOLDEN, 0, 1], [-GOLDEN, 0, -1], [-GOLDEN, 0, 1]] as Triple[])
    .map(([x, y, z]) => [x / Math.hypot(1, GOLDEN), y / Math.hypot(1, GOLDEN), z / Math.hypot(1, GOLDEN)]);
const FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

/** Sfera a facce uguali: 20 triangoli, oppure 80 con un taglio in più. */
function globe(fine: boolean): { v: Triple[]; f: number[] } {
    if (!fine) return { v: ICO, f: FACES };
    const v = [...ICO], f: number[] = [], known = new Map<number, number>();
    const half = (a: number, b: number): number => {
        const key = Math.min(a, b) * 64 + Math.max(a, b);
        let k = known.get(key);
        if (k === undefined) {
            const p = [0, 1, 2].map((i) => v[a]![i]! + v[b]![i]!), l = Math.hypot(p[0]!, p[1]!, p[2]!);
            known.set(key, (k = v.push([p[0]! / l, p[1]! / l, p[2]! / l]) - 1));
        }
        return k;
    };
    for (let i = 0; i < FACES.length; i += 3) {
        const a = FACES[i]!, b = FACES[i + 1]!, c = FACES[i + 2]!, ab = half(a, b), bc = half(b, c), ca = half(c, a);
        f.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    return { v, f };
}
const GLOBES = [globe(false), globe(true)] as const;

/**
 * Raccoglie il verde: rami, masse di foglie con un cuore pieno dentro, frutti tondi.
 * Serve agli alberi (una forma per specie, poi a istanze) e al verde fermo di siepi, vasche e davanzali.
 */
export class Greenery {
    private readonly pos: number[] = [];
    private readonly nor: number[] = [];
    private readonly uvs: number[] = [];
    private readonly leaf: number[] = [];
    private readonly dye: number[] = [];
    /** Prima il pieno, poi le carte: così le carte nascoste non costano. */
    private readonly solid: number[] = [];
    private readonly cards: number[] = [];

    /** @param keep quante carte restano, @param grow quanto crescono per coprire lo stesso */
    constructor(private readonly random: () => number, private readonly keep = 1, private readonly grow = 1) {}

    get triangles(): number {
        return (this.solid.length + this.cards.length) / 3;
    }

    /** Ramo: tronco di cono tra due punti. `mottle` da 0 a 1: quanto la corteccia si sfoglia a chiazze chiare. */
    limb(a: Triple, b: Triple, r0: number, r1: number, sides: number, bark: RGB, mottle = 0): void {
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
        // Due assi di traverso al ramo
        const flatly = Math.hypot(d[0]!, d[2]!) || 1e-6, ux = d[2]! / flatly, uz = -d[0]! / flatly;
        const wx = (d[1]! * uz) / l, wy = (d[2]! * ux - d[0]! * uz) / l, wz = (-d[1]! * ux) / l;
        this.trunk([{ at: a, r: r0 }, { at: b, r: r1 }], sides, bark, mottle, [ux, 0, uz], [wx, wy, wz]);
    }

    /** Fusto ad anelli lungo una linea: un pezzo solo, senza giunture. */
    trunk(rings: { at: Triple; r: number }[], sides: number, bark: RGB, mottle = 0, u: Triple = [1, 0, 0], w: Triple = [0, 0, 1]): void {
        const first = this.pos.length / 3;
        let along = 0;
        for (const [k, { at, r }] of rings.entries()) {
            if (k) along += Math.hypot(at[0] - rings[k - 1]!.at[0], at[1] - rings[k - 1]!.at[1], at[2] - rings[k - 1]!.at[2]);
            for (let i = 0; i <= sides; i++) {
                const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), n = [c * u[0] + s * w[0], c * u[1] + s * w[1], c * u[2] + s * w[2]];
                this.pos.push(at[0] + n[0]! * r, at[1] + n[1]! * r, at[2] + n[2]! * r);
                this.nor.push(n[0]!, n[1]!, n[2]!);
                this.uvs.push(i / sides, along); // giro e metri di corteccia
                this.leaf.push(0.4, WOOD, mottle);
                this.dye.push(...bark, 0);
            }
        }
        for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < sides; i++) {
            const p = first + k * (sides + 1) + i, q = p + sides + 1;
            this.solid.push(p, q, p + 1, p + 1, q, q + 1);
        }
    }

    /** Luce e normale di un punto della massa: seguono la chioma intera più che la singola carta. */
    private lit(at: Triple, out: Triple, crown: Look['crown']): [number, Triple] {
        const e = crown ? [(at[0] - crown.c[0]) / crown.r[0], (at[1] - crown.c[1]) / crown.r[1], (at[2] - crown.c[2]) / crown.r[2]] : [out[0], out[1], out[2]];
        const el = Math.hypot(e[0]!, e[1]!, e[2]!) || 1;
        const n = [(e[0]! / el) * 0.55 + out[0] * 0.8, (e[1]! / el) * 0.45 + out[1] * 0.9 + 0.25, (e[2]! / el) * 0.55 + out[2] * 0.8], nl = Math.hypot(n[0]!, n[1]!, n[2]!);
        return [Math.min(1, Math.max(0, 0.42 + out[1] * 0.38 + e[1]! * 0.14 + (el - 0.7) * 0.25)), [n[0]! / nl, n[1]! / nl, n[2]! / nl]];
    }

    /** Una massa tonda: dentro un cuore pieno e in ombra, fuori le carte di foglie e di fiori. */
    puff(q: Triple, r: number, look: Look): void {
        const { random, keep, grow } = this, flat = look.flat ?? 0.8, thin = look.thin ?? 1, core = look.core ?? 0.74;
        if (core > 0) {
            const first = this.pos.length / 3, { v, f } = GLOBES[keep === 1 && r > 0.22 ? 1 : 0], hue = random(), tu = look.tile % 4, tv = Math.floor(look.tile / 4);
            for (const d of v) {
                const at: Triple = [q[0] + d[0] * r * core, q[1] + d[1] * r * flat * core, q[2] + d[2] * r * thin * core], [light, n] = this.lit(at, d, look.crown);
                this.pos.push(...at);
                this.nor.push(...n);
                // Il cuore prende le foglie dal mezzo della casella, dove sono fitte: non resta mai liscio
                this.uvs.push((tu + 0.5 + (d[0] * 0.7 + d[2] * 0.5) * 0.26) * 0.25, (tv + 0.5 - d[1] * 0.3) * 0.5);
                this.leaf.push(light, CORE, hue);
                this.dye.push(...look.dye, 0);
            }
            for (const k of f) this.solid.push(first + k);
        }
        for (let c = 0; c < look.cards; c++) {
            const u = random() * 2 - 1, a = random() * Math.PI * 2, w = Math.sqrt(1 - u * u), out: Triple = [w * Math.cos(a), u, w * Math.sin(a)];
            const spin = (random() - 0.5) * 1.2, flip = random() < 0.5 ? -1 : 1, scale = 0.75 + random() * 0.5, hue = random(), stay = random();
            const mess = [random() - 0.5, random() - 0.5, random() - 0.5];
            const bloom = look.bloom && (hue * 7.31) % 1 < look.bloom.share && (!look.bloom.spike || out[1] > 0) ? look.bloom : null;
            // I fiori sono pochi: non si diradano con la distanza quanto le foglie
            if (stay > (bloom ? Math.sqrt(keep) : keep)) continue;
            const far = bloom ? 1.1 : 1, size = (bloom?.size ?? look.size) * scale * 0.5 * grow, tile = bloom?.tile ?? look.tile;
            const at: Triple = [q[0] + out[0] * r * far, q[1] + out[1] * r * flat * far + (bloom?.spike ? size * 0.6 : 0), q[2] + out[2] * r * thin * far];
            // La carta guarda verso fuori, con un po' di disordine; le spighe stanno ritte
            const f = bloom?.spike ? [out[0], 0.05, out[2]] : [out[0] + mess[0]! * 0.8, out[1] + mess[1]! * 0.8 + 0.15, out[2] + mess[2]! * 0.8];
            const fl = Math.hypot(f[0]!, f[1]!, f[2]!) || 1, fx = f[0]! / fl, fy = f[1]! / fl, fz = f[2]! / fl;
            let sx = fz, sz = -fx;
            const sl = Math.hypot(sx, sz) || 1;
            sx /= sl;
            sz /= sl;
            const vx = fy * sz, vy = fz * sx - fx * sz, vz = -fy * sx, turn = bloom?.spike ? mess[0]! * 0.5 : spin;
            const [light, n] = this.lit(at, out, look.crown), first = this.pos.length / 3;
            for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
                const g = i * Math.cos(turn) - j * Math.sin(turn), h = i * Math.sin(turn) + j * Math.cos(turn);
                this.pos.push(at[0] + (sx * g + vx * h) * size, at[1] + vy * h * size, at[2] + (sz * g + vz * h) * size);
                this.nor.push(...n);
                this.uvs.push(((tile % 4) + i * flip * 0.48 + 0.5) * 0.25, (Math.floor(tile / 4) + 0.5 - j * 0.48) * 0.5);
                this.leaf.push(bloom ? Math.max(0.55, light) : light, 0, hue);
                this.dye.push(...(bloom?.dye ?? look.dye), bloom ? 1 : 0);
            }
            this.cards.push(first, first + 1, first + 2, first, first + 2, first + 3);
        }
    }

    /** Un frutto tondo e lucido: mela, limone. `tall` lo allunga. */
    fruit(c: Triple, r: number, colour: RGB, tall = 1): void {
        const first = this.pos.length / 3, { v, f } = GLOBES[this.keep === 1 ? 1 : 0], hue = this.random();
        for (const d of v) {
            this.pos.push(c[0] + d[0] * r, c[1] + d[1] * r * tall, c[2] + d[2] * r);
            this.nor.push(...d);
            this.uvs.push(0, 0);
            this.leaf.push(0.5, FRUIT, hue);
            this.dye.push(...colour, 0);
        }
        for (const k of f) this.solid.push(first + k);
    }

    fill<G extends BufferGeometry>(geometry: G): G {
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
        geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
        geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
        geometry.setAttribute('leaf', new BufferAttribute(new Float32Array(this.leaf), 3));
        geometry.setAttribute('dye', new BufferAttribute(new Float32Array(this.dye), 4));
        geometry.setIndex([...this.solid, ...this.cards]);
        return geometry;
    }

    /** Verde che non si sposta: le posizioni sono già quelle del mondo. */
    still(land: Land, shadow = true): Mesh | null {
        if (!this.triangles) return null;
        const geometry = this.fill(new BufferGeometry());
        geometry.computeBoundingSphere();
        const mesh = new Mesh(geometry, foliage(land, true));
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        return mesh;
    }
}

interface Shape {
    species: Species;
    trunk: number;
    height: number;
    /** Semiassi della chioma. */
    crown: [number, number, number];
    puffs: number;
    cards: number;
    size: number;
    tile: number;
    dye: RGB;
    bloom?: Look['bloom'];
    /** Frutti: colore, quanti per massa, raggio, allungamento. */
    fruit?: [RGB, number, number, number];
    /** A che punto del tronco cominciano i rami, e raggio delle masse di foglie se non segue la chioma. */
    fork?: number;
    mass?: number;
    /** Corteccia, e quanto si sfoglia a chiazze (platano). */
    bark?: RGB;
    mottle?: number;
}

const LEAF = rgb(tinge.leaf), APPLE = rgb(tinge.apple), BUSH = rgb(tinge.bush), WARM = rgb('#83a04c'), BLUE = rgb('#5f9160'), BARK = rgb(tinge.bark);
const PLANE = rgb('#a89a80'), PINE = rgb('#a8765a'), GNARLED = rgb('#8f8676');
const SHAPES: Shape[] = [
    // Platani e tigli: chiome a nuvola, corteccia chiara a chiazze
    { species: 'broad', trunk: 0.2, height: 8.6, crown: [2.9, 3.1, 2.9], puffs: 17, cards: 30, size: 1.0, tile: TILE.ovate, dye: LEAF, bark: PLANE, mottle: 1 },
    { species: 'broad', trunk: 0.24, height: 10.5, crown: [3.4, 3.9, 3.4], puffs: 21, cards: 28, size: 1.12, tile: TILE.ovate, dye: WARM, bark: PLANE, mottle: 1 },
    { species: 'broad', trunk: 0.17, height: 7.2, crown: [2.5, 2.3, 2.7], puffs: 14, cards: 30, size: 0.92, tile: TILE.round, dye: LEAF },
    { species: 'broad', trunk: 0.19, height: 11.5, crown: [2.1, 4.4, 2.1], puffs: 18, cards: 28, size: 0.95, tile: TILE.round, dye: BLUE },
    { species: 'apple', trunk: 0.09, height: 3.1, crown: [1.12, 0.95, 1.12], puffs: 9, cards: 22, size: 0.56, tile: TILE.round, dye: APPLE, fruit: [rgb('#d6392f'), 2.4, 0.072, 0.92], bark: GNARLED },
    { species: 'bush', trunk: 0.02, height: 1.35, crown: [0.85, 0.72, 0.85], puffs: 7, cards: 22, size: 0.5, tile: TILE.round, dye: BUSH },
    { species: 'bush', trunk: 0.02, height: 1.05, crown: [1.05, 0.55, 0.8], puffs: 7, cards: 22, size: 0.5, tile: TILE.ovate, dye: WARM },
    // Il sud: pini a ombrello, cipressi, ulivi d'argento, limoni, oleandri, lavanda, rampicanti
    { species: 'pine', trunk: 0.23, height: 10.2, crown: [3.5, 1.15, 3.4], puffs: 28, cards: 24, size: 1.0, tile: TILE.needle, dye: rgb('#5e9150'), fork: 0.8, mass: 2, bark: PINE },
    { species: 'pine', trunk: 0.2, height: 8.4, crown: [3, 1.1, 3.2], puffs: 25, cards: 24, size: 0.94, tile: TILE.needle, dye: rgb('#6c9a50'), fork: 0.78, mass: 1.8, bark: PINE },
    { species: 'cypress', trunk: 0.14, height: 8.8, crown: [0.72, 4.15, 0.72], puffs: 17, cards: 44, size: 0.36, tile: TILE.round, dye: rgb('#4c7d55') },
    { species: 'olive', trunk: 0.2, height: 4.6, crown: [2, 1.45, 1.9], puffs: 15, cards: 30, size: 0.62, tile: TILE.lance, dye: rgb('#93ab80'), fork: 0.42, bark: GNARLED },
    { species: 'olive', trunk: 0.24, height: 5.2, crown: [2.3, 1.5, 2.1], puffs: 17, cards: 30, size: 0.66, tile: TILE.lance, dye: rgb('#9fb089'), fork: 0.4, bark: GNARLED },
    { species: 'citrus', trunk: 0.03, height: 1.35, crown: [0.44, 0.42, 0.44], puffs: 8, cards: 16, size: 0.26, tile: TILE.round, dye: rgb('#5f9a45'), fruit: [rgb('#f6cf3a'), 1, 0.036, 1.25], fork: 0.5 },
    { species: 'oleander', trunk: 0.02, height: 1.95, crown: [0.95, 0.95, 0.95], puffs: 9, cards: 28, size: 0.46, tile: TILE.lance, dye: rgb('#6b9a5a'), bloom: { dye: rgb('#ef7f9c'), share: 0.3, tile: TILE.blossom, size: 0.4 } },
    { species: 'oleander_white', trunk: 0.02, height: 1.75, crown: [0.92, 0.85, 0.92], puffs: 9, cards: 28, size: 0.46, tile: TILE.lance, dye: rgb('#6f9c62'), bloom: { dye: rgb('#fbf3e4'), share: 0.3, tile: TILE.blossom, size: 0.4 } },
    { species: 'lavender', trunk: 0.01, height: 0.52, crown: [0.36, 0.26, 0.34], puffs: 5, cards: 24, size: 0.2, tile: TILE.lance, dye: rgb('#8ea689'), bloom: { dye: rgb('#9a80d6'), share: 0.6, tile: TILE.spike, spike: true, size: 0.3 } },
    { species: 'climber', trunk: 0.03, height: 3.5, crown: [1.25, 1.75, 0.16], puffs: 15, cards: 24, size: 0.44, tile: TILE.ovate, dye: rgb('#6d9b4c'), bloom: { dye: rgb('#d84f9b'), share: 0.42, tile: TILE.bract } },
    { species: 'climber_coral', trunk: 0.03, height: 3.3, crown: [1.2, 1.65, 0.16], puffs: 15, cards: 24, size: 0.44, tile: TILE.ovate, dye: rgb('#74a04e'), bloom: { dye: rgb('#f0834f'), share: 0.36, tile: TILE.bract } },
];

/** Per distanza: quante carte di foglie restano e quanto crescono per coprire la stessa chioma. */
const DETAIL = [
    { until: 46, keep: 1, grow: 1 },
    { until: 130, keep: 0.42, grow: 1.42 },
    { until: 420, keep: 0.14, grow: 2.3 },
];

interface Batch {
    mesh: Mesh;
    place: InstancedBufferAttribute;
    count: number;
}

export class Trees extends Group {
    private readonly batches: Batch[][] = [];
    private readonly spots: { x: number; y: number; z: number; scale: number; turn: number; shape: number }[] = [];
    private readonly seen = new Vector3(1e9, 0, 0);
    private readonly looked = new Vector3();

    constructor(land: Land, private readonly reach: number) {
        super();
        const material = foliage(land, false);
        const of = new Map<Species, number[]>();
        for (const [i, s] of SHAPES.entries()) of.set(s.species, [...(of.get(s.species) ?? []), i]);
        for (const [i, p] of layout(land.world).plants.entries()) {
            const shapes = of.get(p.what)!;
            this.spots.push({ x: p.x, z: p.z, y: p.y - 0.06, scale: p.scale, turn: p.turn, shape: shapes[Math.floor(hash(i, 12) * shapes.length)]! });
        }
        for (const [i, shape] of SHAPES.entries()) {
            const total = this.spots.filter((s) => s.shape === i).length;
            this.batches.push(DETAIL.map((level, l) => {
                const geometry = tree(shape, i, level.keep, level.grow);
                const place = new InstancedBufferAttribute(new Float32Array(total * 4), 4);
                const extra = new InstancedBufferAttribute(new Float32Array(total * 2), 2);
                place.setUsage(DynamicDrawUsage);
                extra.setUsage(DynamicDrawUsage);
                geometry.setAttribute('place', place);
                geometry.setAttribute('extra', extra);
                geometry.instanceCount = 0;
                const mesh = new Mesh(geometry, material);
                mesh.frustumCulled = false;
                mesh.castShadow = l < 2;
                mesh.receiveShadow = true;
                this.add(mesh);
                return { mesh, place, count: 0 };
            }));
        }
    }

    /** Riassegna il dettaglio quando ci si è spostati o voltati abbastanza. */
    update(camera: Camera): void {
        const at = camera.getWorldPosition(new Vector3()), look = camera.getWorldDirection(new Vector3());
        if (at.distanceToSquared(this.seen) < 4 && look.dot(this.looked) > 0.985) return;
        this.seen.copy(at);
        this.looked.copy(look);
        for (const levels of this.batches) for (const b of levels) b.count = 0;
        const flat = Math.hypot(look.x, look.z) || 1;
        for (const s of this.spots) {
            const dx = s.x - at.x, dz = s.z - at.z, d = Math.hypot(dx, dz);
            const small = SHAPES[s.shape]!.height * s.scale < 2;
            if (d > this.reach * (small ? 0.45 : 1)) continue;
            // Fuori campo si tengono solo i vicini, che possono fare ombra in scena
            if (d > 40 && (dx * look.x + dz * look.z) / (d * flat) < 0.25) continue;
            // Nei profili leggeri il dettaglio pieno si ferma prima
            const middling = !small && SHAPES[s.shape]!.height * s.scale < 4.5, far = d / Math.min(1, (this.reach / 420) ** 0.7);
            const level = small ? (far < 16 ? 0 : far < 48 ? 1 : 2) : middling ? (far < 22 ? 0 : far < 52 ? 1 : 2) : far < DETAIL[0]!.until ? 0 : far < DETAIL[1]!.until ? 1 : 2;
            const batch = this.batches[s.shape]![level]!, k = batch.count++;
            batch.place.setXYZW(k, s.x, s.y, s.z, s.scale);
            (batch.mesh.geometry.getAttribute('extra') as InstancedBufferAttribute).setXY(k, s.turn, (s.x * 7.13 + s.z * 3.7) % 1);
        }
        for (const levels of this.batches) {
            for (const b of levels) {
                (b.mesh.geometry as InstancedBufferGeometry).instanceCount = b.count;
                b.mesh.visible = b.count > 0;
                b.place.needsUpdate = true;
                b.mesh.geometry.getAttribute('extra').needsUpdate = true;
            }
        }
    }
}

const materials = new WeakMap<Land, Map<boolean, PaintMaterial>>();

/** Il materiale di tutto il verde. `still`: senza istanze né ondeggiare del fusto, per siepi, vasche e davanzali. */
function foliage(land: Land, still: boolean): PaintMaterial {
    let known = materials.get(land);
    if (!known) materials.set(land, (known = new Map()));
    const ready = known.get(still);
    if (ready) return ready;
    const material = new PaintMaterial(0.6);
    known.set(still, material);
    material.side = DoubleSide;
    const facing = varyingProperty('vec3', 'vFacing');
    const depth = varyingProperty('float', 'vDepth');
    const sort = varyingProperty('float', 'vSort');
    const pick = varyingProperty('vec2', 'vPick');
    const dye = varyingProperty('vec3', 'vDye');
    const petal = varyingProperty('float', 'vBloom');

    material.positionNode = Fn(() => {
        const leaf = attribute<'vec3'>('leaf', 'vec3'); // luce nella chioma, che cos'è, tinta
        const hue = attribute<'vec4'>('dye', 'vec4'), t = mood.time, normal = attribute<'vec3'>('normal', 'vec3');
        depth.assign(leaf.x);
        sort.assign(leaf.y);
        dye.assign(hue.xyz);
        petal.assign(hue.w);
        const flutter = (p: V3, gust: Node<'float'>): V3 => {
            const rustle = sin(t.mul(2.1).add(p.x.mul(3)).add(p.z.mul(2.3)).add(leaf.z.mul(30))).mul(0.018).mul(gust.add(0.4)).mul(step(leaf.y, 0.5));
            return vec3(rustle, rustle, rustle.negate()) as V3;
        };
        if (still) {
            const p = positionGeometry, gust = texture(land.tex.noise, p.xz.mul(0.011).sub(vec2(t.mul(0.021), t.mul(0.009)))).level(float(0)).r;
            facing.assign(normal);
            pick.assign(vec2(leaf.z, fract(p.x.mul(0.13).add(p.z.mul(0.21)))));
            return p.add(flutter(p, gust));
        }
        const place = attribute<'vec4'>('place', 'vec4'), extra = attribute<'vec2'>('extra', 'vec2');
        const c = cos(extra.x), sn = sin(extra.x);
        const turn = (v: V3): V3 => vec3(v.x.mul(c).add(v.z.mul(sn)), v.y, v.z.mul(c).sub(v.x.mul(sn))) as V3;
        const p = turn(positionGeometry).mul(place.w).toVar();
        const gust = texture(land.tex.noise, place.xz.mul(0.011).sub(vec2(t.mul(0.021), t.mul(0.009)))).level(float(0)).r;
        const sway = p.y.mul(0.06).pow(2).mul(gust.mul(1.3));
        facing.assign(turn(normal));
        pick.assign(vec2(leaf.z, extra.y));
        return p.add(vec3(sway, 0, sway.mul(0.5))).add(flutter(p, gust)).add(place.xyz);
    })();

    const rough = texture(land.tex.noise, vec2(positionWorld.x.add(positionWorld.z), positionWorld.y).mul(0.55)).rgb.sub(0.5).mul(2).toVar();
    const map = texture(land.tex.leaves, uv());
    const isWood = step(0.5, sort).mul(step(sort, 1.5)), isCore = step(1.5, sort).mul(step(sort, 2.5)), isFruit = step(2.5, sort), full = step(0.5, sort);
    // Il cuore è l'ombra dentro la massa: le stesse foglie, più scure
    const tone = mix(map.g, map.g.mul(0.62).add(rough.x.mul(0.06)), isCore), tint = map.b;
    const value = tone.mul(0.78).add(depth.mul(0.6)).sub(0.1).add(tint.sub(0.5).mul(0.18));
    // Dal verde della specie: ombre fresche e profonde, cime calde; in poche chiome comincia l'oro
    const light = mix(dye.mul(vec3(1.7, 1.52, 1.2)), color(tinge.leafGold), smoothstep(0.86, 1.05, pick.y.mul(0.6).add(pick.x.mul(0.5))).mul(0.6));
    const leafy = mix(mix(dye.mul(vec3(0.46, 0.6, 0.54)), dye, smoothstep(0.1, 0.6, value)), light, smoothstep(0.55, 1.15, value));
    // Fiori: petali del loro colore, cuore giallo, gambo verde
    const petals = mix(dye.mul(mix(float(0.72), float(1.14), smoothstep(0.1, 0.9, value))), vec3(1, 0.8, 0.25), smoothstep(0.72, 0.9, map.b).mul(0.85));
    const flower = mix(vec3(0.36, 0.5, 0.27), petals, smoothstep(0.12, 0.3, map.b));
    const green = mix(leafy, flower, step(0.5, petal)).mul(mix(float(0.88), float(1.1), pick.y));
    // Corteccia liscia e dipinta: più scura al piede, venata per il lungo, a chiazze chiare nei platani
    const grain = texture(land.tex.noise, vec2(uv().x.mul(1.5), uv().y.mul(0.09))).g, patch = texture(land.tex.noise, vec2(uv().x.mul(0.9).add(positionWorld.x.mul(0.3)), uv().y.mul(0.22)));
    const peel = smoothstep(0.5, 0.56, patch.r).mul(pick.x);
    const bark = mix(dye.mul(grain.mul(0.36).add(0.8)), dye.mul(vec3(1.36, 1.34, 1.2)), peel).mul(mix(vec3(0.62, 0.6, 0.66), vec3(1.04, 1, 0.96), smoothstep(0, 1.1, uv().y)));
    // Frutti: più pieni sotto, con il riflesso bianco delle cose lucide dei cartoni
    const normal = cameraViewMatrix.transformDirection(normalize(mix(facing.add(vec3(rough.y, map.g.sub(0.5), rough.x).mul(0.2)), facing, full))).toVar();
    const glint = smoothstep(0.9, 0.96, normal.dot(normalize(vec3(-0.42, 0.62, 0.66))));
    const fruit = mix(dye.mul(mix(float(0.62), float(1.12), smoothstep(-0.7, 0.8, facing.y))).mul(mix(float(0.9), float(1.1), pick.x)), vec3(1, 0.97, 0.9), glint.mul(0.8));
    material.colorNode = mix(mix(mix(green, bark, isWood), fruit, isFruit), green.mul(0.94), isCore);
    // Le foglie addosso alla camera si sfaldano invece di coprire la scena
    const near = smoothstep(0.35, 1.5, positionWorld.distance(cameraPosition)).mul(1.3).sub(0.15);
    const crumble = smoothstep(-0.12, 0.12, near.sub(saturate(rough.x.mul(0.5).add(0.5))));
    // Una carta vista di taglio è una lama: sparisce e lascia parlare quelle di fronte
    const card = normalize(cross(dFdx(positionView), dFdy(positionView)));
    const open = smoothstep(0.1, 0.36, abs(card.dot(positionViewDirection)));
    // Ogni carta è un tondo: quando la trama rimpicciolisce resta una macchia morbida, mai il quadrato
    const round = smoothstep(1, 0.84, fract(uv().mul(vec2(4, 2))).sub(0.5).length().mul(2.08));
    material.opacityNode = mix(map.r.mul(round).mul(crumble).mul(open), mix(float(1), crumble, isCore), full);
    material.alphaTestNode = float(0.45);
    // Le normali seguono la chioma e non la singola carta: masse di luce morbide, da pittura
    material.normalNode = normal;
    return material;
}

function tree(shape: Shape, seed: number, keep: number, grow: number): InstancedBufferGeometry {
    const random = seeded(300 + seed * 17), green = new Greenery(seeded(900 + seed * 31), keep, grow), bark = shape.bark ?? BARK, mottle = shape.mottle ?? 0;
    const [rx, ry, rz] = shape.crown, cy = shape.height - ry, crown = { c: [0, cy, 0], r: shape.crown } as const;
    /** Masse di fogliame: centro e raggio. */
    const puffs: { q: Triple; r: number }[] = [], small = shape.mass ?? Math.min(rx, ry, rz), low = shape.species === 'bush' || !(shape.fork || shape.species === 'broad' || shape.species === 'apple');
    if (shape.species === 'cypress') {
        // Una fiamma: masse in colonna, larghe a un terzo e affilate in cima
        green.limb([0, -0.1, 0], [0, 1.1, 0], shape.trunk, shape.trunk * 0.7, keep === 1 ? 8 : 4, bark);
        for (let p = 0; p < shape.puffs; p++) {
            const t = (p + 0.3) / shape.puffs, wide = rx * Math.min(1, 0.4 + t * 2.6) * Math.sqrt(1 - t ** 2.2);
            puffs.push({ q: [(random() - 0.5) * 0.16, 0.65 + t * (shape.height - 0.9), (random() - 0.5) * 0.16], r: Math.max(0.12, wide) });
        }
    } else if (shape.species.startsWith('climber')) {
        // Rampicante: un fusto alla base e masse schiacciate contro il muro, più larghe in alto
        green.limb([0.1, -0.1, 0.03], [-0.12, 1.3, 0.05], 0.035, 0.02, 4, bark);
        for (let p = 0; p < shape.puffs; p++) {
            const t = Math.sqrt((p + 0.5) / shape.puffs), side = ((p * 0.618) % 1) * 2 - 1;
            puffs.push({ q: [side * rx * (0.3 + t * 0.62), 0.35 + t * (shape.height - 0.7) * (0.75 + random() * 0.25), 0.14], r: 0.3 + random() * 0.18 });
        }
    } else if (low) {
        for (let p = 0; p < shape.puffs; p++) {
            const tilt = Math.acos(1 - 1.72 * ((p + 0.5) / shape.puffs)), turn = p * 2.39996 + random() * 0.5, out = 0.5 + random() * 0.25;
            puffs.push({ q: [Math.sin(tilt) * Math.cos(turn) * rx * out, cy + Math.cos(tilt) * ry * out, Math.sin(tilt) * Math.sin(turn) * rz * out], r: small * (0.42 + random() * 0.2) });
        }
    } else {
        // Tronco che si svasa alla base e piega, rami che escono a quote diverse, ognuno con le sue masse di foglie
        const sides = keep === 1 ? 12 : keep > 0.2 ? 6 : 4, lean = random() * Math.PI * 2, sway = shape.height * (0.03 + random() * 0.035);
        const spine = (t: number): Triple => [Math.cos(lean) * sway * Math.sin(t * 2.2), t * (cy + ry * 0.35), Math.sin(lean) * sway * Math.sin(t * 2.2)];
        const thick = (t: number): number => shape.trunk * (1 - t * 0.72) * (1 + 0.9 * Math.exp(-t * 22));
        const steps = keep === 1 ? [-0.03, 0.012, 0.035, 0.07, 0.12, 0.22, 0.38, 0.56, 0.74, 0.9, 1] : keep > 0.2 ? [-0.03, 0.035, 0.12, 0.35, 0.6, 0.82, 1] : [-0.03, 0.12, 0.6, 1];
        green.trunk(steps.map((t) => ({ at: spine(t), r: thick(t) })), sides, bark, mottle);
        const mains = Math.max(4, Math.round(shape.puffs / 3)), spin = random() * 6;
        for (let m = 0; m < mains; m++) {
            const k = (m + 0.5) / mains, fork = shape.fork ?? 0.36, a = spin + m * 2.39996 + (random() - 0.5) * 0.7, up = shape.mass ? (random() - 0.35) * 0.5 : -0.95 + k * 1.75 + (random() - 0.5) * 0.25;
            const wide = shape.mass ? Math.sqrt(k) * 0.92 : Math.sqrt(Math.max(0.12, 1 - up * up * 0.85)) * (0.5 + random() * 0.34);
            const end: Triple = [Math.cos(a) * rx * wide, cy + ry * up * 0.74, Math.sin(a) * rz * wide];
            const root = spine(Math.min(0.95, fork + k * (0.92 - fork))), bow: Triple = [(root[0] + end[0]) / 2, (root[1] + end[1]) / 2 - small * 0.1, (root[2] + end[2]) / 2];
            if (keep > 0.2) {
                green.limb(root, bow, shape.trunk * 0.42, shape.trunk * 0.24, Math.max(3, sides - 6), bark, mottle);
                if (keep === 1 || shape.height > 4) green.limb(bow, end, shape.trunk * 0.24, shape.trunk * 0.08, 3, bark, mottle);
            }
            const r = small * (0.42 + random() * 0.2);
            puffs.push({ q: end, r });
            for (let n = 0; n < 2; n++) {
                const b = a + (n ? 1 : -1) * (0.5 + random() * 0.7), far = r * (0.75 + random() * 0.45);
                puffs.push({ q: [end[0] + Math.cos(b) * far, end[1] + (random() - 0.25) * r * 1.1, end[2] + Math.sin(b) * far], r: r * (0.62 + random() * 0.33) });
            }
        }
        // Il cuore della chioma: chiude i vuoti troppo larghi senza riempirli tutti
        puffs.push({ q: [spine(1)[0], cy + ry * 0.6, spine(1)[2]], r: small * 0.52 }, { q: [spine(0.8)[0], cy - ry * 0.05, spine(0.8)[2]], r: small * 0.62 });
    }

    // Le masse sono più larghe che alte; da lontano il cuore pieno resta solo alle masse maggiori
    const flat = shape.mass ? 0.42 : shape.species === 'cypress' ? 1.5 : low ? 0.85 : 0.78, thin = shape.species.startsWith('climber') ? 0.4 : 1, far = keep < 0.2;
    const little = far && shape.height < 4;
    if (little) green.puff([0, cy, 0], rx * 0.82, { tile: shape.tile, dye: shape.dye, cards: 0, size: 0, flat: ry / rx, thin: rz / rx, crown, core: 1 });
    let hung = 0;
    for (const [i, { q, r }] of puffs.entries()) {
        const core = little || (far && i % 3) || (keep < 1 && shape.height < 4 && i % 2) ? 0 : far ? 1.05 : keep < 1 && shape.height < 4 ? 0.95 : 0.7;
        green.puff(q, r, { tile: shape.tile, dye: shape.dye, cards: shape.cards, size: shape.size, flat, thin, bloom: shape.bloom, crown, core });
        if (!shape.fruit) continue;
        // I frutti pendono sotto le foglie, dove una gatta li vede
        const [colour, each, size, tall] = shape.fruit;
        for (let n = random() < each % 1 ? Math.ceil(each) : Math.floor(each); n > 0; n--) {
            const a = random() * Math.PI * 2, down = random() * 1.1 - 0.75, w = Math.sqrt(1 - down * down) * 0.98, big = size * (0.85 + random() * 0.3);
            if (keep === 1 || (hung++ % (far ? 9 : 4)) === 0) green.fruit([q[0] + Math.cos(a) * w * r, q[1] + down * r * flat * 0.98, q[2] + Math.sin(a) * w * r * thin], big * (far ? 1.8 : keep < 1 ? 1.35 : 1), colour, tall);
        }
    }
    return green.fill(new InstancedBufferGeometry());
}
