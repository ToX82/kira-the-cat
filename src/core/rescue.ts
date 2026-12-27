import { note } from './diary';

/** 0 grafica piena, 1 senza effetti sul fotogramma, 2 disegno diretto: ciò che ogni scheda sa fare. */
export type Care = 0 | 1 | 2;

export function careFrom(search: string): Care {
    const asked = Number(new URLSearchParams(search).get('prudenza'));
    return asked >= 2 ? 2 : asked >= 1 ? 1 : 0;
}

/** L'indirizzo con cui ripartire più leggeri, o null se di più leggero non c'è niente. */
export function lighter(href: string): string | null {
    const url = new URL(href), care = careFrom(url.search);
    if (care === 2) return null;
    url.searchParams.set('prudenza', String(care + 1));
    return url.href;
}

/** Riparte con meno pretese. Falso se era già l'ultima possibilità. */
export function retreat(why: string): boolean {
    const next = lighter(location.href);
    note('ripiego', { why, next: next !== null });
    if (next) location.replace(next);
    return next !== null;
}

/** La grafica è caduta. Se la pagina era in secondo piano è stato il telefono a riprendersi la memoria: basta ricominciare quando torna. */
export function lost(why: string, giveUp: () => void): void {
    note('grafica persa', { why, nascosta: document.hidden });
    if (!document.hidden) {
        if (!retreat('grafica persa')) giveUp();
        return;
    }
    document.addEventListener('visibilitychange', () => location.reload(), { once: true });
}

/** Da chiamare subito dopo il disegno, nello stesso istante: vero se sulla tela non c'è niente. */
export function isBlank(canvas: HTMLCanvasElement): boolean {
    const small = document.createElement('canvas');
    small.width = small.height = 16;
    const g = small.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(canvas, 0, 0, 16, 16);
    return allDark(g.getImageData(0, 0, 16, 16).data);
}

/** Anche di notte il cielo supera questa soglia; una tela rotta è nera o trasparente, cioè zero. */
export function allDark(rgba: ArrayLike<number>): boolean {
    for (let i = 0; i < rgba.length; i++) if (i % 4 !== 3 && rgba[i]! > 4) return false;
    return true;
}
