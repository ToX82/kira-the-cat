import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Group } from 'three/webgpu';
import type { Butterflies, Crow, Dog, Hedgehog, Hen, Heron, Lizard, OldCat, Pigeons, Starlings, Swallows } from '../animals';
import type { Cat } from '../cats/cat';
import { mood } from '../render/mood';
import { Frame, KIND, Mesher, rgb, town } from '../world/facade';
import { PLACES } from '../world/places';
import { layout, wallBy } from '../world/props-plan';
import type { Memory } from './memories';
import type { Happening, Play } from './play';
import type { Cart } from './town';
import type { Treasures } from './treasures';

const smooth = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};
/** Oltre questa distanza un animale non si muove e non si disegna: nessuno se ne accorge. */
const FAR = 75;

/** Un animale con le sue abitudini: vive solo quando qualcuno può vederlo. */
abstract class Meeting implements Happening {
    abstract readonly gives: readonly Memory[];
    protected constructor(protected readonly play: Play, protected readonly home: Vector3, private readonly far = FAR) {}

    abstract call(): Vector3 | null;
    protected abstract live(dt: number, d: number): void;
    protected abstract show(on: boolean): void;

    update(dt: number): void {
        const d = this.play.from(this.home), on = d < this.far;
        this.show(on);
        if (on) this.live(dt, d);
    }

    protected met(id: Memory): boolean {
        return this.play.has(id);
    }
}

/** Il vecchio cane della cascina: abbaia una volta, poi basta stare lì con calma. In cambio dà il suo campanellino. */
export class OldDog extends Meeting {
    readonly gives = ['cane'] as const;
    private readonly dog: Dog;
    private given = false;
    private scared = false;
    private readonly body: RAPIER.Collider;

    constructor(play: Play, private readonly offer: (id: Memory, at: Vector3) => void) {
        super(play, play.spot('cane'));
        this.dog = play.stage.animals.dog();
        this.dog.place(this.home.x, this.home.y, this.home.z, PLACES.cane[2]);
        play.stage.scene.add(this.dog);
        // La schiena: da sdraiato ci si sale sopra, in piedi ci si passa sotto
        const s = Math.sin(PLACES.cane[2] / 2) * Math.SQRT1_2, c = Math.cos(PLACES.cane[2] / 2) * Math.SQRT1_2;
        this.body = play.stage.physics.createCollider(RAPIER.ColliderDesc.capsule(0.27, 0.15).setRotation({ x: c, y: s, z: -s, w: c }));
        this.dog.onBark = () => {
            const { ayumi, kiraCat, sound } = play.stage;
            play.noise('abbaio', this.home);
            kiraCat.act('spavento');
            ayumi.scare(this.home, 5);
            sound.voice('ayumi', 'paura', ayumi.walker.position);
            this.scared = true;
        };
    }

    call(): Vector3 | null {
        return this.met('cane') ? null : this.home;
    }

    advice(): string | null {
        if (this.met('cane') || !this.scared || this.play.from(this.home) > 9) return null;
        return this.given ? 'Si fida di voi. Siediti contro di lui, con Ayumi.' : 'Ha abbaiato, ma è buono. Resta qui vicino, senza correre, finché si sdraia.';
    }

    protected show(on: boolean): void {
        this.dog.visible = on;
    }

    protected live(dt: number, d: number): void {
        const { dog, play } = this;
        if (this.met('cane') && !this.scared) dog.calm = 1; // si ricorda di loro
        dog.update(dt, play.near);
        const back = 0.21, up = 0.15 + dog.mind.rise * 0.42;
        this.body.setTranslation({ x: this.home.x - Math.sin(PLACES.cane[2]) * back, y: this.home.y + up, z: this.home.z - Math.cos(PLACES.cane[2]) * back });
        play.stage.sound.loop('russa', this.home, dog.state === 'dorme' ? smooth(16, 2, d) : 0);
        const friends = dog.calm > 0.8 && dog.lying;
        if (friends && !this.given && d < 5) {
            this.given = true;
            dog.wag(6);
            const front = new Vector3(Math.sin(PLACES.cane[2]), 0, Math.cos(PLACES.cane[2])).multiplyScalar(0.95).add(this.home);
            this.offer('campanellino', front.setY(play.floor(front.x, front.z)));
            play.noise('campanellino', front, 0.7);
        }
        // Addosso a lui si sta al caldo: tutte e due, senza fretta
        if (friends && this.scared && play.both(this.home, 1.7) && play.still > 1.5) play.remember('cane', this.home.clone().setY(this.home.y + 0.3), 8);
    }
}

