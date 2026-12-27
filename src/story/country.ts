import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial, Vector3, type Object3D } from 'three/webgpu';
import { attribute, uniform, varying } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { leaves, type Drift } from '../world/drift';
import { PLACES } from '../world/places';
import { FLOOD } from '../world/water';
import { part, type Happening, type Play } from './play';

const smooth = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Il treno passa a orari fissi. Prima vibrano le orecchie, poi foglie ovunque. */
export class Train implements Happening {
    readonly gives = ['treno'] as const;
    private readonly line: Vector3[] = [];
    private readonly long: number;
    private readonly wheels: Object3D[] = [];
    private readonly mesh;
    private readonly gusts: Drift = leaves();
    /** Metri percorsi, negativo quando non c'è nessun treno. */
    private run = -1;
    private speed = 0;
    private pause = 50;
    private warned = false;
    private readonly near = new Vector3();

    constructor(private readonly play: Play) {
        const { world } = play.stage.land, flat = world.rails[0]!;
        // La linea a passi uguali, smussata: il treno non fa scatti sui vertici della mappa
        const raw: Vector3[] = [];
        for (let i = 0; i + 3 < flat.length; i += 2) {
            const [ax, az, bx, bz] = [flat[i]!, flat[i + 1]!, flat[i + 2]!, flat[i + 3]!], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 6));
            for (let k = 0; k < n; k++) raw.push(new Vector3(ax + ((bx - ax) * k) / n, 0, az + ((bz - az) * k) / n));
        }
        for (const p of raw) p.y = world.height(p.x, p.z) + 0.58;
        for (const [i] of raw.entries()) {
            const sum = new Vector3();
            for (let k = -2; k <= 2; k++) sum.add(raw[Math.min(raw.length - 1, Math.max(0, i + k))]!);
            this.line.push(sum.divideScalar(5));
        }
        this.long = (this.line.length - 1) * 6;
        this.mesh = play.stage.things.make('treno');
        this.mesh.visible = false;
        this.mesh.traverse((o) => void (/ruota/.test(o.name) && this.wheels.push(o)));
        play.stage.scene.add(this.mesh, this.gusts);
    }

    private point(s: number, out = new Vector3()): Vector3 {
        const k = Math.min(this.line.length - 1.001, Math.max(0, s / 6)), i = Math.floor(k);
        return out.lerpVectors(this.line[i]!, this.line[i + 1]!, k - i);
    }

    call(): Vector3 | null {
        const { play } = this;
        if (play.has('treno') || play.night > 0.6) return null;
        // Accanto ai binari, mai sopra
        return new Vector3(289, play.floor(289, 478), 478);
    }

    advice(): string | null {
        return this.warned && !this.play.has('treno') && this.play.zone === 'ferrovia' ? 'Eccolo! Resta qui accanto e guarda le foglie.' : null;
    }

    update(dt: number): void {
        const { play } = this, { kira, ayumi, sound, follow } = play.stage, here = play.zone === 'ferrovia';
        let nearest = 0, d = Infinity;
        for (const [i, p] of this.line.entries()) {
            const far = Math.hypot(p.x - kira.position.x, p.z - kira.position.z);
            if (far < d) (d = far), (nearest = i * 6);
        }
        if (this.run < 0) {
            this.pause -= dt * (here && d < 30 ? 4 : 1);
            this.gusts.still();
            this.gusts.settle(dt, 5);
            if (this.pause > 0) return;
            this.run = Math.max(14, nearest - 330);
            this.speed = 15;
            this.warned = false;
            this.mesh.visible = true;
        }
        const ahead = nearest - this.run;
        // Niente può andare male: se una gatta è sui binari il treno fischia, frena e aspetta
        const stop = d < 2.6 && ahead > 0 && ahead < 75;
        this.speed += ((stop ? 0 : 15) - this.speed) * Math.min(1, dt * (stop ? 1.1 : 0.4));
        this.run += this.speed * dt;
        const front = this.point(this.run + 9), back = this.point(this.run - 9);
        this.mesh.position.copy(front).add(back).multiplyScalar(0.5);
        this.mesh.rotation.set(0, Math.atan2(front.x - back.x, front.z - back.z), 0);
        for (const w of this.wheels) w.rotation.x += (this.speed / 0.46) * dt;
        this.near.copy(this.mesh.position);
        const away = this.near.distanceTo(kira.position);
        sound.loop('treno', this.near, Math.min(1, this.speed / 12) * smooth(330, 20, away));
        if (!this.warned && ahead < 150 && d < 60) {
            this.warned = true;
            sound.play('fischio', this.near);
            for (const cat of [play.stage.kiraCat, ayumi.cat]) cat.hear(this.near);
            follow.show(this.near, 7);
            play.busy = 16;
        }
        if (away < 45) {
            if (away < 24) ayumi.scare(this.near, 3);
            this.gusts.wind.value.set(front.x - back.x, 0, front.z - back.z).normalize().multiplyScalar(5);
            this.gusts.blow(this.point(this.run - 6).setY(this.near.y - 0.4), 1);
            if (away < 32) play.remember('treno', this.near, 5);
        }
        this.gusts.settle(dt, 0.8);
        if (this.run > this.long - 14 || ahead < -320) {
            this.run = -1;
            this.mesh.visible = false;
            this.pause = 190;
            sound.loop('treno', null, 0);
        }
    }
}

