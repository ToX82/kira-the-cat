import type { Textures } from '../render/textures';
import { HedgehogMind, lerp, smooth, type HedgehogState, type Near } from './minds';
import { Animal, coat, Rig, type Models } from './rig';

/** Il riccio: annusa in giro, si appallottola se ci si avvicina in fretta, si riapre se si aspetta. */
export class Hedgehog extends Animal {
    readonly mind: HedgehogMind;
    private readonly rig: Rig;
    private phase = 0;
    private clock = Math.random() * 10;

    constructor(models: Models, tex: Textures, seed = 1) {
        super();
        this.mind = new HedgehogMind(seed);
        const { root, mesh, map } = models.make('hedgehog');
        mesh.material = coat(map, tex, { grain: 2.4 });
        this.rig = new Rig(root, mesh);
        this.add(root);
    }

    get state(): HedgehogState {
        return this.mind.state;
    }

    /** 0 aperto, 1 palla. */
    get curled(): number {
        return this.mind.curled;
    }

    get range(): number {
        return this.mind.range;
    }

    set range(metres: number) {
        this.mind.range = metres;
    }

    set onCurl(call: (() => void) | null) {
        this.mind.onCurl = call;
    }

    curl(): void {
        this.mind.curl();
    }

    open(): void {
        this.mind.open();
    }

    override place(x: number, y: number, z: number, yaw = 0): this {
        this.mind.settle(x, y, z, yaw);
        return super.place(x, y, z, yaw);
    }

    update(dt: number, near: Near): void {
        const { mind, rig } = this, j = rig.j;
        mind.update(dt, near);
        this.position.copy(mind.at);
        this.rotation.y = mind.heading;
        this.clock += dt;
        this.phase += mind.speed * dt * 38;
        const c = smooth(0, 1, mind.curled), walk = smooth(0.02, 0.1, mind.speed) * (1 - c);
        // Riaprendosi fa prima capolino col naso
        const peek = smooth(0.75, 0.35, mind.curled);
        const sniff = mind.sniffing ? 1 : 0.35;
        rig.root.at.copy(rig.root.home).y += Math.abs(Math.sin(this.phase)) * 0.002 * walk - c * 0.004 + Math.sin(this.clock * 3) * 0.0008;
        rig.bend('hips', c * 0.12, Math.sin(this.phase) * 0.05 * walk, Math.sin(this.phase) * 0.06 * walk);
        rig.bend('rear', -c * 1.15);
        rig.bend('chest', c * 0.95, -Math.sin(this.phase) * 0.06 * walk);
        rig.bend('head', lerp(c * 1.2, c * 0.5, peek * c) + (1 - c) * (Math.sin(this.clock * 13) * 0.05 * sniff - (mind.sniffing ? 0.3 + Math.sin(this.clock * 1.7) * 0.15 : 0)), (1 - c) * Math.sin(this.clock * 0.9) * 0.25 * sniff);
        for (const [i, name] of ['legFL', 'legBR', 'legFR', 'legBL'].entries()) {
            j[name]!.scale = 1 - c * 0.85;
            rig.bend(name, Math.sin(this.phase + (i < 2 ? 0 : Math.PI)) * 0.55 * walk + c * (name.startsWith('legF') ? 0.9 : -0.9));
        }
        rig.pose();
        rig.write();
    }
}
