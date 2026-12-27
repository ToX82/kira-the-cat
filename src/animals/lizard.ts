import { Group, Vector3 } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { LizardMind, type LizardState, type Near } from './minds';
import { Animal, coat, Rig, type Models } from './rig';

const a = new Vector3();

/** La lucertola: ferma al sole su un muro (o per terra), scatti brevi, e se ci si avvicina troppo sparisce. */
export class Lizard extends Animal {
    readonly mind: LizardMind;
    private readonly rig: Rig;
    /** Il piano su cui corre: x di lato, z in su lungo il muro (o in avanti per terra). */
    private readonly plane = new Group();
    private readonly body = new Group();
    private phase = 0;
    private clock = Math.random() * 10;
    /** Sul muro l'asse del piano che sale è rovesciato. */
    private flip = 1;

    constructor(models: Models, tex: Textures, seed = 1) {
        super();
        this.mind = new LizardMind(seed);
        const { root, mesh, map } = models.make('lizard');
        mesh.material = coat(map, tex, { grain: 3 });
        this.rig = new Rig(root, mesh);
        this.body.add(root);
        this.plane.add(this.body);
        this.add(this.plane);
    }

    get state(): LizardState {
        return this.mind.state;
    }

    get hidden(): boolean {
        return this.mind.hidden;
    }

    get range(): number {
        return this.mind.range;
    }

    set range(metres: number) {
        this.mind.range = metres;
    }

    /** La mette su un muro la cui normale (orizzontale) è data: da chiamare dopo `place`. */
    wall(nx: number, nz: number): this {
        this.rotation.y = Math.atan2(nx, nz);
        this.plane.rotation.x = Math.PI / 2;
        this.flip = -1;
        return this;
    }

    dart(): void {
        this.mind.dart();
    }

    hide(): void {
        this.mind.hide();
    }

    show(): void {
        this.mind.show();
    }

    update(dt: number, near: Near): void {
        const { mind, rig } = this;
        // Dove sta Kira, vista dal piano della lucertola
        this.plane.worldToLocal(a.copy(near.kira));
        const du = a.x - mind.u, dv = a.z * this.flip - mind.v, d = Math.hypot(du, a.y, dv);
        mind.update(dt, d, du, dv);
        this.visible = !mind.hidden;
        if (mind.hidden) return;
        this.body.position.set(mind.u, 0, mind.v * this.flip);
        this.body.rotation.y = this.flip > 0 ? mind.heading : Math.PI - mind.heading;
        this.clock += dt;
        this.phase += dt * 42 * mind.run;
        const s = Math.sin(this.phase), run = mind.run;
        // Corre serpeggiando; ferma, respira con la gola e ogni tanto gira la testa
        rig.bend('hips', 0, s * 0.22 * run);
        rig.bend('spine', 0, -s * 0.3 * run);
        rig.bend('chest', 0, s * 0.2 * run);
        rig.bend('head', -0.12 * (1 - run) + Math.sin(this.clock * 7) * 0.012, -s * 0.12 * run + (1 - run) * Math.sin(this.clock * 0.6) * 0.3);
        for (let i = 1; i <= 4; i++) rig.bend(`tail${i}`, 0, Math.sin(this.phase - i * 0.9) * 0.3 * run + (1 - run) * Math.sin(this.clock * 0.4 + i) * 0.06 + 0.1);
        for (const [i, name] of ['legFL', 'legBR', 'legFR', 'legBL'].entries()) rig.bend(name, 0, (i < 2 ? s : -s) * 0.6 * run);
        rig.pose();
        rig.write();
    }
}
