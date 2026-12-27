import RAPIER from '@dimforge/rapier3d-compat';
import { Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Node } from 'three/webgpu';
import { cameraPosition, normalize, positionWorld, saturate, uv, vec3 } from 'three/tsl';
import { ghost } from '../render/ghost';
import { mood } from '../render/mood';
import { air } from '../render/sky';
import type { Building } from './data';
import { Frame, KIND, Mesher, rgb, shade, town } from './facade';
import type { Land } from './ground';
import { entrance, footing, hash } from './props-plan';
import type { Thing, Things } from './things';

const C = { wall: rgb('#f3e2c2'), low: rgb('#7fa9a0'), beam: rgb('#9a7450'), floor: rgb('#e3c9a0'), tile: rgb('#c98a62'), ceiling: rgb('#f7ecd8'), frame: rgb('#c98a3c'), lamp: rgb('#ffd9a0') };

const HIGH = 3.15, DOOR = 2.36;

/**
 * Il dentro di un supermercato, dietro vetri veri: scaffali, ceste, lampade basse.
 * In uno solo si entra, ed è grande, con le porte che scorrono; degli altri si vede la prima corsia dalla vetrina.
 */
export class Shop extends Group {
    /** Davanti al sensore. */
    readonly step = new Vector3();
    readonly middle = new Vector3();
    readonly fridges: Vector3[] = [];
    open = 0;
    private readonly wings: { mesh: Mesh; from: Vector3; to: Vector3 }[] = [];
    private readonly gate: RAPIER.Collider | null;
    private readonly f: Frame;
    private readonly room: { from: number; to: number; back: number };