/** L'aia: tre galline. Se ci si corre in mezzo si offendono. */
export class Yard extends Meeting {
    readonly gives = ['galline'] as const;
    private readonly hens: Hen[];
    private offended = 0;

    constructor(play: Play) {
        super(play, play.spot('galline'));
        this.hens = [[0, 0], [1.1, -0.7], [-0.8, 0.9], [0.4, 1.5]].map(([dx, dz], i) => {
            const hen = play.stage.animals.hen(), x = this.home.x + dx!, z = this.home.z + dz!;
            hen.place(x, play.floor(x, z), z, i * 1.9);
            hen.onCluck = () => {
                play.noise('gallina', hen.position, 0.8);
                this.offended++;
            };
            play.stage.scene.add(hen);
            return hen;
        });
    }

    call(): Vector3 | null {
        return this.met('galline') || this.play.night > 0.5 ? null : this.home;
    }

    protected show(on: boolean): void {
        // Di notte dormono nel pollaio
        for (const h of this.hens) h.visible = on && this.play.night < 0.6;
    }

    protected live(dt: number): void {
        if (this.play.night >= 0.6) return;
        for (const h of this.hens) h.update(dt, this.play.near);
        if (this.offended < 2) return;
        this.play.remember('galline', this.home, 3);
        this.offended = 0;
    }
}

/** I piccioni della piazza: si alzano tutti insieme per una corsa o per un carrello che passa. */
export class Square extends Meeting {
    readonly gives = [] as const;
    readonly flock: Pigeons;

    constructor(play: Play) {
        super(play, play.spot('piccioni'), 110);
        this.flock = play.stage.animals.pigeons(11, 2.4);
        this.flock.place(this.home.x, this.home.y, this.home.z);
        this.flock.onWings = () => play.noise('ali', this.home);
        play.stage.scene.add(this.flock);
    }

    call(): null {
        return null;
    }

    protected show(on: boolean): void {
        this.flock.visible = on && this.play.night < 0.7;
    }

    protected live(dt: number): void {
        if (this.play.night < 0.7) this.flock.update(dt, this.play.near);
    }
}

/** La danza degli storni: ogni tramonto sereno, sopra il campo in mezzo al paese. */
export class Dance implements Happening {
    readonly gives = ['storni'] as const;
    private readonly flock: Starlings;
    private watched = 0;
    private pointed = false;
    /** Il prato da cui si vede meglio. */
    private readonly seat = new Vector3();

    constructor(private readonly play: Play, light: boolean) {
        this.flock = play.stage.animals.starlings(light);
        this.flock.level = 0;
        play.stage.scene.add(this.flock);
        this.seat.set(58, play.floor(58, 62), 62);
    }

    private get dusk(): number {
        return smooth(18.6, 19.2, this.play.hour) * (1 - smooth(20.5, 21, this.play.hour)) * (1 - mood.rain.value);
    }

    call(): Vector3 | null {
        return this.play.has('storni') || this.dusk < 0.5 ? null : this.seat;
    }

