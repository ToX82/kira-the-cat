import {
    BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector2, Vector3, type Node,
} from 'three/webgpu';
import {
    attribute, cameraViewMatrix, color, float, floor, Fn, fract, mix, normalize, positionGeometry, positionWorld, saturate, smoothstep, step, texture,
    uniform, varyingProperty, vec2, vec3,
} from 'three/tsl';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { tinge } from '../render/palette';
import { seeded } from './data';
import type { Land } from './ground';
import { FLOOD } from './water';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/**
 * Un anello d'erba attorno a chi guarda. Ogni ciuffo ha un posto fisso nel mondo su una griglia che si ripete:
 * quando ci si sposta, i ciuffi rimasti indietro rispuntano davanti. Nessun lavoro per la CPU.
 */
interface Ring {
    /** Lato della griglia che si ripete, in metri. */
    span: number;
    count: number;
    blades: number;
    segments: number;
    width: number;
    spread: number;
    from: number;
    to: number;
    /** Quanto i fili lontani crescono per restare folti anche se radi. */
    grow: number;
}

const RINGS: Ring[] = [
    { span: 13, count: 22000, blades: 9, segments: 3, width: 0.0058, spread: 0.06, from: 0, to: 6.4, grow: 1 },
    { span: 46, count: 44000, blades: 6, segments: 2, width: 0.0125, spread: 0.14, from: 5.2, to: 22.5, grow: 1.05 },
    { span: 170, count: 46000, blades: 3, segments: 1, width: 0.07, spread: 0.45, from: 19, to: 84, grow: 1.12 },
];

export class Grass extends Group {
    private readonly centre = uniform(new Vector2());
    /** Le due gatte: x, y, z. L'erba si apre al loro passaggio. */
    readonly cats = [uniform(new Vector3(0, -99, 0)), uniform(new Vector3(0, -99, 0))] as const;

    /** Quanto è allagato il prato dei campi: lì i fili si diradano e si piegano sotto l'acqua. */
    readonly flood = uniform(0);

    /** Chi guarda: i fili proprio davanti all'obiettivo si abbassano. */
    readonly eye = uniform(new Vector3());

    constructor(private readonly land: Land, density: number) {
        super();
        // Meno fili, ma un po' più larghi: anche nei profili leggeri il prato resta folto
        const wider = density ** -0.45;
        for (const [i, ring] of RINGS.entries()) this.add(this.ring({ ...ring, width: ring.width * wider }, Math.round(ring.count * density), i));
        this.add(this.flowers(Math.round(4200 * density)));
    }

    follow(x: number, z: number): void {
        this.centre.value.set(x, z);
    }

    /** Il posto nel mondo di ogni ciuffo. */
    private place(span: number): V2 {
        const seat = attribute<'vec4'>('seat', 'vec4');
        return seat.xy.add(floor(this.centre.sub(seat.xy).div(span).add(0.5)).mul(span)) as V2;
    }

    private wind(xz: V2): V2 {
        const t = mood.time;
        const gust = texture(this.land.tex.noise, xz.mul(0.011).sub(vec2(t.mul(0.021), t.mul(0.009)))).level(float(0));
        const flutter = texture(this.land.tex.noise, xz.mul(0.11).sub(vec2(t.mul(0.11), t.mul(0.07)))).level(float(0)).g.sub(0.5);
        return vec2(0.86, 0.5).mul(gust.r.sub(0.32).max(0).mul(1.5)).add(vec2(flutter, flutter.negate()).mul(0.42)) as V2;
    }

    /** Dove passa una gatta i fili si piegano verso l'esterno. */
    private parting(xz: V2, ground: F): V3 {
        let push: V2 = vec2(0), press: F = float(0);
        for (const cat of this.cats) {
            const away = xz.sub(vec2(cat.x, cat.z));
            const near = smoothstep(0.34, 0.05, away.length()).mul(step(cat.y.sub(ground), 0.35));
            push = push.add(normalize(away.add(1e-4)).mul(near)) as V2;
            press = press.max(near) as F;
        }
        return vec3(push, press) as V3;
    }

