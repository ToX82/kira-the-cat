import {
    BufferAttribute, BufferGeometry, DataTexture, DoubleSide, Euler, Group, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, Object3D, Quaternion,
    RepeatWrapping, SkinnedMesh, Vector3, type Bone, type MeshStandardMaterial, type Node, type Texture,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
    attribute, cameraPosition, color, cross, dFdx, dFdy, dot, float, Fn, fract, instanceIndex, interleavedGradientNoise, max, mix, modelWorldMatrix, modelWorldMatrixInverse, mx_noise_float, normalGeometry, normalLocal, normalView, normalWorldGeometry, normalize,
    positionGeometry, positionLocal, positionPrevious, positionView, positionViewDirection, saturate, screenCoordinate, select, smoothstep, step, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import type { Textures } from '../render/textures';
import type { Walker } from './walker';

const TAU = Math.PI * 2;
const SIDE = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0);
/** Acciambellata: di quanto girano di lato bacino, schiena e testa (radianti, verso il fianco sinistro). */
const COIL = { hips: 0.5, spine: [0.3, 0.9, 1.5], head: 2.7 };
const FLOOR = 0.012; // altezza a cui stanno i perni delle dita quando la zampa appoggia

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** Il pelo: quanti strati si disegnano sopra la pelle. Si legge quando una gatta viene costruita; con 0 resta la pelle dipinta. */
export const pelt = { layers: 16 };
/** Metri del pelo più lungo (l'attributo `_fur` del modello ne è la frazione) e distanza oltre la quale gli strati non si disegnano. */
const FUR = 0.013, FUR_FAR = 13;
/** Di quanto ogni ciuffo è più lungo che largo. */
const SLIM = 2.3;

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, x: number): number => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
/** Avvicina `a` a `b` senza dipendere dalla durata del fotogramma. */
const ease = (a: number, b: number, rate: number, dt: number): number => a + (b - a) * (1 - Math.exp(-rate * dt));
const between = (a: number, b: number): number => a + Math.random() * (b - a);

/** Andature per velocità (m/s): tra una colonna e l'altra si sfuma. */
const SPEEDS = [0, 0.45, 1.15, 2.5, 4.4];
const GAIT = {
    /** Cicli al secondo. */
    beat: [2.2, 3.0, 5.0, 4.4, 6.2],
    /** Parte del ciclo in cui una zampa appoggia. */
    duty: [0.76, 0.72, 0.58, 0.27, 0.13],
    lift: [0.02, 0.026, 0.022, 0.034, 0.042],
    /** Ritardo di ogni zampa nel ciclo: anteriore sinistra, anteriore destra, posteriore sinistra, posteriore destra. */
    order: [
        [0.25, 0.75, 0, 0.5], // passo: una zampa alla volta
        [0.25, 0.75, 0, 0.5],
        [0.25, 0.75, 0, 0.5],
        [0.5, 1, 0, 0.5], // trotto: in diagonale
        [0.55, 1.45, 0, 0.1], // galoppo: prima le posteriori, poi le anteriori
    ],
};

function table(values: number[], speed: number): number {
    const found = SPEEDS.findIndex((s) => s > speed), i = found < 0 ? SPEEDS.length - 1 : Math.max(found, 1);
    return lerp(values[i - 1]!, values[i]!, clamp((speed - SPEEDS[i - 1]!) / (SPEEDS[i]! - SPEEDS[i - 1]!), 0, 1));
}

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), BASIS = new Matrix4();

/** Orientamento che punta `dir` e tiene `side` di lato. */
function frame(dir: Vector3, side: Vector3, out: Quaternion): Quaternion {
    Z.copy(dir).normalize();
    X.copy(side).addScaledVector(Z, -side.dot(Z)).normalize();
    Y.crossVectors(Z, X);
    return out.setFromRotationMatrix(BASIS.makeBasis(X, Y, Z));
}

/** Un osso visto nello spazio della gatta: dove sta e di quanto è girato rispetto al riposo. */
class Joint {
    readonly home = new Vector3();
    readonly rest = new Quaternion();
    readonly at = new Vector3();
    readonly turn = new Quaternion();
    readonly world = new Quaternion();
    /** Annulla l'orientamento a riposo dell'asse dell'osso. */
    private readonly back = new Quaternion();
    length = 0.03;

    constructor(readonly bone: Bone, readonly parent: Joint | null) {
        bone.getWorldPosition(this.home);
        bone.getWorldQuaternion(this.rest);
        this.at.copy(this.home);
        frame(Y.set(0, 1, 0).applyQuaternion(this.rest).clone(), SIDE, this.back).invert();
        if (parent && parent.length === 0.03) parent.length = this.home.distanceTo(parent.home);
    }

    /** Si aggancia al genitore così com'è girato adesso. */
    place(): Vector3 {
        const p = this.parent!;
        return this.at.copy(this.home).sub(p.home).applyQuaternion(p.turn).add(p.at);
    }

    aim(dir: Vector3, side: Vector3): void {
        frame(dir, side, this.turn).multiply(this.back);
    }

    /** Scrive sull'osso la rotazione rispetto al genitore. */
    write(): void {
        this.world.copy(this.turn).multiply(this.rest);
        if (this.parent) this.bone.quaternion.copy(this.parent.world).invert().multiply(this.world);
        else {
            this.bone.quaternion.copy(this.world);
            this.bone.position.copy(this.at);
        }
    }
}

interface Leg {
    front: boolean;
    side: number;
    chain: Joint[];
    /** Dove sta il piede nello spazio della gatta, e da dove è partito l'ultimo passo. */
    x: number;
    z: number;
    fromX: number;
    fromZ: number;
    planted: boolean;
    lift: number;
}

const e = new Euler(), q = new Quaternion(), a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), n = new Vector3(), target = new Vector3();
const spin = (pitch: number, yaw = 0, roll = 0, out = q): Quaternion => out.setFromEuler(e.set(pitch, yaw, roll, 'YXZ'));

export type Act = 'zampata' | 'miagola' | 'annusa' | 'stira' | 'sbadiglia' | 'lava' | 'dondola' | 'spavento' | 'rotola';
/** Quanto dura ogni gesto se non lo si dice. */
const LONG: Record<Act, number> = { zampata: 0.5, miagola: 0.9, annusa: 1.8, stira: 2.6, sbadiglia: 2, lava: 3.2, dondola: 1.3, spavento: 0.8, rotola: 2.8 };