/** Nebbia di primo mattino nei campi: la sorella bianca scompare, e ci si ritrova chiamandosi. */
export class Fog implements Happening {
    readonly gives = ['nebbia'] as const;
    private state: 'fuori' | 'sale' | 'persa' | 'trovata' = 'fuori';
    private hint = 0;
    private readonly hide = new Vector3();

    constructor(private readonly play: Play) {}

    call(): Vector3 | null {
        const { play } = this;
        if (play.has('nebbia') || play.hour < 5.8 || play.hour > 9.4 || this.state !== 'fuori') return null;
        return new Vector3(214, play.floor(214, 706), 706);
    }

    advice(): string | null {
        return this.state === 'persa' ? 'Ayumi è sparita nella nebbia. Chiamala {miagola} e vai verso la sua voce.' : null;
    }

    update(dt: number): void {
        const { play } = this, { weather, ayumi, kira, sound } = play.stage, there = play.zone === 'campi', early = play.hour > 5.4 && play.hour < 9.8;
        if (this.state === 'fuori' && there && early && !play.has('nebbia')) {
            this.state = 'sale';
            weather.fog = 1;
            play.wait(17, () => {
                if (this.state !== 'sale') return;
                // Un passo avanti, un passo di lato, e non c'è più
                const a = kira.heading + 2.2 + Math.random();
                this.hide.set(kira.position.x + Math.sin(a) * 15, 0, kira.position.z + Math.cos(a) * 15);
                if (Math.hypot(this.hide.x - FLOOD.x, this.hide.z - FLOOD.z) > 60) this.hide.set(FLOOD.x, 0, FLOOD.z);
                this.hide.y = play.floor(this.hide.x, this.hide.z);
                ayumi.hold = this.hide;
                this.state = 'persa';
                this.hint = 9;
            });
        }
        if (this.state === 'persa') {
            play.busy = 3;
            if ((this.hint -= dt) < 0) {
                this.hint = 11 + Math.random() * 5;
                sound.voice('ayumi', 'chiama', ayumi.walker.position);
            }
            // Ogni miagolio la fa rispondere, e il suono viene da dove si trova
            if (play.from(ayumi.walker.position) < 1.5) {
                this.state = 'trovata';
                ayumi.hold = null;
                sound.voice('ayumi', 'felice', ayumi.walker.position);
                play.remember('nebbia');
                play.wait(8, () => (weather.fog = 0));
            }
        }
        if ((this.state === 'sale' || this.state === 'trovata') && (!there || !early)) {
            weather.fog = 0;
            if (this.state === 'sale') this.state = 'fuori';
        }
        // Se se ne va davvero lontano nessuno resta solo nella nebbia
        if (this.state === 'persa' && play.from(this.hide) > 90) {
            this.state = 'fuori';
            weather.fog = 0;
            ayumi.hold = null;
        }
    }
}

/** La mongolfiera di una mattina limpida: passa lenta, e la sua ombra attraversa i campi. */
export class Balloon implements Happening {
    readonly gives = ['mongolfiera'] as const;
    private readonly mesh;
    private readonly flame: Object3D;
    private t = -1;
    private last = 0;

