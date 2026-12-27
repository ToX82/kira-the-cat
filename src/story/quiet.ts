import RAPIER from '@dimforge/rapier3d-compat';
import { Mesh, PlaneGeometry, Vector3 } from 'three/webgpu';
import { float, mix, texture, uv } from 'three/tsl';
import { Reflection, Shadows, type Plane } from '../render/double';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { steam } from '../world/drift';
import { Frame, KIND, Mesher, rgb, shade, town } from '../world/facade';
import { PLACES } from '../world/places';
import { entrance, footing, layout, outline } from '../world/props-plan';
import { vet } from '../world/signs';
import type { Memory } from './memories';
import type { Happening, Play } from './play';

interface Moment {
    id: Memory;
    /** Dove Ayumi porta la sorella. */
    at: Vector3;
    /** È il momento giusto? */
    when?: () => boolean;
    /** Sta succedendo? */
    now: () => boolean;
    /** Per quanti secondi deve durare. */
    hold?: number;
    show?: Vector3;
    seconds?: number;
    then?: () => void;
    each?: (dt: number) => void;
}

/** Una scoperta che non chiede niente: essere lì, magari in due, magari senza fretta. */
class Quiet implements Happening {
    readonly gives: readonly Memory[];
    private held = 0;

    constructor(private readonly play: Play, private readonly m: Moment) {
        this.gives = [m.id];
    }

    call(): Vector3 | null {
        return this.play.has(this.m.id) || this.m.when?.() === false ? null : this.m.at;
    }

    update(dt: number): void {
        const { play, m } = this;
        m.each?.(dt);
        if (play.has(m.id)) return;
        this.held = m.when?.() !== false && m.now() ? this.held + dt : 0;
        if (this.held < (m.hold ?? 0.01)) return;
        play.remember(m.id, m.show, m.seconds);
        m.then?.();
    }
}

const C = { iron: rgb('#4b6a5e'), straw: rgb('#c9a560'), mud: rgb('#a9835c'), lamp: rgb('#ffcf87'), wood: rgb('#a97a4e') };