export interface Look {
    /** Il manto dipinto sulle stesse UV, in sRGB e senza capovolgerlo (`flipY = false`). Senza, è il nero di Kira. */
    coat?: Texture;
    /** Iride: al centro e al bordo. */
    eyes?: [string, string];
    /** Palpebre, del colore del pelo attorno: a destra e a sinistra. */
    lids?: [string, string];
    size?: number;
}

/** Una gatta: il modello vero, mosso a ogni fotogramma dalle ossa. Il muso guarda +z, l'origine è a terra sotto il corpo. */
export class Cat extends Group {
    /** Se il gioco sa che è acquattata lo dice qui; altrimenti lo si deduce dalla velocità. */
    crouching: boolean | null = null;
    /** Secondi da ferma prima di sedersi. */
    patience = 3.5;
    /** Il gesto in corso. */
    acting: Act | null = null;
    /** Da 0 a 1: acciambellata a terra, il muso verso la coda. */
    curl = 0;
    sleeping = false;
    /** Punto del mondo da guardare; senza, si guarda attorno da sola. */
    gazeAt: Vector3 | null = null;
    /** Ciò che vi si aggancia resta tra i denti. */
    readonly mouth = new Object3D();
    private actTime = 0;
    private actLong = 1;
    private lie = 0;
    private readonly heard = { yaw: 0, age: 9 };
    private readonly model: Object3D;
    private readonly joints: Joint[] = [];
    private readonly j: Record<string, Joint> = {};
    private readonly legs: Leg[] = [];
    private readonly tail: Joint[] = [];
    private readonly lid = uniform(0);
    private phase = 0;
    private still = 0;
    private sit = 0;
    private crouch = 0;
    private air = 0;
    private drop = 0;
    private dropSpeed = 0;
    private wasGrounded = true;
    private falling = 0;
    private heading = 0;
    private turning = 0;
    private swish = 0;
    /** Di quanto il corpo è girato e avanzato in questo fotogramma, nel suo stesso spazio: i piedi appoggiati fanno il contrario. */
    private readonly moved = { turn: 0, x: 0, z: 0 };
    /** Per le prove: se la zampa (anteriori sinistra e destra, posteriori sinistra e destra) sta appoggiando. */
    planted(leg: number): boolean {
        return this.legs[leg]!.planted && this.air < 0.05;
    }