    constructor(private readonly play: Play) {
        this.mesh = play.stage.things.make('mongolfiera');
        this.flame = part(this.mesh, 'fiamma');
        this.mesh.visible = false;
        play.stage.scene.add(this.mesh);
    }

    call(): Vector3 | null {
        return this.t >= 0 && !this.play.has('mongolfiera') ? this.mesh.position.clone().setY(this.play.floor(this.mesh.position.x, this.mesh.position.z)) : null;
    }

    advice(): string | null {
        return this.t >= 0 && !this.play.has('mongolfiera') && this.play.from(this.mesh.position) < 220 ? 'Lassù! Una luna di stoffa. Corri verso di lei.' : null;
    }

    update(dt: number): void {
        const { play } = this, { kira, follow } = play.stage, h = play.hour;
        if (this.t < 0) {
            const south = kira.position.z > 330;
            if (h > 8.4 && h < 11.6 && south && this.last !== play.stage.save.day && mood.cloud.value < 0.1) {
                this.last = play.stage.save.day;
                this.t = 0;
            }
            return;
        }
        this.t += dt;
        const k = this.t / 230, x = 20 + k * 340, z = 590 + Math.sin(k * 5) * 60, land = play.stage.land.world.height(x, z);
        // Scende curiosa a metà strada, tanto che si vede la cesta
        const low = 34 - 21 * Math.exp(-(((k - 0.52) / 0.16) ** 2)) + Math.sin(this.t * 0.3) * 0.6;
        this.mesh.visible = k < 1;
        this.mesh.position.set(x, land + low + (k > 0.85 ? (k - 0.85) * 220 : 0) + (k < 0.12 ? (0.12 - k) * 300 : 0), z);
        this.mesh.rotation.set(Math.sin(this.t * 0.4) * 0.02, this.t * 0.03, Math.cos(this.t * 0.33) * 0.02);
        const burn = Math.sin(this.t * 0.55) > 0.72;
        if (burn && !this.flame.visible) play.noise('bruciatore', this.mesh.position, 0.8);
        this.flame.visible = burn;
        this.flame.scale.setScalar(0.85 + Math.sin(this.t * 31) * 0.12);
        const away = Math.hypot(x - kira.position.x, z - kira.position.z);
        if (away < 85) play.remember('mongolfiera', this.mesh.position, 9);
        else if (!play.has('mongolfiera') && away < 200 && this.t % 40 < dt) follow.show(this.mesh.position, 5);
        if (k >= 1) this.t = -1;
    }
}

/** La Grande Acqua: due gattine e il volantino di una chiusa. Il prato diventa uno specchio delle montagne. */
export class Flood implements Happening {
    readonly gives = ['acqua'] as const;
    readonly at: Vector3;
    private readonly wheel: Object3D;
    private readonly gate: Object3D;
    private turns = 0;
    private flowing = false;

    constructor(private readonly play: Play) {
        const [x, z, yaw] = PLACES.chiusa;
        this.at = play.spot('chiusa');
        const lock = play.put('chiusa', this.at, yaw);
        this.wheel = part(lock, 'volantino');
        this.gate = part(lock, 'paratoia');
        play.touch(new Vector3(x, this.at.y + 0.3, z), 1.15, 'Gira il volantino', () => !this.flowing && play.carrying === null, () => this.turn());
        if (play.has('acqua')) this.release(true);
    }

    call(): Vector3 | null {
        const { play } = this;
        return play.has('acqua') || play.hour < 16.4 || play.hour > 20.4 ? null : this.at.clone().add(new Vector3(0.9, 0, 0.5));
    }

    advice(): string | null {
        if (this.play.has('acqua') || this.play.from(this.at) > 12) return null;
        if (this.flowing || this.turns >= 4) return 'Arriva l’acqua! Guarda il prato.';
        return this.turns > 0 ? `Gira! Ancora ${this.turns === 3 ? 'una zampata' : `${4 - this.turns} zampate`} {zampata}.` : null;
    }

    private turn(): void {
        const { play } = this, from = this.wheel.rotation.y, up = this.gate.position.y;
        this.turns++;
        play.noise('chiusa', this.at, 0.7);
        play.stage.ayumi.cat.act('zampata');
        play.glide(1, (t) => {
            this.wheel.rotation.y = from + t * 1.7;
            this.gate.position.y = up + t * 0.12;
        });
        if (this.turns >= 4) play.wait(1, () => this.release(false));
    }

