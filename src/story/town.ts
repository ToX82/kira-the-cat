import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3, type Mesh } from 'three/webgpu';
import { mood } from '../render/mood';
import { PLACES } from '../world/places';
import type { Shop } from '../world/shop';
import { Lightning } from '../world/weather';
import type { Happening, Play } from './play';

const UP = new Vector3(0, 1, 0);

/** Il carrello ribelle: una zampata e se ne va per il parcheggio, cigolando, finché una siepe non lo ferma. */
export class Cart implements Happening {
    readonly gives = ['carrello'] as const;
    readonly at: Vector3;
    private heading: number = PLACES.carrello[2];
    private speed = 0;
    private left = 0;
    private readonly body: RAPIER.RigidBody;
    /** Chi vuole sapere che il carrello è partito: i piccioni. */
    onRoll: ((at: Vector3) => void) | null = null;

    constructor(private readonly play: Play, private readonly mesh: Mesh) {
        this.at = play.spot('carrello');
        this.body = play.stage.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
        play.stage.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.25, 0.36, 0.44).setTranslation(0, 0.62, 0), this.body);
        play.stage.scene.add(mesh);
        play.touch(this.at, 0.85, 'Spingi il carrello', () => this.left <= 0 && play.carrying === null, () => this.go());
        this.set();
    }

    private go(): void {
        const from = this.play.stage.kira.position;
        this.heading = Math.atan2(this.at.x - from.x, this.at.z - from.z);
        this.speed = 0.5;
        this.left = 15;
        this.play.busy = 14;
        this.play.noise('carrello', this.at);
        this.play.stage.follow.show(this.at, 9);
        this.play.wait(2.5, () => this.onRoll?.(this.at));
        this.play.wait(4, () => this.play.remember('carrello', this.at, 7));
        this.play.stage.ayumi.scare(this.at, 1.5);
    }

    private set(): void {
        this.mesh.position.copy(this.at);
        this.mesh.rotation.y = this.heading;
        this.body.setNextKinematicTranslation(this.at);
        this.body.setNextKinematicRotation(new Quaternion().setFromAxisAngle(UP, this.heading));
    }

    call(): Vector3 | null {
        return this.play.has('carrello') || this.play.night > 0.5 ? null : this.at;
    }

    update(dt: number): void {
        if (this.left <= 0) return;
        const { play } = this;
        this.left -= dt;
        // Prende velocità come in discesa, poi la perde; davanti a un ostacolo rimbalza piano e gira
        this.speed += ((this.left > 6 ? 2.7 : 0) - this.speed) * Math.min(1, dt * (this.left > 6 ? 0.5 : 0.7));
        this.heading += Math.sin(this.left * 1.1) * 0.16 * dt;
        const d = { x: Math.sin(this.heading), y: 0, z: Math.cos(this.heading) };
        const wall = play.stage.physics.castRay(new RAPIER.Ray({ x: this.at.x, y: this.at.y + 0.5, z: this.at.z }, d), 0.8 + this.speed * 0.12, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
        if (wall) {
            play.noise('urto', this.at, Math.min(1, this.speed * 0.4));
            this.heading += 2.1 + Math.random() * 0.8;
            this.speed *= 0.35;
        }
        this.at.x += d.x * this.speed * dt;
        this.at.z += d.z * this.speed * dt;
        this.at.y = play.floor(this.at.x, this.at.z);
        this.set();
        if (this.left <= 0) this.speed = 0;
    }
}

/** Le porte magiche: ci si siede davanti, e il negozio si apre da solo. */
export class Doors implements Happening {
    readonly gives = ['porte'] as const;
    private wait = 0;
    private gone = 0;

    constructor(private readonly play: Play, readonly shop: Shop, private readonly all: readonly Shop[]) {}

    call(): Vector3 | null {
        return this.play.has('porte') || this.play.indoors > 0 ? null : this.shop.step;
    }

    advice(): string | null {
        if (this.play.has('porte')) return null;
        if (this.play.indoors > 0) return 'Che fresco! Aspetta qui: Ayumi sta entrando.';
        return this.gone > 0 && this.play.from(this.shop.step) < 4 ? 'Si sono aperte da sole! Entra.' : null;
    }