    private readonly reach = { amount: 0, at: new Vector3() };
    private readonly gaze = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, wait: 1 };
    private readonly ears = { wait: 2, side: 0, left: 0 };
    private blink = 3;
    private tailSide = Math.random() < 0.5 ? 1 : -1;

    static async load(_tex: Textures, look: Look = {}): Promise<Cat> {
        const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kira.glb`);
        return new Cat(gltf.scene, look);
    }

    private constructor(model: Object3D, look: Look) {
        super();
        this.model = model;
        this.scale.setScalar(look.size ?? 1);
        model.updateMatrixWorld(true);
        const grow = (bone: Bone, parent: Joint | null): void => {
            const joint = new Joint(bone, parent);
            this.joints.push(joint);
            this.j[bone.name] = joint;
            for (const child of bone.children) if ((child as Bone).isBone) grow(child as Bone, joint);
        };
        grow(model.getObjectByName('hips') as Bone, null);
        for (let i = 1; this.j[`tail${i}`]; i++) this.tail.push(this.j[`tail${i}`]!);
        for (const front of [true, false]) {
            for (const [name, side] of [['L', 1], ['R', -1]] as const) {
                const chain = (front ? ['scapula', 'arm', 'forearm', 'hand', 'fingers'] : ['thigh', 'shin', 'foot', 'toes']).map((part) => this.j[part + name]!);
                const foot = chain.at(-1)!.home;
                this.legs.push({ front, side, chain, x: foot.x, z: foot.z, fromX: foot.x, fromZ: foot.z, planted: true, lift: 0 });
            }
        }
        const coats: [SkinnedMesh, Texture][] = [];
        model.traverse((part) => {
            const mesh = part as SkinnedMesh;
            if (!mesh.isSkinnedMesh) return;
            const given = mesh.material as MeshStandardMaterial;
            const coat = look.coat ?? given.map!;
            mesh.material = given.name === 'ambra' ? this.eyes(look.eyes ?? ['#f0b545', '#a25a12'], look.lids ?? ['#1a1c22', '#1a1c22']) : fur(coat, !look.coat, 0);
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.frustumCulled = false; // le ossa la portano fuori dalla scatola calcolata a riposo
            if (given.name !== 'ambra' && pelt.layers > 0) coats.push([mesh, coat]);
        });
        for (const [mesh, coat] of coats) mesh.parent!.add(shells(mesh, fur(coat, !look.coat, pelt.layers)));
        this.j.head!.bone.add(whiskers(this.j.head!.bone, look.coat ? '#e9e5dc' : '#7c8496'));
        model.add(this.mouth);
        this.add(model);
    }

    /** Quota degli occhi nel mondo, comunque sia messa. */
    eyeLevel(): number {
        return this.position.y + (this.j.head!.at.y + 0.017) * this.scale.y;
    }

    /** Comincia un gesto; quello in corso si interrompe. */
    act(name: Act, seconds = LONG[name]): void {
        this.acting = name;
        this.actTime = 0;
        this.actLong = seconds;
    }

    /** Un suono da quella parte: le orecchie ci vanno subito, la testa un attimo dopo. */
    hear(at: Vector3): void {
        this.heard.yaw = clamp(this.bearing(at).yaw, -1.5, 1.5);
        this.heard.age = 0;
    }

    /** Dove sta un punto del mondo rispetto al muso. */
    private bearing(at: Vector3): { yaw: number; pitch: number } {
        a.copy(at).sub(this.position).applyQuaternion(q.copy(this.quaternion).invert()).divideScalar(this.scale.x).sub(this.j.head!.at);
        return { yaw: Math.atan2(a.x, a.z), pitch: -Math.atan2(a.y, Math.hypot(a.x, a.z)) };
    }

    /**
     * Occhi da film: iride raggiata più chiara in basso, anello scuro al bordo, pupilla tonda che di giorno si stringe appena,
     * il tutto un po' sotto la cornea (guardando di lato scivola), due riflessi netti e la palpebra con la sua riga scura.
     */
    private eyes([inner, outer]: [string, string], [right, left]: [string, string]): PaintMaterial {
        const eye = new PaintMaterial();
        const p = vec2(uv().x, uv().y.oneMinus()).sub(0.5).mul(2).toVar() as V2; // nel file le UV hanno la v capovolta
        // Lo sguardo di chi osserva nel piano dell'occhio: serve a spostare ciò che sta sotto la cornea
        const dp1 = dFdx(positionView), dp2 = dFdy(positionView), du1 = dFdx(p), du2 = dFdy(p);
        const a1 = cross(dp2, normalView), a2 = cross(normalView, dp1);
        const t = a1.mul(du1.x).add(a2.mul(du2.x)), bt = a1.mul(du1.y).add(a2.mul(du2.y));
        const scale = max(dot(t, t), dot(bt, bt)).max(1e-12).inverseSqrt();
        const lean = vec2(dot(positionViewDirection, t), dot(positionViewDirection, bt)).mul(scale).div(dot(positionViewDirection, normalView).max(0.4)) as V2;
        const q = p.sub(lean.mul(0.16)).toVar() as V2, r = q.length() as F;
        const IRIS = 0.8, day = mood.night.oneMinus() as F;
        const pupil = smoothstep(1.06, 0.9, vec2(q.x.div(mix(0.52, 0.42, day)), q.y.div(mix(0.54, 0.5, day))).length()) as F;
        // Raggi: fibre chiare e scure dal centro al bordo
        const rays = mx_noise_float(vec3(q.div(r.max(0.01)).mul(7), r.mul(1.5))).mul(0.5).add(mx_noise_float(vec3(q.div(r.max(0.01)).mul(19), r.mul(2.5))).mul(0.3)) as F;
        const bowl = smoothstep(0.75, -0.55, q.y) as F; // la luce entra dall'alto e accende la metà bassa
        let iris: V3 = mix(color(inner), color(outer), smoothstep(0.3, IRIS, r).mul(0.85).add(rays.mul(0.28))) as V3;
        iris = iris.mul(bowl.mul(0.95).add(0.4)).mul(rays.mul(0.22).add(1)).add(color(inner).mul(smoothstep(0.62, 0.42, r).mul(smoothstep(0.42, 0.5, r)).mul(0.25))) as V3;
        const dark = color('#07060a');
        const ring = smoothstep(IRIS - 0.2, IRIS, r).mul(0.9).add(smoothstep(IRIS - 0.45, IRIS, r).mul(0.25)) as F;
        let open: V3 = mix(mix(iris, dark, saturate(ring)), dark, pupil) as V3;
        // Palpebra: scende ad arco, lascia un'ombra sull'iride e una riga scura sul bordo; chiusa del tutto resta la riga, in basso
        const edge = mix(0.52, -0.52, this.lid).sub(p.x.mul(p.x).mul(0.3)) as F;
        const over = p.y.sub(edge) as F, shut = smoothstep(-0.03, 0.03, over) as F;
        open = open.mul(smoothstep(-0.02, -0.34, over).mul(0.6).add(0.4)) as V3;
        open = mix(open, dark, smoothstep(0.75, 1, this.lid)) as V3;
        const liner = smoothstep(0.1, 0.02, over.sub(0.01).abs()) as F;
        // Anche la palpebra ha il suo pelo corto, e verso il bordo dell'occhio affonda nell'ombra
        const down = texture(tufts(), positionGeometry.xy.mul(vec2(1, 0.45)).div(0.03)), nap = down.r.mul(0.5).add(down.b.mul(0.2)).add(0.5).mul(smoothstep(1.15, 0.45, p.length()).mul(0.5).add(0.5));
        const skin = mix(mix(color(right), color(left), step(0, positionGeometry.x)).mul(nap), dark, liner.mul(0.85));
        eye.colorNode = mix(open, skin, shut);
        // Cornea: lucida dove l'occhio è aperto, e rimanda cielo e sole
        eye.roughNode = mix(float(0.09), float(0.7), shut) as F;
        eye.shineNode = float(0.05) as F;
        const spark = (x: number, y: number, size: number): F => smoothstep(size, size * 0.72, p.sub(vec2(x, y)).sub(lean.mul(0.05)).length()) as F;
        const light = mood.power.mul(0.16).add(mood.ambient.mul(0.5)) as F;
        const glints = spark(-0.25, 0.3, 0.17).add(spark(0.2, -0.27, 0.075).mul(0.55)).mul(light);
        eye.emissiveNode = mix(open.mul(mix(0.1, 0.34, mood.night)).add(vec3(1, 0.98, 0.95).mul(glints)), vec3(0), shut);
        return eye;
    }

    update(dt: number, walker: Walker, time: number): void {
        this.position.copy(walker.position);
        this.rotation.set(-walker.pitch, walker.heading, walker.roll, 'YXZ');
        // Una gatta più piccola fa passi più corti: tutto ciò che segue ragiona nella sua misura
        const size = this.scale.x, speed = Math.hypot(walker.velocity.x, walker.velocity.z) / size, grounded = walker.grounded;
        const j = this.j;

        // Gesti: ognuno sale, tiene e scende lungo la propria durata
        const act = this.acting;
        if (act) this.actTime += dt;
        const u = act ? this.actTime / this.actLong : 0;
        if (u >= 1) this.acting = null;
        const during = (name: Act, rise: number, fall: number): number => (act === name && u < 1 ? smooth(0, rise, u) * smooth(1, 1 - fall, u) : 0);
        const paw = during('zampata', 0.3, 0.3), meow = during('miagola', 0.25, 0.35), sniff = during('annusa', 0.2, 0.2), stretch = during('stira', 0.3, 0.3);
        const yawn = during('sbadiglia', 0.35, 0.3), wash = during('lava', 0.2, 0.2), wiggle = during('dondola', 0.15, 0.15), fright = during('spavento', 0.12, 0.5);
        const over = during('rotola', 0.25, 0.25);
        this.lie = ease(this.lie, this.curl, 3.2, dt);
        const lie = smooth(0, 1, this.lie);

        // Stati: da ferma dopo un po' si siede; piano va acquattata; in aria raccoglie le zampe
        this.still = grounded && speed < 0.05 ? this.still + dt : 0;
        const low = (this.crouching ?? (grounded && speed > 0.08 && speed < 0.66)) || wiggle > 0;
        this.crouch = ease(this.crouch, low ? 1 : 0, 6, dt);
        const wantsSit = (this.still > this.patience || act === 'lava') && !low && Math.abs(walker.pitch) < 0.3;
        this.sit = clamp(this.sit + (wantsSit ? dt / (act === 'lava' ? 0.5 : 1.1) : -dt / 0.28), 0, 1);
        this.air = ease(this.air, grounded ? 0 : 1, grounded ? 14 : 9, dt);
        // Pancia all'aria le zampe si raccolgono come in volo
        const sit = smooth(0, 1, this.sit) * (1 - lie) * (1 - over), crouch = this.crouch * (1 - sit) * (1 - lie), air = Math.max(this.air, over);

        // Atterraggio: il corpo cede e torna su
        if (grounded && !this.wasGrounded) this.dropSpeed -= clamp(-this.falling, 0, 6) * 0.13;
        if (!grounded) this.falling = walker.velocity.y;
        this.wasGrounded = grounded;
        this.dropSpeed += (-190 * this.drop - 17 * this.dropSpeed) * dt;
        this.drop = clamp(this.drop + this.dropSpeed * dt, -0.05, 0.02);

        let turn = walker.heading - this.heading;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        this.heading = walker.heading;
        const sin = Math.sin(walker.heading), cos = Math.cos(walker.heading);
        this.moved.turn = turn;
        this.moved.x = ((walker.velocity.x * cos - walker.velocity.z * sin) * dt) / size;
        this.moved.z = ((walker.velocity.x * sin + walker.velocity.z * cos) * dt) / size;
        this.turning = ease(this.turning, dt > 0 ? clamp(turn / dt, -8, 8) : 0, 8, dt);
        const bend = clamp(this.turning * 0.07, -0.4, 0.4);

        // Passo: la cadenza segue la velocità vera, così il piede che appoggia resta dov'è
        const beat = table(GAIT.beat, speed), duty = table(GAIT.duty, speed);
        const stride = (duty * speed) / beat;
        this.phase = (this.phase + beat * dt) % 1;
        const gallop = smooth(2.4, 4, speed), moving = smooth(0.05, 0.5, speed);
        const cycle = this.phase * TAU;
        const flex = gallop * 0.22 * Math.cos(cycle - 0.92 * TAU) * (1 - air) + fright * 0.4;

        // Tronco
        // Più lungo è il passo, più il corpo si abbassa: quanto serve perché le anteriori arrivino a terra
        const arm = j.armL!, long = arm.length + j.forearmL!.length, tall = arm.home.y - j.handL!.home.y, half = Math.max(0, stride / 2 - 0.006);
        const sink = clamp(tall - Math.sqrt(Math.max(long * long * 0.98 - half * half, 0.0016)), 0, lerp(0.028, 0.01, gallop)) + crouch * 0.03 - this.drop;
        const breath = Math.sin(time * (sit > 0.5 ? 4.2 : 5.4));
        const trot = smooth(1.4, 2.4, speed) * (1 - gallop);
        const bob = moving * (1 - gallop) * (0.0022 + trot * 0.005) * Math.sin(cycle * 2 + 0.6) + gallop * (0.004 + 0.006 * Math.sin(cycle - 0.815 * TAU)) + breath * 0.0006;
        const rise = clamp(walker.velocity.y / 3.2, -1, 1);
        // Al galoppo, quando la schiena si distende, il treno anteriore scende sulle zampe che stanno appoggiando
        const pitch = crouch * 0.05 + stretch * 0.36 + air * rise * -0.42 + gallop * 0.05 * Math.sin(cycle - 0.2 * TAU) + Math.max(-flex, 0) * 0.5;
        const roll = clamp(-this.turning * speed * 0.016, -0.22, 0.22);
        const hips = j.hips!;
        const sway = Math.sin(time * 15) * wiggle, hop = Math.sin(Math.PI * clamp(u * 1.7, 0, 1)) * (act === 'spavento' ? 0.05 : 0);
        hips.at.set(Math.sin(time * 0.7) * 0.0015 * (1 - moving) + sway * 0.006, hips.home.y - sink + bob + hop + stretch * 0.01, hips.home.z);
        hips.at.lerp(a.set(0, 0.07, hips.home.z - 0.01), sit);
        // Acciambellata: la pancia a terra e la schiena piegata di lato fino a portare il muso verso la coda
        hips.at.lerp(a.set(0, 0.072 + breath * 0.0012, hips.home.z), lie);
        spin((pitch - flex - sit * 1.02) * (1 - lie), -bend * 0.5 + sway * 0.1 - lie * COIL.hips, roll, hips.turn);
        const spine = [j.spine1!, j.spine2!, j.chest!];
        // In distensione il petto si alza poco: sono le anteriori a toccare terra, e la groppa non deve restare più alta delle spalle
        const lifted = flex < 0 ? flex * 0.3 : flex;
        const arch = [0.84, 0.6, 0.36], curve = [0.4, -0.35, -1], lean = [-0.15, 0.25, 0.6], bow = [0.1, 0.3, 0.62];
        for (const [i, bone] of spine.entries()) {
            bone.place();
            spin((pitch - (i === 2 ? lifted : flex) * curve[i]! - sit * arch[i]! - breath * 0.006 * i) * (1 - lie) + lie * bow[i]!, bend * lean[i]! + lie * COIL.spine[i]!, roll * (1 - i * 0.2), bone.turn);
        }
        const chest = j.chest!;

        // Collo e testa: la testa resta a livello qualunque cosa faccia il tronco
        this.look(dt, speed, sit, lie);
        const lick = Math.sin(time * 9) * wash;
        const reachDown = crouch * 0.42 + moving * (1 - crouch) * 0.14 + gallop * 0.2 - sit * 0.12 + air * 0.15 * (1 - over) + sniff * 0.95 + wash * 0.25 + lie * 0.75 - yawn * 0.15 - stretch * 0.25 - meow * 0.1;
        const nod = sniff * (0.3 + Math.sin(time * 17) * 0.03) + wash * 0.45 + lick * 0.07 - meow * 0.22 - yawn * 0.4 + lie * 0.3;
        spin(this.gaze.pitch * (1 - lie) + crouch * 0.08 + gallop * 0.1 - air * rise * 0.2 + nod, this.gaze.yaw + bend * 0.9 + sniff * Math.sin(time * 2.3) * 0.25 - wash * 0.3 + lie * COIL.head, roll * 0.3, j.head!.turn);
        for (const [bone, share] of [[j.neck1!, 0.3], [j.neck2!, 0.68]] as const) {
            bone.place();
            bone.turn.copy(chest.turn).slerp(j.head!.turn, share).premultiply(spin(reachDown * (share < 0.5 ? 1 : 0.55)));
        }
        j.head!.place();
        // Mandibola e bocca
        j.jaw!.place();
        j.jaw!.turn.copy(j.head!.turn).multiply(spin(meow * 0.42 + yawn * 0.85));
        this.mouth.position.set(0, -0.0105, 0.076).applyQuaternion(j.head!.turn).add(j.head!.at);
        this.mouth.quaternion.copy(j.head!.turn);
        this.twitch(dt);
        const flat = gallop * 0.4 + crouch * 0.25 + air * 0.3 * (1 - over) + fright + yawn * 0.5 + lie * 0.2;
        // Verso un suono: prima le orecchie, poi la testa le raggiunge e loro tornano dritte
        this.heard.age += dt;
        const pricked = clamp(this.heard.yaw - this.gaze.yaw, -0.8, 0.8) * smooth(0, 0.1, this.heard.age) * (1 - smooth(1.4, 2, this.heard.age));
        for (const [ear, side] of [[j.earL!, 1], [j.earR!, -1]] as const) {
            ear.place();
            const flick = this.ears.side === side ? this.ears.left : 0;
            ear.turn.copy(j.head!.turn).multiply(spin(-flat * 0.8 - flick * 0.15, side * (flat * 0.5 + flick * 0.55) + pricked, -side * flat * 0.3));
        }

        // Zampe
        // La zampa destra davanti: un colpo in avanti, oppure su fino al muso per lavarsi
        const reach = this.reach;
        reach.amount = Math.max(paw, wash);
        if (paw) reach.at.set(-0.02, 0.03 + 0.07 * Math.sin(Math.PI * u), this.legs[1]!.chain.at(-1)!.home.z + 0.03 + 0.085 * smooth(0.1, 0.7, u));
        else if (wash) reach.at.set(-0.004, -0.04 + lick * 0.006, 0.05).applyQuaternion(j.head!.turn).add(j.head!.at);
        for (const [i, leg] of this.legs.entries()) this.step(leg, i, dt, speed, stride, duty, gallop, sit, crouch, air, rise * (1 - over), lie, stretch);

        this.wag(dt, time, speed, sit, crouch, air * (1 - over), gallop, flex, lie, fright + stretch * 0.6, sway);
        // Coda gonfia dallo spavento
        this.tail[0]!.bone.scale.set(1 + fright * 0.9, 1, 1 + fright * 0.9);
        this.wink(dt, Math.max(sit * 0.16, lie * 0.35, meow * 0.4, yawn, wash * 0.3, this.sleeping ? 1 : 0) * (1 - fright));
        for (const joint of this.joints) joint.write();

        // Pancia all'aria: tutto il corpo gira attorno alla propria lunghezza e si posa sulla schiena
        const turned = over * Math.PI + Math.sin(time * 5) * 0.3 * over, middle = 0.12;
        this.model.rotation.z = turned;
        this.model.position.set(middle * Math.sin(turned), middle * (1 - Math.cos(turned)) - over * 0.065, 0);
    }

    /** Un piede: appoggiato resta fermo sul terreno, sollevato va verso il prossimo appoggio. Poi le ossa lo raggiungono. */
    private step(leg: Leg, index: number, dt: number, speed: number, stride: number, duty: number, gallop: number, sit: number, crouch: number, air: number, rise: number, lie: number, stretch: number): void {
        const { front, side, chain } = leg;
        const order = GAIT.order.map((row) => row[index]!);
        const p = (this.phase + table(order, speed)) % 1;
        const foot = chain.at(-1)!, track = lerp(1, 0.72, smooth(0.2, 1.2, speed) * (1 - gallop));
        const landX = foot.home.x * track, landZ = foot.home.z + stride / 2 + gallop * (front ? 0.012 : 0.03) + crouch * (front ? 0 : 0.012);
        if (p < duty) {
            // Appoggiato: resta dov'è sul terreno, quindi nello spazio della gatta arretra e ruota al contrario
            leg.planted = true;
            const { turn, x, z } = this.moved, s = Math.sin(turn), k = Math.cos(turn);
            [leg.x, leg.z] = [leg.x * k - leg.z * s - x, leg.x * s + leg.z * k - z];
            leg.lift = 0;
        } else {
            if (leg.planted) [leg.fromX, leg.fromZ] = [leg.x, leg.z];
            leg.planted = false;
            const u = (p - duty) / (1 - duty), far = Math.hypot(landX - leg.fromX, landZ - leg.fromZ), t = smooth(0, 1, u);
            leg.x = lerp(leg.fromX, landX, t);
            leg.z = lerp(leg.fromZ, landZ, t);
            leg.lift = Math.sin(Math.PI * Math.pow(u, 0.85)) * table(GAIT.lift, speed) * clamp(far / 0.03, 0, 1) * (front ? 1 : 0.85);
        }
        if (air > 0.5 || sit > 0.5) {
            leg.x = ease(leg.x, foot.home.x, 8, dt);
            leg.z = ease(leg.z, foot.home.z, 8, dt);
        }
        const root = chain[front ? 1 : 0]!, body = front ? this.j.chest! : this.j.hips!;
        if (front) {
            const scapula = chain[0]!;
            scapula.place();
            scapula.turn.copy(body.turn).multiply(spin(-clamp((leg.z - foot.home.z) * 4.5, -0.55, 0.55) * (1 - sit)));
        }
        root.place();

        // Dove va il perno delle dita
        target.set(leg.x, FLOOR + leg.lift, leg.z + (front ? stretch * 0.05 : 0));
        if (front) target.lerp(a.set(side * 0.014, FLOOR, root.at.z - 0.004), sit);
        else target.lerp(a.set(side * 0.026, FLOOR, root.at.z + 0.058), sit);
        // Acciambellata le tiene raccolte sotto di sé
        a.set(side * 0.02, 0, front ? 0.015 : 0.05).applyQuaternion(body.turn).add(root.at).setY(FLOOR);
        target.lerp(a, lie);
        // In volo: salendo le anteriori si raccolgono e le posteriori spingono, scendendo il contrario
        const up = Math.max(rise, 0), down = Math.max(-rise, 0);
        if (front) a.set(side * 0.02, -0.085 - down * 0.03 + up * 0.012, 0.035 + down * 0.035 + up * 0.02).applyQuaternion(body.turn).add(root.at);
        else a.set(side * 0.024, -0.105 - up * 0.045, 0.01 - up * 0.075 + down * 0.035).applyQuaternion(body.turn).add(root.at);
        target.lerp(a, air);
        const reaching = index === 1 ? this.reach.amount : 0;
        target.lerp(this.reach.at, reaching);

        // Metacarpo e metatarso: a terra quasi verticali, sollevati si piegano indietro, da seduta il posteriore si stende a terra
        const raised = Math.max(clamp(leg.lift / 0.03, 0, 1) * (1 - air) + air * (front ? 0.5 + up * 0.5 : 0.25 + down * 0.4), reaching * 0.7);
        const hand = chain.at(-2)!, lean = front ? lerp(lerp(0.37, -0.75, raised), 1.3, lie) : lerp(lerp(0.22, -0.45, raised), 1.52, Math.max(sit, lie));
        const twist = lie * (front ? COIL.spine[2]! : -COIL.hips);
        c.set(0, -Math.cos(lean), Math.sin(lean)).applyAxisAngle(UP, twist);
        a.copy(target).addScaledVector(c, -hand.length); // polso o garretto
        // Gomito indietro, ginocchio avanti (e in fuori da seduta)
        const upper = chain[front ? 1 : 0]!, lower = chain[front ? 2 : 1]!;
        if (front) b.set(side * -0.05, 0.15, -1);
        else b.set(side * (0.06 + sit * 0.02), sit * 0.7, 1);
        b.applyQuaternion(body.turn);
        d.copy(a).sub(root.at);
        const far = clamp(d.length(), 0.02, (upper.length + lower.length) * 0.998);
        d.normalize();
        b.addScaledVector(d, -b.dot(d)).normalize();
        const along = (upper.length ** 2 - lower.length ** 2 + far * far) / (2 * far);
        const out = Math.sqrt(Math.max(upper.length ** 2 - along * along, 0));
        n.crossVectors(d, b).multiplyScalar(front ? 1 : -1);
        a.copy(d).multiplyScalar(far).add(root.at); // dove arriva davvero
        b.multiplyScalar(out).addScaledVector(d, along); // dalla radice al gomito o al ginocchio
        upper.aim(b, n);
        lower.place();
        lower.aim(d.copy(a).sub(lower.at), n);
        hand.place();
        hand.aim(c, n);
        foot.place();
        // Le dita restano piatte a terra; sollevate pendono
        const droop = 0.33 + raised * 0.9;
        foot.aim(c.set(0, -Math.sin(droop), Math.cos(droop)).applyAxisAngle(UP, twist), n);
    }

    /** Sguardo: da ferma si guarda attorno, in movimento guarda dove va. */
    private look(dt: number, speed: number, sit: number, lie: number): void {
        const g = this.gaze;
        g.wait -= dt;
        if (this.gazeAt) {
            const { yaw, pitch } = this.bearing(this.gazeAt);
            g.toYaw = clamp(yaw, -1.25, 1.25);
            g.toPitch = clamp(pitch, -0.6, 0.6);
            g.wait = 0.4;
        } else if (this.heard.age > 0.28 && this.heard.age < 1.5) {
            g.toYaw = clamp(this.heard.yaw, -1.25, 1.25) * 0.85;
            g.wait = 0.8;
        } else if (lie > 0.3 || this.sleeping) {
            g.toYaw = g.toPitch = 0;
        } else if (speed > 0.3) {
            g.toYaw = 0;
            g.toPitch = 0;
            g.wait = between(0.6, 1.6);
        } else if (g.wait < 0) {
            g.wait = between(1.2, 4.5);
            const wide = Math.random() < 0.3;
            g.toYaw = between(-1, 1) * (wide ? 1.05 : 0.4);
            g.toPitch = between(-0.3, 0.16) - sit * 0.08;
        }
        g.yaw = ease(g.yaw, g.toYaw, 7, dt);
        g.pitch = ease(g.pitch, g.toPitch, 7, dt);
    }

    private twitch(dt: number): void {
        const t = this.ears;
        t.wait -= dt;
        if (t.wait < 0) {
            t.wait = between(1.5, 6);
            t.side = Math.random() < 0.5 ? 1 : -1;
            t.left = 1;
        }
        t.left = ease(t.left, 0, 9, dt);
    }

    /** @param low quanto le palpebre restano abbassate anche senza battere le ciglia */
    private wink(dt: number, low: number): void {
        this.blink -= dt;
        if (this.blink < -0.16) this.blink = between(2.5, 7);
        this.lid.value = Math.max(this.blink < 0 ? Math.sin((-this.blink / 0.16) * Math.PI) : 0, low);
    }

    /** Coda: pende da ferma, si alza al passo, fila dritta in corsa, si avvolge a terra da seduta. */
    private wag(dt: number, time: number, speed: number, sit: number, crouch: number, air: number, gallop: number, flex: number, lie: number, up: number, sway: number): void {
        const walk = smooth(0.1, 0.7, speed) * (1 - gallop) * (1 - crouch);
        const stand = clamp(1 - walk - gallop - crouch, 0, 1) * (1 - sit) * (1 - lie);
        this.swish = ease(this.swish, clamp(-this.turning * 0.16, -0.6, 0.6), 5, dt);
        const hips = this.j.hips!.turn;
        // Inclinazione alla base e in punta per ogni stato (radianti sopra l'orizzonte)
        const root = stand * -0.95 + walk * 0.3 + gallop * 0.08 + crouch * -0.4 + sit * -0.5 + air * 0.5 - flex * 0.5 + up * 1.3 - lie * 0.6;
        const tip = stand * 0.1 + walk * 1.0 + gallop * 0.25 + crouch * -0.05 + sit * 0.1 + air * 0.6;
        const lively = stand * 0.22 + walk * 0.2 + gallop * 0.06 + crouch * 0.1 + sit * 0.05;
        for (const [i, bone] of this.tail.entries()) {
            const t = i / (this.tail.length - 1);
            bone.place();
            const pitch = lerp(root, tip, Math.pow(t, 1.3)) + Math.sin(time * 2.1 - t * 2.4) * 0.05 * t;
            const yaw = (Math.sin(time * 1.3 - t * 2.6) * lively + this.swish * 1.4 - sway * 0.5) * t + sit * this.tailSide * (Math.min(1, t * 3) * 2.1 + 0.7 * t) + Math.sin(time * 3.4) * sit * 0.25 * t * t
                + lie * (Math.min(1, t * 2.5) * 1.5 + 1.3 * t);
            c.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
            if (i === 0) c.applyQuaternion(q.identity().slerp(hips, 0.5 * (1 - sit)));
            // Non entra nel terreno: ci si posa sopra
            const low = (0.011 - bone.at.y) / bone.length;
            if (c.y < low) {
                const flat = Math.hypot(c.x, c.z) || 1, keep = Math.sqrt(Math.max(1 - low * low, 0)) / flat;
                c.set(c.x * keep, clamp(low, -1, 1), c.z * keep);
            }
            bone.aim(c, SIDE);
        }
        if (sit < 0.01 && Math.random() < dt * 0.05) this.tailSide = -this.tailSide;
    }
}

/** Ciuffi: in rosso quanto è alto il pelo in ogni punto (ogni pelo una punta), in verde le ciocche larghe, in blu una tinta per pelo. Si ripete senza giunte. */
let tuftsMap: DataTexture | null = null;
function tufts(): DataTexture {
    if (tuftsMap) return tuftsMap;
    const side = 512, cells = 44, data = new Uint8Array(side * side * 4);
    let seed = 20261227;
    const random = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const hairs = Array.from({ length: cells * cells }, () => ({ x: 0.15 + random() * 0.7, y: 0.15 + random() * 0.7, tall: 0.5 + 0.5 * Math.sqrt(random()), tone: random() }));
    const lumps = Array.from({ length: 64 }, () => random());
    const lump = (x: number, y: number): number => {
        const fx = Math.floor(x), fy = Math.floor(y), tx = smooth(0, 1, x - fx), ty = smooth(0, 1, y - fy), at = (i: number, k: number): number => lumps[(((k % 8) + 8) % 8) * 8 + (((i % 8) + 8) % 8)]!;
        return lerp(lerp(at(fx, fy), at(fx + 1, fy), tx), lerp(at(fx, fy + 1), at(fx + 1, fy + 1), tx), ty);
    };
    for (let v = 0; v < side; v++) {
        for (let u = 0; u < side; u++) {
            const x = ((u + 0.5) / side) * cells, y = ((v + 0.5) / side) * cells, cx = Math.floor(x), cy = Math.floor(y);
            let tall = 0, tone = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const hair = hairs[((cy + dy + cells) % cells) * cells + ((cx + dx + cells) % cells)]!;
                    // Largo alla radice, a punta in cima
                    const h = hair.tall * (1 - Math.pow(Math.hypot(cx + dx + hair.x - x, cy + dy + hair.y - y) / 0.78, 1.4));
                    if (h > tall) [tall, tone] = [h, hair.tone];
                }
            }
            data.set([tall * 255, lump((x / cells) * 8, (y / cells) * 8) * 255, tone * 255, 255], (v * side + u) * 4);
        }
    }
    const map = new DataTexture(data, side, side);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return (tuftsMap = map);
}

/**
 * Il manto. Con `layers` a 0 è la pelle dipinta, quella che fa ombra; altrimenti sono gli strati di pelo sopra di essa, in una sola chiamata:
 * ogni copia della pelle si gonfia un po' di più lungo la normale e tiene solo i punti dove un pelo arriva a quell'altezza.
 * Radici scure, punte chiare, e il cielo che disegna il bordo perché una gatta nera non diventi una macchia.
 */
function fur(map: Texture, black: boolean, layers: number): PaintMaterial {
    const coat = new PaintMaterial(layers ? 0.4 : 0.12);
    const long = attribute('_fur', 'float') as F, furry = smoothstep(0.02, 0.14, long) as F;
    // Il sole basso la farebbe virare al bruno: il manto nero restituisce più blu che rosso. Il bianco al sole si brucerebbe: lo si tiene sotto
    const paint = texture(map, uv()).rgb.mul(black ? vec3(1.15, 1.3, 1.6) : vec3(0.84)) as V3;
    // Il valore assoluto: una piega vista da dentro non deve accendersi come un bordo
    const edge = saturate(normalView.dot(positionViewDirection).abs().oneMinus());
    const sky = mood.shade.mul(mood.ambient).mul(normalWorldGeometry.y.mul(0.5).add(0.62));
    // Solo sul bordo rivolto al sole resta un filo caldo
    const toward = saturate(normalWorldGeometry.dot(mood.toSun)).mul(edge.pow(3)).mul(mood.power).mul(0.035);
    // Sul manto chiaro il bordo c'è già: basta un velo
    const rim = sky.mul(edge.pow(2.4).mul(0.22).add(edge.pow(6).mul(0.3))).add(mood.sun.mul(toward)).mul(black ? 1 : 0.3) as V3;
    if (!layers) {
        coat.side = DoubleSide; // dove la pelle si ripiega (ascella, anca) non deve aprirsi un buco
        // Sotto il pelo la pelle è in ombra; naso e cuscinetti, nudi, sono lucidi
        coat.colorNode = pelt.layers ? paint.mul(mix(1, black ? 0.6 : 0.78, furry)) : paint;
        coat.roughNode = mix(float(0.32), float(0.86), furry) as F;
        coat.emissiveNode = pelt.layers ? rim.mul(furry.oneMinus().mul(0.7).add(0.3)) : rim;
        return coat;
    }
    // A che altezza del pelo sta questo strato: da poco sopra la pelle (0) alla punta (1)
    const level = float(instanceIndex).add(1).div(layers).toVarying('vFurLevel') as F;
    coat.positionNode = Fn(() => {
        const n = normalize(normalLocal).toVar(), rest = positionGeometry;
        // Ciocche: il pelo non è lungo uguale dappertutto, e la sagoma si sfrangia
        const lock = mx_noise_float(rest.mul(140)).mul(0.22).add(mx_noise_float(rest.mul(47)).mul(0.16)).add(1);
        const away = cameraPosition.distance(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz);
        const reach = long.mul(FUR).mul(lock).mul(smoothstep(FUR_FAR, FUR_FAR * 0.55, away)).toVar();
        // Pettinato verso la coda e tirato giù dal peso, sempre di più verso la punta
        const comb = vec3(0, -0.62, -0.78).toVar();
        const lay = comb.sub(n.mul(dot(comb, n))).mul(level.mul(level).mul(0.6));
        const out = n.mul(level).add(lay).mul(reach).toVar();
        // Anche il fotogramma prima, o l'antialiasing nel tempo crede che il pelo si muova
        positionPrevious.addAssign(out);
        // Lontano gli strati si chiudono in un punto e non costano più nulla da riempire
        return positionLocal.add(out).mul(step(away, FUR_FAR));
    })();
    // I ciuffi stanno sulla pelle a riposo, visti dal lato da cui la pelle guarda di più: così non hanno cuciture
    const facing = normalGeometry.abs(), at = positionGeometry;
    // Allungati nel verso del pelo: verso la coda sul corpo, verso terra su zampe, petto e groppa
    const back = vec2(1 / SLIM, 1), down = vec2(1, 1 / SLIM);
    const flat = select(facing.x.greaterThan(max(facing.y, facing.z)), at.zy.mul(select(at.y.lessThan(0.085), down, back)), select(facing.y.greaterThan(facing.z), at.xz.mul(down), at.xy.mul(down))) as V2;
    const hair = texture(tufts(), flat.div(0.062));
    // Tra uno strato e l'altro: ogni fotogramma sposta un poco la soglia, e l'antialiasing nel tempo ne fa un bordo morbido
    const soft = interleavedGradientNoise(screenCoordinate.xy.add(fract(mood.time.mul(7.13)).mul(61))).sub(0.5).div(layers);
    const tall = hair.r.mul(hair.g.mul(0.9).add(0.5)) as F;
    coat.opacityNode = tall.sub(level).add(soft).add(0.5).mul(step(0.02, long));
    coat.alphaTest = 0.5;
    const tone = hair.b.sub(0.5).mul(black ? 0.35 : 0.14).add(hair.g.sub(0.5).mul(black ? 0.2 : 0.1)).add(1);
    const depth = black ? mix(float(0.55), float(1.7), level.pow(1.3)) : mix(float(0.7), float(1.12), level.pow(1.2));
    // Le punte del pelo nero prendono il colore del cielo
    coat.colorNode = paint.mul(depth).mul(tone).add(black ? vec3(0.012, 0.016, 0.026).mul(level.mul(level)) : vec3(0));
    coat.roughNode = float(0.86);
    coat.shineNode = float(0.03) as F;
    coat.emissiveNode = rim.mul(level.mul(0.75).add(0.25));
    return coat;
}

/** Gli strati di pelo: la stessa pelle sulle stesse ossa, disegnata `pelt.layers` volte in una chiamata. Non fanno ombra: la fa il corpo. */
function shells(skin: SkinnedMesh, material: PaintMaterial): SkinnedMesh {
    const layered = new InstancedBufferGeometry();
    layered.setIndex(skin.geometry.index);
    for (const [name, data] of Object.entries(skin.geometry.attributes)) layered.setAttribute(name, data);
    layered.instanceCount = pelt.layers;
    const shell = new SkinnedMesh(layered, material);
    shell.bind(skin.skeleton, skin.bindMatrix);
    shell.position.copy(skin.position);
    shell.quaternion.copy(skin.quaternion);
    shell.scale.copy(skin.scale);
    shell.frustumCulled = false;
    shell.receiveShadow = true;
    shell.userData.gemella = true; // riflessi e ombre giganti copiano solo la pelle
    return shell;
}

/** Vibrisse e sopracciglia: nastri sottili attaccati alla testa, girati verso chi guarda e mai più stretti di un punto dello schermo. */
function whiskers(head: Bone, tint: string): Mesh {
    const position: number[] = [], along: number[] = [], root: number[] = [], side: number[] = [], index: number[] = [];
    const inverse = head.matrixWorld.clone().invert(), p = new Vector3(), from = new Vector3(), dir = new Vector3();
    const STEPS = 7;
    // Da dove parte (nello spazio della gatta, lato sinistro), verso dove, quanto è lunga e quanto cade
    const LINES: [number[], number[], number, number][] = [
        [[0.0170, 0.1815, 0.1500], [1, 0.16, 0.12], 0.056, 0.016], [[0.0190, 0.1785, 0.1485], [1, 0.02, 0.08], 0.062, 0.018],
        [[0.0185, 0.1755, 0.1485], [1, -0.14, 0.1], 0.058, 0.02], [[0.0160, 0.1728, 0.1500], [1, -0.32, 0.16], 0.046, 0.02],
        [[0.0200, 0.2185, 0.1330], [0.5, 1, 0.25], 0.034, 0.03], [[0.0250, 0.2175, 0.1310], [0.8, 1, 0.15], 0.03, 0.03],
    ];
    for (const mirror of [1, -1]) {
        for (const [at, to, long, sag] of LINES) {
            const first = position.length / 3;
            from.set(at[0]! * mirror, at[1]!, at[2]!);
            dir.set(to[0]! * mirror, to[1]!, to[2]!).normalize();
            for (let i = 0; i <= STEPS; i++) {
                const t = i / STEPS;
                p.copy(from).addScaledVector(dir, long * t).setY(from.y + dir.y * long * t - sag * long * t * t * 4).applyMatrix4(inverse);
                const start = from.clone().applyMatrix4(inverse);
                for (const s of [-1, 1]) {
                    position.push(p.x, p.y, p.z);
                    root.push(start.x, start.y, start.z);
                    along.push(dir.x, dir.y, dir.z);
                    side.push(s * (1 - t * 0.85));
                }
                if (i < STEPS) index.push(first + i * 2, first + i * 2 + 1, first + i * 2 + 2, first + i * 2 + 1, first + i * 2 + 3, first + i * 2 + 2);
            }
        }
    }
    const rotate = new Matrix4().extractRotation(inverse);
    for (let i = 0; i < along.length; i += 3) p.fromArray(along, i).applyMatrix4(rotate).toArray(along, i);
    const lines = new BufferGeometry();
    lines.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    lines.setAttribute('normal', new BufferAttribute(new Float32Array(along), 3));
    lines.setAttribute('root', new BufferAttribute(new Float32Array(root), 3));
    lines.setAttribute('side', new BufferAttribute(new Float32Array(side), 1));
    lines.setIndex(index);
    const material = new MeshBasicNodeMaterial({ side: DoubleSide });
    material.positionNode = Fn(() => {
        const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal).toVar(), away = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.distance(cameraPosition);
        const wide = max(float(0.00022), away.mul(0.00026));
        // Da lontano si accorciano fino a sparire: una riga di un punto lunga tre non è più una vibrissa
        const base = attribute('root', 'vec3'), keep = smoothstep(6, 3.2, away);
        return base.add(positionLocal.sub(base).mul(keep)).add(normalize(cross(normalGeometry, eye)).mul(attribute('side', 'float')).mul(wide).mul(keep));
    })();
    material.colorNode = color(tint).mul(mood.power.mul(0.1).add(mood.ambient.mul(0.38)));
    const mesh = new Mesh(lines, material);
    mesh.frustumCulled = false;
    return mesh;
}
