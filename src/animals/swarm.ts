import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicNodeMaterial, type Node, type Vector3 } from 'three/webgpu';
import { abs, attribute, cos, cross, Fn, normalize, positionGeometry, positionPrevious, saturate, sin, uniform, vec3 } from 'three/tsl';
import { speck } from '../render/ghost';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Sagoma di un uccello o di una farfalla: punti (x a destra, y in alto, z avanti), quanto ciascuno segue il battito, e il tono. */
export interface Shape {
    points: number[];
    wing: number[];
    tone: number[];
}

/** Ciò che lo sciame sa di un suo membro: un numero tra 0 e 1, tre numeri a caso, il posto (se ne ha uno), il tempo. */
export interface Member {
    seed: F;
    rnd: V3;
    anchor: V3;
    time: F;
}

export interface Swarm {
    mesh: Mesh;
    /** Porta l'orologio dello sciame a questo istante: una volta per fotogramma. */
    step(now: number): void;
    level: { value: number };
}

/**
 * Tanti animali piccoli in un solo disegno: la posizione di ognuno la calcola la scheda grafica da tempo e indice,
 * nel vertex shader. Niente compute shader: funziona allo stesso modo in WebGPU e in WebGL 2.
 */
export function swarm(count: number, shape: Shape, how: {
    /** Dove sta un membro al tempo dato, rispetto al gruppo. */
    path(member: Member): V3;
    /** Angolo delle ali, in radianti. */
    beat(member: Member): F;
    colour(tone: F, member: Member): V3;
    /** Quanto conta la verticale per orientarsi: 1 vola sempre a pancia in giù. */
    anchors?: Vector3[];
    /** Passo, in secondi, con cui si misura la direzione di volo. */
    ahead?: number;
}): Swarm {
    const n = shape.wing.length;
    const position = new Float32Array(count * n * 3), wing = new Float32Array(count * n), tone = new Float32Array(count * n);
    const seed = new Float32Array(count * n), rnd = new Float32Array(count * n * 3), anchor = new Float32Array(count * n * 3);
    let state = 12345;
    const random = (): number => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < count; i++) {
        const r = [random(), random(), random()], at = how.anchors?.[i % how.anchors.length];
        for (let k = 0; k < n; k++) {
            const o = i * n + k;
            position.set(shape.points.slice(k * 3, k * 3 + 3), o * 3);
            wing[o] = shape.wing[k]!;
            tone[o] = shape.tone[k]!;
            seed[o] = (i + 0.5) / count;
            rnd.set(r, o * 3);
            if (at) anchor.set([at.x, at.y, at.z], o * 3);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('wing', new BufferAttribute(wing, 1));
    geometry.setAttribute('tone', new BufferAttribute(tone, 1));
    geometry.setAttribute('seed', new BufferAttribute(seed, 1));
    geometry.setAttribute('rnd', new BufferAttribute(rnd, 3));
    geometry.setAttribute('anchor', new BufferAttribute(anchor, 3));

    const time = uniform(0), before = uniform(0), level = uniform(1);
    const member: Member = { seed: attribute<'float'>('seed', 'float'), rnd: attribute<'vec3'>('rnd', 'vec3'), anchor: attribute<'vec3'>('anchor', 'vec3'), time };
    const here = how.path(member).toVar(), next = how.path({ ...member, time: time.add(how.ahead ?? 0.08) as F });
    const dir = normalize(next.sub(here).add(vec3(0, 0, 1e-5))).toVar();
    const right = normalize(cross(dir, vec3(0, 1, 0)).add(vec3(1e-5, 0, 0))).toVar(), up = cross(right, dir);
    // Il battito gira la punta dell'ala attorno all'asse del corpo
    const angle = how.beat(member).mul(attribute<'float'>('wing', 'float'));
    const local = positionGeometry, x = local.x.mul(cos(angle)), y = local.y.add(abs(local.x).mul(sin(angle)));
    // Chi ha un numero più alto del livello non c'è: lo sciame si infittisce e si dirada
    const shown = saturate(level.mul(1.15).sub(member.rnd.y).mul(8));
    const material = speck(new MeshBasicNodeMaterial());
    material.side = DoubleSide;
    // L'antialiasing nel tempo deve sapere dov'era ognuno un fotogramma fa, o li scambia per disturbo e li cancella
    const body = right.mul(x).add(up.mul(y)).add(dir.mul(local.z)).mul(shown).toVar(), was = how.path({ ...member, time: before });
    material.positionNode = Fn(() => {
        positionPrevious.assign(was.add(body));
        return here.add(body);
    })();
    material.colorNode = how.colour(attribute<'float'>('tone', 'float'), member);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false; // i punti veri li conosce solo lo shader
    return {
        mesh, level,
        step(now) {
            before.value = time.value;
            time.value = now;
        },
    };
}
