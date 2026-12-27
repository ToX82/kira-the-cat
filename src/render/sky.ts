import { BackSide, Mesh, MeshBasicNodeMaterial, SphereGeometry, type Node, type Scene } from 'three/webgpu';
import {
    abs, atan, cameraPosition, exp, float, Fn, fog, hash, mix, normalize, positionWorld, saturate, smoothstep, step, texture, vec2, vec3, floor, fract, length, time,
} from 'three/tsl';
import { mood } from './mood';
import type { Textures } from './textures';

/** Quanta altezza di cielo copre la striscia delle nuvole, in radianti: come in tools/world/clouds.py. */
const STRIP = (67.5 * Math.PI) / 180;

type V3 = Node<'vec3'>;
type F = Node<'float'>;

/** Colore dell'aria in una direzione: lo usano cielo, foschia e montagne, così tutto si scioglie nello stesso orizzonte. */
export function air(dir: V3): V3 {
    const up = dir.y.max(0);
    const flat = normalize(vec3(dir.x, 0, dir.z)).dot(normalize(vec3(mood.toSun.x, 0, mood.toSun.z)));
    const side = smoothstep(-0.35, 1, flat);
    const low = mix(mood.horizon, mood.glow, side.mul(exp(up.mul(-4.2))));
    const base = mix(low, mood.zenith, smoothstep(0, 0.62, up.pow(0.72)));
    const near = saturate(dir.dot(mood.toSun));
    const halo = near.pow(7).mul(0.2).add(near.pow(60).mul(0.4));
    return base.add(mood.sun.mul(halo).mul(mood.power.mul(0.22).min(0.8))) as V3;
}

/**
 * Due arie sovrapposte: una foschia alta che sbiadisce il lontano e un velo basso, a banchi, che mangia i piedi delle cose.
 * Le quote si contano dalla camera, che sta sempre a un palmo da terra.
 */
function thickness(tex: Textures): F {
    const dist = positionWorld.distance(cameraPosition), rise = positionWorld.y.sub(cameraPosition.y);
    const along = (depth: number): F => {
        const h = rise.div(depth).toVar();
        const safe = h.abs().lessThan(0.01).select(float(0.01), h);
        return exp(safe.negate().max(-1.2)).oneMinus().div(safe).clamp(0, 2.2) as F;
    };
    const banks = texture(tex.noise, positionWorld.xz.mul(0.006).add(vec2(mood.time.mul(0.0016), 0))).r;
    const high = dist.mul(0.00095).mul(along(38));
    const low = dist.sub(14).max(0).mul(0.0021).mul(along(2.6)).mul(smoothstep(0.32, 0.72, banks).mul(0.9).add(0.25));
    // La nebbia dei campi: a pochi passi già si perde la sorella
    const bank = dist.sub(1.6).max(0).mul(0.13).mul(mood.mist).mul(banks.mul(0.7).add(0.65)).mul(along(9));
    return exp(high.add(low).mul(mood.haze).add(bank).negate()).oneMinus() as F;
}

/** Colore della foschia: azzurro d'estate, miele verso il sole. Vela solo il lontano. */
export function veil(): V3 {
    const dir = vec3(toPoint.x, toPoint.y.max(0.02), toPoint.z);
    const warm = saturate(toPoint.dot(mood.toSun)).pow(5);
    return air(dir).mul(mix(vec3(0.9, 0.96, 1.02), vec3(1.02, 0.97, 0.9), warm)) as V3;
}

export const toPoint = normalize(positionWorld.sub(cameraPosition)) as V3;

