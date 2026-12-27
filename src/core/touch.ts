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

/** I bottoni sullo schermo: nome, disegno e che cosa fanno. L'ordine riempie la griglia: i più usati finiscono sotto il pollice. */
export const BUTTONS = {
    dormi: ['Dormi', '<path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1zM14.5 4.5h4l-4 4.5h4"/>', 'Tieni premuto: vi acciambellate insieme, le ore passano e la partita si salva.'],
    miagola: ['Miagola', '<path d="M5 11V4.5l4 2.4a10 10 0 0 1 6 0l4-2.4V11c.6 5-2.6 8.5-7 8.5S4.4 16 5 11zM9 11.5v.6M15 11.5v.6M10 15.2c.8.8 1.6.8 2 0 .4.8 1.2.8 2 0"/>', 'Chiami Ayumi, e lei ti risponde.'],
    acquatta: ['Acquatta', '<path d="M3 18.5h18M5 14.5c4-4 10-4 14 0M12 3v6M9 6.5l3 3 3-3"/>', 'Passo basso e silenzioso, per non spaventare gli animali. Un altro tocco e ti rialzi.'],
    annusa: ['Annusa', '<path d="M6.5 20c-2.6-3 2.6-5 0-8s2.6-5 0-8M12 20c-2.6-3 2.6-5 0-8s2.6-5 0-8M17.5 20c-2.6-3 2.6-5 0-8s2.6-5 0-8"/>', 'Compaiono zampette dorate: seguile, portano a qualcosa da scoprire.'],
    zampata: ['Zampata', '<path d="M12 12c-3 0-5 2.4-5 4.6C7 18.8 8.8 20 12 20s5-1.2 5-3.4C17 14.4 15 12 12 12zM5.6 9.6v1.6M9.4 5.6v2.2M14.6 5.6v2.2M18.4 9.6v1.6"/>', 'Prendi, posi o spingi ciò che hai davanti.'],
    salta: ['Salta', '<path d="M4 19c3-9 8-13 16-13M20 6l-6-2M20 6l-4 5"/>', 'Per salire su muretti, auto e balle di fieno.'],
    visuale: ['Visuale', '<path d="M2.5 12c5-7.5 14-7.5 19 0-5 7.5-14 7.5-19 0z"/><circle cx="12" cy="12" r="2.6"/>', 'Guardi da più lontano, da vicino o con gli occhi di Kira.'],
    pausa: ['Pausa', '<path d="M9 6v12M15 6v12"/>', 'Album, opzioni e comandi.'],
} as const;

export const drawing = (path: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

/** Pollice sinistro per muoversi, destro per guardare; ogni azione ha il suo bottone, con il nome scritto. */
export class Touch {
    private readonly layer = document.createElement('div');
    private readonly ring = document.createElement('div');
    private readonly knob = document.createElement('i');
    private walk: { id: number; x: number; y: number } | null = null;
    private look: { id: number; x: number; y: number } | null = null;
    private running = false;

    constructor(surface: HTMLElement, private readonly input: Input) {
        addEventListener('pointerdown', (e) => void (e.pointerType === 'touch' && (input.device = 'dita')));
        this.layer.id = 'tocco';
        this.ring.className = 'levetta';
        this.ring.append(this.knob, 'Cammina');
        const top = document.createElement('div'), actions = document.createElement('div');
        top.className = 'cima';
        actions.className = 'azioni';
        for (const what of Object.keys(BUTTONS) as (keyof typeof BUTTONS)[]) {
            const [name, path] = BUTTONS[what], b = document.createElement('button');
            b.type = 'button';
            b.innerHTML = drawing(path) + name;
            (what === 'visuale' || what === 'pausa' ? top : actions).append(b);
            if (what === 'dormi') {
                b.addEventListener('pointerdown', (e) => {
                    b.setPointerCapture(e.pointerId);
                    input.curled = true;
                });
                for (const end of ['pointerup', 'pointercancel']) b.addEventListener(end, () => (input.curled = false));
            } else if (what === 'acquatta') {
                b.setAttribute('aria-pressed', 'false');
                b.addEventListener('pointerdown', () => {
                    input.crouched = !input.crouched;
                    b.setAttribute('aria-pressed', String(input.crouched));
                });
            } else b.addEventListener('pointerdown', () => input.do(what));
        }
        this.layer.append(this.ring, top, actions);
        document.body.append(this.layer);
        // Con i bottoni sullo schermo le parole si spostano dove non li coprono
        document.documentElement.classList.add('dita');

        surface.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'touch') return;
            const finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
            if (e.clientX < innerWidth * 0.45 && !this.walk) {
                this.walk = finger;
                this.steer(e.clientX, e.clientY);
            } else this.look ??= finger;
        });
        surface.addEventListener('pointermove', (e) => {
            if (e.pointerId === this.walk?.id) this.steer(e.clientX, e.clientY);
            else if (e.pointerId === this.look?.id) {
                input.turn((e.clientX - this.look.x) * 0.0058, (e.clientY - this.look.y) * 0.0042);
                this.look.x = e.clientX;
                this.look.y = e.clientY;
            }
        });
        const release = (e: PointerEvent): void => {
            if (e.pointerId === this.look?.id) this.look = null;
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
        // Senza dito torna al suo posto, dove si vede
        this.ring.style.translate = this.knob.style.translate = '';
    }
}
