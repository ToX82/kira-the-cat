import { DoubleSide, Group, Object3D, Quaternion, Vector3, type Bone, type MeshStandardMaterial, type Node, type SkinnedMesh, type Texture } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { cameraViewMatrix, cross, faceDirection, float, mix, normalize, normalView, normalWorldGeometry, positionViewDirection, saturate, smoothstep, step, texture, uv, vec2, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { fromCamera, PaintMaterial } from '../render/paint';
import type { Textures } from '../render/textures';
import type { Near } from './minds';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Ogni animale è un gruppo che si colloca e si aggiorna allo stesso modo. */
export abstract class Animal extends Group {
    abstract update(dt: number, near: Near): void;

    place(x: number, y: number, z: number, yaw = 0): this {
        this.position.set(x, y, z);
        this.rotation.y = yaw;
        return this;
    }
}

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const q = new Quaternion(), v = new Vector3(), w = new Vector3(), u = new Vector3();

/** Un osso visto nello spazio del modello: dove sta il perno, come è girato rispetto al riposo. */
export class Joint {
    readonly home = new Vector3();
    readonly rest = new Quaternion();
    /** Direzione dell'osso a riposo. */
    readonly axis = new Vector3();
    readonly at = new Vector3();
    readonly turn = new Quaternion();
    readonly local = new Quaternion();
    readonly world = new Quaternion();
    readonly children: Joint[] = [];
    length = 0;
    scale = 1;

    constructor(readonly bone: Bone, readonly parent: Joint | null) {
        bone.getWorldPosition(this.home);
        bone.getWorldQuaternion(this.rest);
        this.axis.set(0, 1, 0).applyQuaternion(this.rest).normalize();
        this.at.copy(this.home);
        if (parent) {
            parent.children.push(this);
            if (!parent.length) parent.length = this.home.distanceTo(parent.home);
        }
    }

    /** Dove arriva la punta dell'osso così com'è girato adesso. */
    tip(out: Vector3, length = this.length): Vector3 {
        return out.copy(this.axis).applyQuaternion(this.turn).multiplyScalar(length).add(this.at);
    }
}

/**
 * Scheletro mosso a mano. Le rotazioni si danno negli assi del modello a riposo (x il suo fianco sinistro, y alto, z muso)
 * e si sommano lungo la catena: `bend` positivo abbassa la punta di un osso che guarda avanti.
 */
export class Rig {
    readonly joints: Joint[] = [];
    readonly j: Record<string, Joint> = {};
    readonly root: Joint;

    constructor(readonly model: Object3D, readonly mesh: SkinnedMesh) {
        model.updateMatrixWorld(true);
        const first = mesh.skeleton.bones.find((bone) => !(bone.parent as Bone).isBone)!;
        const grow = (bone: Bone, parent: Joint | null): Joint => {
            const joint = new Joint(bone, parent);
            this.joints.push(joint);
            this.j[bone.name.replace(/^[a-z]+_/, '').replace(/_\d+$/, '')] = joint;
            for (const child of bone.children) if ((child as Bone).isBone) grow(child as Bone, joint);
            return joint;
        };
        this.root = grow(first, null);
        for (const joint of this.joints) if (!joint.length) joint.length = 0.02;
    }

    /** Rotazione di un osso rispetto al genitore: beccheggio (x), imbardata (y), rollio (z), in radianti. */
    bend(name: string, pitch: number, yaw = 0, roll = 0): void {
        const local = this.j[name]!.local;
        local.setFromAxisAngle(Y, yaw);
        if (pitch) local.multiply(q.setFromAxisAngle(X, pitch));
        if (roll) local.multiply(q.setFromAxisAngle(Z, roll));
    }

    /** Dalle rotazioni locali alle posizioni: da chiamare dopo aver mosso la radice e piegato le ossa. */
    pose(from: Joint = this.root): void {
        const p = from.parent;
        if (p) {
            from.at.copy(from.home).sub(p.home).multiplyScalar(p.scale).applyQuaternion(p.turn).add(p.at);
            from.turn.copy(p.turn).multiply(from.local);
        } else from.turn.copy(from.local);
        for (const child of from.children) this.pose(child);
    }

    /** Punta l'osso in una direzione del modello, e i figli lo seguono. */
    aim(name: string, dir: Vector3, twist = 0): void {
        const joint = this.j[name]!;
        joint.turn.setFromUnitVectors(joint.axis, v.copy(dir).normalize());
        if (twist) joint.turn.multiply(q.setFromAxisAngle(joint.axis, twist));
        this.follow(joint);
    }

    private follow(joint: Joint): void {
        for (const child of joint.children) this.pose(child);
    }

    /** Due ossa in fila raggiungono un punto: il gomito (o il ginocchio) esce dalla parte di `pole`. */
    reach(upper: string, lower: string, target: Vector3, pole: Vector3): void {
        const a = this.j[upper]!, b = this.j[lower]!;
        const la = a.length, lb = b.length;
        v.copy(target).sub(a.at);
        const far = Math.min(Math.max(v.length(), Math.abs(la - lb) + 1e-4), la + lb - 1e-4);
        v.normalize();
        // Dal teorema del coseno: quanto il primo osso si scosta dalla retta verso il bersaglio
        const along = (la * la - lb * lb + far * far) / (2 * far), out = Math.sqrt(Math.max(la * la - along * along, 0));
        w.copy(pole).addScaledVector(v, -pole.dot(v));
        if (w.lengthSq() < 1e-8) w.set(0, 0, 1).addScaledVector(v, -v.z);
        w.normalize();
        u.copy(v).multiplyScalar(along).addScaledVector(w, out);
        a.turn.setFromUnitVectors(a.axis, u.clone().normalize());
        b.at.copy(u).add(a.at);
        u.copy(v).multiplyScalar(far).add(a.at).sub(b.at).normalize();
        b.turn.setFromUnitVectors(b.axis, u);
        for (const child of a.children) if (child !== b) this.pose(child);
        this.follow(b);
    }

    /** Un appiglio che segue un osso: sta nel punto dato del modello a riposo, con gli assi del modello. */
    attach(name: string, at: Vector3): Object3D {
        const bone = this.j[name]!.bone, grip = new Object3D();
        grip.position.copy(bone.worldToLocal(v.copy(at)));
        grip.quaternion.copy(bone.getWorldQuaternion(q)).invert();
        bone.add(grip);
        return grip;
    }

    /** Scrive sulle ossa vere. */
    write(): void {
        for (const joint of this.joints) {
            joint.world.copy(joint.turn).multiply(joint.rest);
            if (joint.parent) joint.bone.quaternion.copy(joint.parent.world).invert().multiply(joint.world);
            else {
                joint.bone.quaternion.copy(joint.world);
                joint.bone.position.copy(joint.at);
            }
            if (joint.bone.scale.x !== joint.scale) joint.bone.scale.setScalar(joint.scale);
        }
    }
}

export interface Look {
    /** Palpebra: 0 aperta, 1 chiusa. */
    lid?: F;
    lidColour?: V3;
    /** Trama con più varianti affiancate: quante sono e quale si usa. */
    columns?: number;
    column?: number;
    /** Quanto la luce attraversa: piume e orecchie. */
    thin?: number;
    /** Ripetizioni della pennellata sulla trama. */
    grain?: number;
}

/** La striscia destra della trama è degli occhi: vedi tools/blender/animals.py. */
const STRIP = 0.94;

/** Manto o piumaggio morbido, con il bordo che prende il cielo e un punto di luce nell'occhio. */
export function coat(map: Texture, tex: Textures, look: Look = {}): PaintMaterial {
    const material = new PaintMaterial(look.thin ?? 0.1);
    material.side = DoubleSide;
    const columns = look.columns ?? 1;
    const at = columns > 1 ? vec2(uv().x.add(look.column ?? 0).div(columns), uv().y) : uv();
    const isEye = step(STRIP, uv().x).mul(step(STRIP, uv().y));
    const half = (1 - STRIP) / 2, p = vec2(uv().x.sub(STRIP + half), float(STRIP + half).sub(uv().y)).div(half - 0.004);
    let colour = texture(map, at).rgb as V3;
    let open: F = float(1);
    if (look.lid) {
        // La palpebra scende dall'alto del disco
        open = smoothstep(-0.1, 0.1, p.y.sub(mix(1.15, -1.15, look.lid))).oneMinus() as F;
        colour = mix(colour, look.lidColour ?? vec3(0.3, 0.2, 0.15), isEye.mul(open.oneMinus())) as V3;
    }
    // Ciuffi appena accennati, che da lontano si sciolgono
    const s = texture(tex.noise, uv().mul(look.grain ?? 1.6).mul(vec2(5, 2.4))).rgb.sub(0.5).mul(2).mul(isEye.oneMinus()).mul(smoothstep(9, 1.5, fromCamera)).toVar();
    material.colorNode = colour.mul(s.x.mul(0.13).add(1));
    material.roughNode = mix(float(0.72), float(0.08), isEye.mul(open)) as F;
    // Un'ala è un foglio solo: vista da sotto la normale va girata, o resta al buio
    const n = normalWorldGeometry.mul(faceDirection), side = normalize(cross(vec3(0.02, 1, 0.01), n).add(vec3(1e-4, 0, 0)));
    material.normalNode = cameraViewMatrix.transformDirection(normalize(n.add(side.mul(s.y).add(cross(n, side).mul(s.z)).mul(0.2))));
    const edge = saturate(normalView.dot(positionViewDirection).abs().oneMinus());
    const sky = mood.shade.mul(mood.ambient).mul(normalWorldGeometry.y.mul(0.5).add(0.62));
    const toward = saturate(normalWorldGeometry.dot(mood.toSun)).mul(edge.pow(3)).mul(mood.power).mul(0.03);
    const glint = smoothstep(0.34, 0.16, p.sub(vec2(-0.3, 0.38)).length()).mul(isEye).mul(open);
    const light = mood.shade.mul(mood.ambient).mul(0.5).add(mood.sun.mul(mood.power).mul(0.12));
    material.emissiveNode = sky.mul(colour.add(0.25)).mul(edge.pow(3).mul(0.2)).add(mood.sun.mul(toward)).mul(isEye.oneMinus()).add(light.mul(glint));
    return material;
}

export interface Model {
    root: Object3D;
    mesh: SkinnedMesh;
    map: Texture;
}

/** I modelli di animals.glb: ogni `make` ne dà una copia con le sue ossa. */
export class Models {
    private constructor(private readonly scene: Object3D) {}

    static async load(): Promise<Models> {
        const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/animals.glb`);
        return new Models(gltf.scene);
    }

    make(name: string): Model {
        const source = this.scene.getObjectByName(`${name}_rig`);
        if (!source) throw new Error(`animals.glb: manca ${name}`);
        const root = clone(source);
        root.position.set(0, 0, 0);
        let mesh: SkinnedMesh | null = null;
        root.traverse((part) => {
            if ((part as SkinnedMesh).isSkinnedMesh) mesh = part as SkinnedMesh;
        });
        const skin = mesh as unknown as SkinnedMesh;
        skin.castShadow = skin.receiveShadow = true;
        skin.frustumCulled = false; // le ossa la portano fuori dalla scatola calcolata a riposo
        return { root, mesh: skin, map: (skin.material as MeshStandardMaterial).map! };
    }
}