    private ring(ring: Ring, count: number, seed: number): Mesh {
        const { land } = this;
        const geometry = tuft(ring, count, seed);
        const material = new PaintMaterial(0.75);
        material.side = DoubleSide;

        const along = varyingProperty('float', 'vAlong');
        const tall = varyingProperty('float', 'vTall');
        const shade = varyingProperty('vec3', 'vTurf');
        const lean = varyingProperty('vec3', 'vLean');

        material.positionNode = Fn(() => {
            const seat = attribute<'vec4'>('seat', 'vec4');
            const fan = attribute<'vec4'>('fan', 'vec4'); // verso x z del filo, inclinazione, altezza relativa
            const xz = this.place(ring.span).toVar();
            const edge = land.edges(xz, true).toVar();
            const cover = land.cover(xz, true).toVar();
            const patch = texture(land.tex.noise, xz.mul(0.047)).level(float(0)).toVar();
            const distance = xz.distance(this.centre);
            const ground = land.height(xz).toVar();

            const free = smoothstep(0.03, 0.16, edge.x.min(edge.y)).mul(smoothstep(-0.25, 0.35, edge.z.add(seat.z.sub(0.5).mul(0.6))));
            const thin = step(cover.y.mul(1.15).sub(0.12), seat.w);
            const ring01 = smoothstep(ring.from - 1.2, ring.from + 0.8, distance.add(seat.w.sub(0.5)))
                .mul(smoothstep(ring.to, ring.to * 0.82, distance.add(seat.z.sub(0.5).mul(ring.to * 0.12))));
            const inner = ring.from === 0 ? smoothstep(ring.to, ring.to * 0.82, distance) : ring01;
            const lush = mix(float(0.55), float(1.3), smoothstep(0.3, 0.72, patch.r.mul(0.5).add(patch.g.mul(0.5))));
            // Ogni tanto un ciuffo più alto degli altri rompe il tappeto
            const h = cover.x.mul(lush).mul(seat.z.mul(0.75).add(0.62)).mul(step(0.92, fract(seat.w.mul(7.3))).mul(0.55).add(1)).mul(free).mul(thin).mul(inner).mul(ring.grow).toVar();
            const pond = smoothstep(1.02, 0.8, xz.sub(vec2(FLOOD.x, FLOOD.z)).div(vec2(FLOOD.rx, FLOOD.rz)).length()).mul(this.flood);
            h.mulAssign(pond.mul(mix(float(0.98), float(0.35), step(0.86, seat.w))).oneMinus());
            if (ring.from === 0) h.mulAssign(smoothstep(0.18, 0.75, xz.distance(vec2(this.eye.x, this.eye.z))).mul(0.85).add(0.15));

            const part = this.parting(xz, ground).toVar();
            const t = positionGeometry.y;
            const high = h.mul(fan.w).mul(part.z.mul(-0.55).add(1)).toVar();
            const blow = this.wind(xz).mul(smoothstep(0.02, 0.5, h).mul(0.85).add(0.25));
            const bend = fan.xy.mul(fan.z).add(blow).add(part.xy.mul(1.5)).toVar();
            const curve = t.mul(t);
            const width = positionGeometry.x.mul(ring.width).mul(smoothstep(0.02, 0.3, h).mul(0.75).add(0.6)).mul(step(0.012, h));
            const side = vec2(fan.y.negate(), fan.x);
            const at = vec2(positionGeometry.z, attribute<'float'>('rootZ', 'float'));
            const flat = xz.add(at).add(side.mul(width)).add(bend.mul(curve).mul(high));
            const drop = bend.length().mul(0.32).mul(curve).mul(high);

            along.assign(t);
            tall.assign(h);
            lean.assign(vec3(side.mul(positionGeometry.x.mul(0.55)).add(bend.mul(0.35)), seat.w));
            shade.assign(land.meadow(xz, cover));
            return vec3(flat.x, ground.sub(0.015).add(t.mul(high)).sub(drop), flat.y);
        })();

        // Il prato si dipinge a masse: i fili vicini condividono tinta e luce, solo il ciuffo cambia
        const mass = texture(land.tex.noise, positionWorld.xz.mul(0.31)).rg;
        const clump = mass.g.sub(0.5).mul(0.7).add(mass.r.sub(0.5).mul(0.5)).add(lean.z.sub(0.5).mul(0.1));
        const depth = smoothstep(0.03, 0.4, tall);
        // Radice scura e fresca, punta chiara e calda; lontano il contrasto si spegne, così il prato non tremola
        const calm = smoothstep(14, 46, positionWorld.xz.distance(this.centre)).mul(0.7);
        const low = shade.mul(mix(vec3(0.95), mix(vec3(0.5, 0.64, 0.6), vec3(0.8, 0.86, 0.84), calm), depth));
        const tip = mix(shade, mix(color(tinge.tip), color(tinge.tipDry), saturate(clump.add(0.5))), depth.mul(mix(float(0.5), float(0.2), calm)).add(0.08));
        material.colorNode = mix(low, tip, smoothstep(0.05, 1, along)).mul(clump.mul(0.5).add(1)) as V3;
        material.normalNode = cameraViewMatrix.transformDirection(normalize(vec3(clump.mul(0.9).add(lean.x.mul(0.07)), 1, mass.r.sub(0.5).add(lean.y.mul(0.07)))));

        const mesh = new Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        return mesh;
    }

