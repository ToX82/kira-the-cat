import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion, Vector3, type Group, type Object3D, type Scene } from 'three/webgpu';
import type { Animals } from '../animals';
import type { Effect, Sound, Zone } from '../audio/sound';
import type { Follow } from '../camera/follow';
import type { Ayumi } from '../cats/ayumi';
import type { Cat } from '../cats/cat';
import type { Walker } from '../cats/walker';
import type { Save } from '../core/save';
import { mood } from '../render/mood';
import type { Grass } from '../world/grass';
import type { Land } from '../world/ground';
import { PLACES, type Place } from '../world/places';
import type { Thing, Things } from '../world/things';
import type { Water } from '../world/water';
import type { Weather } from '../world/weather';
import type { Memory } from './memories';

/** Una cosa a portata di zampa. */
export interface Touchable {
    at: Vector3;
    reach: number;
    /** Che cosa succede con una zampata, detto a chi gioca. */
    verb: string;
    ready(): boolean;
    use(): void;
}

/** Un pezzo di storia: sa quando è il suo momento e dove Ayumi deve portare la sorella. */
export interface Happening {
    /** I ricordi che può dare. */
    readonly gives: readonly Memory[];
    /** Dove andare, o null se non è il momento o è già successo. */
    call(): Vector3 | null;
    /** Di quale ricordo si tratta lì, se possono essere più d'uno. */
    about?(): Memory | null;
    /** Un consiglio che dipende da come stanno le cose adesso; null se basta quello di sempre. Fra graffe i gesti. */
    advice?(): string | null;
    update(dt: number): void;
}

export interface Stage {
    land: Land;
    physics: RAPIER.World;
    scene: Scene;
    follow: Follow;
    kira: Walker;
    kiraCat: Cat;
    ayumi: Ayumi;
    sound: Sound;
    things: Things;
    animals: Animals;
    weather: Weather;
    water: Water;
    grass: Grass;
    save: Save;
    /** Un dispositivo modesto: meno uccelli in cielo. */
    light: boolean;
}

/** Ciò che chi gioca ha appena fatto. */
export interface Deeds {
    paw: boolean;
    meow: boolean;
    sniff: boolean;
    nap: boolean;
}

const DOWN = { x: 0, y: -1, z: 0 }, UP = { x: 0, y: 1, z: 0 };

export class Roller {
    readonly at = new Vector3();
    loose = true;

    constructor(readonly mesh: Group, readonly body: RAPIER.RigidBody, private readonly radius: number) {
        this.sync();
    }

    push(from: Vector3, strength: number): void {
        const d = this.at.clone().sub(from).setY(0).normalize(), m = this.body.mass();
        this.body.applyImpulse({ x: d.x * strength * m, y: strength * 0.32 * m, z: d.z * strength * m }, true);
    }

    sync(): void {
        if (!this.loose) return;
        const p = this.body.translation(), q = this.body.rotation();
        this.at.set(p.x, p.y, p.z);
        // L'origine del modello sta alla base: si ruota attorno al centro
        this.mesh.quaternion.set(q.x, q.y, q.z, q.w);
        this.mesh.position.set(0, -this.radius, 0).applyQuaternion(this.mesh.quaternion).add(this.at);
    }

    /** Esce dalla fisica: qualcuno l'ha presa in bocca. */
    lift(): void {
        this.loose = false;
        this.body.setEnabled(false);
    }
}

/** Una parte mobile di un oggetto, per nome. */
export function part(thing: Object3D, name: string): Object3D {
    let found: Object3D | null = null;
    thing.traverse((o) => void (found ??= o.name === name || o.name.endsWith(`__${name}`) ? o : null));
    if (!found) throw new Error(`Manca la parte ${name} in ${thing.name}`);
    return found;
}

/** Il banco di lavoro di ogni evento: le gatte, il mondo, l'ora, e pochi gesti comuni. */
export class Play {
    readonly deeds: Deeds = { paw: false, meow: false, sniff: false, nap: false };
    readonly touchables: Touchable[] = [];
    zone: Zone = 'paese';
    /** Secondi da cui Kira è ferma. */
    still = 0;
    /** Quanto sono profondamente acciambellate, da 0 a 1. */
    rest = 0;
    indoors = 0;
    /** Durata di questo fotogramma. */
    dt = 0;
    /** Ciò che Kira tiene in bocca. */
    carrying: Memory | null = null;
    /** Un avvenimento in corso: Ayumi non invita altrove. */
    busy = 0;
    readonly rollers: Roller[] = [];
    /** Oggetti posati e distanza oltre la quale non vale la pena disegnarli. */
    private readonly placed: { thing: Group; far: number }[] = [];
    /** Che cosa fa la zampata quando non c'è niente a portata. */
    idle: () => void = () => undefined;
    private readonly waits: { left: number; then: () => void }[] = [];
    private readonly tasks: ((dt: number) => boolean)[] = [];
    readonly near;

