import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat, Vector4, type Node } from 'three/webgpu';
import { color, float, positionWorld, saturate, texture, uniform, vec2 } from 'three/tsl';
import { mood } from './mood';

type V3 = Node<'vec3'>;

/** Una luce calda della sera: dove sta, quanto lontano arriva, quanto è forte. */
export interface Lamp {
    x: number;
    y: number;
    z: number;
    reach: number;
    power: number;
}

const chart = (data: Uint16Array<ArrayBuffer>, w: number, h: number): DataTexture => {
    const t = new DataTexture(data, w, h, RGFormat, HalfFloatType);
    t.minFilter = t.magFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
};

/** Centinaia di lampioni in una sola immagine del paese vista dall'alto: quanta luce arriva, e da che quota. */
const map = texture(chart(new Uint16Array(2), 1, 1)), area = uniform(new Vector4(0, 0, 1, 1));

export function lightUp([x0, z0, x1, z1]: readonly number[], lamps: readonly Lamp[]): void {
    const m = 40, left = x0! - m, top = z0! - m, wide = x1! - x0! + m * 2, deep = z1! - z0! + m * 2, w = 1024, h = Math.round((w * deep) / wide);
    const light = new Float32Array(w * h), high = new Float32Array(w * h), data = new Uint16Array(w * h * 2);
    for (const l of lamps) {
        const ci = ((l.x - left) / wide) * w, cj = ((l.z - top) / deep) * h, ri = (l.reach / wide) * w, rj = (l.reach / deep) * h;
        for (let j = Math.max(0, Math.floor(cj - rj)); j <= Math.min(h - 1, cj + rj); j++) for (let i = Math.max(0, Math.floor(ci - ri)); i <= Math.min(w - 1, ci + ri); i++) {
            const d = Math.hypot((i + 0.5 - ci) / ri, (j + 0.5 - cj) / rj);
            if (d >= 1) continue;
            const v = l.power * (1 - d * d) ** 2 / (1 + d * d * 5), k = j * w + i;
            light[k]! += v;
            high[k]! += v * l.y;
        }
    }
    for (let k = 0; k < light.length; k++) if (light[k]) {
        data[k * 2] = DataUtils.toHalfFloat(light[k]!);
        data[k * 2 + 1] = DataUtils.toHalfFloat(high[k]! / light[k]!);
    }
    map.value.dispose();
    map.value = chart(data, w, h);
    area.value.set(left, top, wide, deep);
}

/** La luce dei lampioni nel punto che si sta dipingendo: piena all'altezza della lanterna e sotto, poi svanisce verso i tetti. */
export function lamplight(): V3 {
    const at = positionWorld.xz.sub(vec2(area.x, area.y)).div(vec2(area.z, area.w)), seen = map.sample(at).level(float(0));
    const fade = saturate(positionWorld.y.sub(seen.g).mul(0.24).oneMinus());
    return color('#ffcd92').mul(seen.r.mul(fade.mul(fade)).mul(mood.night).mul(0.9)) as V3;
}
