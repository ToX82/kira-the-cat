// Il comportamento degli animali, senza grafica: posizioni, stati e tempi. Così lo si può provare da solo.
import { Vector3 } from 'three/webgpu';

/** Ciò che un animale sa di chi gli sta attorno. `fast` è la velocità di Kira in m/s. */
export interface Near {
    kira: Vector3;
    ayumi: Vector3;
    fast: number;
    hour: number;
    night: number;
    rain: number;
    time: number;
    floor(x: number, z: number): number;
}

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
/** Avvicina `a` a `b` senza dipendere dalla durata del fotogramma. */
export const ease = (a: number, b: number, rate: number, dt: number): number => a + (b - a) * (1 - Math.exp(-rate * dt));
/** Avvicina di un passo costante. */
export const toward = (a: number, b: number, step: number): number => (Math.abs(b - a) <= step ? b : a + Math.sign(b - a) * step);
/** Differenza tra due angoli, tra -π e π. */
export const wrap = (a: number): number => a - Math.round(a / TAU) * TAU;
export const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Numeri a caso ripetibili: ogni animale ha i suoi, e le prove danno sempre lo stesso esito. */
export class Dice {
    constructor(private seed = 1) {}

    next(): number {
        this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
        return this.seed / 4294967296;
    }

    between(a: number, b: number): number {
        return a + this.next() * (b - a);
    }
}

// ───────────────────────── il vecchio cane ─────────────────────────

export type DogState = 'dorme' | 'veglia' | 'si alza' | 'in piedi' | 'si sdraia';

/**
 * Il cane della cascina. Dorme; se una gatta si avvicina e lui non la conosce alza la testa, poi si alza piano
 * e abbaia una volta sola. Se lei resta lì tranquilla si fida: scodinzola, si rimette giù, si riaddormenta.
 */
export class DogMind {
    state: DogState = 'dorme';
    /** Quanto si fida, da 0 a 1: cresce con le gatte vicine e tranquille, cala se gli corrono addosso. */
    calm = 0;
    /** Se è lui a decidere. Spento, lo muovono solo i comandi. */
    auto = true;
    /** 0 sdraiato, 0,5 seduto sulle zampe davanti, 1 in piedi. */
    rise = 0;
    /** 0 testa a terra, 1 alzata. */
    head = 0;
    wag = 0;
    /** Durante l'abbaio va da 0 a 1; altrimenti -1. */
    bark = -1;
    /** Chiamata nell'istante in cui abbaia. */
    onBark: (() => void) | null = null;
    /** Dove guarda (nel mondo), se guarda qualcuno. */
    readonly gaze = new Vector3();
    watching = false;
    private barked = false;
    private wait = 0;
    private away = 0;
    private wagFor = 0;
    private tired = false;

    get lying(): boolean {
        return this.rise < 0.04;
    }

    wake(): void {
        if (this.state === 'dorme') this.state = 'veglia';
    }

    stand(): void {
        if (this.state !== 'in piedi') this.state = 'si alza';
    }

    lie(): void {
        if (this.state === 'in piedi' || this.state === 'si alza') this.state = 'si sdraia';
    }

    sleep(): void {
        this.state = this.rise > 0.04 ? 'si sdraia' : 'dorme';
        this.tired = true;
    }

    woof(): void {
        if (this.bark < 0) this.bark = 0;
    }

    /** Scodinzola per qualche secondo, comunque stia. */
    wagTail(seconds = 3): void {
        this.wagFor = seconds;
    }

