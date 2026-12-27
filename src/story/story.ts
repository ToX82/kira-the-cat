import { Vector3 } from 'three/webgpu';
import { oldCatLook } from '../animals';
import { Cat } from '../cats/cat';
import type { Walker } from '../cats/walker';
import { mood } from '../render/mood';
import { fireflies, glimmer, scent } from '../world/drift';
import { Floorplan } from '../world/paths';
import { Prints } from '../world/prints';
import { loose } from '../world/props';
import { entrance, layout } from '../world/props-plan';
import { Shop } from '../world/shop';
import { zoneAt, type Ground, type Zone } from '../world/zones';
import { Balloon, Flood, Fog, Stars, Train } from './country';
import { Coach } from './coach';
import { Guide } from './guide';
import type { Memory } from './memories';
import { Play, type Happening, type Stage } from './play';
import { quiet } from './quiet';
import { scenery } from './scenery';
import { Cart, Doors, Storm } from './town';
import { Treasures } from './treasures';
import { wild } from './wild';

/** Secondi per un'ora di gioco: il giorno scorre piano, la notte passa in pochi minuti. */
const HOUR = { day: 150, night: 40 };
const WILD: Zone[] = ['bosco', 'campi', 'frutteto', 'cascina', 'campo'];

/** Chi racconta: tiene insieme eventi, tempo che passa, sonno, passi e odori. */
export class Story {
    readonly guide: Guide;
    readonly coach: Coach;
    /** Il tempo scorre: falso per le fotografie di prova. */
    flowing = true;
    /** Sul titolo si dorme. */
    dozing = false;
    /** Chiamata quando conviene salvare. */
    onRest: () => void = () => undefined;
    private readonly stars: Stars;
    private readonly prints: Prints;
    private readonly rose = scent();
    private readonly glints = glimmer();
    private readonly bugs = fireflies();
    private smelling = 0;
    private mouthful: Memory | null = null;
    private asleep = 0;
    private slept = 0;
    private starry = 0;
    private readonly was = new Map<Cat, { legs: boolean[]; air: number }>();
    private readonly cars;

    private constructor(readonly play: Play, readonly happenings: readonly Happening[], stars: Stars) {
        this.stars = stars;
        this.guide = new Guide(play, happenings);
        this.coach = new Coach(play, happenings, this.guide);
        const { land } = play.stage;
        // Dove l'erba è alta le impronte stanno in punta ai fili, o non si vedrebbero
        this.prints = new Prints(new Floorplan(land.world), (x, z) => play.floor(x, z) + land.coverAt(x, z) * 0.8);
        this.cars = layout(play.stage.land.world).models.filter((m) => /^car|^ape/.test(m.what));
        play.stage.scene.add(this.prints, this.rose, this.glints, this.bugs);
    }

    static async tell(stage: Stage, onMemory: (id: Memory) => void): Promise<Story> {
        let story: Story | null = null;
        const play = new Play(stage, (id) => {
            onMemory(id);
            story?.coach.found(id);
        }), shops = stage.land.world.buildings.filter((b) => entrance(b)).map((b) => new Shop(stage.land, stage.things, b, b.sign === 'eurotrottola' ? stage.physics : null));
        const shop = shops.find((s) => s.walkable)!;
        stage.scene.add(...shops, stage.weather, stage.water);
        const [trolley, elder] = await Promise.all([loose(stage.land, 'trolley'), oldCatLook().then((look) => Cat.load(stage.land.tex, look))]);
        const cart = new Cart(play, trolley), stars = new Stars(play), shelters = scenery(play), treasures = new Treasures(play);
        const list: Happening[] = [cart, new Doors(play, shop, shops), treasures, new Train(play), new Fog(play), new Balloon(play), new Flood(play), stars, new Storm(play, shelters), ...wild(play, cart, treasures, elder), ...quiet(play)];
        return (story = new Story(play, list, stars));
    }

    /** Che cosa c'è sotto le zampe. */
    private ground(at: Vector3): Ground {
        const { land, water } = this.play.stage, up = at.y - land.world.height(at.x, at.z);
        if (water.depth(at.x, at.z) > 0) return 'acqua';
        if (up > 0.3) return this.cars.some((c) => Math.hypot(c.x - at.x, c.z - at.z) < 2.3) ? 'lamiera' : 'legno';
        return this.play.indoors > 0 || up > 0.08 ? 'pietra' : land.groundAt(at.x, at.z);
    }

    private steps(cat: Cat, walker: Walker, dt: number, loud: number): void {
        const { sound } = this.play.stage, speed = Math.hypot(walker.velocity.x, walker.velocity.z);
        let was = this.was.get(cat);
        if (!was) this.was.set(cat, (was = { legs: [true, true, true, true], air: 0 }));
        for (let i = 0; i < 4; i++) {
            const down = cat.planted(i);
            if (down && !was.legs[i] && speed > 0.2 && walker.grounded) sound.step(this.ground(walker.position), walker.position, loud * (walker.sneaking ? 0.25 : 0.4 + Math.min(1, speed / 4.4) * 0.6));
            was.legs[i] = down;
        }
        if (walker.grounded) {
            if (was.air > 0.18) sound.play('atterra', walker.position, loud * Math.min(1, 0.3 + was.air));
            was.air = 0;
        } else {
            if (was.air === 0 && walker.velocity.y > 2.5) sound.play('salto', walker.position, loud * 0.7);
            was.air += dt;
        }
    }

