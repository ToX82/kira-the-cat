import { Vector3 } from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import type { Textures } from '../render/textures';
import { clamp, DogMind, ease, lerp, smooth, wrap, type DogState, type Near } from './minds';
import { Animal, coat, Rig, type Models } from './rig';

const a = new Vector3(), b = new Vector3(), c = new Vector3();

/** Il vecchio cane della cascina: grande, bianco e arancio, col muso ingrigito. Fa soggezione, mai paura. */
export class Dog extends Animal {
    readonly mind = new DogMind();
    /** Sdraiato, i due punti della schiena (nel mondo) dove le gatte si accucciano: sulle spalle e sui lombi. */
    readonly backs = [new Vector3(), new Vector3()];
    private readonly rig: Rig;
    private readonly lid = uniform(1);
    private readonly look = { yaw: 0, pitch: 0 };
    private breath = 0;
    private wagging = 0;
    private ears = 0;
    private earSpeed = 0;
    private blink = 2;

    constructor(models: Models, tex: Textures) {
        super();
        const { root, mesh, map } = models.make('dog');
        mesh.material = coat(map, tex, { lid: this.lid, lidColour: vec3(0.42, 0.25, 0.13) });
        this.rig = new Rig(root, mesh);
        this.add(root);
        this.pose(1 / 60, 0);
    }

    get calm(): number {
        return this.mind.calm;
    }

    set calm(value: number) {
        this.mind.calm = clamp(value, 0, 1);
    }

    get state(): DogState {
        return this.mind.state;
    }

    /** Sdraiato del tutto: `backs` è valido. */
    get lying(): boolean {
        return this.mind.lying;
    }

    set onBark(call: (() => void) | null) {
        this.mind.onBark = call;
    }

    wake(): void {
        this.mind.wake();
    }

    stand(): void {
        this.mind.stand();
    }

    bark(): void {
        this.mind.woof();
    }

    wag(seconds = 3): void {
        this.mind.wagTail(seconds);
    }

    lie(): void {
        this.mind.lie();
    }

    sleep(): void {
        this.mind.sleep();
    }

    update(dt: number, near: Near): void {
        this.mind.update(dt, near, this.position);
        // Dove guarda, rispetto al proprio muso
        let yaw = 0, pitch = 0;
        if (this.mind.watching) {
            a.copy(this.mind.gaze).sub(this.position);
            yaw = clamp(wrap(Math.atan2(a.x, a.z) - this.rotation.y), -1.2, 1.2);
            pitch = clamp(Math.atan2(0.55 * this.mind.head + 0.1 - (a.y + 0.12), Math.hypot(a.x, a.z)), -0.2, 0.5);
        }
        this.look.yaw = ease(this.look.yaw, yaw * this.mind.head, 2.2, dt);
        this.look.pitch = ease(this.look.pitch, pitch * this.mind.head, 2.2, dt);
        this.pose(dt, near.rain);
    }

