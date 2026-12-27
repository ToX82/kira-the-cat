import { Color, type Node, type Vector3 } from 'three/webgpu';
import { cos, mix, sin, smoothstep, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { clamp, type Near } from './minds';
import { Animal } from './rig';
import { swarm, type Shape, type Swarm } from './swarm';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
const TAU = Math.PI * 2;

/** Luce del momento per chi non ha un materiale dipinto: mezza dal cielo, mezza dal sole. */
const daylight = mood.shade.mul(mood.ambient).mul(0.55).add(mood.sun.mul(mood.power).mul(0.16)) as V3;

/** Rondine: corpo a fuso, ali a falce, coda a forcella. Tono 0 dorso blu notte, 1 ventre chiaro, 0,5 gola rossiccia. */
const SWALLOW: Shape = {
    points: [
        0, 0, 0.09, -0.02, 0, 0, 0.02, 0, 0, -0.02, 0, 0, 0.02, 0, 0, 0, 0, -0.07, // corpo
        0.015, 0, 0.035, 0.015, 0, -0.02, 0.17, 0, -0.07, -0.015, 0, 0.035, -0.015, 0, -0.02, -0.17, 0, -0.07, // ali
        0, 0, -0.05, 0.012, 0, -0.07, 0.04, 0, -0.16, 0, 0, -0.05, -0.012, 0, -0.07, -0.04, 0, -0.16, // coda
    ],
    wing: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0],
    tone: [0.5, 1, 1, 0.9, 0.9, 0.8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

/** Farfalla: due ali per parte, viste dall'alto. Tono 0 colore pieno, 1 punta scura. */
const BUTTERFLY: Shape = {
    points: [
        0.004, 0, 0.012, 0.03, 0, 0.03, 0.034, 0, 0.002, 0.004, 0, 0.012, 0.034, 0, 0.002, 0.004, 0, -0.004,
        0.004, 0, -0.004, 0.028, 0, -0.004, 0.02, 0, -0.028, 0.004, 0, -0.004, 0.02, 0, -0.028, 0.004, 0, -0.016,
        -0.004, 0, 0.012, -0.03, 0, 0.03, -0.034, 0, 0.002, -0.004, 0, 0.012, -0.034, 0, 0.002, -0.004, 0, -0.004,
        -0.004, 0, -0.004, -0.028, 0, -0.004, -0.02, 0, -0.028, -0.004, 0, -0.004, -0.02, 0, -0.028, -0.004, 0, -0.016,
        0.003, 0, 0.016, -0.003, 0, 0.016, 0, 0, -0.018, // corpo
    ],
    wing: [0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0],
    tone: [0, 1, 0.6, 0, 0.6, 0, 0, 0.3, 0.5, 0, 0.5, 0, 0, 1, 0.6, 0, 0.6, 0, 0, 0.3, 0.5, 0, 0.5, 0, 2, 2, 2],
};
const WINGS = ['#fbf7e8', '#ffe45e', '#fbf7e8', '#8fc4ff', '#ffe45e', '#ff9d3c'];

abstract class Fliers extends Animal {
    protected abstract readonly flock: Swarm;

    /** Quanti se ne vedono, da 0 a 1. */
    get level(): number {
        return this.flock.level.value;
    }

    set level(value: number) {
        this.flock.level.value = clamp(value, 0, 1);
        this.visible = value > 0.001;
    }

    update(_dt: number, near: Near): void {
        this.flock.step(near.time);
    }
}

/** Rondini che volano basse attorno al punto in cui le si colloca: poche, in un solo disegno. */
export class Swallows extends Fliers {
    protected readonly flock: Swarm;

    constructor(count = 6, reach = 14) {
        super();
        this.flock = swarm(count, SWALLOW, {
            // Otto larghi e bassi, con picchiate fino a sfiorare terra e risalite
            path: ({ rnd, time }) => {
                const a = time.mul(rnd.x.mul(0.25).add(0.55)).add(rnd.y.mul(TAU * 3));
                const wide = rnd.z.mul(0.5).add(0.5).mul(reach);
                const x = sin(a).mul(wide).add(sin(a.mul(2.3).add(rnd.x.mul(9))).mul(reach * 0.22));
                const z = sin(a.mul(2).add(rnd.y.mul(5))).mul(wide.mul(0.55)).add(cos(a.mul(1.3)).mul(reach * 0.25));
                const y = sin(a.mul(1.7).add(rnd.z.mul(7))).mul(0.5).add(0.5).pow(2).mul(3.2).add(0.45).add(sin(a.mul(3.1)).mul(0.25));
                return vec3(x, y, z) as V3;
            },
            // Qualche colpo d'ala svelto, poi la planata
            beat: ({ rnd, time }) => sin(time.mul(38).add(rnd.x.mul(30))).mul(0.7).mul(smoothstep(-0.1, 0.5, sin(time.mul(2.3).add(rnd.z.mul(20))))).add(0.08) as F,
            colour: (tone) => mix(mix(vec3(0.03, 0.045, 0.1), vec3(0.42, 0.16, 0.1), smoothstep(0.35, 0.5, tone)), vec3(0.72, 0.68, 0.6), smoothstep(0.6, 0.85, tone)).mul(daylight) as V3,
            ahead: 0.05,
        });
        this.add(this.flock.mesh);
    }
}

/** Farfalle sui fiori: ognuna gira attorno al suo, ogni tanto ci si posa. I fiori sono punti nel mondo: il gruppo resta nell'origine. */
export class Butterflies extends Fliers {
    protected readonly flock: Swarm;

    constructor(flowers: Vector3[], count = flowers.length) {
        super();
        const tint = (rnd: V3): V3 => {
            // Ognuna pesca il suo colore tra bianco, giallo, arancio, azzurro
            let out = vec3(...new Color(WINGS[0]).toArray()) as V3;
            for (const [i, hex] of WINGS.entries()) out = mix(out, vec3(...new Color(hex).toArray()), smoothstep(i / WINGS.length - 0.001, i / WINGS.length + 0.001, rnd.x)) as V3;
            return out;
        };
        // Il doppio del vero: a un metro dal muso devono restare un segno di colore
        this.flock = swarm(count, { ...BUTTERFLY, points: BUTTERFLY.points.map((v) => v * 2) }, {
            path: ({ rnd, anchor, time }) => {
                const t = time.mul(rnd.y.mul(0.4).add(0.8)).add(rnd.x.mul(40));
                // Posata quando l'onda lenta è in alto; altrimenti svolazza a scatti attorno al cespuglio
                const rest = smoothstep(0.55, 0.8, sin(t.mul(0.23).add(rnd.z.mul(TAU))));
                const x = sin(t.mul(1.1)).mul(0.75).add(sin(t.mul(2.9).add(1)).mul(0.14));
                const z = cos(t.mul(0.9).add(2)).mul(0.75).add(sin(t.mul(3.4)).mul(0.14));
                const y = sin(t.mul(1.7)).mul(0.22).add(0.2).add(sin(t.mul(7.3)).abs().mul(0.07));
                return anchor.add(vec3(x, y, z).mul(rest.oneMinus())).add(vec3(0, 0.024, 0)) as V3;
            },
            beat: ({ rnd, time }) => {
                const t = time.mul(rnd.y.mul(0.4).add(0.8)).add(rnd.x.mul(40));
                const rest = smoothstep(0.55, 0.8, sin(t.mul(0.23).add(rnd.z.mul(TAU))));
                return mix(sin(time.mul(26).add(rnd.x.mul(50))).mul(0.75).add(0.55), sin(time.mul(1.6).add(rnd.x.mul(50))).mul(0.45).add(0.75), rest) as F;
            },
            colour: (tone, { rnd }) => mix(mix(tint(rnd), vec3(0.1, 0.08, 0.07), smoothstep(0.55, 1, tone).mul(0.75)), vec3(0.06, 0.05, 0.05), smoothstep(1.5, 1.6, tone)).mul(daylight) as V3,
            anchors: flowers,
            ahead: 0.12,
        });
        this.add(this.flock.mesh);
    }
}