    update(dt: number, near: Near, at: Vector3): void {
        const dk = flat(near.kira, at), da = flat(near.ayumi, at), d = Math.min(dk, da);
        const who = dk <= da ? near.kira : near.ayumi;
        // Fiducia: chi sta vicino senza correre la guadagna
        if (d < 8) {
            const rush = dk < 6 && near.fast > 3.2;
            this.calm = clamp(this.calm + dt * (rush ? -0.1 : near.fast < 1.6 ? (d < 3 ? 1 / 14 : 1 / 22) : 0), 0, 1);
        }
        this.away = d > 14 ? this.away + dt : 0;
        if (this.away > 20) this.barked = false;
        this.watching = d < 12 && this.state !== 'dorme';
        if (this.watching) this.gaze.copy(who);
        this.wait += dt;
        const was = this.state;
        if (this.auto) {
            if (this.state === 'dorme') {
                if (d < 7 && this.calm < 0.4) this.state = 'veglia';
            } else if (this.state === 'veglia') {
                if (d < 4.2 && this.calm < 0.5 && !this.barked) this.state = 'si alza';
                else if (this.wait > 3 && (d > 10 || this.calm > 0.9)) this.state = 'dorme';
            } else if (this.state === 'in piedi') {
                if (this.wait > 2.5 && this.bark < 0 && (this.calm > 0.75 || d > 13)) this.state = 'si sdraia';
            }
        }
        if (this.state === 'si alza') {
            // Vecchio: ci mette più di tre secondi, e a metà si ferma un momento
            const slow = this.rise > 0.42 && this.rise < 0.5 ? 0.12 : 0.3;
            this.rise = Math.min(1, this.rise + dt * slow);
            if (this.rise >= 1) {
                this.state = 'in piedi';
                if (this.auto && !this.barked) this.woof();
            }
        } else if (this.state === 'si sdraia') {
            this.rise = Math.max(0, this.rise - dt * 0.36);
            if (this.rise <= 0) {
                this.state = this.tired ? 'dorme' : 'veglia';
                this.tired = false;
            }
        }
        if (this.state !== was) this.wait = 0;
        this.head = toward(this.head, this.state === 'dorme' ? 0 : 1, dt * (this.state === 'dorme' ? 0.5 : 0.9));
        if (this.bark >= 0) {
            const before = this.bark;
            this.bark += dt / 0.75;
            if (before < 0.16 && this.bark >= 0.16) {
                this.barked = true;
                this.onBark?.();
            }
            if (this.bark >= 1) this.bark = -1;
        }
        this.wagFor = Math.max(0, this.wagFor - dt);
        const glad = this.state === 'dorme' ? (d < 3 && this.calm > 0.4 ? 0.35 : 0) : smooth(0.45, 0.75, this.calm) * (d < 9 ? 1 : 0.2);
        this.wag = ease(this.wag, Math.max(glad, this.wagFor > 0 ? 1 : 0), 3, dt);
    }
}

// ───────────────────────── chi cammina per terra ─────────────────────────

/** Posizione, direzione e velocità di un animale che va a piedi verso un punto. */
export class Roamer {
    readonly at = new Vector3();
    readonly home = new Vector3();
    readonly goal = new Vector3();
    heading = 0;
    speed = 0;
    /** Quanto si allontana da casa, in metri. */
    range = 3.5;

    settle(x: number, y: number, z: number, yaw: number): void {
        this.at.set(x, y, z);
        this.home.copy(this.at);
        this.goal.copy(this.at);
        this.heading = yaw;
    }

    /** Un punto a caso attorno a casa; se `from` è dato, dalla parte opposta. */
    pick(dice: Dice, from?: Vector3, reach = this.range): void {
        for (let tries = 0; tries < 6; tries++) {
            const angle = dice.between(0, TAU), far = Math.sqrt(dice.next()) * reach;
            this.goal.set(this.home.x + Math.sin(angle) * far, 0, this.home.z + Math.cos(angle) * far);
            if (!from || flat(this.goal, from) > flat(this.at, from)) return;
        }
    }

    /** Gira verso la meta e avanza: restituisce quanto manca. */
    go(dt: number, pace: number, turn: number, floor: (x: number, z: number) => number): number {
        const left = flat(this.goal, this.at);
        if (left > 0.02) this.heading += clamp(wrap(Math.atan2(this.goal.x - this.at.x, this.goal.z - this.at.z) - this.heading), -turn * dt, turn * dt);
        this.speed = ease(this.speed, pace, 6, dt);
        this.at.x += Math.sin(this.heading) * this.speed * dt;
        this.at.z += Math.cos(this.heading) * this.speed * dt;
        this.at.y = floor(this.at.x, this.at.z);
        return left;
    }
}

/** Quanto in fretta qualcuno si sta avvicinando, in m/s (negativo se si allontana). */
export class Approach {
    private last = -1;
    rate = 0;

    update(dt: number, distance: number): number {
        this.rate = this.last < 0 || dt <= 0 ? 0 : ease(this.rate, (this.last - distance) / dt, 12, dt);
        this.last = distance;
        return this.rate;
    }
}

// ───────────────────────── chi becchetta ─────────────────────────

export type ForageState = 'guarda' | 'becchetta' | 'cammina';