    private flowers(count: number): Mesh {
        const { land } = this;
        const span = 34, reach = 16.5;
        const material = new PaintMaterial(0.5);
        material.side = DoubleSide;
        const tone = varyingProperty('vec3', 'vPetal');
        const petals = [color('#7f93bd'), color('#d9d3c2'), color('#c9a951'), color('#b98a9b')] as const;
        material.positionNode = Fn(() => {
            const seat = attribute<'vec4'>('seat', 'vec4');
            const xz = this.place(span).toVar();
            const edge = land.edges(xz, true);
            const cover = land.cover(xz, true).toVar();
            const patch = texture(land.tex.noise, xz.mul(0.021).add(0.4)).level(float(0));
            const ground = land.height(xz).toVar();
            const distance = xz.distance(this.centre);
            const part = this.parting(xz, ground).toVar();
            const grows = step(seat.w, cover.z.mul(smoothstep(0.36, 0.62, patch.r)).mul(1.25).add(0.03))
                .mul(step(0.2, edge.x.min(edge.y).min(edge.z))).mul(smoothstep(reach, reach * 0.8, distance)).toVar();
            const high = cover.x.mul(seat.z.mul(0.35).add(0.82)).max(0.05).mul(part.z.mul(-0.6).add(1));
            const head = attribute<'float'>('head', 'float');
            const bloom = step(0.25, head); // centro e petali si muovono insieme, lo stelo si piega dal basso
            const size = mix(float(0.5), float(1.15), seat.z).mul(smoothstep(0.05, 0.5, cover.x).mul(0.8).add(0.55)).mul(grows);
            const sway = this.wind(xz).mul(0.8).add(part.xy).mul(high).mul(mix(positionGeometry.y, float(1), bloom).pow(2));
            const kind = patch.g.mul(1.7).add(seat.z.mul(0.9)).sub(0.65);
            const petal = mix(mix(petals[0], petals[1], step(0.45, kind)), mix(petals[2], petals[3], step(1.25, kind)), step(0.85, kind));
            tone.assign(mix(color(tinge.meadow).mul(0.7), mix(petal, color('#d99a2b'), step(head, 0.75).mul(bloom)), bloom));
            const lateral = positionGeometry.xz.mul(size);
            // Ogni corolla guarda un po' da una parte: di taglio sembrerebbe un piattino
            const tilt = lateral.dot(vec2(seat.z.sub(0.5), seat.w.mul(9).fract().sub(0.5))).mul(2.4);
            const y = mix(positionGeometry.y.mul(high), high.add(positionGeometry.y.mul(size)).add(tilt), bloom);
            return vec3(xz.x.add(lateral.x).add(sway.x), ground.add(y.mul(grows)), xz.y.add(lateral.y).add(sway.y));
        })();
        material.colorNode = tone;
        material.normalNode = cameraViewMatrix.transformDirection(vec3(0, 1, 0));
        const mesh = new Mesh(flower(count, span), material);
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        return mesh;
    }
}

