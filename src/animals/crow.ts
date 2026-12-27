import { Vector3, type Object3D } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { BirdBody } from './bird';
import { clamp, CrowMind, ease, smooth, wrap, type CrowState, type Near } from './minds';
import { Animal, type Models } from './rig';

/** Il corvo (qui una cornacchia grigia): saltella, inclina la testa, prende una cosa col becco e la porta dove gli si dice. */
export class Crow extends Animal {
    readonly mind: CrowMind;
    /** Ciò che vi si aggancia resta nel becco. */
    readonly beak: Object3D;
    private readonly body: BirdBody;
    private beat = 0;
    private clock = Math.random() * 10;
    private wings = 0;
    private tilt = 0;
    private bank = 0;
    private heading = 0;

    constructor(models: Models, tex: Textures, seed = 1) {
        super();
        this.mind = new CrowMind(seed);
        this.body = new BirdBody(models, 'crow', tex);
        this.beak = this.body.rig.attach('head', new Vector3(0, 0.264, 0.172));
        this.add(this.body.root);
    }

    get state(): CrowState {
        return this.mind.state;
    }

    set onTake(call: (() => void) | null) {
        this.mind.onTake = call;
    }

    set onLand(call: (() => void) | null) {
        this.mind.onLand = call;
    }

    set onCaw(call: (() => void) | null) {
        this.mind.onCaw = call;
    }

    /** Va fino al punto e dà una beccata: in quell'istante chiama `onTake`. */
    fetch(at: Vector3): void {
        this.mind.fetch(at);
    }

    /** Vola fino al punto e ci si posa: all'arrivo chiama `onLand`. */
    flyTo(perch: Vector3): void {
        this.mind.flyTo(perch);
    }

    caw(): void {
        this.mind.caw();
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
        const flying = mind.state === 'vola';
        this.wings = ease(this.wings, flying ? 1 : 0, flying ? 14 : 8, dt);
        const open = this.wings, v = mind.velocity, level = Math.hypot(v.x, v.z), climb = flying ? Math.atan2(v.y, Math.max(level, 0.5)) : 0;
        const flare = flying ? smooth(2.8, 0.6, level) * smooth(0.3, 0.8, mind.air) : 0;
        const turn = clamp(wrap(mind.heading - this.heading) / Math.max(dt, 1e-3), -4, 4);
        this.heading = mind.heading;
        this.bank = ease(this.bank, flying ? clamp(-turn * 0.35, -0.8, 0.8) : 0, 5, dt);
        this.beat += dt * (30 + flare * 12);
        const hop = Math.sin(Math.PI * mind.hop), peck = mind.peck, caw = Math.sin(Math.PI * mind.cawing);
        this.tilt = ease(this.tilt, mind.tilt, 18, dt);
        body.stand();
        for (const foot of body.feet) foot.y = hop * 0.012;
        body.lift = hop * 0.045 - peck * 0.008 + Math.sin(this.clock * 2.4) * 0.002;
        body.pitch = open * (0.33 - climb * 0.6 - flare * 0.7) + peck * 0.55 + hop * 0.08 + caw * 0.3;
        body.roll = this.bank;
        body.neck = open * 0.4 + peck * 0.9 + caw * 0.5;
        body.thrust = 0;
        body.headPitch = open * 0.2 + peck * 1.7 + caw * 0.35;
        body.headYaw = (1 - open) * (1 - peck) * this.tilt * 0.5;
        body.headRoll = (1 - open) * (1 - peck) * this.tilt * 0.55 - this.bank * 0.5;
        body.wings = Math.max(open, hop * 0.0);
        body.flap = Math.sin(this.beat) * 0.85 + 0.12;
        body.bend = Math.sin(this.beat - 1) * 0.5 - 0.12;
        body.sweep = 0.08 - flare * 0.2;
        body.tail = open * 0.3 - flare * 0.5 - peck * 0.2 + caw * 0.25;
        body.tuck = open * (1 - flare);
        body.apply();
    }
}