/** Becchetta, fa due passi, si guarda attorno: galline e piccioni a terra. */
export class Forager extends Roamer {
    mood: ForageState = 'guarda';
    /** Becchettare: 0 testa su, 1 becco a terra. */
    peck = 0;
    /** Dove gira la testa quando guarda, in radianti: cambia a scatti. */
    glance = 0;
    /** Andatura al passo, in m/s. */
    pace = 0.34;
    protected timer: number;
    private pecks = 0;
    protected readonly dice: Dice;

    constructor(seed = 1) {
        super();
        this.dice = new Dice(seed);
        this.timer = this.dice.between(0.2, 1.5);
    }

    protected forage(dt: number, near: Near): void {
        const d = flat(near.kira, this.at);
        this.timer -= dt;
        if (this.mood === 'cammina') {
            if (this.go(dt, this.pace, 2.6, near.floor) < 0.12 || this.timer <= 0) this.next(this.dice.next() < 0.7 ? 'becchetta' : 'guarda', 0.5, 1.8);
        } else {
            this.speed = ease(this.speed, 0, 8, dt);
            this.at.y = near.floor(this.at.x, this.at.z);
            // Troppo vicina a Kira, o troppo lontana da casa: si sposta senza fretta
            const crowded = d < 0.8, astray = flat(this.at, this.home) > this.range;
            if (this.timer <= 0 || (crowded && this.mood !== 'becchetta')) {
                if (this.mood === 'becchetta' && --this.pecks > 0 && !crowded) this.timer = 0.5;
                else if (crowded || astray || this.dice.next() < 0.55) {
                    if (astray) this.goal.copy(this.home);
                    else this.pick(this.dice, crowded ? near.kira : undefined);
                    this.next('cammina', 2, 5);
                } else this.next(this.mood === 'guarda' ? 'becchetta' : 'guarda', 0.6, 2);
            }
        }
        // Il becco scende in fretta e risale: un colpo ogni mezzo secondo
        const down = this.mood === 'becchetta' && this.timer < 0.3 && this.timer > 0.08 ? 1 : 0;
        this.peck = ease(this.peck, down, down ? 22 : 9, dt);
        if (this.mood === 'guarda' && this.dice.next() < dt * 1.4) this.glance = this.dice.between(-1, 1);
        if (this.mood !== 'guarda') this.glance = ease(this.glance, 0, 4, dt);
    }

    protected next(mood: ForageState, least: number, most: number): void {
        this.mood = mood;
        this.timer = this.dice.between(least, most);
        if (mood === 'becchetta') {
            this.pecks = 2 + Math.floor(this.dice.next() * 4);
            this.timer = 0.5;
        }
    }
}

// ───────────────────────── le galline ─────────────────────────

export type HenState = ForageState | 'scappa';

/** Una gallina. Se Kira le arriva addosso di corsa scappa starnazzando con le ali aperte, poi torna a becchettare. */
export class HenMind extends Forager {
    /** Ali: 0 chiuse, 1 aperte nella fuga. */
    flutter = 0;
    /** Chiamata quando starnazza. */
    onCluck: (() => void) | null = null;
    private fleeing = 0;
    private readonly coming = new Approach();

    get state(): HenState {
        return this.fleeing > 0 ? 'scappa' : this.mood;
    }

    /** La spaventa qualcosa che sta in `from`. */
    scare(from: Vector3): void {
        if (this.fleeing > 0) return;
        this.fleeing = this.dice.between(1.3, 2.1);
        const away = Math.atan2(this.at.x - from.x, this.at.z - from.z) + this.dice.between(-0.6, 0.6);
        this.goal.set(this.at.x + Math.sin(away) * 9, 0, this.at.z + Math.cos(away) * 9);
        this.onCluck?.();
    }

    update(dt: number, near: Near): void {
        const d = flat(near.kira, this.at), closing = this.coming.update(dt, d);
        if ((d < 3 && closing > 1.8) || (d < 1.5 && near.fast > 2.4)) this.scare(near.kira);
        if (this.fleeing > 0) {
            this.fleeing -= dt;
            this.go(dt, 3.4 * smooth(-0.2, 0.5, this.fleeing), 7, near.floor);
            this.flutter = ease(this.flutter, 1, 14, dt);
            this.peck = ease(this.peck, 0, 20, dt);
            if (this.fleeing <= 0) this.next('guarda', 1.2, 2.5);
        } else {
            this.flutter = ease(this.flutter, 0, 5, dt);
            this.forage(dt, near);
        }
    }
}

// ───────────────────────── i piccioni ─────────────────────────

export type PigeonState = 'terra' | 'volo' | 'torna';