    update(dt: number): void {
        const { play, flock } = this, { kira, sound, follow } = play.stage, want = this.dusk;
        if (want < 0.01 && flock.level < 0.002) return;
        // Lo sciame sta verso il tramonto, e segue piano chi guarda
        const x = kira.position.x - 105, z = kira.position.z - 32, k = flock.level < 0.01 ? 1 : Math.min(1, dt * 0.05);
        flock.position.x += (x - flock.position.x) * k;
        flock.position.z += (z - flock.position.z) * k;
        flock.position.y = play.stage.land.world.height(flock.position.x, flock.position.z) + 48;
        flock.level += (want - flock.level) * Math.min(1, dt * 0.35);
        flock.update(dt, play.near);
        sound.loop('storni', flock.level > 0.02 ? flock.position : null, flock.level);
        const away = Math.atan2(flock.position.x - kira.position.x, flock.position.z - kira.position.z), look = follow.camera.getWorldDirection(new Vector3());
        const facing = Math.sin(away) * look.x + Math.cos(away) * look.z;
        // La prima volta Ayumi alza il naso, e lo sguardo la segue
        if (!this.pointed && flock.level > 0.6 && !play.has('storni') && play.from(this.seat) < 25) {
            this.pointed = true;
            follow.show(flock.position, 9);
        }
        this.watched = flock.level > 0.6 && play.still > 1.5 && play.zone !== 'negozio' && facing > 0.4 ? this.watched + dt : 0;
        if (this.watched > 4) play.remember('storni', flock.position, 10);
    }
}

/** Il riccio che gira di notte attorno al boschetto: con le zampe leggere si lascia guardare. */
export class Prickles extends Meeting {
    readonly gives = ['porcospino'] as const;
    private readonly hedgehog: Hedgehog;
    private trust = 0;

    constructor(play: Play) {
        super(play, play.spot('porcospino'));
        this.hedgehog = play.stage.animals.hedgehog();
        this.hedgehog.range = 5;
        this.hedgehog.place(this.home.x, this.home.y, this.home.z, PLACES.porcospino[2]);
        play.stage.scene.add(this.hedgehog);
    }

    call(): Vector3 | null {
        return this.met('porcospino') || this.play.night < 0.6 ? null : this.hedgehog.position;
    }

    protected show(on: boolean): void {
        this.hedgehog.visible = on && this.play.night > 0.35;
    }

    protected live(dt: number): void {
        const { play, hedgehog } = this;
        if (play.night < 0.35) return;
        hedgehog.update(dt, play.near);
        if (this.met('porcospino')) return;
        this.trust = hedgehog.state !== 'palla' && play.from(hedgehog.position) < 1.8 && play.near.fast < 0.9 ? this.trust + dt : 0;
        if (this.trust > 2.5) play.remember('porcospino', hedgehog.position, 7);
    }
}

/** L'airone del fosso: si guarda da lontano. Se ci si avvicina troppo, è bello anche vederlo volare via. */
export class Wader extends Meeting {
    readonly gives = ['airone'] as const;
    private readonly heron: Heron;
    private watched = 0;

    constructor(play: Play) {
        super(play, play.spot('airone'), 140);
        this.heron = play.stage.animals.heron();
        this.heron.place(this.home.x, this.home.y, this.home.z, PLACES.airone[2]);
        this.heron.onWings = () => {
            play.noise('ali', this.heron.position, 0.7);
            if (play.from(this.heron.position) < 12) play.wait(0.8, () => play.remember('airone', this.heron.position, 7));
        };
        play.stage.scene.add(this.heron);
    }

    call(): Vector3 | null {
        return this.met('airone') || this.play.night > 0.5 || this.heron.away ? null : this.home;
    }

    protected show(on: boolean): void {
        this.heron.visible = on && !this.heron.away && this.play.night < 0.75;
    }

    protected live(dt: number, d: number): void {
        this.heron.update(dt, this.play.near);
        this.watched = d < 11 && this.play.still > 1.5 && this.heron.visible ? this.watched + dt : 0;
        if (this.watched > 2.5) this.play.remember('airone', this.heron.position, 7);
    }
}

/** La lucertola sul muro caldo: scompare un attimo prima della zampa. */
export class Wall extends Meeting {
    readonly gives = ['lucertola'] as const;
    private readonly lizard: Lizard;
    private seen = 0;