function seats(count: number, span: number, seed: number): InstancedBufferAttribute {
    const random = seeded(100 + seed), side = Math.ceil(Math.sqrt(count)), data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        const x = ((i % side) + random()) / side, z = (Math.floor(i / side) + random()) / side;
        data.set([x * span, z * span, random(), random()], i * 4);
    }
    return new InstancedBufferAttribute(data, 4);
}

function tuft(ring: Ring, count: number, seed: number): InstancedBufferGeometry {
    const random = seeded(7 + seed);
    const pos: number[] = [], rootZ: number[] = [], fan: number[] = [], index: number[] = [];
    for (let b = 0; b < ring.blades; b++) {
        const a = ((b + random() * 0.8) / ring.blades) * Math.PI * 2, r = Math.sqrt(random()) * ring.spread;
        const face = a + (random() - 0.5) * 1.4;
        const info = [Math.cos(face), Math.sin(face), 0.1 + random() ** 2 * 0.85, 0.4 + random() * 0.8];
        const first = pos.length / 3;
        for (let s = 0; s <= ring.segments; s++) {
            const t = s / ring.segments, w = 1 - t ** 1.7;
            for (const side of s === ring.segments ? [0] : [-1, 1]) {
                pos.push(side * w, t, Math.cos(a) * r);
                rootZ.push(Math.sin(a) * r);
                fan.push(...info);
            }
            if (s < ring.segments - 1) {
                const k = first + s * 2;
                index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
            } else if (s === ring.segments - 1) {
                const k = first + s * 2;
                index.push(k, k + 1, k + 2);
            }
        }
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geometry.setAttribute('rootZ', new BufferAttribute(new Float32Array(rootZ), 1));
    geometry.setAttribute('fan', new BufferAttribute(new Float32Array(fan), 4));
    geometry.setIndex(index);
    geometry.setAttribute('seat', seats(count, ring.span, seed));
    geometry.instanceCount = count;
    return geometry;
}

/** Uno stelo e una corolla di otto petali. head: 0 stelo, 0.5 centro, 1 petalo. */
function flower(count: number, span: number): InstancedBufferGeometry {
    const pos: number[] = [], head: number[] = [], index: number[] = [];
    pos.push(-0.0035, 0, 0, 0.0035, 0, 0, 0, 1, 0);
    head.push(0, 0, 0);
    index.push(0, 1, 2);
    const petals = 8, hub = pos.length / 3;
    pos.push(0, 0.006, 0);
    head.push(0.5);
    for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2, w = Math.PI / petals, long = i % 2 ? 0.93 : 1.04, k = pos.length / 3;
        // Contorno del petalo: stretto alla base, tondo in punta
        for (const [turn, r, lift] of [[-1, 0.013, 0.004], [-0.72, 0.024, 0.006], [0, 0.03, 0.009], [0.72, 0.024, 0.006], [1, 0.013, 0.004]] as const) {
            pos.push(Math.cos(a + w * turn) * r * long, lift, Math.sin(a + w * turn) * r * long);
            head.push(1);
        }
        for (let j = 0; j < 4; j++) index.push(hub, k + j, k + j + 1);
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geometry.setAttribute('head', new BufferAttribute(new Float32Array(head), 1));
    geometry.setIndex(index);
    geometry.setAttribute('seat', seats(count, span, 9));
    geometry.instanceCount = count;
    return geometry;
}