/** Luoghi da raggiungere e piccoli momenti: ognuno mette in scena ciò che gli serve. */
export function quiet(play: Play): Happening[] {
    const { stage } = play, { kira, ayumi, scene, land } = stage, { world } = land, paint = town(land.tex);
    const above = (at: Vector3, up: number, reach: number): boolean => play.from(at) < reach && kira.position.y > at.y + up && kira.grounded;
    const list: Moment[] = [];

    const gru = play.spot('gru');
    play.put('gru', gru, PLACES.gru[2]);
    list.push({ id: 'gru', at: gru, now: () => above(gru, 12.6, 14), hold: 0.6, show: new Vector3(120, 320, 1500), seconds: 12, when: () => play.night < 0.7 });

    const statue = play.spot('totò');
    play.put('statua', statue, PLACES.totò[2]);
    list.push({ id: 'bombetta', at: statue, now: () => above(statue, 2.2, 1), hold: 1 });

    const pilone = play.spot('pilone'), candle = pilone.clone().add(new Vector3(Math.sin(PLACES.pilone[2]), 1.1, Math.cos(PLACES.pilone[2])).multiply(new Vector3(0.5, 1, 0.5)));
    play.put('pilone', pilone, PLACES.pilone[2]);
    list.push({ id: 'pilone', at: pilone.clone().add(new Vector3(Math.sin(PLACES.pilone[2]) * 1.1, 0, Math.cos(PLACES.pilone[2]) * 1.1)), when: () => play.night > 0.45, now: () => play.from(pilone) < 2.4 && play.still > 1, hold: 1.6, show: candle, seconds: 6 });

    // Il fieno più alto: due piani di balle, e a ogni piano una piccola che fa da gradino
    const hay = play.spot('fieno'), side = 1.4;
    for (const [i, j, up, big] of [[0, 0, 0, 1], [1, 0, 0, 1], [0, 1, 0, 1], [1, 1, 0, 1], [1, 1, 1.2, 1], [-0.76, 0.05, 0, 0.52], [1, 0.24, 1.2, 0.52]] as const) {
        play.bale(new Vector3(hay.x + i * side, hay.y + up, hay.z + j * side), i * 2 + j * 1.3 + up, big);
    }
    list.push({ id: 'fienile', at: hay.clone().add(new Vector3(-1.9, 0, 0.1)), now: () => above(hay, 2.3, 3), hold: 0.8, show: new Vector3(200, 60, 700), seconds: 7 });

    // Un nido di rondine sotto la lanterna del lampione più vicino
    const lamp = layout(world).pieces.filter((p) => p.what === 'lamp').reduce((a, b) => (Math.hypot(a.x - PLACES.nido[0], a.z - PLACES.nido[1]) < Math.hypot(b.x - PLACES.nido[0], b.z - PLACES.nido[1]) ? a : b));
    const nest = new Mesher(), cup = new Vector3(lamp.x, lamp.y + 3.76, lamp.z);
    nest.tube([cup.x, cup.y, cup.z], [cup.x, cup.y + 0.07, cup.z], 0.05, 9, C.mud, KIND.plaster, 0.12);
    for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        nest.tube([cup.x + Math.cos(a) * 0.1, cup.y + 0.04 + (i % 3) * 0.015, cup.z + Math.sin(a) * 0.1], [cup.x + Math.cos(a + 1.5) * 0.12, cup.y + 0.07, cup.z + Math.sin(a + 1.5) * 0.12], 0.007, 4, i % 2 ? C.straw : shade(C.straw, 0.8), KIND.wood);
    }
    scene.add(nest.build(paint)!);
    list.push({ id: 'nido', at: new Vector3(lamp.x + 0.8, lamp.y, lamp.z + 0.5), when: () => play.night < 0.6, now: () => play.from(cup) < 2.6 && play.still > 0.6, hold: 1.2, show: cup.clone(), seconds: 7 });

    // La griglia tiepida dietro il forno del Lidol
    const [gx, gz, turn] = PLACES.grata, grate = play.spot('grata'), g = new Mesher(), gf = Frame.facing(gx, grate.y, gz, turn), breath = steam();
    for (let i = 0; i < 9; i++) g.box(gf, -0.42 + i * 0.1, -0.38 + i * 0.1, 0, 0.022, -0.3, 0.3, C.iron, KIND.sheet);
    for (const d of [-0.32, 0.28]) g.box(gf, -0.46, 0.46, 0, 0.028, d, d + 0.04, C.iron, KIND.sheet);
    scene.add(g.build(paint)!, breath);
    list.push({
        id: 'vapore', at: grate, now: () => play.both(grate, 1.1) && play.still > 1, hold: 2.5,
        then: () => ayumi.cat.act('rotola'),
        each: (dt) => {
            breath.blow(grate, play.from(grate) < 45 ? 0.7 + play.night * 0.3 : 0);
            breath.settle(dt);
        },
    });

    // Il banco delle mele al mercatino: una zampata e una mela se ne va
    const stall = play.spot('mercato'), yaw = PLACES.mercato[2], f = Frame.facing(stall.x, stall.y, stall.z, yaw);
    const beside = (s: number, d: number, y = 0): Vector3 => new Vector3(...f.p(s, y, d));
    play.put('carretto', stall, yaw + 1.57);
    play.put('ombrellone', beside(1.5, -0.4), yaw);
    const crate = beside(1.3, 0.9), apples = [beside(1.12, 1.18), beside(1.34, 1.24), beside(1.5, 1.14)].map((at) => play.roll('mela', at, 0.036));
    play.put('cassetta_mele', crate, yaw + 0.2);
    play.put('vaso_limone', beside(-1.5, 0.5), 1);
    let stolen = false;
    play.touch(crate.clone().setY(crate.y + 0.15), 0.6, 'Ruba una mela', () => play.carrying === null, () => {
        const a = play.roll('mela', crate.clone().add(new Vector3(0, 0.26, 0)), 0.036);
        a.push(kira.position, 1.4);
        play.noise('mela', crate);
        stolen = true;
        play.wait(1.2, () => ayumi.cat.act('zampata'));
    });
    list.push({ id: 'ladra', at: beside(1.4, 1.7), when: () => play.night < 0.5, now: () => stolen, hold: 0.8, show: apples[0]!.at, seconds: 3 });

    // Meglio di no
    const sign = play.spot('cartello'), sy = PLACES.cartello[2], post = new Mesher(), sf = Frame.facing(sign.x, sign.y, sign.z, sy), map = vet(), face = new PaintMaterial();
    for (const s of [-0.42, 0.42]) post.box(sf, s - 0.035, s + 0.035, 0, 1.62, -0.035, 0.035, C.wood, KIND.wood, 'b');
    post.box(sf, -0.42, 0.42, 0.66, 1.54, -0.02, 0.02, C.wood, KIND.wood, '');
    face.colorNode = texture(map, uv()).rgb.mul(0.85);
    face.emissiveNode = texture(map, uv()).rgb.mul(mix(float(0.02), float(0.16), mood.night));
    const board = new Mesh(new PlaneGeometry(0.8, 0.8), face), head = new Vector3(...sf.p(0, 1.1, 0));
    board.position.set(...sf.p(0, 1.1, 0.026));
    board.rotation.y = sy;
    scene.add(post.build(paint)!, board);
    stage.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.45, 0.8, 0.04).setTranslation(sign.x, sign.y + 0.8, sign.z).setRotation({ x: 0, y: Math.sin(sy / 2), z: 0, w: Math.cos(sy / 2) }));
    const front = new Vector3(...sf.p(0, 0, 1.7));
    list.push({
        id: 'cartello', at: front, now: () => play.both(front, 2.2) && play.still > 0.4, hold: 1, show: head, seconds: 4,
        then: () => play.wait(1.8, () => {
            // Si guardano, e indietreggiano piano
            stage.kiraCat.act('spavento');
            ayumi.scare(sign, 3);
        }),
    });

    list.push(shopWindow(play), giants(play, paint));
    return list.map((m) => new Quiet(play, m));
}