/** Un piccione dello stormo: a terra becchetta attorno al suo posto, in aria gira con gli altri e poi ci torna. */
export class PigeonMind extends Forager {
    state: PigeonState = 'terra';
    readonly velocity = new Vector3();
    /** Secondi in aria. */
    air = 0;
    /** Attesa prima di staccarsi da terra: non partono tutti insieme. */
    delay = 0;
    /** Il suo giro: raggio, quota, fase. */
    readonly orbit = { radius: 8, height: 7, phase: 0, stay: 10 };

    constructor(seed: number) {
        super(seed);
        this.pace = 0.24;
        this.range = 0.9;
    }

    takeOff(from: Vector3, delay: number): void {
        if (this.state === 'volo') return;
        this.state = 'volo';
        this.air = 0;
        this.delay = delay;
        const away = Math.atan2(this.at.x - from.x, this.at.z - from.z) + this.dice.between(-0.5, 0.5);
        this.velocity.set(Math.sin(away) * 3.5, 4.5, Math.cos(away) * 3.5);
        this.orbit.radius = this.dice.between(6.5, 9.5);
        this.orbit.height = this.dice.between(5, 8);
        this.orbit.phase = this.dice.between(-0.45, 0.45);
        this.orbit.stay = this.dice.between(9, 13);
    }

    /** In aria: insegue un punto che gira attorno al centro dello stormo. */
    fly(dt: number, centre: Vector3, turn: number, stayUp: boolean, floor: (x: number, z: number) => number): void {
        if (this.delay > 0) {
            this.delay -= dt;
            return;
        }
        this.air += dt;
        const v = this.velocity, o = this.orbit;
        let tx: number, ty: number, tz: number, pace: number;
        if (this.state === 'volo') {
            const angle = turn + o.phase + this.air * 0.02;
            tx = centre.x + Math.sin(angle) * o.radius;
            tz = centre.z + Math.cos(angle) * o.radius;
            ty = centre.y + o.height + Math.sin(this.air * 0.9 + o.phase * 5) * 0.8;
            pace = 8.5;
            if (this.air > o.stay && !stayUp) this.state = 'torna';
        } else {
            // Scende verso il suo posto: prima tiene un po' di quota, poi plana
            const far = flat(this.home, this.at);
            tx = this.home.x;
            tz = this.home.z;
            ty = this.home.y + Math.min(far * 0.45, 5) + 0.02;
            pace = clamp(far * 1.7 + 0.6, 0.9, 8.5);
            if (far < 0.3 && this.at.y - this.home.y < 0.25) {
                this.state = 'terra';
                this.at.copy(this.home);
                this.heading = Math.atan2(v.x, v.z);
                v.set(0, 0, 0);
                this.speed = 0;
                this.next('guarda', 0.5, 2);
                return;
            }
        }
        const dx = tx - this.at.x, dy = ty - this.at.y, dz = tz - this.at.z, far = Math.hypot(dx, dy, dz) || 1;
        const k = 1 - Math.exp(-(this.state === 'torna' ? 3.2 : 2.2) * dt);
        v.x += ((dx / far) * pace - v.x) * k;
        v.y += ((dy / far) * pace - v.y) * k;
        v.z += ((dz / far) * pace - v.z) * k;
        this.at.addScaledVector(v, dt);
        this.at.y = Math.max(this.at.y, floor(this.at.x, this.at.z));
        this.heading = Math.atan2(v.x, v.z);
    }

    walk(dt: number, near: Near): void {
        this.forage(dt, near);
    }
}

/** Lo stormo dei piccioni: si alza in volo se Kira gli corre incontro o su comando, gira sopra la piazza e torna. */
export class FlockMind {
    readonly birds: PigeonMind[] = [];
    readonly centre = new Vector3();
    /** Chiamata quando lo stormo si alza. */
    onWings: (() => void) | null = null;
    private readonly coming = new Approach();
    private turn = 0;
    private spin = 1;
    private up = 0;
    private readonly dice: Dice;

    constructor(count: number, readonly spread = 2.2, seed = 1) {
        this.dice = new Dice(seed);
        for (let i = 0; i < count; i++) this.birds.push(new PigeonMind(seed * 131 + i * 977));
    }

    settle(x: number, y: number, z: number, yaw: number, floor: (x: number, z: number) => number = () => y): void {
        this.centre.set(x, y, z);
        const dice = new Dice(this.birds.length * 31 + 5);
        for (const bird of this.birds) {
            const angle = dice.between(0, TAU), far = Math.sqrt(dice.next()) * this.spread;
            const bx = x + Math.sin(angle + yaw) * far, bz = z + Math.cos(angle + yaw) * far;
            bird.settle(bx, floor(bx, bz), bz, dice.between(0, TAU));
        }
    }

