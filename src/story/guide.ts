import type { Vector3 } from 'three/webgpu';
import type { Memory } from './memories';
import type { Happening, Play } from './play';

/** Entro questa distanza Kira sta già guardando la cosa giusta. */
const NEAR = 4.5;

/** Un posto dove andare, e il ricordo che c'è lì; nessun ricordo quando si porta a casa un tesoro. */
export interface Lead {
    what: Happening;
    at: Vector3;
    id: Memory | null;
}

/** Al posto delle frecce c'è Ayumi: ogni tanto ha un'idea, ci porta la sorella, e se non interessa lascia perdere. */
export class Guide {
    /** Secondi prima della prossima idea. */
    private quiet = 6;
    private patience = 0;
    private nearest = Infinity;
    target: Vector3 | null = null;
    private idea: Happening | null = null;
    /** L'odore che si sta seguendo: resta finché la cosa non è fatta o non se ne annusa un'altra. */
    trail: Lead | null = null;
    private readonly bored = new Map<Happening, number>();

    constructor(private readonly play: Play, private readonly happenings: readonly Happening[]) {}

    /** Che cosa c'è da vivere in un avvenimento, adesso. */
    about(what: Happening): Lead | null {
        const at = what.call();
        return at && { what, at, id: what.about ? what.about() : (what.gives.find((m) => !this.play.has(m)) ?? null) };
    }

    /** Kira annusa: si segue ciò che ha in bocca verso casa, l'idea di Ayumi, o la cosa più vicina. Ayumi va da quella parte. */
    sniff(): Lead | null {
        const { play } = this, home = play.carrying ? this.happenings.find((h) => h.gives.includes(play.carrying!)) : undefined, next = home ?? this.idea ?? this.choose()?.what;
        this.trail = next ? this.about(next) : null;
        if (this.trail && next !== this.idea) {
            this.bored.delete(next!);
            this.lead(next!, this.trail.at);
        }
        return this.trail;
    }

    /** L'odore vale ancora? La cosa può essersi spostata, o essere un'altra della stessa famiglia. */
    private keep(): void {
        const now = this.trail && this.about(this.trail.what);
        this.trail = now && now.id === this.trail!.id ? now : null;
    }

    update(dt: number): void {
        const { play } = this, { ayumi } = play.stage;
        this.keep();
        for (const [h, left] of this.bored) if (left > dt) this.bored.set(h, left - dt);
        else this.bored.delete(h);

        // Kira è già accanto a qualcosa: non si va altrove, è quello il posto giusto
        const here = this.happenings.find((h) => {
            const at = h.call();
            return at !== null && play.from(at) < NEAR;
        });
        if (here && here !== this.idea && play.busy <= 0) {
            if (this.target) this.drop(4);
            if (!this.bored.has(here) && play.rest < 0.2) this.lead(here, here.call()!);
            return;
        }

        if (this.target && this.idea) {
            const now = this.idea.call(), d = play.from(this.target);
            // Fatto, passato il momento, o c'è altro: si lascia il posto
            if (!now || play.busy > 0 || play.rest > 0.2) return this.drop(now ? 8 : 12);
            if (now.distanceToSquared(this.target) > 1) ayumi.invite(this.target.copy(now));
            // Finché ci si avvicina la pazienza non finisce
            if (d < this.nearest - 1.5) (this.nearest = d), (this.patience = 45);
            this.patience -= dt;
            if (d < 2.2) this.patience = Math.max(this.patience, 12);
            if (this.patience < 0 && this.trail?.what !== this.idea) {
                this.bored.set(this.idea, 200);
                this.drop(25);
            }
            return;
        }
        this.quiet -= dt;
        if (this.quiet > 0 || play.busy > 0 || play.rest > 0.2) return;
        const next = this.choose();
        this.quiet = 5;
        if (!next) return;
        this.lead(next.what, next.at);
    }

    private lead(what: Happening, at: Vector3): void {
        this.idea = what;
        this.target = at.clone();
        this.patience = 45;
        this.nearest = this.play.from(at);
        this.play.stage.ayumi.invite(this.target);
    }

    /** L'idea migliore: la più vicina, con un occhio all'ordine del racconto. */
    choose(): { what: Happening; at: Vector3 } | null {
        let best: { what: Happening; at: Vector3 } | null = null, cost = Infinity;
        for (const [i, what] of this.happenings.entries()) {
            if (this.bored.has(what)) continue;
            const at = what.call();
            if (!at) continue;
            const c = this.play.from(at) + i * 14;
            if (c < cost) (cost = c), (best = { what, at });
        }
        return best;
    }

    private drop(quiet: number): void {
        this.play.stage.ayumi.release();
        this.target = this.idea = null;
        this.quiet = quiet;
    }
}
