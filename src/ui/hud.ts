import { Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { Device, Input } from '../core/input';
import { BUTTONS, drawing } from '../core/touch';
import type { Coach } from '../story/coach';

export type Gesture = 'muovi' | 'guarda' | 'zampata' | 'annusa' | 'miagola' | 'dormi' | 'salta' | 'acquatta';

/** Come si fa ogni gesto con ciò che si ha in mano. Con le dita quasi tutti hanno un bottone sullo schermo, che ha già nome e disegno. */
const HOW: Record<Gesture, Record<Exclude<Device, 'dita'>, string> & { dita?: string }> = {
    muovi: { tasti: 'W A S D', dita: 'trascina il cerchio', pad: 'levetta sinistra' },
    guarda: { tasti: 'mouse', dita: 'scorri sul lato destro', pad: 'levetta destra' },
    annusa: { tasti: 'Q', pad: 'LT' },
    zampata: { tasti: 'F', pad: 'X' },
    miagola: { tasti: 'E', pad: 'Y' },
    dormi: { tasti: 'R', pad: 'croce giù' },
    salta: { tasti: 'Spazio', pad: 'A' },
    acquatta: { tasti: 'C', pad: 'B' },
};

/** Un pensiero lungo va su due righe, e la prima finisce dove finisce una frase. */
export function fold(text: string): string {
    if (text.length < 42) return text;
    const ends = [...text.matchAll(/[.!?:] (?=\S)/g)].map((m) => m.index + 1), middle = text.length / 2;
    if (!ends.length) return text;
    const cut = ends.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a));
    return `${text.slice(0, cut)}\n${text.slice(cut + 1)}`;
}

/** Divide un testo nei suoi pezzi: parole, e gesti fra graffe. */
export function pieces(text: string): (string | { gesture: Gesture })[] {
    return text.split(/(\{\w+\})/).filter(Boolean).map((s) => {
        if (!s.startsWith('{')) return s;
        const gesture = s.slice(1, -1);
        if (!(gesture in HOW)) throw new Error(`Gesto sconosciuto: ${gesture}`);
        return { gesture: gesture as Gesture };
    });
}

function key(gesture: Gesture, device: Device): HTMLElement {
    const how = HOW[gesture][device], cap = document.createElement('kbd');
    if (how) cap.textContent = how;
    else {
        const [name, path] = BUTTONS[gesture as keyof typeof BUTTONS];
        cap.innerHTML = drawing(path) + name;
        cap.className = 'disegno';
    }
    return cap;
}

/** Un pensiero pronto da mostrare. La punteggiatura resta attaccata al gesto che la precede, anche andando a capo. */
function words(text: string, device: Device): (Node | string)[] {
    const out: (Node | string)[] = [];
    for (const p of pieces(text)) {
        const last = out.at(-1), mark = typeof p === 'string' && last instanceof HTMLElement ? /^[.,:;]/.exec(p)?.[0] : undefined;
        if (typeof p !== 'string') {
            const whole = document.createElement('span');
            whole.className = 'intero';
            whole.append(key(p.gesture, device));
            out.push(whole);
        } else if (mark) {
            (last as HTMLElement).append(mark);
            out.push(p.slice(1));
        } else out.push(p);
    }
    return out;
}

const box = (id: string, tag = 'div'): HTMLElement => {
    const e = document.createElement(tag);
    e.id = id;
    return e;
};

/** Le poche parole sopra la scena: il pensiero di Kira, il gesto accanto alla cosa, il ricordo appena trovato. */
export class Hud {
    private readonly root = box('voce');
    private readonly line = box('pensiero', 'p');
    private readonly news = box('ricordo', 'p');
    private readonly prompt = box('gesto', 'button') as HTMLButtonElement;
    private readonly at = new Vector3();
    /** Ciò che è già scritto: il testo si rifà solo quando cambia. */
    private readonly written = new Map<HTMLElement, string>();

    constructor(private readonly input: Input) {
        this.line.setAttribute('role', 'status');
        this.news.setAttribute('role', 'status');
        this.prompt.type = 'button';
        this.prompt.tabIndex = -1;
        // Con le dita si può toccare anche il cartellino
        this.prompt.addEventListener('pointerdown', () => input.do('zampata'));
        this.root.append(this.news, this.prompt, this.line);
        this.root.hidden = true;
        document.body.append(this.root);
    }

    private write(e: HTMLElement, text: string | null, make: () => (Node | string)[]): void {
        const now = text === null ? '' : `${this.input.device} ${text}`;
        e.classList.toggle('viva', text !== null);
        // Quando sparisce le parole restano finché sfuma
        if (text === null || this.written.get(e) === now) return void (text === null && this.written.delete(e));
        this.written.set(e, now);
        e.replaceChildren(...make());
    }

    hide(): void {
        this.root.hidden = true;
    }

    draw(coach: Coach, camera: PerspectiveCamera): void {
        this.root.hidden = false;
        const { device } = this.input, { line, news, prompt } = coach;
        this.write(this.line, line, () => words(fold(line!), device));
        this.write(this.news, news && news.title, () => {
            const title = document.createElement('strong');
            title.textContent = news!.title;
            return ['Nuovo ricordo', title, news!.count];
        });
        this.write(this.prompt, prompt && prompt.verb, () => [key('zampata', device), prompt!.verb]);
        if (!prompt) return;
        const p = this.at.copy(prompt.at).setY(prompt.at.y + 0.3).project(camera);
        // Dietro le spalle la proiezione si rovescia: il cartellino resta al centro in basso. Dai bordi lo tiene lontano lo stile, che ne conosce la misura
        const [x, y] = p.z < 1 ? [(p.x + 1) / 2, (1 - p.y) / 2] : [0.5, 0.7];
        this.prompt.style.setProperty('--x', `${x * innerWidth}px`);
        this.prompt.style.setProperty('--y', `${y * innerHeight}px`);
    }
}
