import { BackSide, EqualDepth, LessEqualDepth, MeshBasicNodeMaterial, SkinnedMesh, Vector2, Vector3, type Node } from 'three/webgpu';
import { cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, float, Fn, modelWorldMatrix, positionLocal, saturate, smoothstep, step, uniform, varyingProperty, vec3, vec4 } from 'three/tsl';
import type { Cat } from '../cats/cat';
import { ghost } from './ghost';
import { mood } from './mood';
import type { PaintMaterial } from './paint';

type V3 = Node<'vec3'>;
type F = Node<'float'>;

/** Un piano verticale: un punto alla base, direzione lungo il muro, normale verso l'esterno, tratto utile e altezza. */
export interface Plane {
    at: Vector3;
    u: Vector3;
    n: Vector3;
    long: number;
    high: number;
}

const seen = (at: V3): Node<'vec4'> => cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1))) as Node<'vec4'>;

/** Le stesse ossa, disegnate un'altra volta con un altro materiale. */
function twins(cat: Cat, dress: (from: PaintMaterial) => MeshBasicNodeMaterial | null, order: number): SkinnedMesh[] {
    const out: SkinnedMesh[] = [], found: SkinnedMesh[] = [];
    cat.traverse((o) => void ((o as SkinnedMesh).isSkinnedMesh && !o.userData.gemella && found.push(o as SkinnedMesh)));
    for (const mesh of found) {
        const material = dress(mesh.material as PaintMaterial);
        if (!material) continue;
        const twin = new SkinnedMesh(mesh.geometry, material);
        twin.bind(mesh.skeleton, mesh.bindMatrix);
        twin.position.copy(mesh.position);
        twin.quaternion.copy(mesh.quaternion);
        twin.scale.copy(mesh.scale);
        twin.frustumCulled = false;
        twin.renderOrder = order;
        twin.userData.gemella = true;
        twin.visible = false;
        mesh.parent!.add(twin);
        out.push(twin);
    }
    return out;
}

class Surface {
    protected readonly at = uniform(new Vector3());
    protected readonly u = uniform(new Vector3(1, 0, 0));
    protected readonly n = uniform(new Vector3(0, 0, 1));
    protected readonly size = uniform(new Vector2(1, 1));
    readonly strength = uniform(0);
    protected meshes: SkinnedMesh[] = [];

    place(p: Plane): void {
        this.at.value.copy(p.at);
        this.u.value.copy(p.u);
        this.n.value.copy(p.n);
        this.size.value.set(p.long, p.high);
    }

    /** Sfuma ai bordi del piano: niente zampe che escono dal vetro o dal muro. */
    protected inside(point: V3, soft: number): F {
        const s = dot(point.sub(this.at), this.u), y = point.y.sub(this.at.y);
        return smoothstep(0, soft, s).mul(smoothstep(0, soft, this.size.x.sub(s))).mul(smoothstep(0, soft, this.size.y.sub(y))).mul(step(-0.05, y)) as F;
    }

    settle(dt: number, want: number): void {
        this.strength.value += (want - this.strength.value) * Math.min(1, dt * 3);
        for (const m of this.meshes) m.visible = this.strength.value > 0.01;
    }
}

/** Le gatte nel vetro di una vetrina. */
export class Reflection extends Surface {
    constructor(cats: Cat[]) {
        super();
        for (const cat of cats) this.meshes.push(...twins(cat, (from) => {
            const m = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: BackSide })), there = varyingProperty('vec3', 'vGlass');
            m.vertexNode = Fn(() => {
                const p = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
                const m2 = p.sub(this.n.mul(dot(p.sub(this.at), this.n).mul(2))).toVar();
                there.assign(m2);
                // Si vede dietro il vetro, ma con la profondità del vetro: ciò che sta davanti la copre
                const ray = m2.sub(cameraPosition), t = dot(this.at.sub(cameraPosition), this.n).div(dot(ray, this.n));
                const image = seen(m2 as V3).toVar(), glass = seen(cameraPosition.add(ray.mul(t)).add(this.n.mul(0.03)) as V3).toVar();
                return vec4(image.xy, glass.z.div(glass.w).mul(image.w), image.w);
            })();
            const ray = there.sub(cameraPosition), hit = cameraPosition.add(ray.mul(dot(this.at.sub(cameraPosition), this.n).div(dot(ray, this.n))));
            m.colorNode = (from.colorNode as V3).mul(mood.power.mul(0.14).add(mood.ambient.mul(0.3))).add(mood.horizon.mul(0.05));
            m.opacityNode = this.inside(hit as V3, 0.08).mul(this.strength).mul(0.62);
            return m;
        }, 5));
    }
}

/** Ombre cinesi: una lanterna a terra e le gatte diventano pantere sul muro. */
export class Shadows extends Surface {
    readonly lamp = uniform(new Vector3());

    constructor(cats: Cat[]) {
        super();
        for (const cat of cats) for (const pass of [0, 1]) this.meshes.push(...twins(cat, () => {
            // Prima solo la profondità, poi il colore dove coincide: così le zampe davanti al corpo non scuriscono due volte
            const m = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: pass === 0, colorWrite: pass === 1, depthFunc: pass === 0 ? LessEqualDepth : EqualDepth, side: 2, fog: false }));
            const there = varyingProperty('vec3', 'vWall');
            m.vertexNode = Fn(() => {
                const p = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar(), ray = p.sub(this.lamp).toVar();
                const lift = saturate(ray.length().div(6)).mul(-0.02).add(0.06);
                const t = dot(this.at.sub(this.lamp), this.n).add(lift).div(dot(ray, this.n).min(-0.02));
                there.assign(this.lamp.add(ray.mul(t)));
                return seen(there);
            })();
            m.colorNode = vec3(0.012, 0.02, 0.05);
            m.opacityNode = this.inside(there as V3, 0.5).mul(this.strength).mul(float(0.62));
            return m;
        }, 3 + pass));
    }
}

