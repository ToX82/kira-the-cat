import type { Node } from 'three/webgpu';
import { cameraViewMatrix, color, cross, float, int, mix, normalize, normalWorldGeometry, saturate, smoothstep, texture, uniformArray, vec2, vec3 } from 'three/tsl';
import { Color } from 'three/webgpu';
import { fromCamera, PaintMaterial, surfaceMetres } from './paint';
import { KIND, METRES, SURFACES, type Surface } from './kinds';
import type { Textures } from './textures';

export { KIND, METRES, SURFACES, type Surface } from './kinds';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** Ciò che affiora dove lo strato sopra manca. */
const UNDER: Record<Surface, string> = {
    plaster: '#d3a988', panel: '#8a8478', sheet: '#a06a4c', asphalt: '#857d74', paving: '#a89478',
    tile: '#a9644a', bark: '#6e5644', wood: '#6b4f3a', concrete: '#a8997f', gravel: '#8a7050',
};

/** Quanto pesano chiari, scuri e segni: le trame più fitte vanno tenute a bada o tornano grana. */
const FORCE: Record<Surface, number> = { plaster: 0.13, panel: 0.26, sheet: 0.2, asphalt: 0.03, paving: 0.36, tile: 0.5, bark: 0.36, wood: 0.2, concrete: 0.18, gravel: 0.34 };

/** Quanto è ruvido ogni materiale: di qui vengono i riflessi. */
const ROUGH: Record<Surface, number> = { plaster: 0.88, panel: 0.5, sheet: 0.4, asphalt: 0.8, paving: 0.62, tile: 0.55, bark: 0.9, wood: 0.6, concrete: 0.8, gravel: 0.95 };

/** Quanto si vede, dove c'è, ciò che sta sotto. I muri di questo paese sono tenuti bene: una macchia ogni tanto, mai scrostati. */
const WEAR: Record<Surface, number> = { plaster: 0.07, panel: 0.12, sheet: 0.1, asphalt: 0, paving: 0.8, tile: 0.8, bark: 0.8, wood: 0.1, concrete: 0.06, gravel: 0.8 };

/** Quanto sono rare le zone guaste: più alto, meno scrostature e ruggine in giro. */
const RARE: Record<Surface, number> = { plaster: 0.66, panel: 0.6, sheet: 0.78, asphalt: 0.62, paving: 0, tile: 0, bark: 0, wood: 0, concrete: 0.66, gravel: 0.4 };

const rare = uniformArray(SURFACES.map((s) => RARE[s]), 'float');
const force = uniformArray(SURFACES.map((s) => FORCE[s]), 'float');
const roughs = uniformArray(SURFACES.map((s) => ROUGH[s]), 'float');
const wear = uniformArray(SURFACES.map((s) => WEAR[s]), 'float');
const metres = uniformArray(SURFACES.map((s) => METRES[s]), 'float');
const under = uniformArray(SURFACES.map((s) => new Color(UNDER[s])), 'color');

export interface Look {
    kind: number | F;
    colour: V3;
    under?: V3;
    at?: V2;
    /** Quanto la luce sente il rilievo. */
    relief?: number;
    thin?: number;
}

export interface Painted {
    colour: V3;
    /** Normale nel mondo. */
    normal: V3;
    rough: F;
}

/** Colore e rilievo di un materiale dipinto, per chi deve mescolarne più d'uno. */
export function coat(tex: Textures, look: Look): Painted {
    const kind = (typeof look.kind === 'number' ? int(look.kind) : look.kind.round().toInt()).toVar();
    const at = (look.at ?? surfaceMetres()).toVar() as V2;
    const place = at.div(metres.element(kind) as unknown as F).toVar();
    const sample = (p: V2): V3 => texture(tex.surfaces, p).depth(kind).rgb as V3;
    const near = sample(place as V2).toVar();
    // Da lontano la ripetizione si vedrebbe: subentra la stessa trama più larga, nello stesso verso per non incrociare giunti e fibre
    const wide = sample(place.mul(0.31).add(0.37) as V2).toVar();
    const far = smoothstep(6, 40, fromCamera);
    const strong = force.element(kind) as unknown as F;
    const raw = mix(near.r, wide.r, far.mul(0.5)).sub(0.5).mul(2);
    // I segni scuri possono scendere più di quanto i chiari salgano
    const tone = raw.mul(raw.lessThan(0).select(float(0.72), float(0.4))).mul(strong);
    // I guasti si raccolgono a zone: altrimenti lo stesso rappezzo torna a ogni ripetizione
    const from = rare.element(kind) as unknown as F;
    const zone = smoothstep(from, from.add(0.2), texture(tex.noise, at.mul(0.011).add(0.21)).g);
    const loose = [KIND.bark, KIND.paving, KIND.tile, KIND.wood].map((k) => kind.equal(int(k))).reduce((a, b) => a.or(b));
    const bare = saturate(mix(near.g, wide.g, far.mul(0.5))).mul(loose.select(float(1), zone)).mul(wear.element(kind) as unknown as F);
    // Chiazze lente, larghe metri: scaldano e raffreddano il colore
    const drift = texture(tex.noise, at.mul(0.037)).rg.sub(0.5) as V2;
    const warm = mix(vec3(0.95, 0.99, 1.04), vec3(1.05, 1.01, 0.95), saturate(drift.y.mul(1.6).add(0.5)));
    const top = look.colour.mul(tone.add(1)).mul(drift.x.mul(0.16).add(1)).mul(warm);
    const low = (look.under ?? (under.element(kind) as unknown as V3)).mul(tone.add(1));
    const step = float(1 / 1024 * 1.5);
    const slope = vec2(sample(place.add(vec2(step, 0)) as V2).b.sub(near.b), sample(place.add(vec2(0, step)) as V2).b.sub(near.b)).mul(far.oneMinus()).mul(strong.mul((look.relief ?? 1) * 9));
    const n = normalWorldGeometry;
    const side = normalize(cross(vec3(0.02, 1, 0.01), n).add(vec3(1e-4, 0, 0)));
    // Dove il materiale è scavato la luce si spegne, sui dossi consumati lustra un poco
    const rough = saturate((roughs.element(kind) as unknown as F).sub(raw.mul(0.12)));
    return { colour: mix(top, low, bare) as V3, normal: normalize(n.sub(side.mul(slope.x)).sub(cross(n, side).mul(slope.y))) as V3, rough: rough as F };
}

export function surface(tex: Textures, look: Look): PaintMaterial {
    const material = new PaintMaterial(look.thin ?? 0), { colour, normal, rough } = coat(tex, look);
    material.colorNode = colour;
    material.roughNode = rough;
    material.normalNode = cameraViewMatrix.transformDirection(normal);
    return material;
}

export const tint = (hex: string): V3 => color(hex).rgb as V3;
