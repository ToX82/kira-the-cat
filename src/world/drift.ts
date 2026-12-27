import { AdditiveBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Node } from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, color, cos, float, Fn, fract, mix, positionGeometry, sin, smoothstep, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { seeded } from './data';

interface Recipe {
    count: number;
    /** Raggio attorno all'origine, salita in metri, vite al secondo, ampiezza dell'ondeggiare, grandezza. */
    spread: number;
    rise: number;
    rate: number;
    sway: number;
    size: number;
    colours: [string, string];
    opacity: number;
    /** Foglia che si rigira, soffio morbido, scintilla che si somma alla luce, o stellina che si vede anche al sole. */
    look: 'foglia' | 'soffio' | 'scintilla' | 'stella';
}

type V3 = Node<'vec3'>;

/** Cose leggere che stanno per aria: foglie, vapore, odori, lucciole. Vivono tutte sulla scheda grafica, si guida solo da dove a dove e quanto. */
export class Drift extends Mesh {
    readonly from = uniform(new Vector3());
    /** Se diverso da `from`, le particelle viaggiano fin lì invece di salire. */
    readonly to = uniform(new Vector3());
    readonly strength = uniform(0);
    readonly wind = uniform(new Vector3());
    private wanted = 0;

    constructor(r: Recipe, seed = 71, travels = false) {
        const plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry(), random = seeded(seed), seat = new Float32Array(r.count * 4);
        for (let i = 0; i < seat.length; i++) seat[i] = random();
        geometry.setAttribute('position', plane.getAttribute('position'));
        geometry.setAttribute('uv', plane.getAttribute('uv'));
        geometry.setIndex(plane.getIndex());
        geometry.setAttribute('seat', new InstancedBufferAttribute(seat, 4));
        geometry.instanceCount = r.count;
        const material = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, ...(r.look === 'scintilla' && { blending: AdditiveBlending, fog: false }) }));
        super(geometry, material);

        const fade = varyingProperty('float', 'vFade'), tone = varyingProperty('float', 'vTone');
        material.vertexNode = Fn(() => {
            const s = attribute<'vec4'>('seat', 'vec4'), t = mood.time, life = fract(t.mul(r.rate).mul(s.z.mul(0.5).add(0.75)).add(s.w)).toVar();
            const a = s.x.mul(6.283), out = s.y.sqrt().mul(r.spread), wave = vec3(sin(t.mul(1.1).add(s.w.mul(40)).add(life.mul(5))), sin(t.mul(0.7).add(s.x.mul(50))).mul(0.5), cos(t.mul(0.9).add(s.y.mul(60)).add(life.mul(4)))).mul(r.sway);
            const ring = vec3(cos(a).mul(out), 0, sin(a).mul(out));
            const path: V3 = travels
                ? mix(this.from, this.to, life).add(ring).add(vec3(0, sin(life.mul(3.1416)).mul(r.rise), 0)) as V3
                : this.from.add(ring).add(vec3(0, life.mul(r.rise), 0)) as V3;
            const at = path.add(wave.mul(life.mul(0.8).add(0.2))).add(this.wind.mul(life)).toVar();
            const size = float(r.size).mul(s.z.mul(0.8).add(0.6)).mul(r.look === 'soffio' ? life.mul(2.2).add(0.5) : float(1));
            fade.assign(smoothstep(0, 0.12, life).mul(smoothstep(1, 0.6, life)).mul(this.strength).mul(r.opacity));
            tone.assign(s.z);
            if (r.look !== 'foglia') return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1)).add(vec4(positionGeometry.xy.mul(size), 0, 0)));
            const turn = t.mul(s.x.mul(3).add(1.5)).add(s.w.mul(30)), tip = t.mul(s.y.mul(4).add(1)).add(s.z.mul(20)), g = positionGeometry.xy.mul(vec2(size, size.mul(0.6)));
            const flat = vec3(g.x.mul(cos(turn)).sub(g.y.mul(sin(turn)).mul(cos(tip))), g.y.mul(sin(tip)), g.x.mul(sin(turn)).add(g.y.mul(cos(turn)).mul(cos(tip))));
            return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at.add(flat), 1)));
        })();
        const p = uv().sub(0.5).mul(2), light = r.look === 'scintilla' ? float(1) : r.look === 'stella' ? mix(float(1.7), float(0.95), mood.night) : mood.power.mul(0.16).add(mood.ambient.mul(0.36));
        // Quattro punte sottili attorno a un cuore tondo
        const star = smoothstep(0.62, 0.12, p.x.abs().pow(0.5).add(p.y.abs().pow(0.5)).mul(0.62)).max(smoothstep(0.34, 0.1, p.length()));
        const shape = r.look === 'stella' ? star : r.look === 'foglia' ? smoothstep(1, 0.86, p.x.abs().add(p.y.mul(p.y))) : smoothstep(1, 0, p.length()).pow(r.look === 'soffio' ? 1.4 : 2.2);
        material.colorNode = mix(color(r.colours[0]), color(r.colours[1]), tone).mul(light);
        material.opacityNode = shape.mul(fade);
        this.frustumCulled = false;
        this.renderOrder = 7;
        this.visible = false;
    }

    blow(at: Vector3, amount: number): void {
        this.from.value.copy(at);
        this.wanted = amount;
    }

    settle(dt: number, seconds = 1.5): void {
        const s = this.strength.value;
        this.strength.value = s + Math.sign(this.wanted - s) * Math.min(Math.abs(this.wanted - s), dt / seconds);
        this.visible = this.strength.value > 0.005;
    }

    still(): void {
        this.wanted = 0;
    }
}

export const leaves = (): Drift => new Drift({ count: 320, spread: 7, rise: 2.6, rate: 0.32, sway: 1.1, size: 0.09, colours: ['#d9a648', '#b9632f'], opacity: 1, look: 'foglia' }, 71);
export const steam = (): Drift => new Drift({ count: 46, spread: 0.24, rise: 0.95, rate: 0.28, sway: 0.09, size: 0.17, colours: ['#fff6e6', '#e9eef2'], opacity: 0.16, look: 'soffio' }, 72);
/** L'odore della sorella: un filo rosa dal naso verso di lei. */
export const scent = (): Drift => new Drift({ count: 60, spread: 0.07, rise: 0.2, rate: 0.34, sway: 0.07, size: 0.05, colours: ['#ff9fb8', '#e7b3ff'], opacity: 0.85, look: 'stella' }, 73, true);
/** Le stelline attorno a una cosa che aspetta una zampa. */
export const glimmer = (): Drift => new Drift({ count: 16, spread: 0.24, rise: 0.55, rate: 0.42, sway: 0.04, size: 0.075, colours: ['#fff0b0', '#ffc24a'], opacity: 1, look: 'stella' }, 75);
export const fireflies = (): Drift => new Drift({ count: 60, spread: 9, rise: 0.9, rate: 0.11, sway: 0.7, size: 0.05, colours: ['#e9ff8a', '#ffe27a'], opacity: 0.8, look: 'scintilla' }, 74);