    /** Tutti a terra. */
    get grounded(): boolean {
        return this.birds.every((bird) => bird.state === 'terra');
    }

    /** Li fa alzare in volo, via da `from`. */
    scatter(from: Vector3): void {
        if (!this.grounded) return;
        this.spin = this.dice.next() < 0.5 ? -1 : 1;
        this.turn = Math.atan2(this.centre.x - from.x, this.centre.z - from.z);
        this.up = 0;
        for (const bird of this.birds) bird.takeOff(from, Math.min(0.7, flat(bird.at, from) * 0.09) * this.dice.between(0.6, 1));
        this.onWings?.();
    }

    update(dt: number, near: Near): void {
        const d = flat(near.kira, this.centre), closing = this.coming.update(dt, d);
        if (this.grounded) {
            const close = this.birds.some((bird) => flat(bird.at, near.kira) < 0.9);
            if (close || (d < this.spread + 3.5 && closing > 1.8) || (d < this.spread + 1.5 && near.fast > 2.5)) this.scatter(near.kira);
        }
        this.up += dt;
        this.turn += this.spin * dt * 0.95;
        // Finché Kira resta sul loro posto continuano a girare, ma non per sempre
        const stayUp = d < this.spread + 1.5 && this.up < 26;
        for (const bird of this.birds) {
            if (bird.state === 'terra') bird.walk(dt, near);
            else bird.fly(dt, this.centre, this.turn, stayUp, near.floor);
        }
    }
}

// ───────────────────────── chi vola da solo ─────────────────────────

/** Porta posizione e velocità verso un punto, con l'inerzia di un uccello. Restituisce la distanza che resta. */
export function steer(at: Vector3, velocity: Vector3, target: Vector3, pace: number, grip: number, dt: number): number {
    const dx = target.x - at.x, dy = target.y - at.y, dz = target.z - at.z, far = Math.hypot(dx, dy, dz) || 1, k = 1 - Math.exp(-grip * dt);
    velocity.x += ((dx / far) * pace - velocity.x) * k;
    velocity.y += ((dy / far) * pace - velocity.y) * k;
    velocity.z += ((dz / far) * pace - velocity.z) * k;
    at.addScaledVector(velocity, dt);
    return far;
}

const aim = new Vector3();

// ───────────────────────── il riccio ─────────────────────────

export type HedgehogState = 'annusa' | 'palla' | 'si riapre';

/** Il riccio: gira annusando; se ci si avvicina in fretta si appallottola, e si riapre se si aspetta. */
export class HedgehogMind extends Roamer {
    state: HedgehogState = 'annusa';
    /** 0 aperto, 1 palla. */
    curled = 0;
    /** Fermo ad annusare l'aria. */
    sniffing = false;
    onCurl: (() => void) | null = null;
    private timer = 1;
    private quiet = 0;
    private readonly dice: Dice;
    private readonly coming = new Approach();

    constructor(seed = 1) {
        super();
        this.dice = new Dice(seed);
        this.range = 2.5;
    }

    curl(): void {
        if (this.state !== 'palla') this.onCurl?.();
        this.state = 'palla';
        this.quiet = 0;
    }

    open(): void {
        if (this.state === 'palla') this.state = 'si riapre';
    }

    update(dt: number, near: Near): void {
        const d = flat(near.kira, this.at), closing = this.coming.update(dt, d);
        const rushed = d < 1.5 && (near.fast > 1.2 || closing > 1.2);
        if (rushed) this.curl();
        if (this.state === 'palla') {
            this.speed = 0;
            this.curled = ease(this.curled, 1, 14, dt);
            // Si fida di nuovo solo se attorno resta tutto fermo, o non c'è più nessuno
            this.quiet = d > 2.5 || near.fast < 0.3 ? this.quiet + dt : 0;
            if (this.quiet > 3) this.state = 'si riapre';
        } else if (this.state === 'si riapre') {
            this.curled = Math.max(0, this.curled - dt * 0.45);
            if (this.curled <= 0) this.state = 'annusa';
        } else {
            this.curled = ease(this.curled, 0, 6, dt);
            this.timer -= dt;
            if (this.sniffing) {
                this.speed = ease(this.speed, 0, 8, dt);
                if (this.timer <= 0) {
                    this.sniffing = false;
                    this.pick(this.dice);
                    this.timer = this.dice.between(3, 7);
                }
            } else if (this.go(dt, 0.13, 1.6, near.floor) < 0.1 || this.timer <= 0) {
                this.sniffing = true;
                this.timer = this.dice.between(1.2, 3);
            }
        }
        this.at.y = near.floor(this.at.x, this.at.z);
    }
}

