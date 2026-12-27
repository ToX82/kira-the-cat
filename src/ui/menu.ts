import type { Options, Save } from '../core/save';
import { BUTTONS, drawing } from '../core/touch';
import { CLUES } from '../story/clues';
import { ALL, MEMORIES, type Memory, type Sort } from '../story/memories';

export type Page = 'titolo' | 'pausa' | 'album' | 'opzioni' | 'comandi' | 'crediti';

export interface Wishes {
    play(): void;
    restart(): void;
    title(): void;
    options(o: Options): void;
    /** Rumori di carta e di zampa sui menu. */
    noise(what: 'pagina' | 'tocco'): void;
}

const SORTS: [Sort, string][] = [['avventura', 'Avventure'], ['incontro', 'Incontri'], ['luogo', 'Luoghi'], ['momento', 'Momenti'], ['tesoro', 'Tesori']];
const PAW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12.4c-2.9 0-4.7 2.2-4.7 4.2 0 2 1.7 2.9 4.7 2.9s4.7-.9 4.7-2.9c0-2-1.8-4.2-4.7-4.2z"/><ellipse cx="6.2" cy="10.6" rx="1.5" ry="2"/><ellipse cx="9.7" cy="7.3" rx="1.6" ry="2.2"/><ellipse cx="14.3" cy="7.3" rx="1.6" ry="2.2"/><ellipse cx="17.8" cy="10.6" rx="1.5" ry="2"/></svg>';
/** Due gattine che dormono una contro l'altra: una nera, una bianca con una chiazza su un occhio e un orecchio. */
const TWINS = `<svg viewBox="0 0 200 200" aria-hidden="true">
<g fill="#22232e"><path d="M100 14a86 86 0 0 0 0 172 43 43 0 0 0 0-86 43 43 0 0 1 0-86z"/><path d="M71 38 62 12l30 11zM114 30l22-20 5 31z"/><circle cx="101" cy="55" r="33"/></g>
<g fill="#fbf4e6"><path d="M100 186a86 86 0 0 0 0-172 43 43 0 0 1 0 86 43 43 0 0 0 0 86z"/><path d="m129 162 9 26-30-11z"/><circle cx="99" cy="145" r="33"/></g>
<path fill="#959aa3" d="m86 170-22 20-5-31zM67 152a33 33 0 0 1 30-39c4 14-3 30-15 40-5 3-11 3-15-1z"/>
<path fill="#959aa3" d="M151 62c18 6 28 22 27 42-12 2-24-4-30-16-4-9-3-19 3-26z"/>
<g fill="none" stroke-width="3" stroke-linecap="round"><g stroke="#e9b54a"><path d="M81 56q7 6 14 0M106 56q7 6 14 0"/></g><g stroke="#3b3d49"><path d="M80 144q7 6 14 0M105 144q7 6 14 0"/></g></g>
<path fill="#d98d7f" d="M97 66h7l-3.5 4zM96 154h7l-3.5 4z"/></svg>`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { cls?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const { cls, ...rest } = props, node = Object.assign(document.createElement(tag), rest);
    if (cls) node.className = cls;
    node.append(...kids);
    return node;
};

/** Titolo, pausa, album, opzioni. Si usa con mouse, dita, tastiera e gamepad. */
export class Menu {
    private readonly root = el('div', { id: 'menu', hidden: true });
    private readonly trail: Page[] = [];
    private readonly padWas = new Set<number>();
    private saved: Save | null = null;

