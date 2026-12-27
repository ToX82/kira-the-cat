import { Group, type Vector3 } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { BirdBody } from './bird';
import { clamp, ease, FlockMind, smooth, wrap, type Near, type PigeonMind } from './minds';
import { Animal, type Models } from './rig';

/** Un piccione: il corpo e quel poco che serve per muoverlo con garbo. */
class Pigeon {
    readonly group = new Group();
    private readonly body: BirdBody;
    private phase = Math.random();
    private clock = Math.random() * 10;
    private wings = 0;
    private bank = 0;
    private yaw = 0;
    private heading = 0;

    constructor(models: Models, tex: Textures, private readonly mind: PigeonMind) {
        this.body = new BirdBody(models, 'pigeon', tex);
        this.group.add(this.body.root);
        this.group.rotation.order = 'YXZ';
    }

    update(dt: number, origin: Vector3): void {
        const { mind, body, group } = this;
        group.position.copy(mind.at).sub(origin);
        this.clock += dt;
        const flying = mind.state !== 'terra' && mind.delay <= 0;
        this.wings = ease(this.wings, flying ? 1 : 0, flying ? 16 : 9, dt);
        const open = this.wings;
        // In virata si inclina; il muso segue la salita
        const turn = clamp(wrap(mind.heading - this.heading) / Math.max(dt, 1e-3), -4, 4);
        this.heading = mind.heading;
        this.bank = ease(this.bank, flying ? clamp(-turn * 0.35, -0.9, 0.9) : 0, 5, dt);
        group.rotation.y = mind.heading;
        const v = mind.velocity, level = Math.hypot(v.x, v.z), climb = flying ? Math.atan2(v.y, Math.max(level, 0.5)) : 0;
        // Arrivando rallenta, si raddrizza e allunga le zampe
        const flare = mind.state === 'torna' ? smooth(3.2, 0.6, level) : 0;
        if (open > 0.02) {
            const rate = 46 + flare * 14 + smooth(4, 0, mind.air) * 16;
            this.phase += dt * rate;
            body.stand();
            body.pitch = open * (0.3 - climb * 0.6 - flare * 0.75);
            body.roll = this.bank;
            body.lift = 0;
            body.neck = open * 0.45;
            body.thrust = 0;
            body.headPitch = open * 0.25;
            body.headYaw = 0;
            body.headRoll = -this.bank * 0.6;
            body.wings = open;
            body.flap = Math.sin(this.phase) * 0.95 + 0.12;
            body.bend = Math.sin(this.phase - 1.1) * 0.55 - 0.1;
            body.sweep = 0.1 - flare * 0.25;
            body.tail = 0.25 - flare * 0.5;
            body.tuck = open * (1 - flare);
        } else {
            const stride = 0.05, duty = 0.62, moving = smooth(0.02, 0.1, mind.speed);
            this.phase += (mind.speed * dt) / (stride / duty);
            if (moving > 0) body.walk(this.phase, stride * moving, 0.014, duty);
            else body.stand();
            const u = (this.phase * 2) % 1, bob = (u < 0.7 ? 0.5 - u / 0.7 : (u - 0.7) / 0.3 - 0.5) * (stride / duty) * 0.5;
            const peck = mind.peck;
            body.lift = Math.sin(this.clock * 2.6) * 0.002 - peck * 0.004;
            body.pitch = peck * 0.6;
            body.roll = 0;
            body.neck = peck * 1.0 + (mind.delay > 0 ? -0.2 : 0);
            body.thrust = bob * moving * (1 - peck);
            body.headPitch = peck * 1.9;
            this.yaw = ease(this.yaw, mind.glance, 26, dt);
            body.headYaw = this.yaw * (1 - peck);
            body.headRoll = this.yaw * 0.2;
            body.wings = 0;
            body.tail = -peck * 0.2;
            body.tuck = 0;
        }
        body.apply();
    }
}

/** I piccioni della piazza. Si alzano a stormo se Kira corre verso di loro o su comando, girano e tornano. */
export class Pigeons extends Animal {
    readonly mind: FlockMind;
    private readonly birds: Pigeon[];
    private floor: ((x: number, z: number) => number) | null = null;

    constructor(models: Models, tex: Textures, count = 10, spread = 2.2, seed = 1) {
        super();
        this.mind = new FlockMind(count, spread, seed);
        this.birds = this.mind.birds.map((mind) => new Pigeon(models, tex, mind));
        for (const bird of this.birds) this.add(bird.group);
    }

    /** Tutti a terra. */
    get grounded(): boolean {
        return this.mind.grounded;
    }

    set onWings(call: (() => void) | null) {
        this.mind.onWings = call;
    }

    /** Li fa alzare in volo, via dal punto dato. */
    scatter(from: Vector3): void {
        this.mind.scatter(from);
    }

    /** Lo stormo non si gira: `yaw` sposta solo i posti a terra. */
    override place(x: number, y: number, z: number, yaw = 0): this {
        this.position.set(x, y, z);
        this.mind.settle(x, y, z, yaw);
        this.floor = null;
        return this;
    }

    update(dt: number, near: Near): void {
        if (!this.floor) {
            // Al primo giro ognuno prende la quota del terreno sotto di sé
            this.floor = near.floor;
            for (const bird of this.mind.birds) bird.at.y = bird.home.y = near.floor(bird.at.x, bird.at.z);
        }
        this.mind.update(dt, near);
        for (const bird of this.birds) bird.update(dt, this.position);
    }
}
