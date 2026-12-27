/** Le intenzioni che durano un attimo. */
export type Deed = 'salta' | 'zampata' | 'miagola' | 'annusa' | 'visuale' | 'pausa';

/** Con che cosa si sta giocando: decide quali tasti nominare. */
export type Device = 'tasti' | 'dita' | 'pad';

const KEYS: Record<string, Deed> = { Space: 'salta', KeyE: 'miagola', KeyF: 'zampata', KeyQ: 'annusa', KeyV: 'visuale', KeyP: 'pausa', Escape: 'pausa' };
/** Bottoni del gamepad, numerazione standard. */
const PAD: Record<number, Deed> = { 0: 'salta', 2: 'zampata', 3: 'miagola', 6: 'annusa', 8: 'visuale', 9: 'pausa' };

/** Tastiera, mouse, gamepad e dita ridotti a poche intenzioni. */
export class Input {
    /** Direzione voluta, lunghezza massima 1. y positiva = avanti. */
    readonly move = { x: 0, y: 0 };
    run = false;
    sneak = false;
    /** Tenuto premuto: le gatte si acciambellano. */
    nap = false;
    /** Passo felpato e riposo scelti dai bottoni sullo schermo. */
    crouched = false;
    curled = false;
    /** Quanto gira la camera per ogni gesto, e se il verticale è rovesciato. */
    pace = 1;
    flip = false;
    device: Device = 'tasti';
    /** Falso quando c'è un menu davanti: i tasti non muovono nessuno. */
    awake = false;
    private thumb = { x: 0, y: 0, run: false };
    private look = { x: 0, y: 0 };
    private readonly keys = new Set<string>();
    private readonly fired = new Set<Deed>();
    private readonly padWas = new Set<number>();
    private held = false;

    constructor(private readonly surface: HTMLElement) {
        addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (this.awake && ['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
            if (e.repeat) return;
            this.device = 'tasti';
            this.keys.add(e.code);
            const deed = KEYS[e.code];
            if (deed) this.fired.add(deed);
        });
        addEventListener('keyup', (e) => this.keys.delete(e.code));
        addEventListener('blur', () => this.keys.clear());
        surface.addEventListener('mousedown', (e) => {
            if (document.pointerLockElement !== surface) return void (this.awake && this.lock());
            this.fired.add(e.button === 2 ? 'annusa' : 'zampata');
        });
        surface.addEventListener('contextmenu', (e) => e.preventDefault());
        document.addEventListener('pointerlockchange', () => {
            // Con Esc il browser libera il mouse senza avvisare d'altro: per chi gioca vuol dire pausa
            const now = document.pointerLockElement === surface;
            if (this.held && !now && this.awake) this.fired.add('pausa');
            this.held = now;
        });
        addEventListener('mousemove', (e) => {
            if (document.pointerLockElement !== surface) return;
            this.look.x += e.movementX * 0.0023;
            this.look.y += e.movementY * 0.0019;
        });
    }

    async lock(): Promise<void> {
        if (!matchMedia('(any-pointer: fine)').matches) return;
        try {
            await this.surface.requestPointerLock();
        } catch {
            // Il browser rifiuta un nuovo blocco subito dopo Esc: basta un altro clic
        }
    }

    unlock(): void {
        this.held = false;
        if (document.pointerLockElement) document.exitPointerLock();
    }

    private down(...codes: string[]): boolean {
        return codes.some((c) => this.keys.has(c));
    }

    poll(dt: number): void {
        let x = Number(this.down('KeyD', 'ArrowRight')) - Number(this.down('KeyA', 'ArrowLeft'));
        let y = Number(this.down('KeyW', 'ArrowUp')) - Number(this.down('KeyS', 'ArrowDown'));
        this.run = this.down('ShiftLeft', 'ShiftRight');
        this.sneak = this.down('KeyC') || this.crouched;
        this.nap = this.down('KeyR') || this.curled;
        if (!x && !y) {
            ({ x, y } = this.thumb);
            this.run ||= this.thumb.run;
        }
        // Firefox offre il gamepad solo alle pagine sicure: da un indirizzo di rete la funzione non esiste
        const pad = navigator.getGamepads?.().find((p) => p?.connected);
        if (pad) {
            const axis = (i: number): number => {
                const v = pad.axes[i] ?? 0;
                return Math.abs(v) < 0.14 ? 0 : v;
            };
            if (!x && !y) {
                x = axis(0);
                y = -axis(1);
                if (x || y) this.device = 'pad';
            }
            this.look.x += axis(2) * dt * 2.6;
            this.look.y += axis(3) * dt * 1.7;
            this.run ||= (pad.buttons[7]?.value ?? 0) > 0.3;
            this.sneak ||= pad.buttons[1]?.pressed ?? false;
            this.nap ||= pad.buttons[13]?.pressed ?? false;
            for (const [i, deed] of Object.entries(PAD)) {
                const k = Number(i), now = (pad.buttons[k]?.value ?? 0) > 0.4;
                if (now && !this.padWas.has(k)) {
                    this.fired.add(deed);
                    this.device = 'pad';
                }
                if (now) this.padWas.add(k);
                else this.padWas.delete(k);
            }
        }
        const l = Math.hypot(x, y);
        this.move.x = l > 1 ? x / l : x;
        this.move.y = l > 1 ? y / l : y;
        if (this.awake) return;
        this.move.x = this.move.y = this.look.x = this.look.y = 0;
        this.run = this.sneak = this.nap = false;
        for (const deed of this.fired) if (deed !== 'pausa') this.fired.delete(deed);
    }

    steer(x: number, y: number, run: boolean): void {
        this.thumb = { x, y, run };
    }

    turn(x: number, y: number): void {
        this.look.x += x;
        this.look.y += y;
    }

    do(deed: Deed): void {
        this.fired.add(deed);
    }

    takeLook(): { x: number; y: number } {
        const x = this.look.x * this.pace, y = this.look.y * this.pace * (this.flip ? -1 : 1);
        this.look.x = this.look.y = 0;
        return { x, y };
    }

    /** Vero una sola volta per gesto. */
    take(deed: Deed): boolean {
        return this.fired.delete(deed);
    }
}
