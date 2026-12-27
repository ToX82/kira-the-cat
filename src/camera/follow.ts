import RAPIER from '@dimforge/rapier3d-compat';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';

/** Campo visivo verticale: su uno schermo stretto si allarga, altrimenti ai lati non si vede nulla. */
export function fieldOfView(aspect: number): number {
    const needed = (Math.atan(Math.tan((23 * Math.PI) / 180) / aspect) * 360) / Math.PI;
    return Math.min(80, Math.max(58, needed));
}

/** Le visuali, nell'ordine in cui si alternano: di quanto la camera sta dietro. Zero vuol dire guardare con gli occhi di Kira. */
export const VIEWS = { media: 2, lontana: 3.6, occhi: 0, vicina: 1.25 };
export type View = keyof typeof VIEWS;
const ORDER = Object.keys(VIEWS) as View[];
/** Con qualcosa alle spalle la camera sale per scavalcarlo: di quanto può alzarsi, in radianti. */
const RISES = [0, 0.15, 0.35, 0.6, 0.9, 1.2];
const LEVEL = { x: 0, y: 0, z: 0, w: 1 };
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

export interface Seen {
    position: Vector3;
    velocity: Vector3;
    /** Altezza degli occhi di Kira nel mondo, comunque sia messa. */
    eyes: number;
    /** Altezza dell'erba attorno: nell'erba alta la camera si alza quanto basta. */
    cover: number;
    /** Sotto qualcosa di basso. */
    covered: boolean;
    /** Acciambellata: anche chi guarda con i suoi occhi la vede da fuori. */
    curled: boolean;
}

/** Camera all'altezza delle gatte: segue in leggero ritardo e respira come se qualcuno la tenesse in mano. */
export class Follow {
    readonly camera = new PerspectiveCamera(58, 1, 0.05, 9000);
    yaw = 0;
    pitch = 0.16;
    view: View = 'media';
    /** Sul titolo la distanza la decide la regia, non chi gioca. */
    staged: number | null = null;
    /** 0 per chi soffre il movimento. */
    handheld = 1;
    /** Vero quando si guarda con gli occhi di Kira, e quindi lei non si vede. */
    inside = false;
    private readonly aim = new Vector3();
    private readonly eye = new Vector3();
    private readonly goal = new Vector3();
    private readonly back = new Vector3();
    private far = VIEWS.media;
    private lift = 0;
    private room = VIEWS.media;
    /** Di quanto la camera è salita per scavalcare ciò che ha alle spalle. */
    private over = 0;
    /** Guardando in su la camera si ferma a terra: di quanto alzare lo sguardo per tenere la direzione voluta. */
    private raised = 0;
    private brow = 0;
    private clock = 0;
    private idle = 0;
    private drift = 0;
    /** 1 quando le gatte sono sotto qualcosa: la camera si schiaccia a terra e guarda fuori con loro. */
    private snug = 0;
    private readonly probe = new RAPIER.Ball(0.05);
    /** Qualcosa che merita uno sguardo: finché chi gioca non muove la camera, l'inquadratura ci si volta piano e gli fa posto. */
    private readonly sight = new Vector3();
    private readonly probed = new Vector3();
    private admire = 0;
    private wonder = 0;
    /** Regia: giro lento attorno alle gatte, per il titolo e per il sonno. */
    orbit = 0;
    /** Quanto spostare le gatte verso destra nell'inquadratura, in metri: sul titolo a sinistra c'è il menu. */
    aside = 0;

    constructor(private readonly physics: RAPIER.World, private readonly floor: (x: number, z: number) => number) {}

    /** Passa alla visuale successiva. */
    next(): void {
        const was = this.view;
        this.view = ORDER[(ORDER.indexOf(was) + 1) % ORDER.length]!;
        // Con i suoi occhi si guarda dritto davanti; tornando fuori, un po' dall'alto
        if (this.view === 'occhi') this.pitch = 0;
        else if (was === 'occhi') this.pitch = 0.16;
    }

