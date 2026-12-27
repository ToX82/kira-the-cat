import type { View } from '../camera/follow';
import type { Memory } from '../story/memories';

export interface Save {
    version: 1;
    hour: number;
    /** Giorni passati dall'alba nello scatolone. */
    day: number;
    /** Dove si è dormito l'ultima volta. */
    at: [number, number, number];
    /** Ricordi, con la fotografia scattata in quel momento. */
    memories: Partial<Record<Memory, string>>;
    /** Tesori già nello scatolone. */
    box: Memory[];
    seconds: number;
}

export interface Options {
    tutto: number;
    musica: number;
    effetti: number;
    pace: number;
    flip: boolean;
    /** Movimento da macchina a mano. */
    handheld: boolean;
    /** I pensieri di Kira: che cos'è una cosa e che cosa farne. */
    hints: boolean;
    /** Da dove si guarda: si cambia giocando, con V. */
    view: View;
    /** Profilo grafico scelto a mano, o automatico. */
    profile: string;
}

const GAME = 'kira-e-ayumi', CHOICES = 'kira-e-ayumi-opzioni';
export const OPTIONS: Options = { tutto: 0.8, musica: 0.7, effetti: 0.9, pace: 1, flip: false, handheld: true, hints: true, view: 'media', profile: '' };

export const fresh = (): Save => ({ version: 1, hour: 8.5, day: 1, at: [12.6, 0, -23.4], memories: {}, box: [], seconds: 0 });

const read = (key: string): unknown => {
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
        return null; // navigazione privata o dati rovinati: si gioca lo stesso, da capo
    }
};
const write = (key: string, value: unknown): boolean => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
};

export function load(): Save | null {
    const found = read(GAME) as Save | null;
    return found?.version === 1 && Array.isArray(found.at) && Number.isFinite(found.hour) ? { ...fresh(), ...found } : null;
}

/** Se lo spazio finisce si rinuncia alle fotografie, mai ai progressi. */
export function store(save: Save): void {
    if (write(GAME, save)) return;
    write(GAME, { ...save, memories: Object.fromEntries(Object.keys(save.memories).map((k) => [k, ''])) });
}

export const loadOptions = (): Options => ({ ...OPTIONS, ...(read(CHOICES) as Partial<Options> | null) });
export const storeOptions = (o: Options): void => void write(CHOICES, o);
