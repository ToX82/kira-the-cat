import { NeutralToneMapping, RenderPipeline, Vector3, type Camera, type Node, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu';
import {
    clamp, exp, float, Fn, If, Loop, luminance, max, mix, interleavedGradientNoise, mrt, normalView, output, pass, perspectiveDepthToViewZ, rtt, screenCoordinate, screenSize, screenUV, smoothstep, step, uniform, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import type { Quality } from '../core/quality';
import { splitting } from './ghost';
import { mood } from './mood';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Dalla scena al fotogramma: occlusione, antialiasing nel tempo, messa a fuoco, bagliore, colore. */
export function finish(renderer: WebGPURenderer, scene: Scene, camera: Camera, q: Quality): RenderPipeline {
    renderer.toneMapping = NeutralToneMapping;
    const pipeline = new RenderPipeline(renderer);
    const view = pass(scene, camera, { samples: 0 });
    if (!q.effects) {
        pipeline.outputNode = develop(view.getTextureNode('output').rgb as V3);
        return pipeline;
    }
    view.setMRT(splitting(mrt({ output, normal: normalView, velocity })));
    const colour = view.getTextureNode('output'), depth = view.getTextureNode('depth');
    const away = view.getViewZNode().negate() as F;

    // Un solo punto guasto, passando da bagliore e antialiasing, annerirebbe tutto il fotogramma
    let lit: V3 = clamp(colour.rgb, 0, 60) as V3;
    if (q.occlusion) {
        const shade = ao(depth, view.getTextureNode('normal'), camera);
        shade.resolutionScale = 0.5;
        shade.radius.value = 0.6;
        shade.scale.value = 1.3;
        // L'ombra negli angoli vira al blu invece di annerire, e sfuma con la foschia
        // L'occlusione esce puntinata: la media di una decina di campioni attorno la rende un'ombra stesa a pennello
        const spots = [[0, 0], [2.2, 0.6], [-0.7, 2.3], [-2.2, -0.6], [0.7, -2.3], [3.4, 3.1], [-3.2, 3.3], [-3.4, -3.1], [3.2, -3.3]] as const;
        const soft = spots.map(([x, y]) => shade.getTextureNode().sample(screenUV.add(vec2(x, y).mul(1.6).div(screenSize))).r as F).reduce((a, b) => a.add(b) as F).div(spots.length);
        const amount = mix(float(1), soft, smoothstep(70, 8, away)) as F;
        lit = lit.mul(mix(vec3(0.42, 0.44, 0.6), vec3(1), amount)) as V3;
    }
    const steady = traa(vec4(lit, 1), depth, view.getTextureNode('velocity'), camera);
    const still = rtt(steady);

    const eye = { near: uniform(0).onRenderUpdate(() => (camera as PerspectiveCamera).near), far: uniform(0).onRenderUpdate(() => (camera as PerspectiveCamera).far) };
    const beams = shafts(depth, camera, away);
    const seen = q.lens ? lens(still, away, (at) => perspectiveDepthToViewZ(depth.sample(at).r, eye.near, eye.far).negate() as F, view.getTextureNode('normal').a as F) : (still.rgb as V3);
    const shine = bloom(still, 0.26, 0.85, 1.05);

    pipeline.outputNode = develop(seen.add(shine.rgb).add(beams) as V3);
    return pipeline;
}

/** Sviluppo della pellicola: dalla luce della scena ai colori del fotogramma. */
function develop(light: V3): Node<'vec4'> {
    return Fn(() => {
        const c = light.mul(mood.exposure).toVar();
        const grey = luminance(c).max(1e-4).toVar();
        // Curva da film d'animazione: ombre colorate ma profonde, mezzitoni pieni, luci che arrivano al bianco senza bruciare
        const curve = exp(grey.mul(-2.15)).oneMinus().pow(1.22).mul(0.96);
        c.mulAssign(curve.div(grey));
        c.assign(max(mix(vec3(curve), c, mix(float(1.05), float(1.16), smoothstep(0.02, 0.25, curve))), 0));
        // Ombre verso l'indaco, luci verso il miele
        c.mulAssign(mix(vec3(0.95, 0.97, 1.1), vec3(1.02, 1.0, 0.96), smoothstep(0.015, 0.3, curve)));
        const edge = screenUV.sub(0.5).mul(vec2(1, 0.86)).length();
        const faded = c.add(vec3(0.0016, 0.0024, 0.003));
        return vec4(max(faded.mul(smoothstep(0.86, 0.26, edge).mul(0.1).add(0.9)), 0), 1);
    })() as Node<'vec4'>;
}

/** Raggi di luce: ogni punto guarda verso il sole e conta quanto cielo libero incontra. Costano poco e bastano le chiome a disegnarli. */
function shafts(depth: ReturnType<ReturnType<typeof pass>['getTextureNode']>, camera: Camera, away: F): V3 {
    // Posizione del sole sullo schermo; z: quanto gli si è rivolti
    const seen = uniform(new Vector3()).onRenderUpdate((_, self) => {
        const at = self.value, facing = at.copy(mood.toSun.value).transformDirection(camera.matrixWorldInverse).z;
        at.multiplyScalar(1000).applyMatrix4(camera.projectionMatrix);
        at.set(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5, -facing);
    });
    return Fn(() => {
        const sun = seen.xy;
        const front = smoothstep(0.05, 0.4, seen.z);
        const sum = float(0).toVar();
        If(front.greaterThan(0.01), () => {
            const count = 20, hop = sun.sub(screenUV).mul(0.85).div(count).toVar();
            const at = screenUV.add(hop.mul(interleavedGradientNoise(screenCoordinate))).toVar();
            Loop(count, ({ i }) => {
                const inside = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
                sum.addAssign(step(0.99999, depth.sample(at).r).mul(inside).mul(float(i).div(count).mul(0.75).oneMinus()));
                at.addAssign(hop);
            });
            sum.divAssign(count * 0.63);
        });
        const near = smoothstep(1.15, 0.05, screenUV.sub(sun).mul(vec2(1.6, 1)).length());
        // Senza aria davanti non c'è raggio: a un passo dalla camera non si vedono
        const strength = sum.mul(near).mul(front).mul(mood.power).mul(mood.haze).mul(0.03).mul(smoothstep(2, 24, away));
        return (mood.glow as unknown as V3).mul(mood.sun as unknown as V3).mul(strength) as V3;
    })() as V3;
}

/** Posizioni sparse in un disco, a spirale: poche letture bastano a una sfocatura tonda. */
const DISC = Array.from({ length: 14 }, (_, i) => [Math.cos(i * 2.39996) * Math.sqrt((i + 0.5) / 14), Math.sin(i * 2.39996) * Math.sqrt((i + 0.5) / 14)] as const);

/**
 * L'obiettivo: a fuoco Kira e ciò che le sta attorno, il lontano si scioglie appena, e ciò che passa davanti alla camera sfuma del tutto.
 * Un punto a fuoco non sbava mai addosso allo sfondo.
 */
function lens(map: ReturnType<typeof rtt>, away: F, depthAt: (at: Node<'vec2'>) => F, crisp: F): V3 {
    return Fn(() => {
        const far = smoothstep(26, 240, away).mul(1.9), near = smoothstep(mood.focus.mul(0.55), mood.focus.mul(0.12), away).mul(7);
        const reach = far.max(near).mul(crisp).mul(screenSize.y.div(1080)).toVar();
        const result = map.rgb.toVar();
        If(reach.greaterThan(0.35), () => {
            const texel = vec2(1).div(screenSize).mul(reach), total = float(1).toVar(), sum = result.toVar();
            for (const [x, y] of DISC) {
                const at = screenUV.add(vec2(x, y).mul(texel)).toVar();
                const same = smoothstep(0.45, 0.8, depthAt(at).div(away));
                sum.addAssign(map.sample(at).rgb.mul(same));
                total.addAssign(same);
            }
            result.assign(sum.div(total));
        });
        return result;
    })() as V3;
}
