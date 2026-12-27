import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Node } from 'three/webgpu';
import {
    attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, Fn, floor, normalize, positionGeometry, saturate, sin, smoothstep, uv, varyingProperty, vec3, vec4,
} from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { seeded } from './data';

/** Pulviscolo e semi sospesi: quasi invisibili, si accendono guardando verso il sole. */
export function motes(count = 420): Mesh {
    const span = 11, random = seeded(5), seat = new Float32Array(count * 4);
    for (let i = 0; i < seat.length; i++) seat[i] = random();
    const plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setIndex(plane.getIndex());
    geometry.setAttribute('seat', new InstancedBufferAttribute(seat, 4));
    geometry.instanceCount = count;

    const glow = varyingProperty('float', 'vGlow');
    const material = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }));
    material.vertexNode = Fn(() => {
        const s = attribute<'vec4'>('seat', 'vec4'), t = mood.time;
        const drift = vec3(t.mul(0.11).add(sin(t.mul(0.5).add(s.w.mul(40))).mul(0.25)), sin(t.mul(0.37).add(s.w.mul(70))).mul(0.3), t.mul(0.06));
        const free = s.xyz.mul(span).add(drift);
        const at = free.add(floor(cameraPosition.sub(free).div(span).add(0.5)).mul(span)).toVar();
        const away = at.distance(cameraPosition).toVar();
        const toward = saturate(normalize(at.sub(cameraPosition)).dot(mood.toSun));
        glow.assign(toward.pow(3).mul(0.9).add(0.07).mul(smoothstep(span / 2, 2.5, away)).mul(smoothstep(0.25, 0.9, away)).mul(sin(t.mul(1.3).add(s.w.mul(90))).mul(0.35).add(0.65)));
        const size = s.w.mul(0.007).add(0.004);
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1)).add(vec4(positionGeometry.xy.mul(size), 0, 0)));
    })();
    const round = smoothstep(0.5, 0.1, uv().sub(0.5).length());
    material.colorNode = mood.sun.mul(mood.power.mul(0.34)).mul(glow).mul(round) as unknown as Node<'vec3'>;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return mesh;
}
