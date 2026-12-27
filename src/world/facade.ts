import { BufferAttribute, BufferGeometry, Color, Mesh, type Node } from 'three/webgpu';
import { attribute, cameraViewMatrix, color, float, mix, normalWorldGeometry, positionWorld, smoothstep, step, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { tinge } from '../render/palette';
import { coat, KIND } from '../render/surface';
import type { Textures } from '../render/textures';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export type RGB = readonly [number, number, number];
export type P = readonly [number, number, number];

/** Vetro: non è una trama, lo dipinge il materiale di città. */
export const GLASS = 10;
export { KIND };

export const rgb = (hex: string): RGB => {
    const c = new Color(hex);
    return [c.r, c.g, c.b];
};
export const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Un piano d'appoggio: s corre lungo il muro, y sale, d esce verso l'esterno. */
export class Frame {
    readonly nx: number;
    readonly nz: number;

    constructor(readonly ox: number, readonly oy: number, readonly oz: number, readonly ux: number, readonly uz: number) {
        this.nx = uz;
        this.nz = -ux;
    }

    /** Da un punto, guardando lungo la bussola data (radianti, 0 = l'esterno è +z). */
    static facing(x: number, y: number, z: number, heading: number): Frame {
        return new Frame(x, y, z, -Math.cos(heading), Math.sin(heading));
    }

    p(s: number, y: number, d: number): P {
        return [this.ox + this.ux * s + this.nx * d, this.oy + y, this.oz + this.uz * s + this.nz * d];
    }

    at(s: number, y: number, d: number): Frame {
        const [x, h, z] = this.p(s, y, d);
        return new Frame(x, h, z, this.ux, this.uz);
    }

    /** Ruotato attorno alla verticale: l'asse s gira verso l'esterno. */
    turned(angle: number): Frame {
        const c = Math.cos(angle), k = Math.sin(angle);
        return new Frame(this.ox, this.oy, this.oz, this.ux * c + this.nx * k, this.uz * c + this.nz * k);
    }

    get u(): P {
        return [this.ux, 0, this.uz];
    }

    get n(): P {
        return [this.nx, 0, this.nz];
    }
}

const UP: P = [0, 1, 0], DOWN: P = [0, -1, 0];
const neg = (v: P): P => [-v[0], -v[1], -v[2]];

/** Raccoglie facce piane con colore e materiale per vertice: tanta geometria, una sola chiamata di disegno. */
export class Mesher {
    private readonly pos: number[] = [];
    private readonly nor: number[] = [];
    private readonly paint: number[] = [];
    private readonly info: number[] = [];
    private readonly index: number[] = [];

    get triangles(): number {
        return this.index.length / 3;
    }

    /** Poligono piano convesso: il verso dei triangoli segue la normale dichiarata. */
    face(c: readonly P[], n: P, colour: RGB, kind: number, glow = 0): void {
        const first = this.pos.length / 3;
        for (const p of c) {
            this.pos.push(p[0], p[1], p[2]);
            this.nor.push(n[0], n[1], n[2]);
            this.paint.push(colour[0], colour[1], colour[2]);
            this.info.push(kind, glow);
        }
        const a = c[0]!, b = c[1]!, d = c[2]!;
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        const right = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] > 0;
        for (let i = 1; i < c.length - 1; i++) this.index.push(first, first + (right ? i : i + 1), first + (right ? i + 1 : i));
    }

    /** Come face, ma la normale si ricava dai vertici e dal lato verso cui deve guardare. */
    slope(c: readonly P[], towards: P, colour: RGB, kind: number, glow = 0): void {
        const a = c[0]!, b = c[1]!, d = c[2]!;
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        let n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(n[0], n[1], n[2]) || 1, sign = n[0] * towards[0] + n[1] * towards[1] + n[2] * towards[2] < 0 ? -1 : 1;
        n = [(n[0] / l) * sign, (n[1] / l) * sign, (n[2] / l) * sign];
        this.face(c, n, colour, kind, glow);
    }

    /** Rettangolo sul piano del muro, a profondità d. */
    wall(f: Frame, s0: number, s1: number, y0: number, y1: number, d: number, colour: RGB, kind: number, glow = 0): void {
        if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
        this.face([f.p(s0, y0, d), f.p(s1, y0, d), f.p(s1, y1, d), f.p(s0, y1, d)], f.n, colour, kind, glow);
    }

    /** Rettangolo orizzontale. */
    flat(f: Frame, s0: number, s1: number, d0: number, d1: number, y: number, up: boolean, colour: RGB, kind: number): void {
        this.face([f.p(s0, y, d0), f.p(s1, y, d0), f.p(s1, y, d1), f.p(s0, y, d1)], up ? UP : DOWN, colour, kind);
    }

    /**
     * Scatola allineata al piano. `skip` elenca le facce da non fare:
     * f davanti, b dietro, l sinistra (s0), r destra (s1), t sopra, u sotto.
     */
    box(f: Frame, s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, colour: RGB, kind: number, skip = 'b', glow = 0): void {
        const has = (k: string): boolean => !skip.includes(k);
        if (has('f')) this.face([f.p(s0, y0, d1), f.p(s1, y0, d1), f.p(s1, y1, d1), f.p(s0, y1, d1)], f.n, colour, kind, glow);
        if (has('b')) this.face([f.p(s0, y0, d0), f.p(s1, y0, d0), f.p(s1, y1, d0), f.p(s0, y1, d0)], neg(f.n), colour, kind, glow);
        if (has('l')) this.face([f.p(s0, y0, d0), f.p(s0, y0, d1), f.p(s0, y1, d1), f.p(s0, y1, d0)], neg(f.u), colour, kind, glow);
        if (has('r')) this.face([f.p(s1, y0, d0), f.p(s1, y0, d1), f.p(s1, y1, d1), f.p(s1, y1, d0)], f.u, colour, kind, glow);
        if (has('t')) this.face([f.p(s0, y1, d0), f.p(s1, y1, d0), f.p(s1, y1, d1), f.p(s0, y1, d1)], UP, colour, kind, glow);
        if (has('u')) this.face([f.p(s0, y0, d0), f.p(s1, y0, d0), f.p(s1, y0, d1), f.p(s0, y0, d1)], DOWN, colour, kind, glow);
    }

    /** Tubo tra due punti, senza tappi. */
    tube(a: P, b: P, r: number, sides: number, colour: RGB, kind: number, r1 = r): void {
        const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], l = Math.hypot(ax, ay, az) || 1;
        const d: P = [ax / l, ay / l, az / l], h: P = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let e: P = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]];
        const el = Math.hypot(e[0], e[1], e[2]);
        e = [e[0] / el, e[1] / el, e[2] / el];
        const g: P = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
        const first = this.pos.length / 3;
        for (let i = 0; i < sides; i++) {
            const t = (i / sides) * Math.PI * 2, c = Math.cos(t), k = Math.sin(t), n: P = [e[0] * c + g[0] * k, e[1] * c + g[1] * k, e[2] * c + g[2] * k];
            for (const [p, rad] of [[a, r], [b, r1]] as const) {
                this.pos.push(p[0] + n[0] * rad, p[1] + n[1] * rad, p[2] + n[2] * rad);
                this.nor.push(n[0], n[1], n[2]);
                this.paint.push(colour[0], colour[1], colour[2]);
                this.info.push(kind, 0);
            }
            const k0 = first + i * 2, k1 = first + ((i + 1) % sides) * 2;
            this.index.push(k0, k1, k0 + 1, k1, k1 + 1, k0 + 1);
        }
    }

    /** Disco orizzontale (tombini, tappi). */
    disc(c: P, r: number, sides: number, colour: RGB, kind: number): void {
        const ring: P[] = [];
        for (let i = 0; i < sides; i++) ring.push([c[0] + Math.cos((i / sides) * Math.PI * 2) * r, c[1], c[2] + Math.sin((i / sides) * Math.PI * 2) * r]);
        this.face(ring, UP, colour, kind);
    }

    build(material: PaintMaterial, shadow = true): Mesh | null {
        if (!this.index.length) return null;
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
        g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
        g.setAttribute('paint', new BufferAttribute(new Float32Array(this.paint), 3));
        g.setAttribute('info', new BufferAttribute(new Float32Array(this.info), 2));
        g.setIndex(this.index);
        g.computeBoundingSphere();
        const mesh = new Mesh(g, material);
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        return mesh;
    }
}

