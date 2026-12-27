export type Profile = 'alto' | 'medio' | 'compatibile' | 'leggero' | 'minimo';

export interface Quality {
    profile: Profile;
    /** Pixel disegnati per pixel dello schermo: punto di partenza, minimo a cui può scendere e massimo a cui sale se c'è margine. */
    scale: number;
    least: number;
    most: number;
    grass: number;
    shadows: number;
    trees: number;
    occlusion: boolean;
    /** Messa a fuoco da cinepresa: lo sfondo e ciò che passa davanti sfumano. */
    lens: boolean;
    /** Antialiasing nel tempo, bagliore, raggi: chiedono molta memoria grafica. */
    effects: boolean;
    /** Lato in pixel delle trame dei materiali. */
    texels: number;
    /** Strati di pelo delle gatte; con 0 resta la pelle dipinta. */
    fur: number;
}

const PROFILES: Record<Profile, Omit<Quality, 'profile'>> = {
    alto: { scale: 1, least: 0.7, most: 1, grass: 1, shadows: 2048, trees: 420, occlusion: true, lens: true, effects: true, texels: 1024, fur: 20 },
    medio: { scale: 0.75, least: 0.5, most: 0.75, grass: 0.4, shadows: 1024, trees: 260, occlusion: false, lens: true, effects: true, texels: 1024, fur: 12 },
    compatibile: { scale: 0.75, least: 0.5, most: 0.75, grass: 0.35, shadows: 1024, trees: 240, occlusion: false, lens: true, effects: true, texels: 1024, fur: 12 },
    leggero: { scale: 0.75, least: 0.45, most: 1.35, grass: 0.22, shadows: 1024, trees: 170, occlusion: false, lens: true, effects: true, texels: 512, fur: 8 },
    minimo: { scale: 0.7, least: 0.45, most: 0.7, grass: 0.14, shadows: 512, trees: 110, occlusion: false, lens: false, effects: false, texels: 256, fur: 0 },
};

export const quality = (profile: Profile): Quality => ({ profile, ...PROFILES[profile] });

/** Con una scheda dedicata si parte dal massimo, anche senza WebGPU; nel dubbio si va sul sicuro. */
export function guess(webgpu: boolean, vendor: string, handheld = false): Profile {
    if (handheld) return 'leggero';
    if (!webgpu) return /nvidia|geforce|radeon (rx|pro)/i.test(vendor) ? 'alto' : 'compatibile';
    return /intel|qualcomm|arm|swiftshader|google/i.test(vendor) ? 'medio' : 'alto';
}

/** Abbassa o rialza la risoluzione, a piccoli passi, per tenere il gioco fluido. */
export class Governor {
    private spent = 0;
    private frames = 0;
    private calm = 0;
    /** Misure per cui vale ancora il sospetto che a frenare fosse il browser. */
    private choked = 0;
    /** Fin dove salire: si abbassa se più nitido vuol dire meno fluido. */
    private roof: number;
    scale: number;

    constructor(private readonly q: Quality, private readonly apply: (scale: number) => void) {
        this.scale = q.scale;
        this.roof = q.most;
    }

    frame(dt: number): void {
        if (dt > 0.25) return; // scheda in secondo piano o caricamento: non dice nulla sulla velocità
        this.spent += dt;
        this.frames++;
        if (this.spent < 1.2) return;
        const fps = this.frames / this.spent;
        this.spent = this.frames = 0;
        const before = this.scale;
        this.choked = fps < 20 ? 3 : Math.max(0, this.choked - 1);
        if (this.choked && fps > 57) {
            // Un salto così non viene dalla risoluzione: era il browser a frenare una finestra coperta
            this.scale = this.q.scale;
            this.choked = this.calm = 0;
        } else if (fps < 42) {
            this.scale = Math.max(this.q.least, this.scale - (fps < 28 ? 0.15 : 0.08));
            this.calm = 0;
        } else if (fps < 55 && this.scale > this.q.scale) {
            this.roof = this.scale = Math.max(this.q.scale, this.scale - 0.1);
            this.calm = 0;
        } else if (fps > 57 && ++this.calm > (fps > 85 ? 2 : 6)) {
            // Molto oltre i sessanta il margine è certo e si sale in fretta
            this.scale = Math.min(this.roof, this.scale + (fps > 85 ? 0.15 : 0.05));
            this.calm = 0;
        }
        if (this.scale !== before) this.apply(this.scale);
    }
}
