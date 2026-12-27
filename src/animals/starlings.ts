import { type Node } from 'three/webgpu';
import { cameraPosition, cos, mix, positionWorld, saturate, sin, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { air, toPoint } from '../render/sky';
import { clamp, type Near } from './minds';
import { Animal } from './rig';
import { swarm, type Member, type Shape, type Swarm } from './swarm';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
const TAU = Math.PI * 2;

/** Uno storno visto da lontano: corpo a fuso e due ali a punta. Ingrandito, perché a cento metri resti un segno. */
const STARLING: Shape = {
    points: [0, 0, 0.34, -0.1, 0, -0.02, 0.1, 0, -0.02, -0.1, 0, -0.02, 0.1, 0, -0.02, 0, 0, -0.32,
        0.06, 0, 0.16, 0.06, 0, -0.16, 0.68, 0, -0.12, -0.06, 0, 0.16, -0.06, 0, -0.16, -0.68, 0, -0.12],
    wing: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    tone: [0.7, 1, 1, 1, 1, 0.8, 1, 1, 0.6, 1, 1, 0.6],
};

/** Il nastro lungo cui volano: una curva chiusa che si torce col tempo. Le onde di densità lo percorrono e lo strizzano. */
function murmuration({ seed, rnd, time: t }: Member): V3 {
    const wave = sin(seed.mul(3).add(t.mul(0.19)).mul(TAU)).mul(0.1).add(sin(seed.mul(7).sub(t.mul(0.11)).mul(TAU)).mul(0.025));
    const a = seed.add(t.mul(0.042)).add(wave).mul(TAU);
    const p1 = t.mul(0.13), p2 = t.mul(0.091).add(1.7), p3 = t.mul(0.17).add(4.0);
    const x = sin(a.add(p1)).add(sin(a.mul(2).add(p2)).mul(0.45)).add(sin(a.mul(3).sub(p3)).mul(0.18));
    const z = cos(a.add(p1.mul(0.8))).mul(0.8).add(cos(a.mul(2).sub(p3)).mul(0.4));
    const y = sin(a.mul(2).add(p3)).mul(0.26).add(sin(a.add(p2)).mul(0.2)).add(cos(a.mul(3).add(p1)).mul(0.1));
    // Largo dove lo sciame si apre in un velo, stretto dove si annoda
    const wide = sin(a.mul(2).sub(t.mul(0.37)).add(1)).mul(0.5).add(0.5).pow(1.5).mul(0.85).add(0.15);
    const breathe = sin(t.mul(0.07)).mul(0.22).add(1);
    const cloud = rnd.sub(0.5).mul(vec3(1, 0.5, 1)).mul(rnd.z.mul(0.6).add(0.7));
    const swirl = vec3(sin(a.mul(5).add(rnd.x.mul(TAU))), cos(a.mul(4).add(rnd.y.mul(TAU))), sin(a.mul(6).add(rnd.z.mul(TAU)))).mul(1.6);
    const drift = vec3(sin(t.mul(0.05)).mul(22), sin(t.mul(0.037).add(2)).mul(8), cos(t.mul(0.043)).mul(22));
    return vec3(x, y, z).mul(17).mul(breathe).add(cloud.mul(wide).mul(22)).add(swirl).add(drift) as V3;
}

/**
 * La murmurazione degli storni al tramonto: migliaia di uccelli in un solo disegno, mossi dalla scheda grafica.
 * Si colloca nel punto attorno a cui lo sciame gira (largo un'ottantina di metri: va tenuto alto e lontano).
 */
export class Starlings extends Animal {
    /** Quanti uccelli ha lo sciame. */
    readonly birds: number;
    private readonly flock: Swarm;

    /** @param leggero un quarto degli uccelli, per i telefoni */
    constructor(leggero = false, count = 3200) {
        super();
        this.birds = leggero ? Math.round(count / 4) : count;
        this.flock = swarm(this.birds, STARLING, {
            path: murmuration,
            // Battono in fretta, ognuno col suo tempo, con brevi planate
            beat: ({ rnd, time }) => sin(time.mul(rnd.x.mul(4).add(15)).add(rnd.z.mul(40))).mul(0.85).mul(saturate(sin(time.mul(0.9).add(rnd.y.mul(30))).add(0.8))) as F,
            colour: (tone) => {
                // Sagome scure, che la foschia schiarisce con la distanza
                const far = saturate(positionWorld.distance(cameraPosition).div(700));
                return mix(vec3(0.035, 0.032, 0.04).mul(tone), air(toPoint), far.mul(0.55)).mul(mood.exposure) as V3;
            },
        });
        this.add(this.flock.mesh);
    }

    /** Quanti se ne vedono, da 0 a 1: lo sciame compare e sparisce infittendosi e diradandosi. */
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
