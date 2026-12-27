import type { Vector3 } from 'three/webgpu';
import type { Cat } from '../cats/cat';
import type { Textures } from '../render/textures';
import { Crow } from './crow';
import { Dog } from './dog';
import { Hedgehog } from './hedgehog';
import { Hen, HEN_COLOURS, type HenColour } from './hens';
import { Heron } from './heron';
import { Lizard } from './lizard';
import { OldCat, oldCatLook } from './oldcat';
import { Pigeons } from './pigeons';
import { Models } from './rig';
import { Butterflies, Swallows } from './small';
import { Starlings } from './starlings';

export type { Near } from './minds';
export { Animal } from './rig';
export { Butterflies, Crow, Dog, Hedgehog, Hen, HEN_COLOURS, Heron, Lizard, OldCat, oldCatLook, Pigeons, Starlings, Swallows, type HenColour };

/** Da qui escono tutti gli animali: ognuno è un gruppo con `place(x, y, z, yaw)` e `update(dt, near)`. */
export class Animals {
    private made = 0;

    constructor(private readonly models: Models, private readonly tex: Textures) {}

    dog(): Dog {
        return new Dog(this.models, this.tex);
    }

    /** Una gallina: fulva, bianca o barrata. Senza colore, a turno. */
    hen(colour?: HenColour): Hen {
        const n = ++this.made;
        return new Hen(this.models, this.tex, colour ?? HEN_COLOURS[n % HEN_COLOURS.length]!, n * 7919);
    }

    /** Uno stormo di piccioni sparsi entro `spread` metri dal punto in cui lo si colloca. */
    pigeons(count = 10, spread = 2.2): Pigeons {
        return new Pigeons(this.models, this.tex, count, spread, ++this.made);
    }

    /** La murmurazione degli storni. `leggero`: un quarto degli uccelli. */
    starlings(leggero = false, count = 3200): Starlings {
        return new Starlings(leggero, count);
    }

    hedgehog(): Hedgehog {
        return new Hedgehog(this.models, this.tex, ++this.made);
    }

    heron(): Heron {
        return new Heron(this.models, this.tex, ++this.made);
    }

    crow(): Crow {
        return new Crow(this.models, this.tex, ++this.made);
    }

    lizard(): Lizard {
        return new Lizard(this.models, this.tex, ++this.made);
    }

    /** Il gatto anziano: `cat` è una gatta caricata con `Cat.load(tex, await oldCatLook())`. */
    oldCat(cat: Cat): OldCat {
        return new OldCat(cat);
    }

    /** Rondini basse entro `reach` metri dal punto in cui le si colloca. */
    swallows(count = 6, reach = 14): Swallows {
        return new Swallows(count, reach);
    }

    /** Farfalle, una per fiore: i fiori sono punti nel mondo e il gruppo non va collocato. */
    butterflies(flowers: Vector3[], count = flowers.length): Butterflies {
        return new Butterflies(flowers, count);
    }
}

export async function loadAnimals(tex: Textures): Promise<Animals> {
    return new Animals(await Models.load(), tex);
}