// ───────────────────────── l'airone ─────────────────────────

export type HeronState = 'fermo' | 'passo' | 'vola' | 'via' | 'torna';

/** L'airone: fermo su una gamba, qualche passo lento; disturbato vola via con grandi ali, e più tardi torna. */
export class HeronMind extends Roamer {
    state: HeronState = 'fermo';
    readonly velocity = new Vector3();
    /** Secondi in volo. */
    air = 0;
    onWings: (() => void) | null = null;
    private timer: number;
    private readonly dice: Dice;
    private readonly way = new Vector3(0, 0, 1);

    constructor(seed = 1) {
        super();
        this.dice = new Dice(seed);
        this.timer = this.dice.between(6, 14);
        this.range = 2;
    }

    get away(): boolean {
        return this.state === 'via';
    }

    flee(from?: Vector3): void {
        if (this.state !== 'fermo' && this.state !== 'passo') return;
        const angle = from ? Math.atan2(this.at.x - from.x, this.at.z - from.z) + this.dice.between(-0.4, 0.4) : this.dice.between(0, TAU);
        this.way.set(Math.sin(angle), 0, Math.cos(angle));
        this.velocity.set(this.way.x * 1.5, 2.2, this.way.z * 1.5);
        this.state = 'vola';
        this.air = 0;
        this.onWings?.();
    }

    comeBack(): void {
        if (this.state !== 'via') return;
        this.state = 'torna';
        this.at.copy(this.home).addScaledVector(this.way, 55).y += 16;
        this.velocity.copy(this.way).multiplyScalar(-9);
    }

    update(dt: number, near: Near): void {
        const d = flat(near.kira, this.at);
        this.timer -= dt;
        if (this.state === 'fermo' || this.state === 'passo') {
            if ((d < 6 && near.fast > 1.5) || d < 3) return this.flee(near.kira);
            if (this.state === 'passo') {
                if (this.go(dt, 0.22, 0.8, near.floor) < 0.15 || this.timer <= 0) {
                    this.state = 'fermo';
                    this.timer = this.dice.between(8, 18);
                }
            } else {
                this.speed = ease(this.speed, 0, 5, dt);
                this.at.y = near.floor(this.at.x, this.at.z);
                if (this.timer <= 0) {
                    this.state = 'passo';
                    this.pick(this.dice);
                    this.timer = this.dice.between(4, 9);
                }
            }
        } else if (this.state === 'vola') {
            this.air += dt;
            aim.copy(this.home).addScaledVector(this.way, 70).y += 20;
            steer(this.at, this.velocity, aim, lerp(3, 10, smooth(0, 2.5, this.air)), 1.1, dt);
            this.heading = Math.atan2(this.velocity.x, this.velocity.z);
            if (flat(this.at, this.home) > 50) {
                this.state = 'via';
                this.timer = this.dice.between(50, 70);
            }
        } else if (this.state === 'via') {
            if (this.timer <= 0 && flat(near.kira, this.home) > 15) this.comeBack();
        } else {
            this.air += dt;
            const far = flat(this.at, this.home);
            aim.copy(this.home).y += Math.min(far * 0.3, 12);
            steer(this.at, this.velocity, aim, clamp(far * 0.9 + 0.5, 0.8, 9), 2, dt);
            if (far > 0.5) this.heading = Math.atan2(this.velocity.x, this.velocity.z);
            if (far < 0.3 && this.at.y - this.home.y < 0.3) {
                this.at.copy(this.home);
                this.velocity.set(0, 0, 0);
                this.speed = 0;
                this.state = 'fermo';
                this.timer = this.dice.between(8, 18);
            }
        }
    }
}

// ───────────────────────── il corvo ─────────────────────────

export type CrowState = 'terra' | 'verso' | 'becca' | 'vola' | 'posato';