    /** @param physics solo per il negozio in cui si entra */
    constructor(land: Land, things: Things, b: Building, physics: RAPIER.World | null) {
        super();
        const { world, tex } = land, e = entrance(b)!;
        const base = footing(world, b), f = (this.f = new Frame(e.ax, base, e.az, e.ux, e.uz)), floor = 0.11, yaw = Math.atan2(f.nx, f.nz);
        const turn = { x: 0, y: Math.sin((yaw) / 2), z: 0, w: Math.cos((yaw) / 2) };
        // Nel riferimento del modello x corre contro s: conta solo per i pezzi asimmetrici, che qui non ci sono
        const block = (s: number, d: number, y0: number, y1: number, hs: number, hd: number): RAPIER.Collider | null => {
            if (!physics) return null;
            const [x, y, z] = f.p(s, (y0 + y1) / 2, d);
            return physics.createCollider(RAPIER.ColliderDesc.cuboid(hs, (y1 - y0) / 2, hd).setTranslation(x, y, z).setRotation(turn));
        };
        const { from, to, back } = (this.room = physics ? { from: 0.35, to: 18.6, back: -23 } : { from: Math.max(0.35, e.from - 2.5), to: e.long - 0.35, back: -7 }), high = HIGH, mid = (from + to) / 2;
        block(mid, back / 2, floor - 0.6, floor, (to - from) / 2 + 0.3, -back / 2);
        block(mid, back / 2, high, high + 0.2, (to - from) / 2 + 0.3, -back / 2);
        block(mid, back, 0, high, (to - from) / 2 + 0.3, 0.1);

        const m = new Mesher(), wide = e.to - e.from, n = Math.round(wide / 1.25), bay = wide / n, half = Math.floor(n / 2), d0 = e.from + (half - 1) * bay, d1 = e.from + (half + 1) * bay;
        // Pavimento a grandi piastrelle calde, stese a scacchi
        for (let s = from, i = 0; s < to; s += 1.2, i++) for (let d = back, j = 0; d < -0.05; d += 1.2, j++) {
            const s1 = Math.min(to, s + 1.2), dd = Math.min(s > e.from - 1.2 && s < e.to ? -e.deep : -0.05, d + 1.2);
            if (dd > d) m.flat(f, s, s1, d, dd, floor, true, shade((i + j) % 2 ? C.floor : C.tile, 0.94 + hash(i, j, 5) * 0.1), KIND.plaster);
        }
        m.flat(f, from, to, back, 0, high, false, C.ceiling, KIND.plaster);
        // Pareti: zoccolo verde salvia e intonaco crema
        const side = (g: Frame, w: number): void => {
            m.wall(g, 0, w, 0, 1.1, 0, C.low, KIND.wood);
            m.box(g, 0, w, 1.1, 1.18, 0, 0.05, C.beam, KIND.wood, 'blr');
            m.wall(g, 0, w, 1.18, high, 0, C.wall, KIND.plaster);
        };
        const corner = (s: number, d: number, us: number, ud: number): Frame => {
            const [x, , z] = f.p(s, 0, d);
            return new Frame(x, base, z, f.ux * us + f.nx * ud, f.uz * us + f.nz * ud);
        };
        side(corner(from, back, 1, 0), to - from);
        side(corner(to, back, 0, 1), -back - 0.05);
        side(corner(from, -0.05, 0, -1), -back - 0.05);
        side(corner(e.from, -0.05, -1, 0), e.from - from);
        side(corner(to, -0.05, -1, 0), to - e.to);
        side(corner(e.from, -e.deep, 0, 1), e.deep - 0.05);
        side(corner(e.to, -0.05, 0, -1), e.deep - 0.05);
        for (let d = back + 1.6; d < -2; d += 2.6) m.box(f, from, to, high - 0.24, high, d - 0.09, d + 0.09, C.beam, KIND.wood, 'tlr');
        // Lampade a cono sopra le corsie
        const wideRoom = to - from;
        for (const s of [from + wideRoom * 0.2, mid, to - wideRoom * 0.2]) for (let d = physics ? -5 : -3.6; d > back; d -= 5.2) {
            m.tube(f.p(s, high - 0.55, d), f.p(s, high, d), 0.012, 4, C.beam, KIND.sheet);
            m.tube(f.p(s, high - 0.72, d), f.p(s, high - 0.55, d), 0.24, 10, C.low, KIND.sheet, 0.05);
            m.box(f, s - 0.09, s + 0.09, high - 0.74, high - 0.64, d - 0.09, d + 0.09, C.lamp, KIND.sheet, '', 1.7);
        }
        const room = m.build(town(tex), false)!;
        this.add(room);

        const put = (name: Thing, s: number, d: number, spin = 0): void => {
            const thing = things.make(name), [x, y, z] = f.p(s, floor, d), a = yaw + spin;
            thing.position.set(x, y, z);
            thing.rotation.y = a;
            this.add(thing);
            if (physics) for (const part of things.solids(name)) {
                const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(part));
                if (hull) physics.createCollider(hull.setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }));
            }
        };
        const quarter = Math.PI / 2;
        if (!physics) {
            for (let s = from + 1.7; s < to - 1.4; s += 3.1) put('scaffale', s, back + 0.45);
            for (const [k, s] of [e.from + 0.9, e.from + 1.9, e.to - 1].entries()) put('cesto', s, -2.5 - (k % 2) * 0.8, k * 2);
            put('cassa', mid, -3.4, quarter);
        } else {
        for (const s of [3.4, 7.2, 11.4, 15.4]) for (const d of [-9, -12.1, -15.2]) put('scaffale', s, d, quarter);
        for (const s of [3, 6.2, 9.4, 12.6, 15.8]) put('scaffale', s, back + 0.45);
        for (const d of [-7, -9.4, -11.8, -14.2, -16.6]) {
            put('frigo', to - 0.62, d, -quarter);
            const [x, y, z] = f.p(to - 0.8, floor, d);
            this.fridges.push(new Vector3(x, y, z));
        }
        put('cassa', 5.6, -4.4, quarter);
        put('cassa', 8.2, -4.4, quarter);
        for (const [s, d] of [[12.6, -5.2], [14.2, -5.4], [13.4, -6.9], [2, -3], [1.4, -5]] as const) put('cesto', s, d, hash(Math.round(s * 9), 4) * 6);
        }

        // Vetri veri, che lasciano vedere dentro; quelli di mezzo scorrono
        const glass = pane();
        const plate = (s0: number, s1: number, y1: number): Mesh => {
            const mesh = new Mesh(new PlaneGeometry(s1 - s0, y1 - floor), glass);
            mesh.position.set(...f.p((s0 + s1) / 2, (floor + y1) / 2, -e.deep + 0.03));
            mesh.rotation.y = yaw;
            mesh.renderOrder = 3;
            this.add(mesh);
            return mesh;
        };
        plate(e.from, d0, 3.2);
        plate(d1, e.to, 3.2);
        block((e.from + d0) / 2, -e.deep, 0, 3.2, (d0 - e.from) / 2, 0.05);
        block((d1 + e.to) / 2, -e.deep, 0, 3.2, (e.to - d1) / 2, 0.05);
        this.gate = block((d0 + d1) / 2, -e.deep, 0, 3.2, (d1 - d0) / 2, 0.05);
        const c = (d0 + d1) / 2, w = (d1 - d0) / 2;
        for (const k of [-1, 1]) {
            const wing = new Mesher(), local = new Frame(0, 0, 0, 1, 0);
            for (const [s0, s1, y0, y1] of [[-w / 2, w / 2, 0, 0.12], [-w / 2, w / 2, DOOR - 0.1, DOOR], [-w / 2, -w / 2 + 0.07, 0.12, DOOR - 0.1], [w / 2 - 0.07, w / 2, 0.12, DOOR - 0.1], [-w / 2, w / 2, 1.02, 1.08]] as const) wing.box(local, s0, s1, y0, y1, -0.025, 0.025, C.frame, KIND.wood, '');
            const mesh = wing.build(town(tex))!, sheet = new Mesh(new PlaneGeometry(w - 0.1, DOOR - 0.15), glass);
            sheet.position.y = DOOR / 2;
            sheet.renderOrder = 3;
            mesh.add(sheet);
            const at = new Vector3(...f.p(c + (k * w) / 2, floor, -e.deep + 0.1)), away = new Vector3(...f.p(c + k * w * 1.46, floor, -e.deep + 0.1));
            mesh.position.copy(at);
            mesh.rotation.y = yaw;
            this.add(mesh);
            this.wings.push({ mesh, from: at, to: away });
        }
        // Il prato è più basso della soglia: due gradoni larghi, da gattina
        const drop = floor - (world.height(f.p(c, 0, 1.2)[0], f.p(c, 0, 1.2)[2]) - base), stairs = Math.max(1, Math.ceil(drop / 0.2)), run = 0.55, front = new Mesher();
        if (physics) for (let i = 1; i <= stairs; i++) {
            const top = floor - (drop * (i - 1)) / stairs, far = i * run;
            front.box(f, e.from + 0.1, e.to - 0.1, -1, top, -e.deep * Number(i === 1), far, shade(C.tile, 1.12 - i * 0.05), KIND.plaster, 'b');
            block((e.from + e.to) / 2, far / 2 - (i === 1 ? e.deep / 2 : 0), -1, top, (e.to - e.from) / 2 - 0.1, far / 2 + (i === 1 ? e.deep / 2 : 0));
        }
        const flight = front.build(town(tex));
        if (flight) this.add(flight);
        this.step.set(...f.p(c, floor, 0.1));
        this.middle.set(...f.p(c, floor, back / 2));
    }

    /** Quanto si è dentro, da 0 a 1: serve al suono e alla luce. */
    inside(at: { x: number; z: number }): number {
        const { f } = this, dx = at.x - f.ox, dz = at.z - f.oz, s = dx * f.ux + dz * f.uz, d = dx * f.nx + dz * f.nz;
        return s > this.room.from - 0.3 && s < this.room.to + 0.3 && d > this.room.back && d < 0 ? Math.min(1, Math.max(0, (-1.2 - d) / 1.6)) : 0;
    }

    get walkable(): boolean {
        return this.gate !== null;
    }

    update(eye: Vector3): void {
        this.visible = eye.distanceToSquared(this.middle) < 95 ** 2;
        const t = this.open * this.open * (3 - 2 * this.open);
        for (const w of this.wings) w.mesh.position.lerpVectors(w.from, w.to, t);
        this.gate?.setEnabled(this.open < 0.45);
    }
}

/** Vetro: quasi niente di fronte, cielo di taglio. */
function pane(): MeshBasicNodeMaterial {
    const m = ghost(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })), view = normalize(positionWorld.sub(cameraPosition));
    m.colorNode = air(normalize(vec3(view.x, view.y.abs().mul(0.7).add(0.08), view.z.negate())) as Node<'vec3'>).mul(0.9);
    m.opacityNode = saturate(uv().y.mul(0.1).add(0.1)).mul(mood.night.mul(-0.7).add(1));
    return m;
}