export function addSky(scene: Scene, tex: Textures): Mesh {
    const colour = Fn(() => {
        const dir = toPoint.toVar();
        const sky = air(dir).toVar();

        const sheet = dir.xz.div(dir.y.abs().add(0.35));

        // Stelle: un punto per cella, solo di notte
        const grid = dir.xz.div(dir.y.max(0.05).add(0.6)).mul(95);
        const cell = floor(grid);
        const rnd = hash(cell.x.add(cell.y.mul(311)).add(9000));
        const spot = vec2(hash(cell.x.mul(17).add(cell.y).add(5000)), hash(cell.y.mul(29).add(cell.x).add(7000))).mul(0.7).add(0.15);
        const star = smoothstep(0.1, 0, length(fract(grid).sub(spot))).mul(step(0.86, rnd));
        const blink = time.mul(rnd.mul(3).add(0.6)).add(rnd.mul(60)).sin().mul(0.3).add(0.7);
        sky.addAssign(vec3(0.8, 0.88, 1).mul(star).mul(blink).mul(mood.night).mul(smoothstep(0.02, 0.3, dir.y)).mul(rnd.sub(0.82).mul(6)));

        // La Via Lattea nella notte sulla balla di fieno
        const river = smoothstep(0.34, 0, abs(dir.dot(vec3(0.62, 0.31, -0.72)).add(texture(tex.noise, dir.xz.mul(0.7)).r.sub(0.5).mul(0.24))));
        sky.addAssign(mix(vec3(0.16, 0.2, 0.42), vec3(0.5, 0.42, 0.52), river).mul(river.mul(texture(tex.noise, sheet.mul(0.9)).b.mul(1.1).add(0.2))).mul(mood.stars).mul(mood.night).mul(smoothstep(0, 0.25, dir.y)).mul(0.5));

        // Arcobaleno: sta sempre dalla parte opposta al sole, a 42 gradi dalla sua ombra
        const bow = dir.dot(mood.toSun.negate()).acos().sub(0.7).div(0.045).toVar();
        const band = smoothstep(0, 0.25, bow).mul(smoothstep(1, 0.75, bow));
        const spectrum = saturate(vec3(bow.sub(0.86), bow.sub(0.52), bow.sub(0.2)).abs().mul(-3.1).add(1.15));
        sky.addAssign(spectrum.mul(band).mul(mood.rainbow).mul(smoothstep(0.02, 0.12, dir.y)).mul(0.85));

        // I cumuli: una striscia modellata che fa il giro dell'orizzonte e scivola piano. La luce è quella dell'ora.
        const round = atan(dir.x, dir.z).div(6.2832).add(mood.time.mul(0.00012)), high = dir.y.max(0).asin().div(STRIP);
        const puff = texture(tex.clouds, vec2(round, high.oneMinus())).level(float(0)).toVar();
        const face = puff.xy.mul(2).sub(1), side = normalize(vec3(dir.z, 0, dir.x.negate())), facing = saturate(float(1).sub(face.dot(face))).sqrt();
        const relief = side.mul(face.x).add(vec3(0, face.y, 0)).sub(normalize(vec3(dir.x, 0, dir.z)).mul(facing));
        const near = saturate(dir.dot(mood.toSun)).toVar();
        const lit = saturate(relief.dot(mood.toSun).mul(0.55).add(face.y.mul(0.22)).add(0.52).sub(puff.z.mul(0.2)));
        const dark = mix(mood.horizon, mood.zenith, 0.34).mul(mix(float(1.14), float(0.5), mood.night));
        const light = mix(mood.sun, vec3(1), mix(float(0.72), float(0.3), mood.night)).mul(mood.power.mul(0.2).add(mix(float(0.5), float(0.07), mood.night)));
        // In controluce il bordo sottile si accende
        const lining = near.pow(6).mul(puff.z.oneMinus()).mul(0.9);
        const cumulus = mix(dark, light, smoothstep(0.16, 1.02, lit)).add(mood.glow.mul(lining));
        const there = puff.w.mul(smoothstep(0.015, 0.07, dir.y)).mul(smoothstep(1, 0.96, high)).mul(mood.cloud.mul(-0.7).add(1));
        sky.assign(mix(sky, mix(cumulus, air(dir), smoothstep(0.3, 0.02, dir.y).mul(0.42).add(0.04)), there));

        // Il temporale: una coperta grigia e mossa che si chiude sopra tutto
        const plane = dir.xz.div(dir.y.max(0).add(0.2)).mul(0.07).add(vec2(mood.time.mul(0.0011), mood.time.mul(0.0004)));
        const rolls = texture(tex.noise, plane.mul(0.42)).r.add(texture(tex.noise, plane.mul(1.7).add(0.3)).b.mul(0.4)).toVar();
        const lid = smoothstep(0, 0.4, rolls.add(mood.cloud.mul(1.5)).sub(1.35)).mul(smoothstep(0, 0.02, mood.cloud));
        sky.assign(mix(sky, mix(dark, air(dir), 0.35).mul(rolls.mul(0.6).add(0.5)).mul(0.86), lid));

        const disc = smoothstep(0.99955, 0.99994, dir.dot(mood.toSun)).pow(2).mul(there.max(lid).oneMinus());
        return sky.add(mix(mood.sun, vec3(1), 0.4).mul(disc).mul(mix(float(4), float(1.6), mood.night)));
    });

    const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    material.colorNode = colour();
    const dome = new Mesh(new SphereGeometry(5200, 48, 24), material);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    dome.onBeforeRender = (_r, _s, camera) => {
        dome.position.setFromMatrixPosition(camera.matrixWorld);
        dome.updateMatrixWorld();
    };
    scene.add(dome);

    scene.fogNode = fog(veil(), thickness(tex).mul(0.97));
    return dome;
}
