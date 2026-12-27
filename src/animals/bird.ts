import { Vector3, type Object3D } from 'three/webgpu';
import type { Textures } from '../render/textures';
import { clamp, lerp } from './minds';
import { coat, Rig, type Look, type Models } from './rig';

const a = new Vector3(), b = new Vector3();
const BACK = new Vector3(0, 0, -1);

/**
 * Il corpo di un uccello: si impostano i parametri della posa e `apply` muove le ossa.
 * Le ali chiuse non esistono (sono dipinte sul fianco): aprendole crescono dalla spalla.
 */
export class BirdBody {
    readonly rig: Rig;
    readonly root: Object3D;
    /** Beccheggio del corpo: positivo abbassa il petto. */
    pitch = 0;
    roll = 0;
    /** Quota del corpo sopra quella di riposo, in metri. */
    lift = 0;
    /** Collo: quanto si piega in avanti (radianti, divisi tra le vertebre) e quanto la testa avanza (metri). */
    neck = 0;
    thrust = 0;
    headPitch = 0;
    headYaw = 0;
    headRoll = 0;
    /** Ali: 0 chiuse, 1 aperte; `flap` è l'angolo (positivo in alto), `bend` quello della punta rispetto al braccio. */
    wings = 0;
    flap = 0;
    bend = 0;
    sweep = 0;
    tail = 0;
    /** Piedi: spostamento rispetto al riposo (z avanti, y alzato), per zampa sinistra e destra. */
    readonly feet = [{ z: 0, y: 0 }, { z: 0, y: 0 }];
    /** Zampe raccolte in volo: 0 a terra, 1 nascoste. Con `trail` invece si stendono all'indietro. */
    tuck = 0;
    trail = 0;
    private readonly necks: string[] = [];
    private readonly neckLength: number;

    constructor(models: Models, name: string, tex: Textures, look: Look = {}) {
        const { root, mesh, map } = models.make(name);
        mesh.material = coat(map, tex, { thin: 0.25, grain: 2.4, ...look });
        this.root = root;
        this.rig = new Rig(root, mesh);
        for (let i = 1; this.rig.j[`neck${i}`]; i++) this.necks.push(`neck${i}`);
        this.neckLength = this.rig.j.head!.home.distanceTo(this.rig.j.neck1!.home);
    }

    /** Passo: `phase` avanza di 1 ogni due passi; `stride` è quanto il piede resta a terra, in metri. */
    walk(phase: number, stride: number, lift: number, duty = 0.62): void {
        for (const [i, foot] of this.feet.entries()) {
            const p = (((phase + i * 0.5) % 1) + 1) % 1;
            if (p < duty) {
                foot.z = stride * (0.5 - p / duty);
                foot.y = 0;
            } else {
                const t = (p - duty) / (1 - duty);
                foot.z = stride * (-0.5 + t * t * (3 - 2 * t));
                foot.y = lift * Math.sin(Math.PI * t);
            }
        }
    }

    stand(): void {
        for (const foot of this.feet) foot.z = foot.y = 0;
    }

    apply(): void {
        const { rig } = this, j = rig.j;
        rig.root.at.copy(rig.root.home).y += this.lift;
        rig.bend('hips', this.pitch, 0, this.roll);
        // La testa avanza girando il collo alla base e raddrizzandolo in cima
        const push = Math.asin(clamp(this.thrust / this.neckLength, -0.9, 0.9));
        const each = this.neck / this.necks.length;
        for (const [i, name] of this.necks.entries()) rig.bend(name, each + (i === 0 ? push : 0));
        rig.bend('head', this.headPitch - this.neck * 0.85 - push - this.pitch * 0.9, this.headYaw, this.headRoll);
        rig.bend('tail', this.tail);
        const open = clamp(this.wings, 0, 1);
        for (const [side, s] of [['L', 1], ['R', -1]] as const) {
            j[`wing${side}1`]!.scale = Math.max(open, 0.001);
            rig.bend(`wing${side}1`, 0, s * (this.sweep + (1 - open) * 1.1), s * this.flap);
            rig.bend(`wing${side}2`, 0, s * (1 - open) * 0.8, s * this.bend);
        }
        rig.pose();
        for (const [i, [side, s]] of ([['L', 1], ['R', -1]] as const).entries()) {
            const knee = j[`shin${side}`]!, foot = j[`foot${side}`]!, step = this.feet[i]!;
            a.set(foot.home.x, foot.home.y + step.y, foot.home.z + step.z);
            if (this.tuck > 0) a.lerp(b.set(knee.at.x * 0.8, knee.at.y - 0.3 * knee.length, knee.at.z - 0.5 * knee.length), this.tuck);
            if (this.trail > 0) a.lerp(b.set(0, -0.06, -1).applyQuaternion(rig.root.turn).multiplyScalar(10).add(knee.at), this.trail);
            rig.reach(`shin${side}`, `tarsus${side}`, a, BACK);
            const loose = Math.max(this.tuck, this.trail);
            rig.aim(`foot${side}`, b.set(s * 0.05, lerp(clamp(step.y * -6, -0.5, 0), -0.4, loose), lerp(1, -1, loose)));
        }
        rig.write();
    }
}