    constructor(play: Play) {
        super(play, play.spot('lucertola'));
        const { x, z, nx, nz } = wallBy(play.stage.land.world, this.home.x, this.home.z);
        this.lizard = play.stage.animals.lizard();
        this.lizard.place(x + nx * 0.012, this.home.y + 0.42, z + nz * 0.012).wall(nx, nz);
        play.stage.scene.add(this.lizard);
    }

    private get warm(): boolean {
        return this.play.hour > 9 && this.play.hour < 18.6 && this.play.near.rain < 0.1;
    }

    call(): Vector3 | null {
        return this.met('lucertola') || !this.warm ? null : this.home;
    }

    protected show(on: boolean): void {
        this.lizard.visible = on && this.warm && !this.lizard.hidden;
    }

    protected live(dt: number): void {
        if (!this.warm) return;
        const { play, lizard } = this, { kira, kiraCat, ayumi } = play.stage;
        lizard.update(dt, play.near);
        const close = play.from(lizard.position) < 1.6;
        if (close && !lizard.hidden) this.seen = 3;
        this.seen -= dt;
        if (this.met('lucertola') || !lizard.hidden || this.seen <= 0) return;
        play.remember('lucertola', lizard.position, 3);
        kiraCat.hear(lizard.position);
        play.wait(1.1, () => ayumi.cat.act('zampata'));
        play.wait(2.6, () => play.stage.sound.voice('ayumi', 'curiosa', ayumi.walker.position));
        play.noise('tocco', kira.position, 0.3);
    }
}

/** Il corvo ladro: adocchia un tappo lucente, lo prende sotto il naso delle gatte e se lo porta sul lampione. */
export class Thief extends Meeting {
    readonly gives = ['corvo'] as const;
    private readonly crow: Crow;
    private readonly shiny: Group;
    private readonly perch: Vector3;
    private readonly bait: Vector3;
    private state: 'aspetta' | 'ruba' | 'lassù' = 'aspetta';
    private caw = 6;

    constructor(play: Play) {
        super(play, play.spot('corvo'), 100);
        const { stage } = play, turn = PLACES.corvo[2];
        this.crow = stage.animals.crow();
        this.crow.place(this.home.x, this.home.y, this.home.z, turn);
        this.bait = play.spot('corvo', Math.sin(turn) * 1.6, Math.cos(turn) * 1.6);
        this.shiny = stage.things.make('tappo');
        this.shiny.position.copy(this.bait);
        const lamps = layout(stage.land.world).pieces.filter((p) => p.what === 'lamp'), far = (p: { x: number; z: number }): number => Math.abs(Math.hypot(p.x - this.home.x, p.z - this.home.z) - 9);
        const lamp = lamps.reduce((a, b) => (far(a) < far(b) ? a : b));
        this.perch = new Vector3(lamp.x, play.floor(lamp.x, lamp.z, lamp.y + 9), lamp.z);
        this.crow.onTake = () => {
            this.shiny.position.set(0, 0, 0);
            this.crow.beak.add(this.shiny);
            this.crow.flyTo(this.perch);
            play.noise('raccogli', this.crow.position, 0.6);
            play.noise('ali', this.crow.position, 0.5);
            play.remember('corvo', this.crow.position, 7);
        };
        this.crow.onLand = () => {
            this.state = 'lassù';
            this.crow.caw();
        };
        this.crow.onCaw = () => play.noise('corvo', this.crow.position, 0.8);
        stage.scene.add(this.crow, this.shiny);
    }

    call(): Vector3 | null {
        return this.met('corvo') || this.play.night > 0.5 ? null : this.home;
    }

    protected show(on: boolean): void {
        this.crow.visible = on && this.play.night < 0.7;
        this.shiny.visible = this.crow.visible;
    }

    protected live(dt: number): void {
        const { play, crow } = this;
        if (play.night >= 0.7) return;
        crow.update(dt, play.near);
        if (this.state === 'aspetta' && play.from(this.bait) < 3.2) {
            this.state = 'ruba';
            crow.caw();
            play.wait(0.9, () => crow.fetch(this.bait));
        }
        if ((this.caw -= dt) > 0) return;
        this.caw = 14 + Math.random() * 25;
        if (this.state !== 'ruba' && play.from(crow.position) < 45) crow.caw();
    }
}