    constructor(readonly stage: Stage, private readonly onMemory: (id: Memory) => void) {
        this.near = { kira: stage.kira.position, ayumi: stage.ayumi.walker.position, fast: 0, hour: 0, night: 0, rain: 0, time: 0, floor: (x: number, z: number): number => this.floor(x, z) };
    }

    get night(): number {
        return mood.night.value;
    }

    get hour(): number {
        return this.stage.save.hour;
    }

    has(id: Memory): boolean {
        return this.stage.save.memories[id] !== undefined;
    }

    /** Un ricordo nuovo: una nota, una fotografia, e resta nell'album. */
    remember(id: Memory, show?: Vector3, seconds = 6): void {
        if (this.has(id)) return;
        this.stage.save.memories[id] = '';
        this.stage.sound.play('scoperta', this.stage.kira.position);
        this.stage.sound.theme('scoperta');
        this.wait(9, () => this.stage.sound.theme(null));
        if (show) this.stage.follow.show(show, seconds);
        this.wait(show ? 1.6 : 0.5, () => this.onMemory(id));
    }

    from(at: { x: number; z: number }, who: Walker = this.stage.kira): number {
        return Math.hypot(who.position.x - at.x, who.position.z - at.z);
    }

    both(at: { x: number; z: number }, reach: number): boolean {
        return this.from(at) < reach && this.from(at, this.stage.ayumi.walker) < reach;
    }

