import type { Vector3 } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { BirdBody } from './bird';
import { clamp, ease, HeronMind, smooth, wrap, type HeronState, type Near } from './minds';
import { Animal, type Models } from './rig';

/** L'airone cenerino: fermo su una gamba, passi lenti, e se lo si disturba vola via con grandi ali. */
export class Heron extends Animal {
    readonly mind: HeronMind;
    private readonly body: BirdBody;
    private phase = 0;
    private beat = 0;
    private clock = Math.random() * 10;
    private wings = 0;
    private oneLeg = 0;
    private bank = 0;
    private heading = 0;

    constructor(models: Models, tex: Textures, seed = 1) {
        super();
        this.mind = new HeronMind(seed);
        this.body = new BirdBody(models, 'heron', tex);
        this.add(this.body.root);
    }

    get state(): HeronState {
        return this.mind.state;
    }

    /** Non c'è: è volato via. */
    get away(): boolean {
        return this.mind.away;
    }

    set onWings(call: (() => void) | null) {
        this.mind.onWings = call;
    }

    flee(from?: Vector3): void {
        this.mind.flee(from);
    }

    comeBack(): void {
        this.mind.comeBack();
    }

    override place(x: number, y: number, z: number, yaw = 0): this {
        this.mind.settle(x, y, z, yaw);
        return super.place(x, y, z, yaw);
    }

    update(dt: number, near: Near): void {
        const { mind, body } = this;
        mind.update(dt, near);
        this.visible = !mind.away;
        if (mind.away) return;
        this.position.copy(mind.at);
        this.rotation.y = mind.heading;
        this.clock += dt;
        const flying = mind.state === 'vola' || mind.state === 'torna';
        this.wings = ease(this.wings, flying ? 1 : 0, flying ? 7 : 5, dt);
        const open = this.wings, v = mind.velocity, level = Math.hypot(v.x, v.z);
        const turn = clamp(wrap(mind.heading - this.heading) / Math.max(dt, 1e-3), -3, 3);
        this.heading = mind.heading;
        this.bank = ease(this.bank, flying ? clamp(-turn * 0.4, -0.6, 0.6) : 0, 3, dt);
        const flare = mind.state === 'torna' ? smooth(3.5, 0.8, level) : mind.state === 'vola' ? smooth(1.2, 0, mind.air) : 0;
        // In volo: battito lento e ampio, collo ripiegato, zampe stese all'indietro
        this.beat += dt * (flying ? 16 + flare * 8 : 0);
        const cruise = open * (1 - flare);
        const still = mind.state === 'fermo' && mind.speed < 0.02;
        this.oneLeg = ease(this.oneLeg, still ? 1 : 0, 1.2, dt);
        const stride = 0.2, duty = 0.7, moving = smooth(0.02, 0.12, mind.speed) * (1 - open);
        this.phase += (mind.speed * dt) / (stride / duty);
        if (moving > 0) body.walk(this.phase, stride * moving, 0.09, duty);
        else body.stand();
        if (!flying) {
            body.feet[1]!.y += this.oneLeg * 0.2;
            body.feet[1]!.z += this.oneLeg * 0.04;
        }
        const u = (this.phase * 2) % 1;
        body.pitch = cruise * 0.62 - flare * open * 0.25 + moving * 0.06;
        body.roll = this.bank;
        body.lift = Math.sin(this.clock * 1.1) * 0.003 - moving * 0.01;
        body.neck = cruise * -0.25 + moving * 0.25 + Math.sin(this.clock * 0.5) * 0.03;
        body.thrust = moving * (u - 0.5) * -0.05 - cruise * 0.07;
        body.headPitch = cruise * 0.1;
        body.headYaw = still ? Math.sin(this.clock * 0.23) * 0.5 * smooth(0.2, 0.9, Math.sin(this.clock * 0.11)) : 0;
        body.headRoll = -this.bank * 0.5;
        body.wings = open;
        body.flap = Math.sin(this.beat) * 0.62 + 0.1;
        body.bend = Math.sin(this.beat - 0.9) * 0.5 - 0.18;
        body.sweep = 0.05;
        body.tail = cruise * 0.5;
        body.tuck = 0;
        body.trail = cruise;
        body.apply();
    }
}