/** Il gatto del muretto: vecchio, rosso, padrone del parco. Basta sedersi lì accanto. */
export class Elder extends Meeting {
    readonly gives = ['vecchio'] as const;
    private readonly cat: OldCat;
    private together = 0;

    constructor(play: Play, cat: Cat) {
        super(play, play.spot('vecchio'));
        const { stage } = play, turn = PLACES.vecchio[2], f = Frame.facing(this.home.x, this.home.y, this.home.z, turn), m = new Mesher();
        m.box(f, -1.5, 1.5, -0.2, 0.4, -0.19, 0.19, rgb('#d9b98a'), KIND.plaster, 'b');
        m.box(f, -1.56, 1.56, 0.4, 0.46, -0.24, 0.24, rgb('#b39d78'), KIND.concrete, '');
        stage.scene.add(m.build(town(stage.land.tex))!);
        stage.physics.createCollider(RAPIER.ColliderDesc.cuboid(1.56, 0.33, 0.24).setTranslation(this.home.x, this.home.y + 0.13, this.home.z).setRotation({ x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) }));
        this.cat = stage.animals.oldCat(cat);
        this.cat.place(this.home.x, this.home.y + 0.46, this.home.z, turn + 1.3);
        this.cat.onWake = () => {
            if (!this.met('vecchio')) play.wait(1.5, () => stage.kiraCat.act('sbadiglia'));
        };
        stage.scene.add(this.cat);
    }

    call(): Vector3 | null {
        return this.met('vecchio') ? null : this.home;
    }

    protected show(on: boolean): void {
        this.cat.visible = on;
    }

    protected live(dt: number): void {
        const { play } = this;
        this.cat.update(dt, play.near);
        play.stage.sound.loop('russa', this.home, 0.35 * smooth(6, 1.5, play.from(this.home)));
        if (this.met('vecchio')) return;
        this.together = play.both(this.home, 2) && play.still > 1 ? this.together + dt : 0;
        if (this.together > 3) play.remember('vecchio', this.cat.position, 7);
    }
}

/** Rondini attorno al nido e farfalle sui fiori: non chiedono niente, ci sono. */
export class Small implements Happening {
    readonly gives = [] as const;
    private readonly swallows: Swallows;
    private readonly butterflies: Butterflies;

    constructor(private readonly play: Play) {
        const { animals, scene, land } = play.stage, nest = play.spot('nido');
        this.swallows = animals.swallows(11, 13);
        this.swallows.place(nest.x, nest.y + 6, nest.z);
        const flowers = layout(land.world).pieces.filter((p) => p.what === 'bed' || p.what === 'pot').map((p) => new Vector3(p.x, p.y + 0.78, p.z));
        this.butterflies = animals.butterflies(flowers, Math.min(1200, flowers.length * 4));
        scene.add(this.swallows, this.butterflies);
    }

    call(): null {
        return null;
    }

    update(dt: number): void {
        const { play } = this, day = (1 - smooth(0.25, 0.5, play.night)) * (1 - smooth(0.05, 0.3, play.near.rain));
        for (const some of [this.swallows, this.butterflies]) {
            some.level = day;
            if (day > 0) some.update(dt, play.near);
        }
    }
}

/** Tutti gli animali della giornata. `elder`: il vecchio gatto, già col suo manto. */
export function wild(play: Play, cart: Cart, treasures: Treasures, elder: Cat): Happening[] {
    const square = new Square(play);
    cart.onRoll = (at) => square.flock.scatter(at);
    return [new OldDog(play, (id, at) => treasures.offer(id, at)), new Yard(play), square, new Dance(play, play.stage.light), new Prickles(play), new Wader(play), new Wall(play), new Thief(play), new Elder(play, elder), new Small(play)];
}