/** Quattro gatte: davanti a ogni vetrina di supermercato c'è il riflesso; Ayumi ci casca. */
function shopWindow(play: Play): Moment {
    const { kiraCat, ayumi, land } = play.stage, mirror = new Reflection([kiraCat, ayumi.cat]), panes: Plane[] = [];
    for (const b of land.world.buildings) {
        const e = entrance(b);
        if (!e) continue;
        const base = footing(land.world, b), f = new Frame(e.ax, base, e.az, e.ux, e.uz);
        panes.push({ at: new Vector3(...f.p(e.from, 0.11, -e.deep + 0.02)), u: new Vector3(...f.u), n: new Vector3(...f.n), long: e.to - e.from, high: 3.05 });
    }
    const along = (p: Plane, who: Vector3): { s: number; d: number } => ({ s: (who.x - p.at.x) * p.u.x + (who.z - p.at.z) * p.u.z, d: (who.x - p.at.x) * p.n.x + (who.z - p.at.z) * p.n.z });
    const front = (p: Plane, who: Vector3, far: number): boolean => {
        const { s, d } = along(p, who);
        return s > 0.2 && s < p.long - 0.2 && d > 0 && d < far;
    };
    let pane: Plane | null = null;
    const first = panes.reduce((a, b) => (a.at.distanceTo(new Vector3(20, 0, -50)) < b.at.distanceTo(new Vector3(20, 0, -50)) ? a : b));
    return {
        id: 'vetrina', at: first.at.clone().addScaledVector(first.u, first.long * 0.3).addScaledVector(first.n, 1.1), when: () => play.night < 0.5,
        now: () => pane !== null && front(pane, kiraCat.position, 2.4) && front(pane, ayumi.cat.position, 3) && play.still > 0.6, hold: 1.4,
        then: () => {
            // Gonfia il pelo, poi capisce
            ayumi.cat.act('spavento', 1.4);
            play.stage.sound.voice('ayumi', 'paura', ayumi.walker.position);
            play.wait(3, () => ayumi.cat.act('lava'));
        },
        each: (dt) => {
            const near = panes.find((p) => front(p, kiraCat.position, 6)) ?? null;
            if (near && near !== pane) mirror.place((pane = near));
            else if (!near && mirror.strength.value < 0.02) pane = null;
            mirror.settle(dt, near ? 1 : 0);
        },
    };
}