    constructor(private readonly options: Options, private readonly wishes: Wishes, private readonly touch: boolean) {
        this.root.addEventListener('keydown', (e) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                this.step(e.key === 'ArrowDown' ? 1 : -1);
            }
        });
        document.body.append(this.root);
    }

    get page(): Page | null {
        return this.trail.at(-1) ?? null;
    }

    /** @param save con che cosa riempire album e titolo; null se non si è mai giocato */
    open(page: Page, save: Save | null): void {
        this.saved = save;
        this.trail.push(page);
        this.draw();
    }

    close(): void {
        this.trail.length = 0;
        this.root.hidden = true;
        this.root.replaceChildren();
    }

    /** Un passo indietro: dalle pagine interne si torna da dove si è venuti, dalla pausa al gioco. */
    back(): void {
        if (this.trail.length > 1) {
            this.trail.pop();
            this.wishes.noise('pagina');
            this.draw();
        } else if (this.page === 'pausa') this.wishes.play();
    }

    /** Il gamepad nei menu: su e giù, A per scegliere, B per tornare. */
    poll(): void {
        const pad = this.page && navigator.getGamepads?.().find((p) => p?.connected);
        if (!pad) return;
        for (const [k, act] of [[12, () => this.step(-1)], [13, () => this.step(1)], [0, () => (document.activeElement as HTMLElement | null)?.click()], [1, () => this.back()]] as const) {
            const now = pad.buttons[k]?.pressed ?? false, was = this.padWas.has(k);
            if (now) this.padWas.add(k);
            else this.padWas.delete(k);
            if (now && !was) act();
        }
    }

    private step(by: number): void {
        const all = [...this.root.querySelectorAll<HTMLElement>('button, input, select')], i = all.indexOf(document.activeElement as HTMLElement);
        all[(i + by + all.length) % all.length]?.focus();
    }

    private go(page: Page): void {
        this.wishes.noise('pagina');
        this.trail.push(page);
        this.draw();
    }

    private button(text: string, act: () => void, cls = ''): HTMLButtonElement {
        return el('button', { type: 'button', textContent: text, cls, onclick: () => {
            this.wishes.noise('tocco');
            act();
        } });
    }

    private draw(): void {
        const page = this.page!, title = page === 'titolo';
        const body = { titolo: () => this.title(), pausa: () => this.pause(), album: () => this.album(), opzioni: () => this.settings(), comandi: () => this.controls(), crediti: () => this.credits() }[page]();
        body.setAttribute('role', 'dialog');
        body.setAttribute('aria-modal', 'true');
        body.setAttribute('aria-labelledby', 'menu-nome');
        this.root.className = title ? 'titolo' : 'foglio';
        this.root.replaceChildren(body);
        this.root.hidden = false;
        (this.root.querySelector<HTMLElement>('.primo') ?? this.root.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    }

    private title(): HTMLElement {
        const mark = el('div', { cls: 'gemelle', innerHTML: TWINS }), nav = el('nav');
        if (this.saved) {
            const start = this.button('Ricomincia da capo', () => {
                // Il secondo tocco conferma: i ricordi di prima si perdono
                if (start.dataset.sure) return this.wishes.restart();
                start.dataset.sure = '1';
                start.textContent = 'Cancellare tutti i ricordi?';
            });
            nav.append(this.button('Continua', () => this.wishes.play(), 'primo'), this.button('Album', () => this.go('album')), start);
        } else nav.append(this.button('Gioca', () => this.wishes.play(), 'primo'));
        nav.append(this.button('Opzioni', () => this.go('opzioni')), this.button('Comandi', () => this.go('comandi')), this.button('Crediti', () => this.go('crediti')));
        return el('section', {}, mark, el('h1', { id: 'menu-nome', textContent: 'Kira e Ayumi' }), nav);
    }

    private pause(): HTMLElement {
        return el('section', { cls: 'pausa' }, el('h1', { id: 'menu-nome', textContent: 'Pausa' }), el('nav', {},
            this.button('Riprendi', () => this.wishes.play(), 'primo'), this.button('Album', () => this.go('album')), this.button('Opzioni', () => this.go('opzioni')), this.button('Comandi', () => this.go('comandi')),
            this.button('Torna al titolo', () => this.wishes.title())));
    }

    private sheet(name: string, ...kids: Node[]): HTMLElement {
        return el('section', { cls: 'pagina' }, el('header', {}, el('h1', { id: 'menu-nome', textContent: name }), this.button('Indietro', () => this.back(), 'indietro')), ...kids);
    }

    private album(): HTMLElement {
        const have = this.saved?.memories ?? {}, count = ALL.filter((m) => have[m] !== undefined).length;
        const card = (id: Memory): HTMLElement => {
            const picture = have[id], name = MEMORIES[id][1];
            if (picture === undefined) return el('li', { cls: 'vuoto' }, el('span', { cls: 'zampa', innerHTML: PAW }), el('p', { textContent: CLUES[id].riddle }));
            return el('li', {}, picture ? el('img', { src: picture, alt: '', width: 320, height: 180 }) : el('span', { cls: 'zampa', innerHTML: PAW }), el('p', { textContent: name }));
        };
        const groups = SORTS.map(([sort, name]) => {
            const ids = ALL.filter((m) => MEMORIES[m][0] === sort);
            return el('div', { cls: 'gruppo' }, el('h2', { textContent: name }), el('ul', {}, ...ids.map(card)));
        });
        return this.sheet('Album', el('p', { cls: 'conto', textContent: count === ALL.length ? 'Tutti i ricordi, uno per uno.' : count === 1 ? `Un ricordo su ${ALL.length}` : `${count} ricordi su ${ALL.length}` }), ...groups);
    }

    private settings(): HTMLElement {
        const { options: o } = this, tell = (): void => this.wishes.options(o);
        const slider = (name: string, key: 'tutto' | 'musica' | 'effetti' | 'pace', min = 0, max = 1): HTMLElement =>
            el('label', {}, el('span', { textContent: name }), el('input', { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(o[key]), oninput: (e) => {
                o[key] = Number((e.target as HTMLInputElement).value);
                tell();
            } }));
        const check = (name: string, key: 'flip' | 'handheld' | 'hints'): HTMLElement =>
            el('label', { cls: 'spunta' }, el('input', { type: 'checkbox', checked: o[key], onchange: (e) => {
                o[key] = (e.target as HTMLInputElement).checked;
                tell();
            } }), el('span', { textContent: name }));
        const note = el('p', { cls: 'nota', hidden: true, textContent: 'Vale dalla prossima volta che apri il gioco.' });
        const grade = el('select', { onchange: () => {
            o.profile = grade.value;
            note.hidden = false;
            tell();
        } }, ...[['', 'Automatica'], ['alto', 'Alta'], ['medio', 'Media'], ['leggero', 'Leggera'], ['minimo', 'Minima']].map(([value, text]) => el('option', { value: value!, textContent: text! })));
        grade.value = o.profile;
        return this.sheet('Opzioni',
            el('fieldset', {}, el('legend', { textContent: 'Suono' }), slider('Volume generale', 'tutto'), slider('Musica', 'musica'), slider('Versi e rumori', 'effetti')),
            el('fieldset', {}, el('legend', { textContent: 'Camera' }), slider('Velocità dello sguardo', 'pace', 0.3, 2.5), check('Alto e basso rovesciati', 'flip'), check('Leggero movimento, come tenuta in mano', 'handheld')),
            el('fieldset', {}, el('legend', { textContent: 'Aiuto' }), check('Mostra i pensieri di Kira e che cosa si può fare', 'hints')),
            el('fieldset', {}, el('legend', { textContent: 'Grafica' }), el('label', {}, el('span', { textContent: 'Qualità' }), grade), note));
    }

    private controls(): HTMLElement {
        const rows: [string, string, string?][] = this.touch
            ? [['Cammina', 'Trascina il cerchio in basso a sinistra.'], ['Corri', 'Tira il dito oltre il bordo del cerchio.'], ['Guardati attorno', 'Scorri il dito sul lato destro dello schermo.'], ...(['annusa', 'zampata', 'salta', 'miagola', 'acquatta', 'dormi', 'visuale', 'pausa'] as const).map((b): [string, string, string] => [BUTTONS[b][0], BUTTONS[b][2], BUTTONS[b][1]])]
            : [['Muoversi', 'W A S D o frecce'], ['Correre', 'Maiusc'], ['Saltare', 'Spazio'], ['Acquattarsi', 'C'], ['Zampata, prendere, posare', 'clic o F'], ['Annusare', 'clic destro o Q'], ['Miagolare', 'E'], ['Dormire insieme', 'tieni premuto R'], ['Cambiare visuale', 'V'], ['Pausa', 'P o Esc']];
        const list = el('dl');
        for (const [what, how, path] of rows) list.append(el('dt', { innerHTML: path ? drawing(path) + what : what }), el('dd', { textContent: how }));
        return this.sheet('Comandi', list, el('p', { cls: 'nota', textContent: 'Annusa: le zampette dorate portano a qualcosa da scoprire. I tesori si prendono con una zampata e si portano a casa, uno alla volta, nello scatolone della tana: ognuno accende una lucina. Dormire fa passare le ore e salva la partita. Nell’album c’è un indizio per ogni ricordo che manca.' }),
            ...(this.touch ? [] : [el('p', { cls: 'nota', textContent: 'Con il gamepad: levette per muoversi e guardare, A salta, X zampata, Y miagola, B acquatta, grilletti per annusare e correre, croce in giù per dormire, Select cambia visuale.' })]));
    }

    private credits(): HTMLElement {
        const link = (text: string, href: string): HTMLElement => el('a', { href, textContent: text, target: '_blank', rel: 'noopener' });
        return this.sheet('Crediti',
            el('p', {}, 'Per Kira e Ayumi, sorelle vere. Il paese è immaginato sulla mappa di Cuneo; i negozi sono inventati.'),
            el('p', {}, 'Mappa © ', link('OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'), ', licenza ODbL. Rilievo: Terrain Tiles, da SRTM, EU-DEM e altri dati pubblici.'),
            el('p', {}, 'Fatto con three.js, Rapier e Blender. Modelli, trame, musica e versi sono originali.'));
    }
}
