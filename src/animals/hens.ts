import type { Vector3 } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { BirdBody } from './bird';
import { ease, HenMind, lerp, smooth, type HenState, type Near } from './minds';
import { Animal, type Models } from './rig';

export const HEN_COLOURS = ['fulva', 'bianca', 'barrata'] as const;
export type HenColour = (typeof HEN_COLOURS)[number];

/** Una gallina dell'aia. Ognuna va per conto suo. */
export class Hen extends Animal {
    readonly mind: HenMind;
    private readonly body: BirdBody;
    private phase = Math.random();
    private clock = Math.random() * 10;
    private yaw = 0;
    private run = 0;

    constructor(models: Models, tex: Textures, colour: HenColour = 'fulva', seed = 1) {
        super();
        this.mind = new HenMind(seed);
        this.body = new BirdBody(models, 'hen', tex, { columns: HEN_COLOURS.length, column: HEN_COLOURS.indexOf(colour) });
        this.add(this.body.root);
    }

    get state(): HenState {
        return this.mind.state;
    }

    set onCluck(call: (() => void) | null) {
        this.mind.onCluck = call;
    }

    /** La fa scappare da un punto. */
    scare(from: Vector3): void {
        this.mind.scare(from);
    }

    override place(x: number, y: number, z: number, yaw = 0): this {
        this.mind.settle(x, y, z, yaw);
        return super.place(x, y, z, yaw);
    }

    update(dt: number, near: Near): void {
        const { mind, body } = this;
        mind.update(dt, near);
        this.position.copy(mind.at);
        this.rotation.y = mind.heading;
        this.clock += dt;
        this.run = ease(this.run, mind.state === 'scappa' ? 1 : 0, 8, dt);
        const run = this.run, stride = lerp(0.075, 0.16, run), duty = lerp(0.62, 0.42, run);
        this.phase += (mind.speed * dt) / (stride / duty);
        const moving = smooth(0.03, 0.15, mind.speed);
        if (moving > 0) body.walk(this.phase, stride * moving, lerp(0.028, 0.05, run), duty);
        else body.stand();
        // La testa resta ferma mentre il corpo avanza, poi scatta: due volte per ciclo
        const u = (this.phase * 2) % 1, bob = (u < 0.72 ? 0.5 - u / 0.72 : (u - 0.72) / 0.28 - 0.5) * (stride / duty) * 0.5;
        const peck = mind.peck, breath = Math.sin(this.clock * 2.2) * 0.004;
        body.lift = breath - peck * 0.012 - run * 0.012 + Math.abs(Math.sin(this.phase * Math.PI * 2)) * 0.006 * moving;
        body.pitch = peck * 0.62 + run * 0.3;
        body.neck = peck * 1.15 + run * 0.75;
        body.thrust = bob * moving * (1 - run) * (1 - peck);
        body.headPitch = peck * 2.1 + run * 0.55;
        this.yaw = ease(this.yaw, mind.glance, 26, dt);
        body.headYaw = this.yaw * (1 - peck);
        body.headRoll = this.yaw * 0.25 * (1 - peck);
        body.tail = -peck * 0.25 + run * 0.35 + Math.sin(this.clock * 1.3) * 0.03;
        body.wings = mind.flutter * 0.85;
        body.flap = 0.25 + Math.sin(this.clock * 30) * 0.55;
        body.bend = Math.sin(this.clock * 30 - 1) * 0.35 - 0.15;
        body.apply();
    }
}