/** Il corvo: saltella, inclina la testa, va a prendere una cosa col becco e vola a posarsi dove gli si dice. */
export class CrowMind extends Roamer {
    state: CrowState = 'terra';
    readonly velocity = new Vector3();
    /** Fase del saltello: 0 a terra, tra 0 e 1 in aria. */
    hop = 0;
    /** Testa inclinata di lato, tra -1 e 1. */
    tilt = 0;
    /** Beccata: 0 su, 1 giù. */
    peck = 0;
    /** Becco aperto per gracchiare, da 1 a 0. */
    cawing = 0;
    air = 0;
    onTake: (() => void) | null = null;
    onLand: (() => void) | null = null;
    onCaw: (() => void) | null = null;
    private timer = 1;
    private rest = 0;
    private then: 'terra' | 'posato' | 'verso' = 'terra';
    private readonly perch = new Vector3();
    private readonly dice: Dice;
    private readonly coming = new Approach();

    constructor(seed = 1) {
        super();
        this.dice = new Dice(seed);
        this.range = 2.5;
    }

    /** Va fino al punto saltellando (o in volo, se è lontano o lui è posato in alto) e dà una beccata: lì chiama `onTake`. */
    fetch(at: Vector3): void {
        this.goal.copy(at);
        if (this.state === 'posato' || flat(at, this.at) > 5 || this.at.y - at.y > 0.5) this.fly(at, 'verso');
        else this.state = 'verso';
    }

    /** Vola fino al punto e ci si posa. */
    flyTo(perch: Vector3): void {
        this.fly(perch, 'posato');
    }

    caw(): void {
        this.cawing = 1;
        this.onCaw?.();
    }

    private fly(to: Vector3, then: 'terra' | 'posato' | 'verso'): void {
        this.perch.copy(to);
        this.then = then;
        this.state = 'vola';
        this.air = 0;
        this.hop = 0;
        const angle = Math.atan2(to.x - this.at.x, to.z - this.at.z);
        this.velocity.set(Math.sin(angle) * 2, 3, Math.cos(angle) * 2);
    }

    update(dt: number, near: Near): void {
        const d = flat(near.kira, this.at), closing = this.coming.update(dt, d);
        this.cawing = Math.max(0, this.cawing - dt * 2.2);
        this.timer -= dt;
        if (this.state === 'vola') {
            this.air += dt;
            const far = this.at.distanceTo(this.perch);
            aim.copy(this.perch).y += Math.min(flat(this.at, this.perch) * 0.35, 3) + 0.03;
            steer(this.at, this.velocity, aim, clamp(far * 1.8 + 0.6, 0.9, 8), 3, dt);
            if (far > 0.4) this.heading = Math.atan2(this.velocity.x, this.velocity.z);
            if (far < 0.22) {
                this.at.copy(this.perch);
                this.velocity.set(0, 0, 0);
                this.speed = 0;
                this.state = this.then;
                if (this.then === 'posato') this.onLand?.();
                if (this.then !== 'posato') this.home.copy(this.at);
                this.timer = 1.5;
            }
            return;
        }
        if (this.state === 'posato') {
            if (this.dice.next() < dt * 0.7) this.tilt = this.dice.between(-1, 1);
            return;
        }
        if (this.state === 'becca') {
            const before = this.peck;
            this.peck = this.timer > 0.22 ? ease(this.peck, 1, 24, dt) : ease(this.peck, 0, 12, dt);
            if (before < 0.85 && this.peck >= 0.85) this.onTake?.();
            if (this.timer <= 0) {
                this.state = 'terra';
                this.home.copy(this.at);
                this.timer = 1.5;
            }
            return;
        }
        this.peck = ease(this.peck, 0, 12, dt);
        // A terra: se Kira gli corre addosso si leva e si posa qualche metro più in là
        if (d < 2 && (near.fast > 2.4 || closing > 1.8)) {
            const angle = Math.atan2(this.at.x - near.kira.x, this.at.z - near.kira.z) + this.dice.between(-0.7, 0.7), far = this.dice.between(4, 6);
            aim.set(this.at.x + Math.sin(angle) * far, 0, this.at.z + Math.cos(angle) * far);
            aim.y = near.floor(aim.x, aim.z);
            return this.fly(aim.clone(), this.state === 'verso' ? 'verso' : 'terra');
        }
        const going = this.state === 'verso' || flat(this.goal, this.at) > 0.15;
        const left = flat(this.goal, this.at);
        if (this.hop > 0 || (going && this.rest <= 0)) {
            // Un saltello: un terzo di secondo in aria, poi un attimo fermo
            if (this.hop === 0) this.heading += clamp(wrap(Math.atan2(this.goal.x - this.at.x, this.goal.z - this.at.z) - this.heading), -1.2, 1.2);
            this.hop += dt / 0.3;
            const pace = Math.min(left / 0.3, this.state === 'verso' ? 0.9 : 0.6);
            this.at.x += Math.sin(this.heading) * pace * dt;
            this.at.z += Math.cos(this.heading) * pace * dt;
            if (this.hop >= 1) {
                this.hop = 0;
                this.rest = this.state === 'verso' ? 0.06 : this.dice.between(0.08, 0.5);
            }
        } else this.rest -= dt;
        this.at.y = near.floor(this.at.x, this.at.z);
        if (this.state === 'verso') {
            if (left < 0.1 && this.hop === 0) {
                this.state = 'becca';
                this.timer = 0.5;
            }
        } else {
            if (this.dice.next() < dt * 0.8) this.tilt = d < 6 ? this.dice.between(0.4, 1) * (this.dice.next() < 0.5 ? -1 : 1) : this.dice.between(-0.6, 0.6);
            if (this.timer <= 0) {
                this.pick(this.dice, d < 2.5 ? near.kira : undefined);
                this.timer = this.dice.between(2.5, 6);
            }
        }
    }
}

