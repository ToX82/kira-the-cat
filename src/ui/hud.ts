import { Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { Device, Input } from '../core/input';
import { ICON } from '../core/touch';
import type { Coach } from '../story/coach';

export type Gesture = 'muovi' | 'guarda' | 'zampata' | 'annusa' | 'miagola' | 'dormi' | 'salta' | 'acquatta';

/** Come si fa ogni gesto con ciò che si ha in mano: un tasto, un bottone, oppure il disegno del bottone sullo schermo. */
const HOW: Record<Gesture, Record<Device, string>> = {
    muovi: { tasti: 'W A S D', dita: 'trascina a sinistra', pad: 'levetta sinistra' },
    guarda: { tasti: 'mouse', dita: 'trascina a destra', pad: 'levetta destra' },
    annusa: { tasti: 'Q', dita: 'tocca a destra', pad: 'LT' },
    zampata: { tasti: 'F', dita: ICON.paw, pad: 'X' },
    miagola: { tasti: 'E', dita: ICON.meow, pad: 'Y' },
    dormi: { tasti: 'R', dita: ICON.nap, pad: 'croce giù' },
    salta: { tasti: 'Spazio', dita: ICON.jump, pad: 'A' },
    acquatta: { tasti: 'C', dita: ICON.sneak, pad: 'B' },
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
    if (how.startsWith('<')) {
        cap.innerHTML = `<svg viewBox="0 0 24 24" role="img" aria-label="${gesture}">${how}</svg>`;
        cap.className = 'disegno';
    } else cap.textContent = how;
    return cap;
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
        this.write(this.line, line, () => pieces(fold(line!)).map((p) => (typeof p === 'string' ? p : key(p.gesture, device))));
        this.write(this.news, news && news.title, () => {
            const title = document.createElement('strong');
            title.textContent = news!.title;
            return ['Nuovo ricordo', title, news!.count];
        });
        this.write(this.prompt, prompt && prompt.verb, () => [key('zampata', device), prompt!.verb]);
        if (!prompt) return;
        // Sul telefono in alto ci sono i pensieri: il cartellino resta sotto
        const p = this.at.copy(prompt.at).setY(prompt.at.y + 0.3).project(camera), clamp = (v: number, top = 0.86): number => Math.min(top, Math.max(-0.86, v));
        // Dietro le spalle la proiezione si rovescia: il cartellino resta al centro in basso
        const [x, y] = p.z < 1 ? [clamp(p.x), clamp(p.y, device === 'dita' ? 0.3 : 0.86)] : [0, -0.4];
        this.prompt.style.translate = `calc(${((x + 1) / 2) * innerWidth}px - 50%) calc(${((1 - y) / 2) * innerHeight}px - 100%)`;
    }
}
