import { SRGBColorSpace, TextureLoader, Vector3 } from 'three/webgpu';
import type { Cat, Look } from '../cats/cat';
import type { Walker } from '../cats/walker';
import { flat, type Near } from './minds';
import { Animal } from './rig';

/** Il manto rosso tigrato del vecchio gatto, dipinto sulle UV di Kira (tools/blender/animals.py --manto). */
export async function oldCatLook(): Promise<Required<Look>> {
    const coat = await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}tex/rosso.png`);
    coat.colorSpace = SRGBColorSpace;
    coat.flipY = false; // le UV sono quelle del modello, come le legge il caricatore dei glTF
    return { coat, eyes: ['#c9b04a', '#7a6a22'], lids: ['#94562c', '#94562c'], size: 1.14 };
}

export type OldCatState = 'dorme' | 'guarda';

/** Il gatto anziano che sonnecchia sul muretto: è una gatta come le altre (`Cat.load(tex, await oldCatLook())`), tenuta acciambellata. */
export class OldCat extends Animal {
    state: OldCatState = 'dorme';
    /** Chiamata quando apre gli occhi. */
    onWake: (() => void) | null = null;
    private readonly walker = { position: new Vector3(), velocity: new Vector3(), heading: 0, pitch: 0, roll: 0, grounded: true };
    private awake = 0;

    constructor(readonly cat: Cat) {
        super();
        cat.curl = 1;
        cat.sleeping = true;
        cat.patience = 0;
        this.add(cat);
    }

    update(dt: number, near: Near): void {
        const close = flat(near.kira, this.position) < 2;
        if (this.state === 'dorme' && close && this.awake <= -4) {
            this.state = 'guarda';
            this.awake = 6;
            this.onWake?.();
        }
        this.awake -= dt;
        if (this.state === 'guarda' && (this.awake <= 0 || !close)) {
            this.state = 'dorme';
            this.awake = Math.min(this.awake, 0);
        }
        // Sveglio non si alza: apre gli occhi e segue Kira con la testa
        this.cat.sleeping = this.state === 'dorme';
        this.cat.gazeAt = this.state === 'guarda' ? near.kira : null;
        this.cat.update(dt, this.walker as unknown as Walker, near.time);
    }
}