    /** Il sonno insieme: le ore corrono, e al risveglio ci si stira. */
    private rest(dt: number): void {
        const { play } = this, { kiraCat, ayumi, sound, kira, follow } = play.stage;
        const want = this.dozing || (play.deeds.nap && play.still > 0.15) ? 1 : 0;
        kiraCat.curl += (want - kiraCat.curl) * Math.min(1, dt * (want ? 1.6 : 3.5));
        play.rest = Math.min(kiraCat.curl, ayumi.cat.curl);
        this.asleep = play.rest > 0.9 ? this.asleep + dt : 0;
        kiraCat.sleeping = this.asleep > 2.5;
        follow.orbit = this.dozing ? 0.035 : this.asleep > 2 ? 0.06 : 0;
        // Sotto le stelle nessuno ha fretta: le ore aspettano
        this.starry = play.night > 0.7 && play.from(this.stars.top) < 1.2 && play.rest > 0.4 ? this.starry + dt : 0;
        const warp = this.dozing || (this.starry > 0 && this.starry < 40) ? 0 : Math.min(1, Math.max(0, (this.asleep - 3) / 3)) * 0.3;
        if (warp > 0) this.slept += warp * dt;
        if (this.flowing && !this.dozing) this.pass(warp * dt + dt / (play.hour > 21.3 || play.hour < 5.6 ? HOUR.night : HOUR.day));
        if (want === 0 && this.slept > 0.4 && kiraCat.curl < 0.3) {
            this.slept = 0;
            kiraCat.act('stira');
            play.wait(0.7, () => ayumi.cat.act('sbadiglia'));
            this.onRest();
        }
        const close = play.still > 7 && play.from(ayumi.walker.position) < 0.9;
        sound.purr(Math.max(play.rest, close ? 0.35 : 0), kira.position);
    }

    private pass(hours: number): void {
        const { save } = this.play.stage, before = save.hour;
        save.hour = (before + hours) % 24;
        if (before < 6 && save.hour >= 6) save.day++;
    }

    private noses(dt: number): void {
        const { play } = this, { kira, ayumi } = play.stage;
        if (play.deeds.sniff) {
            this.smelling = 5;
            this.coach.smell(this.guide.sniff());
        }
        // Con un tesoro in bocca la strada di casa si vede subito, senza doverla chiedere
        if (play.carrying && play.carrying !== this.mouthful) this.guide.sniff();
        this.mouthful = play.carrying;
        this.smelling = Math.max(0, this.smelling - dt);
        const s = Math.sin(kira.heading), c = Math.cos(kira.heading), nose = kira.position.clone().add(new Vector3(s * 0.2, 0.16, c * 0.2));
        const goal = this.guide.trail?.at ?? null;
        if (goal && !this.prints.target) this.prints.lead(kira.position, goal);
        this.prints.update(dt, kira.position, goal);

        // Le stelline: sulla meta, o sulla cosa più vicina che si può toccare
        const shiny = goal ?? play.touchables.filter((t) => play.from(t.at) < 14 && t.ready()).sort((a, b) => play.from(a.at) - play.from(b.at))[0]?.at;
        if (!shiny || this.glints.from.value.distanceTo(shiny) > 0.6) this.glints.still();
        if (shiny && this.glints.strength.value === 0) this.glints.blow(shiny, 1);
        else if (shiny && this.glints.from.value.distanceTo(shiny) <= 0.6) this.glints.blow(shiny, 1);
        this.glints.settle(dt, 0.5);

        const sister = ayumi.walker.position, far = play.from(sister);
        if (this.smelling > 0 && far > 6) {
            const k = 4 / far, x = nose.x + (sister.x - nose.x) * k, z = nose.z + (sister.z - nose.z) * k;
            this.rose.to.value.set(x, play.floor(x, z) + 0.12, z);
            this.rose.blow(nose, 1);
        } else this.rose.still();
        this.rose.settle(dt, 0.8);
        const glow = play.night > 0.75 && WILD.includes(play.zone) && mood.rain.value < 0.1;
        if (glow && this.bugs.from.value.distanceTo(kira.position) > 12) this.bugs.strength.value = 0;
        if (glow && this.bugs.strength.value === 0) this.bugs.blow(kira.position.clone().add(new Vector3(-s * 1, 0.25, -c * 1)), 1);
        if (!glow) this.bugs.still();
        this.bugs.settle(dt, 4);
    }

    /** Un fotogramma di vita: sul titolo il mondo respira ma non succede niente. */
    update(dt: number): void {
        const { play } = this, { kira, kiraCat, ayumi, sound, land, follow, grass } = play.stage, { x, z } = kira.position;
        play.zone = play.indoors > 0.5 ? 'negozio' : zoneAt(land.world, x, z);
        play.update(dt);
        this.rest(dt);
        ayumi.update(dt, {
            kira, kiraCat, hour: play.hour, night: play.night, rain: mood.rain.value, floor: play.near.floor, cover: (cx, cz) => land.coverAt(cx, cz),
            voice: (tone) => this.dozing || sound.voice('ayumi', tone, ayumi.walker.position), seen: (at) => follow.sees(at),
        });
        for (const h of this.happenings) h.update(dt);
        if (!this.dozing) {
            this.guide.update(dt);
            this.coach.update(dt);
        }
        this.noses(dt);
        this.steps(kiraCat, kira, dt, 1);
        this.steps(ayumi.cat, ayumi.walker, dt, 0.6);
        grass.cats[0].value.copy(kira.position);
        grass.cats[1].value.copy(ayumi.walker.position);
        sound.update(dt, follow.camera, { hour: play.hour, night: play.night, rain: mood.rain.value, wind: 0.4 + mood.cloud.value * 0.6, zone: play.zone, speed: play.near.fast, calm: Math.min(1, play.still / 12), indoors: play.indoors });
    }
}