// ───────────────────────── la lucertola ─────────────────────────

export type LizardState = 'ferma' | 'scatto' | 'sparita';

/** La lucertola sul muro: ferma al sole, scatti brevi, e se ci si avvicina troppo sparisce. Si muove su un piano: u di lato, v in alto. */
export class LizardMind {
    state: LizardState = 'ferma';
    u = 0;
    v = 0;
    /** Direzione sul piano: 0 verso l'alto (o in avanti, se sta per terra). */
    heading = 0;
    /** Metri in cui si muove, di lato; in altezza la metà. */
    range = 0.8;
    hidden = false;
    /** Quanto corre in questo momento, da 0 a 1. */
    run = 0;
    private gu = 0;
    private gv = 0;
    private timer: number;
    private vanish = false;
    private readonly dice: Dice;

    constructor(seed = 1) {
        this.dice = new Dice(seed);
        this.timer = this.dice.between(2, 6);
    }

    dart(awayU = 0, awayV = 0): void {
        if (this.state === 'sparita') return;
        for (let tries = 0; tries < 5; tries++) {
            this.gu = clamp(this.u + this.dice.between(-0.5, 0.5), -this.range, this.range);
            this.gv = clamp(this.v + this.dice.between(-0.3, 0.3), -this.range / 2, this.range / 2);
            if ((this.gu - this.u) * awayU + (this.gv - this.v) * awayV >= 0 && Math.hypot(this.gu - this.u, this.gv - this.v) > 0.15) break;
        }
        this.state = 'scatto';
    }

    /** Scatta fino al bordo del suo spazio e non si vede più. */
    hide(): void {
        if (this.state === 'sparita') return;
        this.gu = (this.u >= 0 ? 1 : -1) * (this.range + 0.1);
        this.gv = this.v + this.dice.between(-0.1, 0.1);
        this.vanish = true;
        this.state = 'scatto';
    }

    show(): void {
        if (this.state !== 'sparita') return;
        this.hidden = false;
        this.dart(-Math.sign(this.u), 0);
    }

    /** @param d distanza di Kira  @param du, dv da che parte sta Kira sul piano */
    update(dt: number, d: number, du = 0, dv = 0): void {
        this.timer -= dt;
        if (this.state === 'sparita') {
            if (this.timer <= 0 && d > 3) this.show();
            return;
        }
        if (d < 1 && !this.vanish) this.hide();
        else if (d < 1.8 && this.state === 'ferma') this.dart(-du, -dv);
        if (this.state === 'scatto') {
            const du2 = this.gu - this.u, dv2 = this.gv - this.v, left = Math.hypot(du2, dv2), step = Math.min(left, 1.7 * dt);
            this.heading += clamp(wrap(Math.atan2(du2, dv2) - this.heading), -18 * dt, 18 * dt);
            this.run = ease(this.run, 1, 20, dt);
            if (left > 1e-4) {
                this.u += (du2 / left) * step;
                this.v += (dv2 / left) * step;
            }
            if (left < 0.01) {
                this.state = this.vanish ? 'sparita' : 'ferma';
                this.hidden = this.vanish;
                this.vanish = false;
                this.timer = this.hidden ? this.dice.between(8, 15) : this.dice.between(2, 7);
            }
        } else {
            this.run = ease(this.run, 0, 20, dt);
            if (this.timer <= 0) this.dart();
        }
    }
}