    /** Il primo piano d'appoggio scendendo: marciapiede, cassa, tetto d'auto. */
    floor(x: number, z: number, from = this.stage.land.world.height(x, z) + 0.7): number {
        const hit = this.stage.physics.castRay(new RAPIER.Ray({ x, y: from, z }, DOWN), 60, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
        return hit ? from - hit.timeOfImpact : this.stage.land.world.height(x, z);
    }

    /** Quanto manca al primo soffitto: tenda, tettoia, chioma no. Oltre i sei metri è cielo. */
    floorAbove({ x, y, z }: Vector3): number {
        return this.stage.physics.castRay(new RAPIER.Ray({ x, y: y + 0.2, z }, UP), 6, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)?.timeOfImpact ?? 99;
    }

    /** Nessun muro tra due punti, all'altezza di una gattina. */
    clear(ax: number, az: number, bx: number, bz: number, short = 0.6): boolean {
        const y = this.stage.land.world.height(ax, az) + 0.3, dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1;
        return !this.stage.physics.castRay(new RAPIER.Ray({ x: ax, y, z: az }, { x: dx / d, y: 0, z: dz / d }), Math.max(0, d - short), true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    }

    spot(name: Place, dx = 0, dz = 0): Vector3 {
        const [x, z] = PLACES[name];
        return new Vector3(x + dx, this.floor(x + dx, z + dz), z + dz);
    }

    /** Una balla di fieno in piedi, piatta sopra: un letto per due. Restituisce la quota della cima. */
    bale(at: Vector3, yaw = 0, scale = 1): number {
        const lean = 0.7 * scale;
        this.put('balla', at.clone().add(new Vector3(Math.cos(yaw) * lean, 0.6 * scale, -Math.sin(yaw) * lean)), yaw, true, scale, Math.PI / 2);
        return at.y + 1.2 * scale;
    }

    /** Colloca un oggetto con le sue forme da urtare. */
    put(name: Thing, at: Vector3, yaw = 0, solid = true, scale = 1, tilt = 0): Group {
        const thing = this.stage.things.make(name), turn = new Quaternion().setFromEuler(new Euler(0, yaw, tilt, 'YXZ'));
        thing.position.copy(at);
        thing.quaternion.copy(turn);
        thing.scale.setScalar(scale);
        this.stage.scene.add(thing);
        this.placed.push({ thing, far: 60 + (this.stage.things.solids(name).flat().reduce((m, v) => Math.max(m, Math.abs(v)), 0.3) * scale) * 45 });
        if (solid) for (const part of this.stage.things.solids(name)) {
            const hull = RAPIER.ColliderDesc.convexHull(Float32Array.from(part, (v) => v * scale));
            if (!hull) throw new Error(`things.json: pezzo degenere in ${name}`);
            this.stage.physics.createCollider(hull.setTranslation(at.x, at.y, at.z).setRotation(turn));
        }
        return thing;
    }

    /** Una cosa tonda che rotola se la si tocca: mele, ricci di castagna. */
    roll(name: Thing, at: Vector3, radius: number, scale = 1): Roller {
        const mesh = this.stage.things.make(name), body = this.stage.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y + radius, at.z).setLinearDamping(0.5).setAngularDamping(1.6));
        this.stage.physics.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(320).setFriction(0.9).setRestitution(0.25), body);
        mesh.scale.setScalar(scale);
        this.stage.scene.add(mesh);
        const roller = new Roller(mesh, body, radius);
        this.rollers.push(roller);
        return roller;
    }

    touch(at: Vector3, reach: number, verb: string, ready: () => boolean, use: () => void): void {
        this.touchables.push({ at, reach, verb, ready, use });
    }

    /** La cosa che una zampata toccherebbe adesso. */
    reachable(): Touchable | null {
        const at = this.paw();
        let best: Touchable | null = null, near = Infinity;
        for (const t of this.touchables) {
            const d = t.at.distanceTo(at);
            if (d < t.reach && d < near && t.ready()) (near = d), (best = t);
        }
        return best;
    }

    /** Kira si volta verso ciò che tocca. */
    private face(at: Vector3): void {
        const { kira } = this.stage, from = kira.heading, to = Math.atan2(at.x - kira.position.x, at.z - kira.position.z), turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
        this.glide(0.14, (t) => (kira.heading = from + turn * t));
    }

    wait(seconds: number, then: () => void): void {
        this.waits.push({ left: seconds, then });
    }

    /** Fa qualcosa a ogni fotogramma finché non risponde vero. */
    during(task: (dt: number) => boolean): void {
        this.tasks.push(task);
    }

    /** Porta un valore da 0 a 1 in un certo tempo, con partenza e arrivo morbidi. */
    glide(seconds: number, step: (t: number) => void, end?: () => void): void {
        let t = 0;
        this.during((dt) => {
            t = Math.min(1, t + dt / seconds);
            step(t * t * (3 - 2 * t));
            if (t < 1) return false;
            end?.();
            return true;
        });
    }

    noise(what: Effect, at?: Vector3, strength?: number): void {
        this.stage.sound.play(what, at, strength);
    }

    /** Il punto dove arriva la zampa. */
    paw(): Vector3 {
        const { position, heading } = this.stage.kira;
        return new Vector3(position.x + Math.sin(heading) * 0.2, position.y + 0.08, position.z + Math.cos(heading) * 0.2);
    }

    update(dt: number): void {
        const { kira, kiraCat, sound, ayumi, save } = this.stage, speed = Math.hypot(kira.velocity.x, kira.velocity.z);
        this.still = speed < 0.05 && kira.grounded ? this.still + dt : 0;
        this.busy = Math.max(0, this.busy - dt);
        this.dt = dt;
        Object.assign(this.near, { fast: speed, hour: save.hour, night: mood.night.value, rain: mood.rain.value, time: mood.time.value });
        for (const w of [...this.waits]) if ((w.left -= dt) <= 0) {
            this.waits.splice(this.waits.indexOf(w), 1);
            w.then();
        }
        for (const r of this.rollers) r.sync();
        const eye = this.stage.follow.camera.position;
        for (const { thing, far } of this.placed) thing.visible = eye.distanceToSquared(thing.position) < far * far;
        for (const task of [...this.tasks]) if (task(dt)) this.tasks.splice(this.tasks.indexOf(task), 1);

        if (this.deeds.paw && kiraCat.acting !== 'zampata') {
            const at = this.paw(), found = this.reachable();
            if (found) this.face(found.at);
            kiraCat.act('zampata');
            sound.play('zampata', at, 0.6);
            this.wait(0.16, () => (found ? found.use() : this.idle()));
        }
        if (this.deeds.meow) {
            kiraCat.act('miagola');
            sound.voice('kira', 'chiama', kira.position);
            this.wait(0.8 + Math.random() * 0.5, () => ayumi.answer());
        }
        if (this.deeds.sniff) kiraCat.act('annusa');
    }
}