    private pose(dt: number, rain: number): void {
        const { rig, mind } = this, j = rig.j;
        // Da sdraiato a seduto si alza il davanti, da seduto in piedi il dietro
        const front = smooth(0.0, 0.5, mind.rise), rear = smooth(0.5, 1, mind.rise);
        const asleep = 1 - smooth(0, 1, mind.head);
        const effort = Math.sin(Math.PI * clamp(mind.rise, 0, 1));
        // Respiro: lento e profondo nel sonno, più corto da sveglio
        this.breath += dt * lerp(1.9, 3.6, mind.head) * (1 + effort * 0.8);
        const air = Math.sin(this.breath) * 0.5 + 0.5;
        j.ribs!.scale = 1 + air * lerp(0.075, 0.045, mind.head);
        const bark = mind.bark >= 0 ? Math.sin(Math.PI * smooth(0, 0.3, mind.bark)) * (1 - smooth(0.3, 1, mind.bark)) + smooth(0.02, 0.2, mind.bark) * (1 - smooth(0.25, 0.8, mind.bark)) : 0;
        const jolt = clamp(bark, 0, 1);

        const root = rig.root;
        const sit = front * (1 - rear);
        root.at.set(0, lerp(lerp(0.2, 0.235, front), root.home.y, rear) - air * 0.004 * (1 - rear), root.home.z - 0.135 * (1 - rear) + jolt * 0.02);
        rig.bend('hips', -0.1 - sit * 0.34 + rear * 0.1 - jolt * 0.03, 0, (1 - front) * 0.1);
        rig.bend('spine', -sit * 0.22 - (1 - front) * 0.06);
        rig.bend('chest', -sit * 0.2 + (1 - front) * 0.1, 0, (1 - front) * -0.1);
        // Collo e testa: a terra nel sonno, in alto da sveglio; lo sguardo si divide tra le vertebre
        const down = asleep * (1 - front);
        const { yaw, pitch } = this.look;
        rig.bend('neck1', sit * 0.42 + down * 0.85 + (1 - front) * (1 - asleep) * -0.12 + pitch * 0.3 - jolt * 0.28, yaw * 0.3 + down * 0.16);
        rig.bend('neck2', sit * 0.3 + down * 0.5 + pitch * 0.3 - jolt * 0.2, yaw * 0.3 + down * 0.16);
        rig.bend('head', sit * 0.05 - down * 0.85 + pitch * 0.4 - jolt * 0.1 + air * 0.01, yaw * 0.4 + down * 0.1, yaw * 0.12 * (1 - asleep) + down * 0.3);
        rig.bend('jaw', jolt * 0.55 + (1 - asleep) * 0.03 * air);
        // Coda: pende, spazza quando è contento; da sdraiato batte per terra
        this.wagging += dt * lerp(5.5, 9.5, rear) * (0.4 + mind.wag * 0.6);
        const swing = Math.sin(this.wagging) * mind.wag;
        for (let i = 1; i <= 4; i++) {
            const t = i / 4;
            rig.bend(`tail${i}`, i === 1 ? lerp(-0.62, -0.25 * mind.wag - jolt * 0.2, rear) : lerp(-0.07, -0.1 * mind.wag, rear), lerp(0.28, 0, rear) + swing * lerp(0.2, 0.34, rear) * (0.5 + t) + Math.sin(this.wagging - t * 1.4) * mind.wag * 0.12, 0);
        }
        // Orecchie: pesano, e dondolano quando la testa scatta
        const push = -jolt * 1.4 + this.look.yaw * 0.2;
        this.earSpeed += ((push - this.ears) * 60 - this.earSpeed * 7) * dt;
        this.ears += this.earSpeed * dt;
        for (const [side, s] of [['L', 1], ['R', -1]] as const) {
            rig.bend(`ear${side}`, clamp(this.ears, -0.5, 0.5) * 0.5 - down * 0.25, 0, s * (down * 0.2 + rain * 0.05 + Math.abs(this.ears) * 0.15));
            rig.bend(`eartip${side}`, clamp(this.ears, -0.5, 0.5) * 0.5, 0, s * down * 0.15);
        }
        rig.pose();

        for (const [side, s] of [['L', 1], ['R', -1]] as const) {
            // Davanti: sdraiato l'avambraccio è steso a terra davanti al gomito; in piedi il polso sta sotto la spalla
            const shoulder = j[`arm${side}`]!, hand = j[`hand${side}`]!;
            const step = Math.sin(Math.PI * smooth(0.05, 0.45, mind.rise + s * 0.035)) * 0.035;
            a.set(shoulder.at.x + s * 0.01 * (1 - front), lerp(0.036, hand.home.y, front) + step, lerp(shoulder.at.z + 0.2, hand.home.z + root.at.z - root.home.z + 0.02 * (1 - rear), front));
            rig.reach(`arm${side}`, `forearm${side}`, a, b.set(s * 0.25 * (1 - front), -0.2, -1));
            rig.aim(`hand${side}`, b.set(0, lerp(-0.12, -0.985, front), lerp(1, 0.11, front)));
            rig.aim(`fingers${side}`, b.set(0, -0.3, 1));
            // Dietro: sdraiato e seduto il piede è a terra fino al garretto, il ginocchio punta avanti e in fuori
            const foot = j[`foot${side}`]!;
            const out = (1 - rear) * 0.05;
            a.set(foot.home.x + s * out, lerp(0.034, foot.home.y, rear), lerp(foot.home.z - 0.11, foot.home.z, rear));
            rig.reach(`thigh${side}`, `shin${side}`, a, b.set(s * 0.55 * (1 - rear), 0.25 * (1 - rear), 1));
            c.copy(foot.axis);
            rig.aim(`foot${side}`, b.set(s * 0.04 * (1 - rear), lerp(-0.02, c.y, rear), lerp(1, c.z, rear)));
            rig.aim(`toes${side}`, b.set(0, -0.3, 1));
        }
        rig.write();

        // Palpebre: chiuse nel sonno, un battito ogni tanto, socchiuse quando si fida
        this.blink -= dt;
        if (this.blink < -0.14) this.blink = 2 + Math.random() * 4;
        const shut = Math.max(asleep > 0.5 ? 1 : asleep * 2, this.blink < 0 ? 1 : 0, 0.3 + mind.calm * 0.15 * (1 - jolt));
        this.lid.value = ease(this.lid.value, shut, 14, dt);

        // La schiena, per chi ci si accuccia sopra
        this.updateMatrixWorld(true);
        this.localToWorld(this.backs[0]!.copy(j.chest!.at).add(a.set(0, 0.075, 0.3).applyQuaternion(j.chest!.turn)));
        this.localToWorld(this.backs[1]!.copy(j.hips!.at).add(a.set(0, 0.06, 0.05).applyQuaternion(j.hips!.turn)));
    }
}
