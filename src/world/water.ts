import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicNodeMaterial, Vector3, Vector4, type Node } from 'three/webgpu';
import { attribute, cameraPosition, color, Fn, float, mix, normalize, positionWorld, reflector, saturate, sin, smoothstep, texture, uniform, varying, vec2, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { air } from '../render/sky';
import type { Land } from './ground';

type V3 = Node<'vec3'>;
type F = Node<'float'>;

/** Dove si allaga il prato: centro e semiassi. */
export const FLOOD = { x: 208, z: 692, rx: 46, rz: 54 };

/**
 * La Grande Acqua: un velo che sale tra l'erba e riflette le montagne.
 * Il prato scende verso est di un paio di metri su cento, e l'acqua, che scorre, lo segue.
 */
export class Water extends Group {
    /** 0 asciutto, 1 prato pieno. */
    readonly level = uniform(0);
    /** Le due gatte: x, z, –, quanto smuovono l'acqua. */
    private readonly cats = [uniform(new Vector4(0, 0, 0, 0)), uniform(new Vector4(0, 0, 0, 0))] as const;
    private readonly sheet: Mesh;

    constructor(land: Land, mirrored: boolean) {
        super();
        const { x: cx, z: cz, rx, rz } = FLOOD, nx = 44, nz = 52, pos: number[] = [], edge: number[] = [], index: number[] = [];
        // Quote del terreno mediate su qualche metro: l'acqua è liscia, le gobbe del prato ne spuntano
        const calm = (x: number, z: number): number => {
            let sum = 0;
            for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) sum += land.world.height(x + i * 3, z + j * 3);
            return sum / 25;
        };
        for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
            const u = (i / nx) * 2 - 1, v = (j / nz) * 2 - 1, x = cx + u * rx, z = cz + v * rz;
            pos.push(x, calm(x, z), z);
            edge.push(Math.hypot(u, v));
            if (i < nx && j < nz) {
                const a = j * (nx + 1) + i, b = a + nx + 1;
                index.push(a, b, a + 1, a + 1, b, b + 1);
            }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
        geometry.setAttribute('edge', new BufferAttribute(new Float32Array(edge), 1));
        geometry.setIndex(index);
        geometry.computeVertexNormals();

        const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
        const xz = positionWorld.xz, t = mood.time, noise = land.tex.noise;
        const bumps = texture(noise, xz.mul(0.09).add(vec2(t.mul(0.008), t.mul(-0.005)))).rg.sub(0.5).mul(0.05)
            .add(texture(noise, xz.mul(0.5).add(vec2(t.mul(-0.02), t.mul(0.03)))).rg.sub(0.5).mul(0.024)).toVar();
        // Cerchi veri attorno alle zampe
        let wake: Node<'vec2'> = vec2(0), foam: F = float(0);
        for (const cat of this.cats) {
            const away = xz.sub(cat.xy), d = away.length().max(0.001), wave = sin(d.mul(26).sub(t.mul(9))).mul(smoothstep(1.5, 0.1, d)).mul(cat.w);
            wake = wake.add(away.div(d).mul(wave).mul(0.09)) as Node<'vec2'>;
            foam = foam.add(smoothstep(0.8, 1, sin(d.mul(26).sub(t.mul(9)))).mul(smoothstep(0.9, 0.12, d)).mul(cat.w)) as F;
        }
        const ripple = bumps.add(wake);
        const view = normalize(positionWorld.sub(cameraPosition));
        let above: V3 = air(normalize(vec3(view.x.add(ripple.x), view.y.abs().max(0.02), view.z.add(ripple.y))) as V3);
        if (mirrored) {
            const mirror = reflector({ resolutionScale: 0.5, bounces: false });
            mirror.target.position.set(cx, calm(cx, cz), cz);
            // Il piano dello specchio è quello, appena inclinato, che meglio segue il prato
            const slope = new Vector3((calm(cx + 30, cz) - calm(cx - 30, cz)) / 60, 0, (calm(cx, cz + 30) - calm(cx, cz - 30)) / 60);
            mirror.target.lookAt(cx - slope.x, calm(cx, cz) + 1, cz - slope.z);
            this.add(mirror.target);
            mirror.uvNode = (mirror.uvNode as Node<'vec2'>).add(ripple.mul(vec2(0.55, 1.1)));
            above = mirror.rgb as V3;
        }
        const depth = varying(attribute<'float'>('edge', 'float')) as unknown as F, ground = land.height(xz as never);
        const deep = positionWorld.y.sub(ground);
        const graze = view.y.abs().oneMinus().pow(3);
        const bed = mix(color('#6b7a4a'), color('#3f6a68'), smoothstep(0.01, 0.12, deep));
        material.colorNode = mix(bed.mul(mood.ambient).mul(mood.power.mul(0.12).add(0.35)), above, saturate(graze.mul(0.75).add(0.28))).add(mood.horizon.mul(foam.mul(0.16)));
        const front = smoothstep(this.level.mul(1.25), this.level.mul(1.25).sub(0.14), depth);
        material.opacityNode = smoothstep(0, 0.035, deep).mul(front).mul(0.96);
        material.positionNode = Fn(() => {
            const p = attribute<'vec3'>('position', 'vec3');
            return vec3(p.x, p.y.add(this.level.mul(0.16).sub(0.09)), p.z);
        })();
        this.sheet = new Mesh(geometry, material);
        this.sheet.renderOrder = 2;
        this.add(this.sheet);
        this.visible = false;
    }

    /** Altezza della lama d'acqua sopra il terreno in un punto, 0 all'asciutto. */
    depth(x: number, z: number): number {
        const e = Math.hypot((x - FLOOD.x) / FLOOD.rx, (z - FLOOD.z) / FLOOD.rz);
        return this.level.value > 0.05 && e < this.level.value * 1.15 ? this.level.value * 0.07 : 0;
    }

    update(dt: number, eye: Vector3, cats: readonly { position: Vector3; velocity: Vector3 }[]): void {
        this.visible = this.level.value > 0.01 && Math.hypot(eye.x - FLOOD.x, eye.z - FLOOD.z) < 190;
        for (const [i, cat] of cats.entries()) {
            const at = this.cats[i]!.value, speed = Math.hypot(cat.velocity.x, cat.velocity.z), wet = this.depth(cat.position.x, cat.position.z) > 0 ? 1 : 0;
            at.x = cat.position.x;
            at.y = cat.position.z;
            at.w += (wet * Math.min(1, 0.25 + speed * 0.5) - at.w) * Math.min(1, dt * 3);
        }
    }
}
