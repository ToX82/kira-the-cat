import { AdditiveBlending, Color, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SphereGeometry, Sprite, SpriteNodeMaterial, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, uniform, uv } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { KIND, Mesher, rgb } from './facade';

const TINTS = ['#ffb43c', '#ff7d5c', '#ffd84a', '#7fd4a0', '#ff9d3a', '#ff86a2', '#ffe08a', '#74c3e8'];

/** Il filo di lucine sopra la tana: una per tesoro. Chi guarda in su sa quanti ne mancano. */
export class Festoon extends Group {
    private readonly on = TINTS.map(() => uniform(0));
    private readonly seats: Vector3[] = [];

    constructor(from: Vector3, to: Vector3, paint: PaintMaterial) {
        super();
        const wire = new Mesher(), n = 18, long = from.distanceTo(to), sag = long * 0.11;
        const at = (t: number): Vector3 => from.clone().lerp(to, t).add(new Vector3(0, -sag * 4 * t * (1 - t), 0));
        for (let i = 0; i < n; i++) wire.tube(at(i / n).toArray(), at((i + 1) / n).toArray(), 0.007, 5, rgb('#5b4a42'), KIND.sheet);
        const ball = new SphereGeometry(0.052, 16, 12), square = new PlaneGeometry(1, 1);
        for (const [i, tint] of TINTS.entries()) {
            const p = at((i + 1) / (TINTS.length + 1)), on = this.on[i]!, colour = new Color(tint);
            wire.tube([p.x, p.y, p.z], [p.x, p.y - 0.05, p.z], 0.018, 7, rgb('#5b4a42'), KIND.sheet);
            const glass = new PaintMaterial();
            glass.roughNode = float(0.12);
            glass.colorNode = uniform(colour.clone().lerp(new Color('#e8e0d0'), 0.55)).mul(0.8);
            glass.emissiveNode = uniform(colour).mul(on).mul(mix(float(1.5), float(1.1), mood.night));
            const bulb = new Mesh(ball, glass);
            bulb.position.copy(p).setY(p.y - 0.1);
            bulb.scale.y = 1.25;
            this.seats.push(bulb.position);
            const glow = ghost(new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }) as unknown as MeshBasicNodeMaterial) as unknown as SpriteNodeMaterial;
            glow.colorNode = uniform(colour).mul(mix(float(0.16), float(0.34), mood.night));
            glow.opacityNode = smoothstep(1, 0, uv().sub(0.5).length().mul(2)).pow(2.4).mul(on);
            const halo = new Sprite(glow);
            halo.geometry = square;
            halo.scale.setScalar(0.75);
            halo.position.copy(bulb.position);
            this.add(bulb, halo);
        }
        this.add(wire.build(paint)!);
    }

    /** Dove sta una lucina. */
    bulb(i: number): Vector3 {
        return this.seats[i]!;
    }

    /** @param count quante accese; @param dt zero per averle subito così */
    update(dt: number, count: number): void {
        for (const [i, on] of this.on.entries()) {
            const want = i < count ? 1 : 0;
            on.value = dt === 0 ? want : on.value + (want - on.value) * Math.min(1, dt * 1.6);
        }
    }
}
