import { LightingModel, NodeMaterial, type LightingModelDirectInput, type Node, type NodeBuilder } from 'three/webgpu';
import {
    abs, BRDF_GGX, cameraPosition, diffuseColor, float, mix, normalize,
    normalView, normalWorld, normalWorldGeometry, positionViewDirection, positionWorld, reflect, saturate, select, smoothstep, vec2, vec3,
} from 'three/tsl';
import { lamplight } from './lamps';
import { mood } from './mood';
import { air, toPoint } from './sky';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** Ciò che una superficie lucida vede attorno a sé: il cielo di quest'ora sopra, il suolo al sole sotto. Più è ruvida, più i due si sciolgono. */
function around(dir: V3, rough: F): V3 {
    const sky = air(normalize(vec3(dir.x, dir.y.abs().max(0.04), dir.z)) as V3);
    const ground = mood.bounce.mul(mood.power.mul(0.13).add(mood.ambient.mul(0.22)));
    const edge = rough.mul(0.8).add(0.05);
    return mix(ground, mix(sky, mix(mood.horizon, mood.zenith, 0.4), rough), smoothstep(edge.negate(), edge, dir.y)) as V3;
}

/**
 * Luce da film d'animazione: avvolge le forme e nel passaggio all'ombra scalda, come se entrasse un poco nella materia;
 * le cose sottili (foglie, erba, orecchie) si accendono in controluce, quelle lucide specchiano il sole e il cielo.
 */
class PaintLighting extends LightingModel {
    constructor(private readonly thin: number, private readonly rough: F | null, private readonly shine: F) {
        super();
    }

    override direct({ lightDirection, lightColor, reflectedLight }: LightingModelDirectInput): void {
        const facing = normalView.dot(lightDirection as V3) as F, wrap = vec3(0.3, 0.2, 0.15).mul(1 + this.thin * 0.8);
        let amount: V3 = saturate(vec3(facing).add(wrap).div(wrap.add(1))) as V3;
        amount = mix(amount, vec3(smoothstep(-0.08, 0.62, facing)), 0.4) as V3;
        if (this.thin > 0) {
            const through = saturate(positionViewDirection.dot((lightDirection as V3).negate())).pow(3) as F;
            const back = saturate(facing.mul(-0.5).add(0.5));
            amount = vec3(amount).add(vec3(0.96, 0.92, 0.62).mul(through.mul(0.85).add(0.12).mul(back).mul(this.thin)));
        }
        (reflectedLight.directDiffuse as V3).addAssign(amount.mul(lightColor as V3).mul(diffuseColor.rgb.div(Math.PI)));
        if (!this.rough) return;
        const glint = BRDF_GGX({ lightDirection, f0: vec3(this.shine), f90: float(1), roughness: this.rough }) as unknown as V3;
        // Un sole vero nel riflesso brucerebbe ogni spigolo: si ferma prima
        (reflectedLight.directSpecular as V3).addAssign(glint.min(9).mul(saturate(facing)).mul(lightColor as V3));
    }

    override indirect(builder: NodeBuilder): void {
        const { ambientOcclusion, irradiance, reflectedLight } = builder.context as Record<string, never> & {
            ambientOcclusion: F; irradiance: V3; reflectedLight: { indirectDiffuse: V3; indirectSpecular: V3 };
        };
        reflectedLight.indirectDiffuse.addAssign(irradiance.mul(ambientOcclusion).add(lamplight()).mul(diffuseColor.rgb.div(Math.PI)));
        if (!this.rough) return;
        const graze = saturate(normalWorld.dot(toPoint).add(1)).pow(5) as F, smooth = this.rough.oneMinus();
        const much = this.shine.add(smooth.max(this.shine).sub(this.shine).mul(graze)).mul(smooth.mul(0.75).add(0.25));
        reflectedLight.indirectSpecular.addAssign(around(reflect(toPoint, normalWorld) as V3, this.rough).mul(much).mul(ambientOcclusion));
    }
}

export class PaintMaterial extends NodeMaterial {
    /** Luce propria: finestre, insegne, occhi. */
    emissiveNode: Node | null = null;
    /** Quanto è ruvida, da 0 (specchio) a 1. Senza, non riflette nulla: erba, foglie. */
    roughNode: F | null = null;
    /** Quanta luce rimanda guardandola di fronte: 0.04 le cose comuni, di più vetro e smalto. */
    shineNode: F = float(0.04) as F;

    /** @param thin quanto la materia lascia passare la luce, da 0 a 1 */
    constructor(private readonly thin = 0) {
        super();
        this.lights = true;
    }

    override setupLightingModel(): LightingModel {
        return new PaintLighting(this.thin, this.roughNode, this.shineNode);
    }
}

export const fromCamera = positionWorld.distance(cameraPosition) as F;

/** Coordinate in metri sulla superficie: in pianta per i piani, lungo il muro per le pareti. */
export function surfaceMetres(): V2 {
    const n = normalWorldGeometry;
    const along = normalize(vec2(n.z, n.x.negate()).add(1e-5));
    return select(abs(n.y).greaterThan(0.6), positionWorld.xz, vec2(positionWorld.xz.dot(along), positionWorld.y)) as V2;
}
