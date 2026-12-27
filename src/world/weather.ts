import { AdditiveBlending, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, float, floor, Fn, fract, normalize, positionGeometry, smoothstep, step, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { seeded } from './data';
import type { Land } from './ground';

const quads = (count: number, seed: number): InstancedBufferGeometry => {
    const plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry(), random = seeded(seed), seat = new Float32Array(count * 4);
    for (let i = 0; i < seat.length; i++) seat[i] = random();
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setIndex(plane.getIndex());
    geometry.setAttribute('seat', new InstancedBufferAttribute(seat, 4));
    geometry.instanceCount = count;
    return geometry;
};

/** Il tempo che fa. Chi racconta sceglie dove vuole arrivare; nuvole, pioggia e terra bagnata ci vanno con calma, ognuna al suo passo. */
export class Weather extends Group {
    /** Meta: 0 sereno, 1 temporale. */
    storm = 0;
    fog = 0;
    /** Quanto sono al riparo le gatte: lì accanto non piove. */
    readonly shelter = uniform(0);
    private bow = 0;
    private readonly drops: Mesh;
    private readonly splashes: Mesh;

    constructor(land: Land, density: number) {
        super();
        this.drops = rain(Math.round(2600 * density), this.shelter);
        this.splashes = rings(land, Math.round(900 * density));
        this.add(this.drops, this.splashes);
    }

    get raining(): number {
        return mood.rain.value;
    }

    update(dt: number, covered: boolean): void {
        const go = (from: number, to: number, seconds: number): number => from + Math.sign(to - from) * Math.min(Math.abs(to - from), dt / seconds);
        mood.cloud.value = go(mood.cloud.value, this.storm, this.storm > mood.cloud.value ? 22 : 34);
        const pour = Math.max(0, (mood.cloud.value - 0.62) / 0.38) * this.storm, was = mood.rain.value;
        mood.rain.value = go(was, pour, was > pour ? 12 : 9);
        mood.wet.value = go(mood.wet.value, mood.rain.value > 0.15 ? 1 : 0, mood.rain.value > 0.15 ? 20 : 420);
        mood.mist.value = go(mood.mist.value, this.fog, 16);
        // L'arcobaleno arriva quando smette e resta un paio di minuti
        if (was > 0.05 && mood.rain.value <= 0.05) this.bow = 130;
        this.bow = Math.max(0, this.bow - dt);
        mood.rainbow.value = go(mood.rainbow.value, this.bow > 0 ? 1 - mood.night.value : 0, 9);
        this.shelter.value += ((covered ? 1 : 0) - this.shelter.value) * Math.min(1, dt * 3);
        this.visible = mood.rain.value > 0.01;
    }

    /** Riprende un salvataggio, o salta al dopo. */
    calm(): void {
        this.storm = this.fog = this.bow = 0;
        for (const key of ['cloud', 'rain', 'wet', 'mist', 'rainbow'] as const) mood[key].value = 0;
    }
}

/** Righe d'argento che cadono in una scatola attorno a chi guarda. */
function rain(count: number, shelter: ReturnType<typeof uniform<'float', number>>): Mesh {
    const span = 15, material = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide })), fade = varyingProperty('float', 'vRain');
    material.vertexNode = Fn(() => {
        const s = attribute<'vec4'>('seat', 'vec4'), t = mood.time, fall = vec3(0.09, -1, 0.05), speed = s.w.mul(3).add(8);
        const free = s.xyz.mul(span).add(fall.mul(t.mul(speed)));
        const at = free.add(floor(cameraPosition.sub(free).div(span).add(0.5)).mul(span)).toVar(), away = at.distance(cameraPosition);
        const side = normalize(cross(fall, at.sub(cameraPosition)));
        fade.assign(step(s.w, mood.rain).mul(smoothstep(span / 2, 3, away)).mul(smoothstep(mix(0.35, 2.6, shelter), mix(0.8, 3.6, shelter), away)));
        const p = at.add(side.mul(positionGeometry.x.mul(0.0045).mul(away.mul(0.16).add(0.7)))).add(fall.mul(positionGeometry.y.mul(0.42)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(p, 1)));
    })();
    material.colorNode = mood.horizon.mul(1.15).add(vec3(0.05, 0.06, 0.08));
    material.opacityNode = fade.mul(smoothstep(0, 0.35, uv().y)).mul(smoothstep(1, 0.8, uv().y)).mul(0.38);
    const mesh = new Mesh(quads(count, 41), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    return mesh;
}

const mix = (a: number, b: number, t: ReturnType<typeof uniform<'float', number>>) => t.mul(b - a).add(a);

/** Cerchi delle gocce sul selciato. */
function rings(land: Land, count: number): Mesh {
    const span = 13, material = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false })), age = varyingProperty('float', 'vAge');
    material.vertexNode = Fn(() => {
        const s = attribute<'vec4'>('seat', 'vec4'), beat = mood.time.mul(1.7).add(s.w.mul(17)), turn = floor(beat), life = fract(beat);
        const seat = fract(s.xy.add(vec2(0.37, 0.71).mul(turn))).mul(span), xz = seat.add(floor(cameraPosition.xz.sub(seat).div(span).add(0.5)).mul(span)).toVar();
        const paved = step(land.edges(xz as never, true).x, -0.1), size = life.mul(0.05).add(0.008).mul(paved).mul(step(s.z, mood.rain));
        age.assign(life);
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(xz.x.add(positionGeometry.x.mul(size)), land.height(xz as never).add(0.012), xz.y.add(positionGeometry.y.mul(size)), 1)));
    })();
    material.side = DoubleSide;
    const r = uv().sub(0.5).length().mul(2);
    material.colorNode = mood.horizon.mul(smoothstep(0.55, 0.85, r).mul(smoothstep(1, 0.88, r))).mul(age.oneMinus()).mul(float(0.5));
    const mesh = new Mesh(quads(count, 43), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
}

/** Un lampo lontano, mai abbagliante: schiarisce il cielo per un attimo. Restituisce quanta luce c'è adesso. */
export class Lightning {
    private left = 0;
    readonly from = new Vector3();

    strike(from: Vector3): void {
        this.left = 0.7;
        this.from.copy(from);
    }

    update(dt: number): number {
        this.left = Math.max(0, this.left - dt);
        return this.left > 0 ? Math.sin((1 - this.left / 0.7) * Math.PI) ** 2 * 0.55 : 0;
    }
}
