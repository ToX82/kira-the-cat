import type RAPIER from '@dimforge/rapier3d-compat';
import { SRGBColorSpace, TextureLoader, Vector3 } from 'three/webgpu';
import type { Tone } from '../audio/sound';
import type { Textures } from '../render/textures';
import { Cat, type Act, type Look } from './cat';
import { Walker, type Wish } from './walker';

export type AyumiState = 'segue' | 'curiosa' | 'invita' | 'imita' | 'gioca' | 'paura' | 'sonno';

export interface Around {
    kira: Walker;
    kiraCat: Cat;
    hour: number;
    night: number;
    rain: number;
    floor(x: number, z: number): number;
    cover(x: number, z: number): number;
    voice(tone: Tone): void;
    /** Si vede quel punto, in questo momento? Ayumi non ricompare mai sotto gli occhi di chi gioca. */
    seen?(at: Vector3): boolean;
}

/** Come è fatta Ayumi: bianca a chiazze grigie, occhi verdi, appena più piccola della sorella. */
export async function ayumiLook(): Promise<Look> {
    const coat = await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}tex/ayumi.png`);
    coat.colorSpace = SRGBColorSpace;
    coat.flipY = false; // le UV sono quelle del modello, come le legge il caricatore dei glTF
    return { coat, eyes: ['#a9cf6e', '#4d8a52'], lids: ['#cfc8b9', '#777a81'], size: 0.93 };
}

/** Un punto del percorso di Kira. */
interface Crumb {
    x: number;
    y: number;
    z: number;
    /** Qui Kira ha staccato un salto: la sua velocità in quel momento, altrimenti 0. */
    jump: number;
    air: boolean;
    /** Qui Kira era acquattata o passava sotto qualcosa. */
    low: boolean;
}

/** Un'iniziativa di Ayumi, fatta di passi contati. */
interface Plan {
    kind: 'curiosa' | 'gioca' | 'sorpassa';
    step: number;
    time: number;
    at: Vector3;
}

/** Dove si mette Ayumi rispetto a Kira acciambellata, girata al contrario: così le due fanno uno yin e yang. */
const NEST = { x: 0.026, z: 0.05 };
const WALK = 1.15, RUN = 4.4;
const flat = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** Ayumi: segue le tracce di Kira, la invita, la imita, gioca, ha paura, ha sonno. Non la blocca mai e niente le va male. */
export class Ayumi {
    state: AyumiState = 'segue';
    /** Un posto dove restare finché non torna `null`. */
    hold: Vector3 | null = null;
    private readonly trail: Crumb[] = [];
    /** La prossima briciola da raggiungere. */
    private next = 0;
    private readonly wish: Wish = { x: 0, z: 0, run: false, sneak: false, jump: false };
    private readonly spot = new Vector3();
    private clock = 0;
    private seed: number;
    private gap = 2;
    private resting = true;
    private think = 0;
    private watching = true;
    private kiraGrounded = true;
    private kiraStill = 0;
    private kiraAct: Act | null = null;
    private copy: { act: Act; wait: number } | null = null;
    /** In volo dietro un salto di Kira: verso quale briciola e da quanto. */
    private leap: { land: number; time: number; run: boolean } | null = null;
    private fails = 0;
    private stuck = 0;
    private exact = 0;
    private dodge = 0;
    private dodgeSide = 1;
    /** Quando può fare un altro balzo. */
    private sprung = 0;
    /** Già a posto accanto a Kira che dorme. */
    private nestled = false;
    private tries = 0;
    private nearest = Infinity;
    private plan: Plan | null = null;
    private bored = 20;
    private playful = 45;
    private passing = 60;
    private yawn = 15;
    private fear = 0;
    private fearAge = 0;
    private readonly threat = new Vector3();
    private goal: Vector3 | null = null;
    private goalLook: Vector3 | null = null;
    private lead: 'va' | 'aspetta' | 'torna' = 'va';
    private wait = 0;
    private called = 0;
    private reply = 0;

    constructor(readonly walker: Walker, readonly cat: Cat, seed = 7) {
        this.seed = seed;
    }

    /** @param at dove nasce, a terra */
    static async load(physics: RAPIER.World, tex: Textures, at: Vector3): Promise<Ayumi> {
        return new Ayumi(new Walker(physics, at, { drives: false }), await Cat.load(tex, await ayumiLook()));
    }

    /** Porta Kira verso un posto: ci va, si volta, aspetta, torna a chiamarla se non la segue. Arrivata guarda `look`. */
    invite(at: Vector3, look?: Vector3): void {
        this.goal = at.clone();
        this.goalLook = look?.clone() ?? null;
        this.lead = 'va';
        this.wait = this.called = 0;
        this.plan = null;
    }

    /** Smette di invitare e torna a seguire. */
    release(): void {
        this.goal = this.goalLook = null;
        this.sync();
    }

    /** Qualcosa la spaventa da quella parte: salta indietro e si nasconde dietro Kira. */
    scare(from: Vector3, seconds = 4): void {
        this.threat.copy(from);
        // Un treno spaventa a ogni istante, ma il salto è uno: finché ha già paura si rinnova soltanto
        if (this.fear <= 0) this.fearAge = 0;
        this.fear = seconds;
        this.plan = null;
    }

    /** Kira ha miagolato: risponde sempre, da dove si trova. */
    answer(): void {
        this.reply = 0.45;
    }

    /** La posa in un punto a terra e dimentica le tracce. */
    place(at: Vector3): void {
        this.walker.place(at);
        this.trail.length = this.next = 0;
        this.leap = this.plan = null;
        this.stuck = this.fails = this.fear = this.exact = 0;
        this.resting = true;
    }

    /** Muove anche il modello: `cat.update` non va chiamato da fuori. */
    update(dt: number, around: Around): void {
        const k = around.kira, me = this.walker, cat = this.cat, wish = this.wish;
        this.clock += dt;
        this.record(k);
        const far = flat(k.position.x, k.position.z, me.position.x, me.position.z), kSpeed = Math.hypot(k.velocity.x, k.velocity.z);
        this.kiraStill = kSpeed < 0.05 ? this.kiraStill + dt : 0;
        wish.x = wish.z = 0;
        wish.run = wish.sneak = wish.jump = false;
        let gaze: Vector3 | null = null, crouch = false, curl = 0, patience = 5;
        const kiraHead = this.spot.copy(k.position).setY(k.position.y + 0.17);

        if (this.reply > 0 && (this.reply -= dt) <= 0) this.call(around, 'risponde');
        if (far > 25 || this.stuck > 4) this.rejoin(around);
        this.think -= dt;
        if (this.think < 0) {
            this.think = 4 + this.random() * 5;
            this.gap = 1.2 + this.random() * 2.2;
            this.watching = this.random() < 0.6;
        }
        const sleepy = around.night > 0.6;
        const idle = (): void => {
            if (this.watching && far < 6) gaze = kiraHead;
        };

        if (this.fear > 0) {
            // Paura: un balzo via da ciò che l'ha spaventata, poi di corsa dietro Kira, acquattata, a guardare da lì
            this.state = 'paura';
            if (this.fearAge === 0) {
                cat.act('spavento');
                around.voice('paura');
            }
            this.fear -= dt;
            this.fearAge += dt;
            const ax = k.position.x - this.threat.x, az = k.position.z - this.threat.z, long = Math.hypot(ax, az) || 1;
            if (this.fearAge < 0.3) {
                const bx = me.position.x - this.threat.x, bz = me.position.z - this.threat.z, d = Math.hypot(bx, bz) || 1;
                this.steer(me.position.x + bx / d, me.position.z + bz / d, RUN);
                wish.jump = this.fearAge <= dt;
            } else if (!this.reach(k.position.x + (ax / long) * 0.45, k.position.z + (az / long) * 0.45, RUN, 0.2)) {
                this.face(Math.atan2(-ax, -az), dt);
            }
            crouch = true;
            gaze = this.threat;
            if (this.fear <= 0) this.sync();
        } else if (around.kiraCat.curl > 0.5 && far < 5) {
            // Kira si acciambella: le si mette contro, girata al contrario
            this.state = 'imita';
            this.plan = null;
            if (cat.curl < 0.01) this.nestled = false;
            const s = Math.sin(k.heading), c = Math.cos(k.heading), bed = this.spot.set(k.position.x + c * NEST.x + s * NEST.z, k.position.y, k.position.z - s * NEST.x + c * NEST.z), high = bed.y - me.position.y;
            if (Math.abs(high) > 0.3) {
                // Kira dorme in cima a qualcosa: la rincorsa giusta, un balzo, e le è accanto
                const d = flat(bed.x, bed.z, me.position.x, me.position.z);
                if (me.grounded && this.clock > this.sprung) {
                    if (d > 2.6) this.reach(bed.x, bed.z, WALK, 2.4);
                    else (me.bound(bed), (this.sprung = this.clock + 2.5));
                }
            } else if (!this.reach(bed.x, bed.z, WALK, this.nestled ? 0.06 : 0.02, 0.12)) {
                // Pian piano, o l'abbrivio la porterebbe oltre; una volta giù non si rialza per un centimetro
                this.nestled = true;
                this.face(k.heading + Math.PI, dt * 2);
                curl = 1;
            }
        } else if (this.hold) {
            this.state = sleepy ? 'sonno' : 'segue';
            if (!this.reach(this.hold.x, this.hold.z, far > 8 ? RUN : WALK, 0.3)) idle();
            patience = 1.5;
        } else if (this.goal) {
            this.state = 'invita';
            gaze = this.inviting(dt, around, far, kSpeed, kiraHead);
        } else if (this.plan) {
            const look = this.busy(dt, around, far, kSpeed);
            gaze = look === 'kira' ? kiraHead : look;
            crouch = this.plan?.kind === 'gioca' && this.plan.step === 0;
        } else {
            // Segue le tracce, e intanto guarda che cosa fa Kira
            const arrived = this.follow(dt, kSpeed, sleepy);
            const sitting = this.kiraStill > around.kiraCat.patience;
            this.state = sleepy ? 'sonno' : arrived && sitting ? 'imita' : 'segue';
            if (arrived) {
                idle();
                if (sitting) patience = 0.4;
                if (far < 0.3) this.steer(me.position.x + Math.cos(k.heading), me.position.z - Math.sin(k.heading), 0.5);
            }
            if (k.sneaking && !k.ducking) crouch = wish.sneak = true;
            this.mimic(dt, around, far);
            this.fancy(dt, around, far, kSpeed, sleepy, arrived);
        }

        // Incastrata: chi la guida lo vede da qui
        const pushing = Math.hypot(wish.x, wish.z) > 0.3 && me.grounded && !this.leap;
        me.update(dt, wish);
        const moving = Math.hypot(me.velocity.x, me.velocity.z);
        this.stuck = pushing && moving < 0.12 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);

        cat.crouching = me.sneaking || crouch;
        cat.curl = curl;
        cat.sleeping = curl > 0 && around.kiraCat.sleeping;
        cat.gazeAt = gaze;
        cat.patience = patience;
        cat.update(dt, me, this.clock);
    }

    /** Sempre gli stessi numeri a ogni partita: le prove non dipendono dal caso. */
    private random(): number {
        this.seed = (this.seed + 0x6d2b79f5) | 0;
        let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    private call(around: Around, tone: Tone): void {
        this.cat.act(tone === 'sbadiglio' ? 'sbadiglia' : 'miagola');
        around.voice(tone);
        around.kiraCat.hear(this.walker.position);
    }

    /** Segna il percorso di Kira: un punto ogni quarto di metro, più gli stacchi e gli atterraggi. */
    private record(k: Walker): void {
        const p = k.position, last = this.trail.at(-1), took = this.kiraGrounded && !k.grounded && k.velocity.y > 3.5;
        this.kiraGrounded = k.grounded;
        if (!took && last && flat(p.x, p.z, last.x, last.z) < 0.25 && Math.abs(p.y - last.y) < 0.25 && !(last.air && k.grounded)) return;
        this.trail.push({ x: p.x, y: p.y, z: p.z, jump: took ? Math.max(Math.hypot(k.velocity.x, k.velocity.z), 0.5) : 0, air: !k.grounded && !took, low: k.sneaking });
        // Quello che ha già percorso non serve più
        if (this.next > 60) {
            this.trail.splice(0, this.next - 10);
            if (this.leap) this.leap.land -= this.next - 10;
            this.next = 10;
        }
    }

    /** Va verso un punto a una certa velocità (m/s). */
    private steer(x: number, z: number, speed: number): void {
        const me = this.walker.position, dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz);
        if (d < 1e-4) return;
        // Sotto un'auto o acquattata va piano comunque: lì si chiede tutto
        const low = this.wish.sneak || this.walker.ducking, top = low ? 1 : speed > WALK ? RUN : WALK, amount = low ? 1 : clamp(speed / top, 0.15, 1);
        this.wish.run = speed > WALK;
        this.wish.x = (dx / d) * amount;
        this.wish.z = (dz / d) * amount;
    }

    /** Va dritta a un punto, scartando di lato se trova un ostacolo. Dice se sta ancora camminando. */
    private reach(x: number, z: number, speed: number, close: number, slow = 0.5): boolean {
        const me = this.walker.position, d = flat(x, z, me.x, me.z);
        if (d < close) return false;
        this.steer(x, z, Math.min(speed, Math.max(slow, d * 3)));
        // Dopo ogni tentativo andato male il giro si fa più largo; appena si avvicina davvero ricomincia da capo
        if (Math.abs(d - this.nearest) > 6 || d < this.nearest - 0.8) (this.nearest = d), (this.tries = 0);
        if (this.stuck > 0.4 && this.dodge <= 0) {
            this.dodge = 0.7 + this.tries * 0.5;
            this.dodgeSide = -this.dodgeSide;
            this.tries = Math.min(4, this.tries + 1);
        }
        if (this.dodge > 0) {
            this.dodge -= 1 / 60;
            const a = (0.9 + this.tries * 0.25) * this.dodgeSide, s = Math.sin(a), c = Math.cos(a), { x: wx, z: wz } = this.wish;
            this.wish.x = wx * c + wz * s;
            this.wish.z = wz * c - wx * s;
        }
        return true;
    }

    /** Gira il corpo da ferma. */
    private face(heading: number, dt: number): void {
        const turn = Math.atan2(Math.sin(heading - this.walker.heading), Math.cos(heading - this.walker.heading));
        this.walker.heading += turn * Math.min(1, 6 * dt);
    }

    /** Riprende le tracce dal punto più vicino a dove si trova ora. */
    private sync(): void {
        const me = this.walker.position;
        let best = this.trail.length, near = Infinity;
        for (let i = this.trail.length - 1; i >= Math.max(0, this.trail.length - 120); i--) {
            const c = this.trail[i]!, d = flat(c.x, c.z, me.x, me.z) + Math.abs(c.y - me.y) * 2;
            if (!c.air && d < near) [near, best] = [d, i + 1];
        }
        this.next = best;
        this.leap = null;
        this.resting = false;
    }

    /** Rifà la strada di Kira restando a qualche metro, salti compresi. Dice se è arrivata e aspetta. */
    private follow(dt: number, kSpeed: number, slow: boolean): boolean {
        const t = this.trail, me = this.walker.position, wish = this.wish;
        this.exact -= dt;
        if (this.leap) {
            // In volo punta l'atterraggio di Kira; a terra controlla di esserci arrivata davvero
            const land = t[this.leap.land]!;
            this.leap.time += dt;
            this.steer(land.x, land.z, this.leap.run ? RUN : WALK);
            if (this.walker.grounded && this.leap.time > 0.25) {
                if (me.y < land.y - 0.3 && ++this.fails < 3) this.next = Math.max(0, this.next - 8); // corta: riprende la rincorsa
                else {
                    if (this.fails >= 3) this.stuck = 9;
                    this.next = this.leap.land;
                    this.fails = 0;
                }
                this.leap = null;
            }
            return false;
        }
        const c = t[this.next];
        if (!c) return (this.resting = true);
        let left = flat(c.x, c.z, me.x, me.z);
        for (let i = this.next + 1; i < t.length; i++) left += flat(t[i]!.x, t[i]!.z, t[i - 1]!.x, t[i - 1]!.z);
        const gap = this.gap + kSpeed * 0.25;
        if (left < gap + (this.resting ? 0.7 : 0)) return (this.resting = true);
        this.resting = false;
        let speed = clamp(kSpeed + (left - gap) * 1.3, 0.6, slow && left < 7 ? WALK : RUN);

        if (c.jump) {
            // Lo stacco: ci arriva alla velocità che aveva Kira e salta verso dove lei è atterrata
            let land = this.next + 1;
            while (land < t.length && t[land]!.air) land++;
            if (land >= t.length) return true; // Kira è ancora in aria
            speed = c.jump;
            const dx = t[land]!.x - c.x, dz = t[land]!.z - c.z, long = Math.hypot(dx, dz) || 1, past = ((me.x - c.x) * dx + (me.z - c.z) * dz) / long;
            if (this.walker.grounded && flat(c.x, c.z, me.x, me.z) < (past > 0 ? 0.4 : 0.14 + speed * 0.03)) {
                this.leap = { land, time: 0, run: c.jump > 2 };
                this.steer(t[land]!.x, t[land]!.z, this.leap.run ? RUN : WALK);
                wish.jump = true;
                return false;
            }
        }
        // Taglia le curve: punta la briciola più avanti che si raggiunge in linea retta senza allontanarsi dal percorso
        let aim = this.next;
        const plain = (crumb: Crumb): boolean => !crumb.jump && !crumb.air && !crumb.low;
        if (this.exact <= 0 && plain(c)) {
            for (let j = this.next + 1; j < Math.min(t.length, this.next + 14) && plain(t[j]!) && Math.abs(t[j]!.y - c.y) < 0.2; j++) {
                const dx = t[j]!.x - me.x, dz = t[j]!.z - me.z, long = Math.hypot(dx, dz) || 1;
                let wide = 0;
                for (let i = this.next; i < j; i++) wide = Math.max(wide, Math.abs((t[i]!.x - me.x) * dz - (t[i]!.z - me.z) * dx) / long);
                if (wide > 0.9) break;
                aim = j;
            }
        }
        const to = t[aim]!;
        wish.sneak = c.low && !this.walker.ducking;
        this.steer(to.x, to.z, speed);
        if (this.stuck > 0.7) this.exact = 3; // contro qualcosa: per un po' ricalca il percorso passo passo
        if (this.stuck > 1.6) wish.jump = true;
        if (!c.jump && flat(to.x, to.z, me.x, me.z) < 0.4) this.next = aim + 1;
        return false;
    }

    /** Troppo lontana o incastrata: ricompare su un punto dove Kira è già passata, alle sue spalle. */
    private rejoin(around: Around): void {
        const k = around.kira, t = this.trail, s = Math.sin(k.heading), c = Math.cos(k.heading);
        let at = -1, long = 0;
        for (let i = t.length - 2; i >= 0 && long < 9; i--) {
            long += flat(t[i]!.x, t[i]!.z, t[i + 1]!.x, t[i + 1]!.z);
            if (around.seen?.(this.spot.set(t[i]!.x, t[i]!.y + 0.15, t[i]!.z))) continue;
            const behind = (t[i]!.x - k.position.x) * s + (t[i]!.z - k.position.z) * c < 0;
            if (long > 3 && !t[i]!.air && !t[i]!.low && !t[i]!.jump && (behind || at < 0)) at = i;
            if (at >= 0 && behind) break;
        }
        const spot = at >= 0 ? new Vector3(t[at]!.x, t[at]!.y, t[at]!.z) : new Vector3(k.position.x - s * 3, around.floor(k.position.x - s * 3, k.position.z - c * 3), k.position.z - c * 3);
        this.walker.place(spot);
        this.walker.heading = Math.atan2(k.position.x - spot.x, k.position.z - spot.z);
        this.next = at >= 0 ? at + 1 : t.length;
        this.leap = this.plan = null;
        this.stuck = this.fails = this.exact = 0;
    }

    /** Invito: avanti verso il posto senza perdere Kira, voltata ad aspettarla, indietro a chiamarla. Restituisce dove guardare. */
    private inviting(dt: number, around: Around, far: number, kSpeed: number, kiraHead: Vector3): Vector3 | null {
        const goal = this.goal!, me = this.walker.position, k = around.kira;
        const mine = flat(goal.x, goal.z, me.x, me.z), hers = flat(goal.x, goal.z, k.position.x, k.position.z), arrived = mine < 0.8;
        const toKira = Math.atan2(k.position.x - me.x, k.position.z - me.z);
        if (this.lead === 'va') {
            if (arrived || (far > 6 && mine < hers) || this.stuck > 3) {
                this.lead = 'aspetta';
                this.wait = this.called = 0;
                this.stuck = 0;
            } else if (hers < mine - 1 && this.kiraStill < 1) {
                this.follow(dt, kSpeed, false); // Kira è passata avanti: le va dietro finché non la supera
            } else {
                this.resting = false;
                this.reach(goal.x, goal.z, clamp(kSpeed * 1.15 + 1.2, WALK, RUN), 0.6);
            }
            return null;
        }
        if (this.lead === 'torna') {
            if (!this.reach(k.position.x, k.position.z, RUN, 1.8)) {
                this.call(around, 'chiama');
                this.lead = 'va';
            }
            return kiraHead;
        }
        // Aspetta voltata verso Kira; arrivata, guarda ciò che voleva mostrarle
        this.face(arrived && far < 3 ? Math.atan2((this.goalLook ?? goal).x - me.x, (this.goalLook ?? goal).z - me.z) : toKira, dt);
        this.wait += dt;
        if (!arrived && far < 2.5) this.lead = 'va';
        else if (far > 3 && this.wait > 4 + this.called * 4.5) {
            if (this.called++ < 2) this.call(around, 'chiama');
            else this.lead = 'torna';
        }
        return arrived && far < 3 ? this.goalLook ?? goal : kiraHead;
    }

    /** Se Kira fa un gesto, poco dopo spesso lo rifà anche lei. */
    private mimic(dt: number, around: Around, far: number): void {
        const act = around.kiraCat.acting;
        if (act && act !== this.kiraAct && act !== 'spavento' && far < 5 && this.random() < 0.65) this.copy = { act, wait: 0.6 + this.random() * 0.7 };
        this.kiraAct = act;
        if (this.copy && (this.copy.wait -= dt) <= 0) {
            if (act === 'miagola') around.voice('risponde');
            this.cat.act(this.copy.act);
            this.copy = null;
        }
    }

    /** Ogni tanto le viene un'idea: annusare in giro, un agguato a Kira, un sorpasso. Di notte sbadiglia. */
    private fancy(dt: number, around: Around, far: number, kSpeed: number, sleepy: boolean, arrived: boolean): void {
        const me = this.walker.position, k = around.kira;
        this.bored -= dt;
        this.playful -= dt;
        this.passing -= dt;
        if (sleepy) {
            this.yawn -= dt;
            if (this.yawn < 0 && arrived) {
                this.yawn = 20 + this.random() * 15;
                this.call(around, 'sbadiglio');
            }
            return;
        }
        if (!this.walker.grounded || !k.grounded || this.walker.ducking || k.ducking || this.leap || far > 5) return;
        const level = (x: number, z: number): boolean => Math.abs(around.floor(x, z) - me.y) < 0.2;
        if (this.bored < 0 && kSpeed < 1.3) {
            this.bored = 18 + this.random() * 22;
            // Più volentieri dove c'è erba in cui frugare
            let best: Vector3 | null = null, liked = -1;
            for (let i = 0; i < 4; i++) {
                const a = this.random() * Math.PI * 2, r = 1.5 + this.random() * 1.5, x = me.x + Math.sin(a) * r, z = me.z + Math.cos(a) * r, cover = around.cover(x, z);
                if (level(x, z) && cover > liked) [best, liked] = [new Vector3(x, 0, z), cover];
            }
            if (best) this.plan = { kind: 'curiosa', step: 0, time: 0, at: best };
        } else if (this.playful < 0 && kSpeed < 2 && far > 1 && far < 4) {
            this.playful = 30 + this.random() * 40;
            this.plan = { kind: 'gioca', step: 0, time: 0, at: new Vector3() };
            this.cat.act('dondola');
        } else if (this.passing < 0 && kSpeed > 0.8 && kSpeed < 2.2 && !arrived) {
            this.passing = 35 + this.random() * 45;
            this.plan = { kind: 'sorpassa', step: 0, time: 0, at: new Vector3(this.random() < 0.5 ? 0.6 : -0.6, 0, 0) };
        }
    }

    /** Porta avanti l'iniziativa in corso. Restituisce dove guardare. */
    private busy(dt: number, around: Around, far: number, kSpeed: number): Vector3 | 'kira' | null {
        const plan = this.plan!, me = this.walker.position, k = around.kira, cat = this.cat;
        const done = (): null => {
            this.plan = null;
            this.sync();
            return null;
        };
        const then = (): void => {
            plan.step++;
            plan.time = 0;
        };
        plan.time += dt;
        this.state = plan.kind === 'sorpassa' ? 'segue' : plan.kind;
        if (far > 7 || this.stuck > 0.8 || this.walker.ducking) return done();
        if (plan.kind === 'curiosa') {
            // Va a vedere, annusa, a volte ci gioca
            if (plan.step === 0) {
                if (!this.reach(plan.at.x, plan.at.z, WALK, 0.25) || plan.time > 4) {
                    cat.act('annusa');
                    if (this.random() < 0.4) around.voice('curiosa');
                    then();
                }
            } else if (plan.step === 1) {
                if (!cat.acting && plan.time > 0.3) {
                    if (this.random() < 0.45) cat.act(this.random() < 0.5 ? 'zampata' : 'rotola');
                    then();
                }
            } else if (!cat.acting && plan.time > 0.3) return done();
            return null;
        }
        if (plan.kind === 'gioca') {
            // Agguato: dondola il sedere, scatta, una zampata, scappa e si volta a vedere se Kira la rincorre
            if (plan.step === 0) {
                this.face(Math.atan2(k.position.x - me.x, k.position.z - me.z), dt);
                if (plan.time > 1.3) then();
            } else if (plan.step === 1) {
                if (!this.reach(k.position.x, k.position.z, RUN, 0.35) || plan.time > 2) {
                    cat.act('zampata');
                    around.voice('felice');
                    const dx = me.x - k.position.x, dz = me.z - k.position.z, d = Math.hypot(dx, dz) || 1;
                    plan.at.set(me.x + (dx / d) * 2.5, 0, me.z + (dz / d) * 2.5);
                    then();
                }
            } else if (plan.step === 2) {
                if (plan.time > 0.5) then();
            } else if (plan.step === 3) {
                const level = Math.abs(around.floor(plan.at.x, plan.at.z) - me.y) < 0.2;
                if (!level || !this.reach(plan.at.x, plan.at.z, RUN, 0.3) || plan.time > 1.5) then();
            } else {
                this.face(Math.atan2(k.position.x - me.x, k.position.z - me.z), dt);
                if (plan.time > 1.2) return done();
            }
            return 'kira';
        }
        // Sorpasso: le passa di fianco di corsa e si ferma poco più avanti a guardarla arrivare
        const dx = k.velocity.x / (kSpeed || 1), dz = k.velocity.z / (kSpeed || 1);
        if (plan.step === 0) {
            const x = k.position.x + dx * 2.4 + dz * plan.at.x, z = k.position.z + dz * 2.4 - dx * plan.at.x;
            const before = (me.x - k.position.x) * dx + (me.z - k.position.z) * dz;
            if (kSpeed < 0.5 || Math.abs(around.floor(x, z) - k.position.y) > 0.2 || plan.time > 3.5) return done();
            this.reach(x, z, kSpeed + 2.2, 0.3);
            if (before > 1.5) then();
            return null;
        }
        this.face(Math.atan2(k.position.x - me.x, k.position.z - me.z), dt);
        return plan.time > 0.9 ? done() : 'kira';
    }
}