/** Una lanterna dimenticata a terra dietro il negozio: di notte, sul muro, camminano due pantere. */
function giants(play: Play, paint: PaintMaterial): Moment {
    const { kiraCat, ayumi, land, scene } = play.stage, shadows = new Shadows([kiraCat, ayumi.cat]), at = play.spot('ombre'), light = at.clone().setY(at.y + 0.1);
    let wall: Plane | null = null, best = Infinity;
    for (const b of land.world.buildings) {
        const ring = outline(b);
        for (const [i, [ax, az]] of ring.entries()) {
            const [bx, bz] = ring[(i + 1) % ring.length]!, long = Math.hypot(bx - ax, bz - az), u = new Vector3((bx - ax) / long, 0, (bz - az) / long), n = new Vector3(u.z, 0, -u.x);
            const s = (at.x - ax) * u.x + (at.z - az) * u.z, d = (at.x - ax) * n.x + (at.z - az) * n.z;
            if (s < 0 || s > long || d < 0 || d > best) continue;
            best = d;
            wall = { at: new Vector3(ax, land.world.height(at.x, at.z), az).addScaledVector(n, 0.03), u, n, long, high: 4.3 };
        }
    }
    if (!wall) throw new Error('Nessun muro per le ombre');
    const plane = wall;
    shadows.place(plane);
    shadows.lamp.value.copy(light);
    const m = new Mesher(), f = Frame.facing(at.x, at.y, at.z, 0.4);
    m.box(f, -0.08, 0.08, 0, 0.025, -0.08, 0.08, C.iron, KIND.sheet);
    m.box(f, -0.055, 0.055, 0.025, 0.2, -0.055, 0.055, C.lamp, KIND.sheet, '', 2);
    for (const [s, d] of [[-0.065, -0.065], [0.065, -0.065], [-0.065, 0.065], [0.065, 0.065]] as const) m.tube(f.p(s, 0, d), f.p(s, 0.21, d), 0.007, 4, C.iron, KIND.sheet);
    m.tube(f.p(0, 0.21, 0), f.p(0, 0.27, 0), 0.1, 8, C.iron, KIND.sheet, 0.02);
    scene.add(m.build(paint)!);

    /** Tra la lanterna e il muro, e quanto vicino alla lanterna. */
    const between = (who: Vector3): boolean => {
        const d = (who.x - plane.at.x) * plane.n.x + (who.z - plane.at.z) * plane.n.z;
        return d > 0.1 && d < best - 0.12 && Math.hypot(who.x - at.x, who.z - at.z) < 4;
    };
    const middle = at.clone().addScaledVector(plane.n, -0.75);
    return {
        id: 'ombre', at: middle, when: () => play.night > 0.7, now: () => between(kiraCat.position), hold: 2.2, show: at.clone().addScaledVector(plane.n, -best).setY(at.y + 1.3), seconds: 7,
        then: () => ayumi.cat.act('dondola'),
        each: (dt) => shadows.settle(dt, play.night > 0.5 && (between(kiraCat.position) || between(ayumi.cat.position)) ? 1 : 0),
    };
}