const materials = new WeakMap<Textures, Map<boolean, PaintMaterial>>();

/**
 * Il materiale di tutta la città: colore (`paint`) e tipo di superficie (`info.x`, indice di KIND o GLASS) per vertice,
 * `info.y` è la luce propria di notte (finestre, lampade). Con `tinted` il colore si moltiplica per la tinta dell'istanza
 * dove `info.y` vale 1 (carrozzerie).
 */
export function town(tex: Textures, tinted = false): PaintMaterial {
    let known = materials.get(tex);
    if (!known) materials.set(tex, (known = new Map()));
    const ready = known.get(tinted);
    if (ready) return ready;

    const info = attribute<'vec2'>('info', 'vec2'), kind = info.x as F, extra = info.y as F;
    let paint = attribute<'vec3'>('paint', 'vec3') as V3;
    if (tinted) paint = paint.mul(mix(vec3(1), attribute<'vec3'>('tint', 'vec3'), extra)) as V3;
    const glass = step(9.5, kind);
    // Sui modelli curvi la proiezione dei muri girerebbe con la superficie e disegnerebbe venature: lì contano solo i tre assi
    const n = normalWorldGeometry, sideways = n.x.abs().greaterThan(n.z.abs()).select(positionWorld.zy, positionWorld.xy);
    const box = n.y.abs().greaterThan(0.6).select(positionWorld.xz, sideways) as Node<'vec2'>;
    const { colour: worn, normal, rough } = coat(tex, { kind: kind.min(9) as F, colour: paint, ...(tinted && { at: box, relief: 0 }) });
    // Sotto il pianale arriva la luce che rimbalza dal selciato: scuro ma caldo, mai un buco nero
    const body = mix(mix(paint, worn, 0.3), vec3(0.2, 0.165, 0.135), smoothstep(-0.5, -0.9, n.y).mul(0.75));
    const material = new PaintMaterial();
    // Dietro i vetri è buio: a dar loro colore è ciò che specchiano. Le carrozzerie hanno lo smalto lucido
    material.colorNode = mix(tinted ? body : worn, paint.mul(0.4), glass);
    material.roughNode = mix(tinted ? mix(rough, float(0.2), extra) : rough, float(0.07), glass) as F;
    material.shineNode = mix(float(0.04), tinted ? float(0.24) : float(0.2), glass).add(tinted ? extra.mul(glass.oneMinus()).mul(0.03) : 0) as F;
    material.normalNode = cameraViewMatrix.transformDirection(mix(normal, normalWorldGeometry, glass).normalize());
    if (!tinted) material.emissiveNode = mix(paint, color(tinge.lamp).mul(1.25), glass).mul(extra).mul(mood.night);
    known.set(tinted, material);
    return material;
}
