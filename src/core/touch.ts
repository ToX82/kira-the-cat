import type { Input } from './input';

/** Raggio della levetta in pixel: dentro si cammina, oltre il bordo si corre. */
export const REACH = 54;

/** Dal punto premuto alla direzione voluta. Per correre bisogna uscire bene dal cerchio, per smettere basta rientrarci. */
export function stick(dx: number, dy: number, running: boolean): { x: number; y: number; run: boolean } {
    const d = Math.hypot(dx, dy);
    if (d < REACH * 0.12) return { x: 0, y: 0, run: false };
    const amount = Math.min(1, d / REACH);
    return { x: (dx / d) * amount, y: (-dy / d) * amount, run: d > REACH * (running ? 1 : 1.25) };
}

export const ICON = {
    jump: '<path d="M4 19c3-9 8-13 16-13M20 6l-6-2M20 6l-4 5"/>',
    sneak: '<path d="M3 17h18M5 13c4-4 10-4 14 0M12 3v5M9 6l3 3 3-3"/>',
    paw: '<path d="M12 12c-3 0-5 2.4-5 4.6C7 18.8 8.8 20 12 20s5-1.2 5-3.4C17 14.4 15 12 12 12zM5.6 9.6v1.6M9.4 5.6v2.2M14.6 5.6v2.2M18.4 9.6v1.6"/>',
    meow: '<path d="M4 10v4l4 1 6 4V5L8 9zM17 9c1.4 1.8 1.4 4.2 0 6M19.6 6.6c2.6 3.2 2.6 7.6 0 10.8"/>',
    nap: '<path d="M12 4a8 8 0 1 0 8 8c0-3-3-4-5-3s-2 4 0 5M9 11h.01"/>',
    view: '<path d="M2.5 12c5-7.5 14-7.5 19 0-5 7.5-14 7.5-19 0z"/><circle cx="12" cy="12" r="2.6"/>',
    pause: '<path d="M9 6v12M15 6v12"/>',
};

/** Pollice sinistro per muoversi, destro per guardare; le azioni su un arco di bottoni. Un tocco breve a destra è un'annusata. */
export class Touch {
    private readonly layer = document.createElement('div');
    private readonly ring = document.createElement('div');
    private readonly knob = document.createElement('i');
    private walk: { id: number; x: number; y: number } | null = null;
    private look: { id: number; x: number; y: number; since: number; far: number } | null = null;
    private running = false;

    constructor(surface: HTMLElement, private readonly input: Input) {
        addEventListener('pointerdown', (e) => void (e.pointerType === 'touch' && (input.device = 'dita')));
        this.layer.id = 'tocco';
        this.ring.className = 'levetta';
        this.ring.append(this.knob);
        const sneak = button('Acquattarsi', ICON.sneak), jump = button('Saltare', ICON.jump), paw = button('Zampata, prendere in bocca', ICON.paw), meow = button('Miagolare', ICON.meow);
        const nap = button('Acciambellarsi, tieni premuto', ICON.nap), view = button('Cambiare visuale', ICON.view), pause = button('Pausa', ICON.pause);
        for (const [b, deed] of [[jump, 'salta'], [paw, 'zampata'], [meow, 'miagola'], [view, 'visuale'], [pause, 'pausa']] as const) b.addEventListener('pointerdown', () => input.do(deed));
        for (const [i, b] of [jump, paw, meow, sneak, nap, view, pause].entries()) b.className = ['salta', 'zampa', 'miao', 'felpa', 'nanna', 'vista', 'pausa'][i]!;
        nap.addEventListener('pointerdown', (e) => {
            nap.setPointerCapture(e.pointerId);
            input.curled = true;
        });
        for (const end of ['pointerup', 'pointercancel']) nap.addEventListener(end, () => (input.curled = false));
        sneak.setAttribute('aria-pressed', 'false');
        sneak.addEventListener('pointerdown', () => {
            input.crouched = !input.crouched;
            sneak.setAttribute('aria-pressed', String(input.crouched));
        });
        this.layer.append(this.ring, pause, view, nap, meow, sneak, paw, jump);
        document.body.append(this.layer);

        surface.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'touch') return;
            const finger = { id: e.pointerId, x: e.clientX, y: e.clientY, since: performance.now(), far: 0 };
            if (e.clientX < innerWidth * 0.45 && !this.walk) {
                this.walk = finger;
                this.steer(e.clientX, e.clientY);
            } else this.look ??= finger;
        });
        surface.addEventListener('pointermove', (e) => {
            if (e.pointerId === this.walk?.id) this.steer(e.clientX, e.clientY);
            else if (e.pointerId === this.look?.id) {
                input.turn((e.clientX - this.look.x) * 0.0058, (e.clientY - this.look.y) * 0.0042);
                this.look.far += Math.hypot(e.clientX - this.look.x, e.clientY - this.look.y);
                this.look.x = e.clientX;
                this.look.y = e.clientY;
            }
        });
        const release = (e: PointerEvent): void => {
            if (e.pointerId === this.look?.id) {
                if (e.type === 'pointerup' && this.look.far < 9 && performance.now() - this.look.since < 230) input.do('annusa');
                this.look = null;
            }
            if (e.pointerId === this.walk?.id) this.rest();
        };
        surface.addEventListener('pointerup', release);
        surface.addEventListener('pointercancel', release);
        addEventListener('blur', () => {
            input.curled = false;
            this.look = null;
            this.rest();
        });
    }

    show(on: boolean): void {
        this.layer.hidden = !on;
    }

    private steer(x: number, y: number): void {
        const base = this.walk!, d = Math.hypot(x - base.x, y - base.y), far = REACH * 1.6;
        // La levetta segue il pollice che si allontana: per tornare indietro basta un gesto breve
        if (d > far) {
            base.x = x - ((x - base.x) / d) * far;
            base.y = y - ((y - base.y) / d) * far;
        }
        const wish = stick(x - base.x, y - base.y, this.running);
        this.running = wish.run;
        this.input.steer(wish.x, wish.y, wish.run);
        this.ring.style.translate = `${base.x}px ${base.y}px`;
        this.knob.style.translate = `${wish.x * REACH}px ${-wish.y * REACH}px`;
        this.ring.classList.add('viva');
        this.ring.classList.toggle('corsa', wish.run);
    }

    private rest(): void {
        this.walk = null;
        this.running = false;
        this.input.steer(0, 0, false);
        this.ring.classList.remove('viva', 'corsa');
    }
}

function button(name: string, icon: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
    return b;
}
