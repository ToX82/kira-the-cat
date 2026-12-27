import { BufferAttribute, BufferGeometry, Mesh, NodeMaterial, type Scene } from 'three/webgpu';
import { attribute, cameraPosition, color, exp, mix, normalize, positionWorld, saturate, smoothstep, texture, varying, vec2, vec3, atan, step, float } from 'three/tsl';
import { mood } from '../render/mood';
import { air, toPoint, veil } from '../render/sky';
import { tinge } from '../render/palette';
import type { Textures } from '../render/textures';
import type { Alps } from './data';

/** Il profilo vero delle Alpi: Monviso a nord-ovest, Argentera a sud-ovest, Bisalta in fondo ai campi. */
export function addAlps(scene: Scene, alps: Alps, tex: Textures): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(alps.positions, 3));
    const normals = new Float32Array(alps.normals.length), info = new Float32Array(alps.info.length);
    alps.normals.forEach((v, i) => (normals[i] = v / 127));
    alps.info.forEach((v, i) => (info[i] = i % 2 ? (v * 2) / 1000 : v / 1000));
    geometry.setAttribute('slope', new BufferAttribute(normals, 4));
    geometry.setAttribute('info', new BufferAttribute(info, 2));
    geometry.setIndex(new BufferAttribute(alps.index, 1));

    const material = new NodeMaterial();
    material.fog = false;
    const n = normalize(varying(attribute<'vec4'>('slope', 'vec4').xyz)), real = varying(attribute<'vec2'>('info', 'vec2'));
    const altitude = real.x, kilometres = real.y;
    // Boschi e canaloni: macchie morbide, della stessa grandezza a ogni distanza
    const view = positionWorld.sub(cameraPosition);
    const sheet = vec2(atan(view.x, view.z).mul(5), view.y.div(view.xz.length()).mul(6.5));
    const s = texture(tex.noise, sheet.mul(0.4)).rgb.sub(0.5).mul(2);
    const fine = texture(tex.noise, sheet.mul(1.3).add(0.4)).rgb.sub(0.5).mul(2);
    const bent = normalize(n.add(vec3(s.y, 0, s.z).mul(0.3)).add(vec3(fine.y, 0, fine.z).mul(0.2)));
    const high = altitude.add(s.x.mul(0.16)).add(fine.x.mul(0.1));
    const steep = smoothstep(0.86, 0.6, n.y.add(fine.x.mul(0.06)));
    const green = mix(color(tinge.forest), color(tinge.alp), smoothstep(1.35, 1.95, high));
    const stone = mix(green, color(tinge.rock), smoothstep(1.9, 2.5, high.add(steep.mul(0.5))));
    const snow = smoothstep(2.72, 3.05, high.add(n.y.sub(0.75).mul(0.8)).add(n.z.mul(-0.22)));
    const body = mix(stone, color(tinge.snow), snow.mul(steep.mul(0.55).oneMinus()));
    const facing = bent.dot(mood.toSun);
    const lit = mix(smoothstep(-0.05, 0.5, facing), saturate(facing), 0.4);
    const light = mood.sun.mul(mood.power).mul(lit).mul(0.32).add(mood.shade.mul(mood.ambient).mul(0.55));
    // Le creste escono dalla foschia, i piedi ci affondano
    const lost = exp(kilometres.mul(0.013).add(exp(toPoint.y.max(0).mul(-15)).mul(1.15)).mul(mood.haze).negate()).oneMinus();
    material.colorNode = mix(body.mul(light), mix(veil(), air(vec3(toPoint.x, toPoint.y.mul(0.6).add(0.02), toPoint.z).normalize()), smoothstep(0.02, 0.2, toPoint.y).mul(0.6)), lost.mul(0.985));
    material.opacityNode = step(float(-1), altitude);

    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    scene.add(mesh);
    return mesh;
}