    private release(already: boolean): void {
        const { play } = this, { water, grass, follow, sound } = play.stage;
        this.flowing = true;
        if (already) {
            water.level.value = 1;
            grass.flood.value = 1;
            this.gate.position.y += 0.48;
            return;
        }
        play.busy = 34;
        sound.theme('acqua');
        sound.play('chiusa', this.at);
        const middle = new Vector3(FLOOD.x, this.at.y - 0.2, FLOOD.z);
        follow.show(middle, 22);
        play.glide(46, (t) => (water.level.value = grass.flood.value = t));
        play.wait(17, () => play.remember('acqua', middle, 12));
        play.wait(75, () => sound.theme(null));
    }

    update(): void {
        const { play } = this, { water, kira, ayumi, follow, sound } = play.stage;
        water.update(play.dt, follow.camera.position, [kira, ayumi.walker]);
        const d = Math.hypot(kira.position.x - FLOOD.x, kira.position.z - FLOOD.z);
        sound.loop('acqua', this.at, water.level.value > 0.02 ? smooth(150, 40, d) * 0.5 : 0);
    }
}

/** L'ultima cosa del giorno: la balla di fieno, le stelle, due gatte acciambellate. */
export class Stars implements Happening {
    readonly gives = ['stelle'] as const;
    readonly top: Vector3;
    private readonly trail;
    private readonly glow = uniform(0);
    private shoot = 4;
    private moved = false;

    constructor(private readonly play: Play) {
        const [x, z, yaw] = PLACES.balla, top = play.bale(play.spot('balla'), yaw);
        // Una balla più piccola fa da gradino
        play.bale(play.spot('balla', Math.cos(yaw) * 1.12, -Math.sin(yaw) * 1.12), yaw + 1.2, 0.52);
        this.top = new Vector3(x, top, z);
        const g = new BufferGeometry(), long = 260;
        g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, -long, 3, 0, -long, -3, 0]), 3));
        g.setAttribute('tail', new BufferAttribute(new Float32Array([1, 0, 0]), 1));
        const m = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, side: 2 })), t = varying(attribute<'float'>('tail', 'float'));
        m.colorNode = t.pow(2).mul(this.glow).mul(1.6);
        this.trail = new Mesh(g, m);
        this.trail.visible = false;
        this.trail.frustumCulled = false;
        play.stage.scene.add(this.trail);
    }

    call(): Vector3 | null {
        const { play } = this;
        return play.has('stelle') || play.night < 0.9 || !play.has('acqua') ? null : this.top;
    }

    advice(): string | null {
        const { play } = this;
        return this.call() && play.from(this.top) < 1.1 && play.stage.kira.position.y > this.top.y - 0.35 ? 'Acciambellati con Ayumi: tieni premuto {dormi}, e guarda su.' : null;
    }

    update(dt: number): void {
        const { play } = this, up = play.from(this.top) < 1.1 && play.stage.kira.position.y > this.top.y - 0.35, sky = up && play.night > 0.7;
        const want = sky && play.rest > 0.4 ? 1 : 0;
        mood.stars.value += (want - mood.stars.value) * Math.min(1, dt * 0.35);
        if (want && !this.moved && !play.has('stelle')) {
            this.moved = true;
            play.stage.sound.theme('stelle');
            play.wait(7, () => play.remember('stelle', this.top.clone().add(new Vector3(-60, 55, 90)), 16));
        }
        if (mood.stars.value < 0.3) return;
        if ((this.shoot -= dt) > 0) return;
        this.shoot = 5 + Math.random() * 9;
        const a = play.stage.follow.yaw + Math.PI + (Math.random() - 0.5) * 1.1, start = this.top.clone().add(new Vector3(Math.sin(a) * 2600, 1150 + Math.random() * 500, Math.cos(a) * 2600)), way = new Vector3(Math.cos(a), -0.45, -Math.sin(a)).multiplyScalar(Math.random() < 0.5 ? 1 : -1).setY(-0.4);
        this.trail.visible = true;
        this.trail.position.copy(start);
        this.trail.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), way.clone().normalize());
        play.glide(1.3, (t) => {
            this.trail.position.copy(start).addScaledVector(way, t * 900);
            this.glow.value = Math.sin(t * Math.PI);
        }, () => (this.trail.visible = false));
    }
}