    /** Guarda laggiù per qualche secondo. */
    show(at: Vector3, seconds = 6): void {
        this.sight.copy(at);
        this.wonder = seconds;
    }

    /** Quel punto è nell'inquadratura? */
    sees(at: Vector3): boolean {
        const p = this.probed.copy(at).project(this.camera);
        return p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
    }

    snap(target: Vector3): void {
        this.aim.copy(target).setY(target.y + 0.17);
        this.far = this.room = this.staged ?? (VIEWS[this.view] || VIEWS.media);
        this.over = this.raised = 0;
        this.update(1, { position: target, velocity: new Vector3(), eyes: target.y + 0.19, cover: 0, covered: false, curled: false }, { x: 0, y: 0 });
        this.eye.copy(this.goal);
        this.update(0, { position: target, velocity: new Vector3(), eyes: target.y + 0.19, cover: 0, covered: false, curled: false }, { x: 0, y: 0 });
    }

    update(dt: number, kira: Seen, look: { x: number; y: number }): void {
        const { position: target, velocity, covered } = kira, speed = Math.hypot(velocity.x, velocity.z), moved = look.x !== 0 || look.y !== 0;
        this.inside = this.view === 'occhi' && this.staged === null && !kira.curled;
        this.clock += dt;
        this.idle = speed > 0.1 || moved ? 0 : this.idle + dt;
        this.drift += ((this.idle > 9 && !this.inside ? 1 : 0) - this.drift) * Math.min(1, dt * 0.35);
        this.yaw -= look.x - (this.drift * 0.06 + this.orbit) * dt;
        this.pitch = this.inside ? clamp(this.pitch + look.y, -1.2, 1) : clamp(this.pitch + look.y, -0.45, 1.15);
        // Chi gioca comanda sempre: un gesto e la camera smette di indicare
        this.wonder = moved ? 0 : Math.max(0, this.wonder - dt);
        this.admire += ((this.wonder > 0 ? 1 : 0) - this.admire) * Math.min(1, dt * (this.wonder > 0 ? 0.9 : 2.5));
        if (this.admire > 0.02) {
            const dx = this.sight.x - target.x, dz = this.sight.z - target.z, away = Math.hypot(dx, dz), turn = Math.atan2(-dx, -dz) - this.yaw;
            this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 1.6 * this.admire);
            const high = Math.atan2(this.sight.y - target.y - 0.2, away), rise = this.inside ? clamp(-high, -1.1, 0.6) : clamp(0.1 - high * 0.75, -0.38, 0.3);
            this.pitch += (rise - this.pitch) * Math.min(1, dt * 1.4 * this.admire);
        }
        const soft = (rate: number): number => 1 - Math.exp(-rate * dt);
        this.brow += (kira.eyes - target.y - this.brow) * soft(12);
        if (this.inside) this.within(target);
        else this.behind(target, velocity, speed, kira.cover, covered, soft);
        const t = this.clock, sway = this.handheld * (0.0035 + Math.min(speed, 4.4) * 0.0016) * (this.inside ? 0.4 : 1);
        this.camera.position.x += (Math.sin(t * 0.83) + Math.sin(t * 1.93 + 2) * 0.5) * sway;
        this.camera.position.y += (Math.sin(t * 1.07 + 1) + Math.sin(t * 2.41) * 0.45) * sway;
        this.camera.lookAt(this.probed);
        this.camera.rotateZ(Math.sin(t * 0.61) * sway * 0.9);
        this.camera.rotateX((Math.sin(t * 0.97 + 4) + Math.sin(t * 2.2) * 0.4) * sway * 0.5);
    }

    /** Con gli occhi di Kira: `probed` è il punto da guardare. */
    private within(target: Vector3): void {
        const flat = Math.cos(this.pitch), ahead = this.back.set(-Math.sin(this.yaw) * flat, -Math.sin(this.pitch), -Math.cos(this.yaw) * flat);
        this.camera.position.set(target.x - Math.sin(this.yaw) * 0.035, target.y + this.brow, target.z - Math.cos(this.yaw) * 0.035);
        this.probed.copy(this.camera.position).add(ahead);
        // Uscendo dai suoi occhi la camera arretra da qui, senza salti
        this.eye.copy(this.camera.position);
        this.aim.copy(target).setY(target.y + 0.17);
        this.far = this.room = 0.4;
    }

    /** Alle spalle di Kira. */
    private behind(target: Vector3, velocity: Vector3, speed: number, cover: number, covered: boolean, soft: (rate: number) => number): void {
        this.snug += ((covered ? 1 : 0) - this.snug) * soft(covered ? 9 : 3);
        const mix = (a: number, b: number): number => a + (b - a) * this.snug;
        this.far += ((this.staged ?? (VIEWS[this.view] || VIEWS.media)) - this.far) * soft(5);
        // Più lontano sta, più guarda dall'alto e lascia alle gatte la metà bassa dell'inquadratura
        const wide = Math.max(0, this.far - 1.25);
        this.lift += (Math.max(0, cover - 0.16) * 0.95 * (1 - this.snug) - this.lift) * soft(covered ? 6 : 1.6);
        this.goal.set(target.x + velocity.x * 0.12, target.y + mix(0.17 + wide * 0.09, 0.115) + this.lift * 0.45, target.z + velocity.z * 0.12);
        this.aim.lerp(this.goal, soft(7));

        const far = this.far + Math.min(speed, 4.5) * 0.09 + this.lift * 0.9, base = mix(this.pitch, Math.min(this.pitch, -0.02));
        const place = (over: number): number => {
            const pitch = Math.min(1.35, base + over), flat = Math.cos(pitch), { back, aim } = this;
            back.set(Math.sin(this.yaw) * flat, Math.sin(pitch) + mix(0.1 + wide * 0.03, 0.02) + this.lift * 0.5, Math.cos(this.yaw) * flat).normalize().multiplyScalar(far);
            // Guardando in su finirebbe sotto terra: si ferma all'altezza delle gatte e alza lo sguardo, senza avvicinarsi
            const low = this.floor(aim.x + back.x, aim.z + back.z) + mix(0.14, 0.075) - aim.y - back.y, up = Math.max(0, low);
            back.y += up;
            const long = back.length();
            back.divideScalar(long);
            this.goal.set(up, long, 0);
            const hit = this.physics.castShape(aim, LEVEL, back, this.probe, 0, long + 0.1, false, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
            return Math.max(0.3, Math.min(long, (hit?.time_of_impact ?? 99) - 0.05));
        };
        let best = 0, most = -1;
        for (const over of covered ? [0] : RISES) {
            const score = place(over) / this.goal.y - over * 0.3;
            if (score > most + 0.02) (best = over), (most = score);
            if (score > 0.95) break;
        }
        this.over += (best - this.over) * soft(best > this.over ? 2.5 : 1.2);
        const room = place(this.over), { x: up, y: long } = this.goal;
        this.room += (room - this.room) * (room < this.room ? soft(12) : soft(2));
        this.raised += (up * Math.min(1, this.room / long) - this.raised) * soft(10);

        this.goal.copy(this.aim).addScaledVector(this.back, this.room);
        this.goal.y = Math.max(this.goal.y, this.floor(this.goal.x, this.goal.z) + mix(0.11, 0.075));
        this.eye.lerp(this.goal, soft(10));
        const shift = this.aside * this.room;
        this.probed.set(-Math.cos(this.yaw) * shift, 0, Math.sin(this.yaw) * shift);
        this.camera.position.copy(this.eye).add(this.probed);
        this.probed.add(this.aim).setY(this.aim.y + this.raised);
    }
}
