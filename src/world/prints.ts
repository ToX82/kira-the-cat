import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Node } from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, color, cos, float, Fn, max, min, mix, positionGeometry, sin, smoothstep, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import type { Floorplan } from './paths';

type F = Node<'float'>;

/** Quante impronte si vedono insieme, e ogni quanti metri ce n'è una. */
const COUNT = 44, STEP = 0.46;
/** Se Kira si allontana tanto dalla strada, la strada si rifà da dove si trova. */
const STRAY = 6;

/** L'odore, come lo vede una gatta: zampette dorate per terra che girano attorno alle case e portano fino alla cosa. */
export class Prints extends Mesh {
    private readonly seats = new Float32Array(COUNT * 4);
    private readonly extra = new Float32Array(COUNT * 2);
    private readonly strength = uniform(0);
    /** I punti della strada e i metri percorsi fino a ciascuno. */
    private path: { x: number; z: number; s: number }[] = [];
    private goal: Vector3 | null = null;
    private wait = 0;

    constructor(private readonly plan: Floorplan, private readonly ground: (x: number, z: number) => number) {
        const plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry();
        geometry.setAttribute('position', plane.getAttribute('position'));
        geometry.setAttribute('uv', plane.getAttribute('uv'));
        geometry.setIndex(plane.getIndex());
        geometry.instanceCount = COUNT;
        const material = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2, fog: false }));
        super(geometry, material);
        for (const [name, data, size] of [['seat', this.seats, 4], ['extra', this.extra, 2]] as const) geometry.setAttribute(name, new InstancedBufferAttribute(data, size).setUsage(DynamicDrawUsage));

        const fade = varyingProperty('float', 'vPrint');
        material.vertexNode = Fn(() => {
            const s = attribute<'vec4'>('seat', 'vec4'), e = attribute<'vec2'>('extra', 'vec2'), c = cos(s.w), k = sin(s.w);
            // Un'onda di luce corre verso la meta: dice da che parte andare
            const wave = smoothstep(0.55, 1, sin(e.y.mul(0.9).sub(mood.time.mul(5)))).toVar();
            const p = positionGeometry.xy.mul(wave.mul(0.12).add(1)).mul(0.23);
            fade.assign(e.x.mul(this.strength).mul(wave.mul(0.45).add(0.55)));
            return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(s.xyz.add(vec3(p.x.mul(c).add(p.y.mul(k)), 0, p.y.mul(c).sub(p.x.mul(k)))), 1)));
        })();
        const p = uv().sub(0.5).mul(2), spot = (x: number, y: number, w: number, h: number): F => p.sub(vec2(x, y)).div(vec2(w, h)).length() as F;
        const paw = min(min(min(spot(0, -0.34, 0.5, 0.42), spot(-0.62, 0.16, 0.2, 0.27)), min(spot(-0.24, 0.58, 0.2, 0.3), spot(0.24, 0.58, 0.2, 0.3))), spot(0.62, 0.16, 0.2, 0.27)).toVar();
        const body = smoothstep(1.06, 0.9, paw), halo = smoothstep(1.9, 0.8, paw).mul(0.34);
        material.colorNode = mix(color('#ff9a2e'), color('#ffe27d'), smoothstep(1.05, 0.55, paw)).mul(mix(float(1.9), float(1.05), mood.night));
        material.opacityNode = max(body, halo).mul(fade);
        this.frustumCulled = false;
        this.renderOrder = 6;
        this.visible = false;
    }

    /** Dove portano adesso. */
    get target(): Vector3 | null {
        return this.goal;
    }

    lead(from: Vector3, to: Vector3): void {
        this.goal = to.clone();
        this.route(from);
    }

    stop(): void {
        this.goal = null;
    }

    private route(from: Vector3): void {
        let line = this.plan.way([from.x, from.z], [this.goal!.x, this.goal!.z]);
        // Due giri di forbice agli angoli: nessuna gatta svolta a squadra
        for (let k = 0; k < 2; k++) line = line.flatMap(([x, z], i): [number, number][] => {
            const next = line[i + 1];
            if (!next) return [[x, z]];
            const cut = (t: number): [number, number] => [x + (next[0] - x) * t, z + (next[1] - z) * t], long = Math.hypot(next[0] - x, next[1] - z), t = Math.min(0.25, 0.8 / Math.max(long, 0.01));
            return i === 0 ? [[x, z], cut(1 - t)] : [cut(t), cut(1 - t)];
        });
        let s = 0;
        this.path = line.map(([x, z], i) => ({ x, z, s: (s += i ? Math.hypot(x - line[i - 1]![0], z - line[i - 1]![1]) : 0) }));
    }

    private at(s: number): { x: number; z: number; turn: number } {
        const { path } = this, i = Math.max(1, path.findIndex((p) => p.s >= s)), a = path[i - 1]!, b = path[i] ?? a, t = (s - a.s) / Math.max(b.s - a.s, 1e-4);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, turn: Math.atan2(b.x - a.x, b.z - a.z) };
    }

    /** @param to dove sta la meta in questo momento: alcune camminano */
    update(dt: number, from: Vector3, to: Vector3 | null): void {
        if (!to) this.goal = null;
        const want = this.goal ? 1 : 0;
        this.strength.value += Math.sign(want - this.strength.value) * Math.min(Math.abs(want - this.strength.value), dt / 0.7);
        this.visible = this.strength.value > 0.01;
        if (!to || !this.goal || (this.wait -= dt) > 0) return;
        this.wait = 0.1;
        if (Math.hypot(to.x - this.goal.x, to.z - this.goal.z) > 1.5) this.lead(from, to);
        let off = Infinity, here = 0;
        for (let i = 1; i < this.path.length; i++) {
            const a = this.path[i - 1]!, b = this.path[i]!, dx = b.x - a.x, dz = b.z - a.z, long = b.s - a.s;
            const t = Math.min(1, Math.max(0, ((from.x - a.x) * dx + (from.z - a.z) * dz) / Math.max(long * long, 1e-6))), d = Math.hypot(from.x - a.x - dx * t, from.z - a.z - dz * t);
            if (d < off) (off = d), (here = a.s + long * t);
        }
        if (off > STRAY) {
            this.route(from);
            here = 0;
        }
        // Le impronte restano dove sono: si contano dalla meta, e ogni impronta ha il suo posto fisso
        const end = this.path.at(-1)!.s, first = Math.floor((end - here - 0.5) / STEP);
        for (let i = 0; i < COUNT; i++) {
            const n = first - i, s = end - n * STEP, seen = n >= 1;
            const { x, z, turn } = this.at(Math.max(0, s)), side = n % 2 ? 0.075 : -0.075;
            const px = x + Math.cos(turn) * side, pz = z - Math.sin(turn) * side;
            this.seats.set([px, seen ? this.ground(px, pz) + 0.025 : 0, pz, turn], i * 4);
            this.extra.set([seen ? Math.min(1, i / 2, (COUNT - i) / 12) : 0, -n], i * 2);
        }
        for (const name of ['seat', 'extra']) (this.geometry.getAttribute(name) as InstancedBufferAttribute).needsUpdate = true;
    }
}