    update(dt: number): void {
        const { play, shop } = this, near = play.from(shop.step), inside = shop.inside(play.stage.kira.position);
        play.indoors = inside;
        // Il sensore vede solo chi si ferma: una gattina che passa di corsa è troppo piccola
        this.wait = near < 1.5 && play.still > 0.7 ? this.wait + dt : 0;
        const opening = this.gone > 0;
        if (this.wait > 0.35 || inside > 0 || (opening && near < 3.4) || shop.inside(play.stage.ayumi.walker.position) > 0) {
            if (!opening) {
                play.noise('porte', shop.step);
                if (!play.has('porte')) play.stage.follow.show(shop.middle.clone().setY(shop.step.y + 0.9), 5);
            }
            this.gone = 4;
        } else if (opening && (this.gone -= dt) <= 0) play.noise('porte', shop.step);
        shop.open += Math.sign((this.gone > 0 ? 1 : 0) - shop.open) * Math.min(Math.abs((this.gone > 0 ? 1 : 0) - shop.open), dt / 1.1);
        for (const s of this.all) s.update(play.stage.follow.camera.position);
        if (inside >= 1 && shop.inside(play.stage.ayumi.walker.position) > 0.5) play.remember('porte');
        const hum = shop.fridges.reduce((a, b) => (a.distanceToSquared(play.stage.kira.position) < b.distanceToSquared(play.stage.kira.position) ? a : b));
        play.stage.sound.loop('frigo', hum, inside * 0.7);
    }
}

/** Il temporale: una volta, di pomeriggio. Ci si stringe al riparo, e quando smette c'è l'arcobaleno. */
export class Storm implements Happening {
    readonly gives = ['temporale'] as const;
    private left = 0;
    private next = 0;
    private snug = 0;
    private asked = false;
    /** Kira ha qualcosa sopra la testa. */
    private dry = false;
    private readonly flash = new Lightning();
    /** Il riparo più vicino a cui correre: tende, tettoie, portici. */
    private refuge: Vector3 | null = null;

    constructor(private readonly play: Play, private readonly shelters: readonly Vector3[]) {}

    call(): Vector3 | null {
        return this.left > 0 && !this.play.has('temporale') && mood.rain.value > 0.02 ? this.refuge : null;
    }

    advice(): string | null {
        if (this.left <= 0 || this.play.has('temporale') || mood.rain.value < 0.08) return null;
        return this.dry ? 'Qui non piove. Resta ferma, stretta ad Ayumi.' : 'Piove! Al riparo, presto: annusa {annusa} e segui le zampette dorate.';
    }

    private begin(): void {
        this.left = 165;
        this.next = 26;
        this.play.stage.weather.storm = 1;
        this.play.stage.sound.theme('temporale');
    }

    update(dt: number): void {
        const { play } = this, { weather, sound, kira, ayumi } = play.stage, hour = play.hour, met = Object.keys(play.stage.save.memories).length;
        if (!this.asked && !play.has('temporale') && hour > 14.2 && hour < 17 && (met >= 5 || play.stage.save.day > 1)) {
            this.asked = true;
            this.begin();
        }
        if (hour < 6) this.asked = false;
        // Dopo la prima volta, ogni tanto piove ancora, ma piano
        const covered = kira.headroom < 1 || play.indoors > 0.5 || play.floorAbove(kira.position) < 5 || this.shelters.some((s) => play.from(s) < 1.8);
        this.dry = covered;
        weather.update(dt, covered);
        // La pioggia attorno la fa l'aria; qui solo il tamburellare sopra la testa
        sound.loop('pioggia', kira.position, covered && play.indoors < 0.5 ? mood.rain.value * 0.8 : 0);
        if (this.left <= 0) return;
        this.left -= dt;
        if (mood.rain.value > 0.02) this.refuge = this.shelters.reduce((a, b) => (play.from(a) < play.from(b) ? a : b));
        if ((this.next -= dt) <= 0 && this.left > 25) {
            this.next = 14 + Math.random() * 16;
            const a = Math.random() * 6.28, far = 900 + Math.random() * 1500, from = kira.position.clone().add(new Vector3(Math.cos(a) * far, 300, Math.sin(a) * far));
            this.flash.strike(from);
            play.wait(0.8 + far / 900, () => {
                sound.play('tuono', from, 1);
                ayumi.scare(from, 5);
            });
        }
        mood.exposure.value *= 1 + this.flash.update(dt);
        this.snug = covered && mood.rain.value > 0.3 && play.both(kira.position, 1.8) ? this.snug + dt : 0;
        if (this.snug > 5) play.remember('temporale');
        // Ormai al riparo da un po', o scaduto il tempo: spiove
        if (this.left < 40 || (play.has('temporale') && this.snug > 45)) weather.storm = 0;
        if (weather.storm === 0 && mood.rain.value < 0.03) {
            this.left = 0;
            sound.theme(null);
            const to = mood.toSun.value, bow = kira.position.clone().add(new Vector3(-to.x * 500, 210, -to.z * 500));
            play.wait(7, () => play.stage.follow.show(bow, 8));
        }
    }
}
