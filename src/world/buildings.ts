import {
    Group, Mesh, PlaneGeometry, SRGBColorSpace, Vector3, type Camera,
} from 'three/webgpu';
import { float, mix, texture, uv } from 'three/tsl';
import { lightUp, type Lamp } from '../render/lamps';
import { mood } from '../render/mood';
import { PaintMaterial } from '../render/paint';
import { seeded, type Building, type Sign, type World } from './data';
import { blend, Frame, GLASS, KIND, Mesher, rgb, shade, town, type P, type RGB } from './facade';
import type { Land } from './ground';
import { PLACES } from './places';
import { blinds, dock, entrance, footing, fronts, hash, layout, outline, type Entrance } from './props-plan';
import { signboard } from './signs';
import { Greenery, TILE } from './trees';

const CELL = 110;
/** Sotto questa distanza dal riquadro si costruisce e si mostra la geometria piena. */
const NEAR = 75;

const UP: P = [0, 1, 0], DOWN: P = [0, -1, 0];
const neg = (v: P): P => [-v[0], -v[1], -v[2]];

/** Intonaci da paese del sud del Piemonte e della riviera: ocra, albicocca, rosa, crema, giallo sole. */
const PLASTERS = ['#eec98a', '#e9a878', '#f2dfb8', '#e59a80', '#f0c56e', '#f4e8d2', '#ecc0a8', '#e8b38c', '#f1d49a', '#dcd9b8'].map(rgb);
const SHUTTERS = ['#4d8a68', '#3f7d74', '#5b93ab', '#8a5f42', '#6d9a6a', '#4a7f97'].map(rgb);
const CLOTHES = ['#f4efe2', '#8fb4d0', '#e58d78', '#f0cf7a', '#9cc0a0', '#f1dccb', '#c9a0c0'].map(rgb);
const PETALS = ['#e2504a', '#ef7f9a', '#f6f0e6', '#e87a3c', '#c94f8a'].map(rgb);
/** Tende da sole: due colori a righe. */
const AWNINGS = [['#d9604c', '#f7ecd6'], ['#4f8f7a', '#f7ecd6'], ['#e6a93f', '#f8f0dd'], ['#4c83ad', '#f7efe0'], ['#c9688a', '#f7ecdf']].map((p) => p.map(rgb)) as [RGB, RGB][];
const C = {
    stone: rgb('#cdbfa6'), frame: rgb('#f6ecd8'), pane: rgb('#3c5566'), dim: rgb('#5a4a3c'), tile: rgb('#cf7a50'), tileOld: rgb('#bb6a4a'), tilePale: rgb('#d99268'),
    wood: rgb('#96704c'), woodDark: rgb('#6b4d35'), iron: rgb('#4b5350'), copper: rgb('#a06f4c'), clay: rgb('#c8714c'), lamp: rgb('#ffcf87'),
    green: rgb('#5f8f4a'), brick: rgb('#c08062'), paving: rgb('#d8c3a2'), rubber: rgb('#4a4643'), door: rgb('#7d9a86'),
};

type Ground = 'door' | 'shop' | 'gate' | 'arcade' | 'windows';

interface Look {
    paint: RGB;
    trim: RGB;
    roll: RGB;
    shutter: 'leaves' | 'roller' | 'none';
    surround: boolean;
    rail: 'bars' | 'solid' | 'panel';
    base: number;
    storey: number;
    rows: number;
    /** Sommità del muro sopra il piede. */
    top: number;
    lit: boolean;
    /** Ampiezza di una finestra e del suo tratto di muro. */
    pitch: number;
    ground: Ground;
    seed: number;
}

type Hole = 'window' | 'french' | 'door';

/** Com'è chiusa una finestra: lo stesso da vicino e da lontano. */
function shutters(L: Look, type: Hole, h: number) {
    const h2 = (h * 17.3) % 1, state = L.shutter === 'none' || type === 'door' ? 'open' : h2 > 0.72 ? 'closed' : h2 > 0.58 ? 'ajar' : 'open';
    const leaves = L.shutter === 'leaves' && type !== 'door', roller = L.shutter === 'roller' && type !== 'door';
    const drop = roller ? (state === 'closed' ? 1 : state === 'ajar' ? 0.45 + 0.4 * h : 0.1) : 0;
    return { state, leaves, roller, drop, h2, glow: L.lit && state !== 'closed' && (h * 7.7) % 1 > 0.52 ? 0.65 + 0.35 * h : 0 };
}

/** Da lontano: la fascia delle finestre di un piano come una striscia di rettangoli sullo stesso piano del muro. */
function farWindow(m: Mesher, f: Frame, cx: number, yb: number, yt: number, hw: number, room: number, L: Look, h: number): [number, number] {
    const { state, leaves, drop, glow } = shutters(L, 'window', h), glass = blend(C.pane, C.frame, 0.12);
    if (leaves && state === 'closed') m.wall(f, cx - hw, cx + hw, yb, yt, 0, L.trim, KIND.wood);
    else if (drop >= 1) m.wall(f, cx - hw, cx + hw, yb, yt, 0, L.roll, KIND.sheet);
    else {
        const cut = drop > 0.3 ? yt - (yt - yb) * drop : yt;
        m.wall(f, cx - hw, cx + hw, cut, yt, 0, L.roll, KIND.sheet);
        m.wall(f, cx - hw, cx + hw, yb, cut, 0, glass, GLASS, glow);
    }
    if (!leaves || state !== 'open' || room < hw * 2 + 0.05) return [cx - hw, cx + hw];
    m.wall(f, cx - hw * 2 - 0.04, cx - hw, yb, yt, 0, L.trim, KIND.wood);
    m.wall(f, cx + hw, cx + hw * 2 + 0.04, yb, yt, 0, L.trim, KIND.wood);
    return [cx - hw * 2 - 0.04, cx + hw * 2 + 0.04];
}

/** Le stecche delle persiane: righe d'ombra dentro la cornice. */
function slats(m: Mesher, f: Frame, a: number, b: number, y0: number, y1: number, d: number, paint: RGB): void {
    const dark = shade(paint, 0.62), mid = (y0 + y1) / 2;
    for (let y = y0 + 0.09; y < y1 - 0.09; y += 0.085) if (Math.abs(y - mid) > 0.05) m.wall(f, a + 0.06, b - 0.06, y, y + 0.032, d, dark, KIND.wood);
}

/** Il verde dei davanzali del riquadro che si sta costruendo da vicino. */
let sprigs: Greenery | null = null;
const GERANIUM = rgb('#5f9648');

/** Cassetta di coccio con gerani: cespi tondi di foglie e mazzetti di fiori che traboccano. */
function flowerBox(m: Mesher, f: Frame, s0: number, s1: number, y: number, d: number, seed: number): void {
    const petal = PETALS[seed % PETALS.length]!, n = Math.max(2, Math.round((s1 - s0) / 0.21));
    m.box(f, s0, s1, y, y + 0.15, d, d + 0.17, C.clay, KIND.plaster, 't');
    if (!sprigs) return;
    for (let i = 0; i < n; i++) {
        const s = s0 + ((i + 0.5) * (s1 - s0)) / n, r = 0.1 + hash(seed, i, 1) * 0.04, up = y + 0.2 + hash(seed, i, 2) * 0.06, out = d + 0.1 + hash(seed, i, 3) * 0.06;
        const look = { tile: TILE.round, dye: shade(GERANIUM, 0.9 + hash(seed, i, 4) * 0.25), cards: 7, size: 0.17, flat: 0.9, bloom: { dye: shade(petal, 0.92 + hash(seed, i, 7) * 0.16), share: 0.5, tile: TILE.blossom, size: 0.19 } };
        sprigs.puff(f.p(s, up, out), r, look);
        // Qualche tralcio scende oltre il bordo
        if (i % 2) sprigs.puff(f.p(s + (hash(seed, i, 5) - 0.5) * 0.08, y + 0.04 - hash(seed, i, 8) * 0.08, d + 0.2), r * 0.7, { ...look, cards: 5, core: 0 });
    }
}

function hole(m: Mesher, f: Frame, s0: number, s1: number, y0: number, y1: number, cx: number, yb: number, yt: number, hw: number, type: Hole, L: Look, near: boolean, h: number): void {
    const { state, leaves, roller, drop, glow, h2 } = shutters(L, type, h);
    const ring = near && L.surround && type !== 'door' ? 0.1 : 0;
    const hh = Math.min((s1 - s0) / 2 - 0.01, near ? hw + ring : leaves && state === 'open' ? hw * 2 + 0.04 : hw);
    const paint = L.paint;
    m.wall(f, s0, cx - hh, y0, y1, 0, paint, KIND.plaster);
    m.wall(f, cx + hh, s1, y0, y1, 0, paint, KIND.plaster);
    m.wall(f, cx - hh, cx + hh, y0, yb, 0, paint, KIND.plaster);
    m.wall(f, cx - hh, cx + hh, yt + ring, y1, 0, paint, KIND.plaster);

    if (!near) {
        if (leaves && state === 'closed') return m.wall(f, cx - hw, cx + hw, yb, yt, 0, L.trim, KIND.wood);
        const cut = yt - (yt - yb) * drop;
        m.wall(f, cx - hw, cx + hw, cut, yt, 0, L.roll, KIND.sheet);
        m.wall(f, cx - hw, cx + hw, yb, cut, 0, blend(C.pane, C.frame, 0.12), GLASS, glow);
        if (type === 'door') m.wall(f, cx - hw, cx + hw, yb, yb + 0.9, 0, shade(L.trim, 0.7), KIND.wood);
        if (leaves && state === 'open' && hh > hw + 0.1) {
            m.wall(f, cx - hh, cx - hw, yb, yt, 0, L.trim, KIND.wood);
            m.wall(f, cx + hw, cx + hh, yb, yt, 0, L.trim, KIND.wood);
        }
        return;
    }

    const D = type === 'door' ? 0.28 : 0.16, out = ring ? 0.02 : 0, dark = shade(paint, 0.68), fw = 0.05;
    if (ring) {
        const trim = blend(paint, C.frame, 0.55);
        m.wall(f, cx - hh, cx - hw, yb, yt + ring, out, trim, KIND.plaster);
        m.wall(f, cx + hw, cx + hh, yb, yt + ring, out, trim, KIND.plaster);
        m.wall(f, cx - hw, cx + hw, yt, yt + ring, out, trim, KIND.plaster);
        m.face([f.p(cx - hh, yb, 0), f.p(cx - hh, yb, out), f.p(cx - hh, yt + ring, out), f.p(cx - hh, yt + ring, 0)], neg(f.u), trim, KIND.plaster);
        m.face([f.p(cx + hh, yb, 0), f.p(cx + hh, yb, out), f.p(cx + hh, yt + ring, out), f.p(cx + hh, yt + ring, 0)], f.u, trim, KIND.plaster);
        m.face([f.p(cx - hh, yt + ring, 0), f.p(cx + hh, yt + ring, 0), f.p(cx + hh, yt + ring, out), f.p(cx - hh, yt + ring, out)], UP, trim, KIND.plaster);
    }
    // Spallette, architrave e davanzale
    m.face([f.p(cx - hw, yb, out), f.p(cx - hw, yb, -D), f.p(cx - hw, yt, -D), f.p(cx - hw, yt, out)], f.u, dark, KIND.plaster);
    m.face([f.p(cx + hw, yb, out), f.p(cx + hw, yb, -D), f.p(cx + hw, yt, -D), f.p(cx + hw, yt, out)], neg(f.u), dark, KIND.plaster);
    m.face([f.p(cx - hw, yt, out), f.p(cx + hw, yt, out), f.p(cx + hw, yt, -D), f.p(cx - hw, yt, -D)], DOWN, shade(paint, 0.55), KIND.plaster);
    m.face([f.p(cx - hw, yb, out), f.p(cx + hw, yb, out), f.p(cx + hw, yb, -D), f.p(cx - hw, yb, -D)], UP, C.stone, KIND.concrete);
    if (type === 'window') m.box(f, cx - hh - 0.06, cx + hh + 0.06, yb - 0.06, yb, 0, 0.07, C.stone, KIND.concrete);

    if (leaves && state === 'closed') {
        m.wall(f, cx - hw, cx - 0.006, yb, yt, -0.03, L.trim, KIND.wood);
        m.wall(f, cx + 0.006, cx + hw, yb, yt, -0.03, L.trim, KIND.wood);
        for (const a of [cx - hw, cx + 0.006]) slats(m, f, a, a + hw - 0.006, yb, yt, -0.027, L.trim);
        return;
    }
    if (roller && drop >= 1) return m.wall(f, cx - hw, cx + hw, yb, yt, -D + 0.07, L.roll, KIND.sheet);
    // Telaio e vetri sullo stesso piano, senza sovrapposizioni
    const frame = type === 'door' ? shade(L.trim, 0.75) : C.frame, kind = type === 'door' ? KIND.wood : KIND.sheet;
    m.wall(f, cx - hw, cx + hw, yt - fw, yt, -D, frame, kind);
    m.wall(f, cx - hw, cx + hw, yb, yb + fw, -D, frame, kind);
    m.wall(f, cx - hw, cx - hw + fw, yb + fw, yt - fw, -D, frame, kind);
    m.wall(f, cx + hw - fw, cx + hw, yb + fw, yt - fw, -D, frame, kind);
    m.wall(f, cx - 0.025, cx + 0.025, yb + fw, yt - fw, -D, frame, kind);
    const sash = type === 'door' ? yb + 1 : yb + fw;
    if (type === 'door') {
        m.wall(f, cx - hw + fw, cx - 0.025, yb + fw, sash, -D, frame, kind);
        m.wall(f, cx + 0.025, cx + hw - fw, yb + fw, sash, -D, frame, kind);
    }
    m.wall(f, cx - hw + fw, cx - 0.025, sash, yt - fw, -D, C.pane, GLASS, glow);
    m.wall(f, cx + 0.025, cx + hw - fw, sash, yt - fw, -D, C.pane, GLASS, glow);
    if (roller) {
        const cut = yt - (yt - yb) * drop;
        m.wall(f, cx - hw, cx + hw, cut, yt, -D + 0.07, L.roll, KIND.sheet);
        m.flat(f, cx - hw, cx + hw, -D, -D + 0.07, cut, false, shade(L.roll, 0.6), KIND.sheet);
    }
    if (type === 'window' && (h * 31.7) % 1 < 0.42) flowerBox(m, f, cx - hw, cx + hw, yb - 0.02, 0.06, Math.floor(h * 1e5));
    if (!leaves) return;
    const tall = yt - yb;
    if (state === 'open') {
        for (const [a, b] of [[cx - hw * 2 - ring, cx - hw - ring], [cx + hw + ring, cx + hw * 2 + ring]] as const) {
            m.box(f, a, b, yb, yt, 0.02, 0.06, L.trim, KIND.wood, 'bt');
            slats(m, f, a, b, yb, yt, 0.062, L.trim);
        }
    } else {
        const a = 0.5 + h * 0.8;
        m.box(f.at(cx - hw, yb, out + 0.02).turned(a), 0, hw - 0.01, 0, tall, -0.02, 0.02, L.trim, KIND.wood, 'tl');
        m.box(f.at(cx + hw, yb, out + 0.02).turned(-a * (0.6 + h2)), -hw + 0.01, 0, 0, tall, -0.02, 0.02, L.trim, KIND.wood, 'tr');
    }
}

/** Arco a tutto sesto: portone di legno, bottega o portico, con la ghiera chiara attorno. */
function arch(m: Mesher, f: Frame, s0: number, s1: number, y0: number, y1: number, L: Look, near: boolean, fill: RGB, open = false): void {
    const cx = (s0 + s1) / 2, hw = Math.min(1.3, (s1 - s0) / 2 - 0.28), spring = y0 + Math.min(1.75, y1 - y0 - hw - 0.22), n = near ? 10 : 5, D = near ? (open ? 0.75 : 0.35) : 0;
    const ring = blend(L.paint, C.frame, 0.75), inner = shade(L.paint, 0.86), wide = 0.17;
    m.wall(f, s0, cx - hw, y0, y1, 0, L.paint, KIND.plaster);
    m.wall(f, cx + hw, s1, y0, y1, 0, L.paint, KIND.plaster);
    m.wall(f, cx - hw, cx + hw, y0, spring, -D, fill, open ? KIND.plaster : KIND.wood);
    if (near) {
        m.face([f.p(cx - hw, y0, 0), f.p(cx - hw, y0, -D), f.p(cx - hw, spring, -D), f.p(cx - hw, spring, 0)], f.u, inner, KIND.plaster);
        m.face([f.p(cx + hw, y0, 0), f.p(cx + hw, y0, -D), f.p(cx + hw, spring, -D), f.p(cx + hw, spring, 0)], neg(f.u), inner, KIND.plaster);
        for (const s of [cx - hw - wide, cx + hw]) m.box(f, s, s + wide, y0, spring, 0, 0.035, ring, KIND.plaster, 'bu');
        if (open) m.box(f, cx - 0.09, cx + 0.09, spring + hw * 0.35, spring + hw * 0.35 + 0.26, -0.5, -0.32, C.lamp, KIND.sheet, '', 1.7);
        else {
            m.wall(f, cx - 0.012, cx + 0.012, y0, spring + hw - 0.02, -D + 0.01, shade(fill, 0.5), KIND.wood);
            for (const s of [cx - hw * 0.5, cx + hw * 0.5]) for (const y of [y0 + 0.3, y0 + 1.15]) m.box(f, s - hw * 0.34, s + hw * 0.34, y, y + 0.68, -D, -D + 0.03, shade(fill, 1.1), KIND.wood);
        }
    }
    for (let i = 0; i < n; i++) {
        const a0 = Math.PI * (1 - i / n), a1 = Math.PI * (1 - (i + 1) / n), at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, spring + Math.sin(a) * r];
        const [x0, h0] = at(a0, hw), [x1, h1] = at(a1, hw);
        m.face([f.p(x0, h0, 0), f.p(x1, h1, 0), f.p(x1, y1, 0), f.p(x0, y1, 0)], f.n, L.paint, KIND.plaster);
        m.face([f.p(x0, spring, -D), f.p(x1, spring, -D), f.p(x1, h1, -D), f.p(x0, h0, -D)], f.n, fill, open ? KIND.plaster : KIND.wood);
        if (!near) continue;
        m.slope([f.p(x0, h0, 0), f.p(x1, h1, 0), f.p(x1, h1, -D), f.p(x0, h0, -D)], DOWN, inner, KIND.plaster);
        const [p0, q0] = at(a0, hw + wide), [p1, q1] = at(a1, hw + wide);
        m.face([f.p(x0, h0, 0.035), f.p(x1, h1, 0.035), f.p(p1, q1, 0.035), f.p(p0, q0, 0.035)], f.n, ring, KIND.plaster);
        m.slope([f.p(p0, q0, 0), f.p(p1, q1, 0), f.p(p1, q1, 0.035), f.p(p0, q0, 0.035)], UP, ring, KIND.plaster);
    }
}

/** Tenda da sole a righe, con la balza che pende. */
function awning(m: Mesher, f: Frame, s0: number, s1: number, y: number, out: number, drop: number, pair: readonly [RGB, RGB], near: boolean): void {
    const n = Math.max(3, Math.round((s1 - s0) / (near ? 0.34 : 0.8))), step = (s1 - s0) / n, low = y - drop;
    for (let i = 0; i < n; i++) {
        const a = s0 + i * step, b = a + step, c = pair[i % 2]!;
        m.slope([f.p(a, y, 0.02), f.p(b, y, 0.02), f.p(b, low, out), f.p(a, low, out)], UP, c, KIND.plaster);
        m.slope([f.p(a, y, 0.02), f.p(b, y, 0.02), f.p(b, low, out), f.p(a, low, out)], DOWN, shade(c, 0.78), KIND.plaster);
        if (!near) continue;
        const mid = (a + b) / 2, hem: P[] = [f.p(a, low, out), f.p(b, low, out), f.p(b, low - 0.13, out), f.p(mid, low - 0.21, out), f.p(a, low - 0.13, out)];
        m.face(hem, f.n, c, KIND.plaster);
        m.face(hem, neg(f.n), shade(c, 0.8), KIND.plaster);
    }
    if (near) for (const s of [s0 + 0.05, s1 - 0.05]) m.tube(f.p(s, low - 0.35, 0.03), f.p(s, low, out - 0.03), 0.014, 4, C.iron, KIND.sheet);
}

/** Le luci accese dalle case: si raccolgono mentre si costruiscono le facciate semplici, che coprono tutto il paese. */
let lit: Lamp[] | null = null;
const shine = (f: Frame, s: number, y: number, reach: number, power: number): void => {
    const p = f.p(s, y, 0.6);
    lit?.push({ x: p[0], y: p[1], z: p[2], reach, power });
};

/** Lanterna a muro: di notte è un punto caldo ad altezza di porta. */
function lantern(m: Mesher, f: Frame, s: number, y: number): void {
    shine(f, s, y, 5.5, 1.5);
    m.tube(f.p(s, y + 0.3, 0), f.p(s, y + 0.34, 0.24), 0.014, 4, C.iron, KIND.sheet);
    m.box(f, s - 0.075, s + 0.075, y, y + 0.24, 0.16, 0.31, C.lamp, KIND.sheet, '', 1.8);
    m.box(f, s - 0.1, s + 0.1, y + 0.24, y + 0.29, 0.13, 0.34, C.iron, KIND.sheet, '');
}

/** Bottega: vetrina di legno dipinto, tenda, insegna senza parole. */
function bottega(m: Mesher, f: Frame, w: number, low: number, y1: number, L: Look, near: boolean): void {
    const pair = AWNINGS[Math.floor(hash(L.seed, 71) * AWNINGS.length)]!, a = Math.max(0.6, w * 0.14), z = w - a, D = near ? 0.22 : 0, sill = 0.42, head = 2.5, wood = blend(L.trim, C.wood, 0.25);
    const n = Math.max(2, Math.round((z - a) / 1.5)), bay = (z - a) / n, door = Math.floor(hash(L.seed, 72) * n);
    m.wall(f, 0, a, low, y1, 0, L.paint, KIND.plaster);
    m.wall(f, z, w, low, y1, 0, L.paint, KIND.plaster);
    m.wall(f, a, z, head, y1, 0, L.paint, KIND.plaster);
    m.wall(f, a, z, low, 0.04, 0, C.stone, KIND.concrete);
    for (let i = 0; i < n; i++) {
        const s = a + i * bay, foot = i === door ? 0.12 : sill;
        m.wall(f, s, s + bay, 0.04, foot, -D, wood, KIND.wood);
        m.wall(f, s + 0.05, s + bay - 0.05, foot, head - 0.05, -D, blend(C.pane, C.lamp, 0.12), GLASS, 0.75);
        if (!near) continue;
        m.box(f, s - 0.04, s + 0.05, 0.04, head, -D, -D + 0.07, wood, KIND.wood, 'btu');
        m.box(f, s, s + bay, 1.95, 2.01, -D, -D + 0.05, wood, KIND.wood, 'blr');
    }
    if (near) {
        for (const [s, n2] of [[a, f.u], [z, neg(f.u)]] as const) m.face([f.p(s, 0.04, 0), f.p(s, 0.04, -D), f.p(s, head, -D), f.p(s, head, 0)], n2, wood, KIND.wood);
        m.flat(f, a, z, -D, 0, head, false, shade(wood, 0.7), KIND.wood);
        m.flat(f, a, z, -D, 0, 0.04, true, C.stone, KIND.concrete);
        m.box(f, a - 0.12, z + 0.12, head, head + 0.4, 0, 0.06, wood, KIND.wood);
        m.box(f, a + 0.1, z - 0.1, head + 0.08, head + 0.32, 0.06, 0.075, pair[1], KIND.plaster, 'b');
        lantern(m, f, a - 0.32, 2.05);
    }
    shine(f, w / 2, 1.6, 8, 1.7);
    awning(m, f, a - 0.15, z + 0.15, head - 0.02 + (near ? 0 : 0.1), 1.15, 0.42, pair, near);
}

/** Poggiolo: soletta di pietra, ringhiera di ferro, gerani e panni al sole. */
function balcony(m: Mesher, f: Frame, sa: number, sb: number, y: number, L: Look, near: boolean, seed: number): void {
    const deep = 0.95, long = sb - sa, front = f.at(sa, y, deep);
    m.box(f, sa, sb, y - 0.13, y, 0, deep, C.stone, KIND.concrete, near ? 'b' : 'bt');
    const petal = PETALS[seed % PETALS.length]!;
    if (!near) {
        // Da lontano: un velo scuro di ferro e la riga verde e fiorita dei vasi
        m.box(f, sa, sb, y, y + 0.72, deep - 0.03, deep, blend(C.iron, L.paint, 0.55), KIND.plaster, 'tulr');
        m.box(f, sa, sb, y + 0.7, y + 0.86, deep - 0.05, deep + 0.12, C.green, KIND.gravel, 'bu');
        m.box(f, sa + long * 0.1, sb - long * 0.1, y + 0.84, y + 0.98, deep, deep + 0.12, petal, KIND.gravel, 'bu');
        return;
    }
    for (const s of [sa + 0.2, sb - 0.2]) {
        m.face([f.p(s, y - 0.13, 0), f.p(s, y - 0.13, deep * 0.7), f.p(s, y - 0.5, 0)], f.u, C.stone, KIND.concrete);
        m.face([f.p(s, y - 0.13, 0), f.p(s, y - 0.13, deep * 0.7), f.p(s, y - 0.5, 0)], neg(f.u), C.stone, KIND.concrete);
    }
    for (const [g, l] of [[front, long], [f.at(sa, y, 0).turned(Math.PI / 2), deep], [f.at(sb, y, deep).turned(-Math.PI / 2), deep]] as const) {
        m.box(g, 0, l, 0.94, 0.98, -0.04, 0, C.iron, KIND.sheet, '');
        m.box(g, 0, l, 0.07, 0.1, -0.035, -0.005, C.iron, KIND.sheet, '');
        for (let i = 0, n = Math.max(2, Math.round(l / 0.14)); i <= n; i++) m.tube(g.p((i / n) * l, 0, -0.02), g.p((i / n) * l, 0.95, -0.02), 0.009, 3, C.iron, KIND.sheet);
    }
    if (hash(seed, 1) < 0.28) {
        // Panni stesi sui fili fuori dalla ringhiera
        for (const s of [0.25, long - 0.25]) m.tube(front.p(s, 0.96, 0), front.p(s, 0.98, 0.42), 0.012, 3, C.iron, KIND.sheet);
        for (const d of [0.2, 0.4]) m.tube(front.p(0.25, 0.98, d), front.p(long - 0.25, 0.98, d), 0.004, 3, C.frame, KIND.sheet);
        for (let s = 0.4, i = 0; s < long - 0.8; i++) {
            const wide = 0.3 + hash(seed, 2, i) * 0.5, drop = 0.35 + hash(seed, 3, i) * 0.5, d = i % 2 ? 0.4 : 0.2, tint = CLOTHES[Math.floor(hash(seed, 4, i) * CLOTHES.length)]!, sag = hash(seed, 5, i) * 0.05;
            const cloth = [front.p(s, 0.98, d), front.p(s + wide, 0.98, d), front.p(s + wide, 0.98 - drop, d + sag), front.p(s, 0.98 - drop, d + sag)];
            m.face(cloth, front.n, tint, KIND.plaster);
            m.face(cloth, neg(front.n), shade(tint, 0.85), KIND.plaster);
            s += wide + 0.08 + hash(seed, 6, i) * 0.4;
        }
    } else for (let s = 0.15, i = 0; s < long - 0.6; s += 0.78, i++) flowerBox(m, front, s, s + 0.66, 0.72, 0.01, seed * 7 + i);
}

/** Una facciata di casa: zoccolo di pietra, piano terra secondo il mestiere, finestre con le persiane, poggioli fioriti. */
function homeWall(m: Mesher, f: Frame, w: number, low: number, L: Look, near: boolean, ground: Ground): void {
    const cols = w >= 2.1 ? Math.max(1, Math.round((w - 0.3) / L.pitch)) : 0, pitch = cols ? w / cols : w, zd = near ? 0.03 : 0, top0 = L.base + L.storey;
    const solid = ground === 'shop' && w > 4 && L.rows > 0, arcs = ground === 'arcade' || ground === 'gate';
    const door = ground === 'door' && cols > 0 ? Math.floor(cols / 2) : -1, dc = (door + 0.5) * pitch, dw = 0.58, gate = ground === 'gate' ? Math.floor(cols / 2) : -1;
    if (solid) bottega(m, f, w, low, top0, L, near);
    else if (arcs && cols > 0) m.wall(f, 0, w, low, 0.03, 0, C.stone, KIND.concrete);
    else if (door >= 0) {
        m.wall(f, 0, dc - dw, low, L.base, zd, C.stone, KIND.concrete);
        m.wall(f, dc + dw, w, low, L.base, zd, C.stone, KIND.concrete);
        m.wall(f, dc - dw, dc + dw, low, 0.08, 0, C.stone, KIND.concrete);
        if (near) {
            for (const [a, b] of [[0, dc - dw], [dc + dw, w]] as const) m.flat(f, a, b, 0, zd, L.base, true, C.stone, KIND.concrete);
            m.box(f, dc - 0.85, dc + 0.85, low, 0.07, 0, 0.36, C.stone, KIND.concrete);
            lantern(m, f, dc + dw + 0.34, 2.0);
            awning(m, f, dc - 0.85, dc + 0.85, 2.75, 0.75, 0.3, AWNINGS[L.seed % AWNINGS.length]!, near);
        } else shine(f, dc, 2, 6, 1.5);
    } else {
        m.wall(f, 0, w, low, L.base, zd, C.stone, KIND.concrete);
        if (near) m.flat(f, 0, w, 0, zd, L.base, true, C.stone, KIND.concrete);
    }

    // Poggioli: uno o due per casa, dove la facciata è larga abbastanza
    const wants = L.rows > 1 && cols > 1 && w > 5.5 && L.rail !== 'solid', b0 = Math.floor((cols - 1) * (0.2 + 0.5 * hash(L.seed, 98))), b1 = Math.min(cols - 1, b0 + (hash(L.seed, 97) < 0.55 ? 1 : 0));
    const has = (r: number): boolean => wants && r > 0 && (r === 1 ? hash(L.seed, 95) < 0.75 : hash(L.seed, 94, r) < 0.4);

    for (let r = solid ? 1 : 0; r < L.rows; r++) {
        const y0 = L.base + r * L.storey, y1 = y0 + L.storey, sill = y0 + 0.8, yt = y0 + Math.min(2.35, L.storey - 0.5);
        if (!cols) m.wall(f, 0, w, r ? y0 : Math.min(y0, L.base), y1, 0, L.paint, KIND.plaster);
        // Da lontano le celle normali di un piano si fondono in tre strisce
        let run = -1, edgeAt = 0;
        const close = (to: number): void => {
            if (run < 0) return;
            m.wall(f, edgeAt, to, sill, yt, 0, L.paint, KIND.plaster);
            m.wall(f, run, to, y0, sill, 0, L.paint, KIND.plaster);
            m.wall(f, run, to, yt, y1, 0, L.paint, KIND.plaster);
            run = -1;
        };
        for (let c = 0; c < cols; c++) {
            const s0 = c * pitch, s1 = s0 + pitch, cx = (s0 + s1) / 2, h = hash(L.seed, r, c, 5), out = has(r) && c >= b0 && c <= b1, vault = r === 0 && (ground === 'arcade' || c === gate) && pitch > 2;
            const special = (r === 0 && (c === door || arcs)) || out;
            if (!near && !special) {
                if (run < 0) run = edgeAt = s0;
                const [from, to] = farWindow(m, f, cx, sill, yt, 0.5, pitch / 2 - 0.01, L, h);
                m.wall(f, edgeAt, from, sill, yt, 0, L.paint, KIND.plaster);
                edgeAt = to;
                continue;
            }
            close(s0);
            if (vault) arch(m, f, s0, s1, 0.03, y1, L, near, ground === 'arcade' ? shade(blend(L.paint, C.lamp, 0.2), 0.62) : blend(L.trim, C.wood, 0.6), ground === 'arcade');
            else if (r === 0 && c === door) hole(m, f, s0, s1, y0, y1, cx, 0.08, yt + 0.05, dw, 'door', L, near, h);
            else {
                if (r === 0 && arcs) m.wall(f, s0, s1, 0.03, y0, 0, L.paint, KIND.plaster);
                hole(m, f, s0, s1, y0, y1, cx, out ? y0 + 0.02 : sill, yt, 0.5, out ? 'french' : 'window', L, near, h);
            }
        }
        close(w);
        if (has(r) && cols) balcony(m, f, b0 * pitch + 0.15, (b1 + 1) * pitch - 0.15, y0, L, near, L.seed * 13 + r * 17);
        if (r === 1 && near) m.box(f, 0, w, y0 - 0.1, y0 + 0.04, 0, 0.04, blend(L.paint, C.frame, 0.8), KIND.plaster, 'blr');
    }
    // Fascia chiara sotto la gronda
    const from = L.base + L.rows * L.storey;
    m.wall(f, 0, w, from, L.top, 0, L.paint, KIND.plaster);
    if (near) {
        m.box(f, 0, w, L.top - 0.24, L.top - 0.06, 0, 0.07, blend(L.paint, C.frame, 0.8), KIND.plaster, 'blr');
        vents(m, f, w, L, door >= 0 ? dc : -9, solid || arcs);
    }
}

/** Ciò che una gatta vede passando rasente al muro: le bocche d'aria delle cantine e il pluviale di rame. */
function vents(m: Mesher, f: Frame, w: number, L: Look, door: number, busy: boolean): void {
    if (w > 4) {
        const s = w - 0.16;
        m.tube(f.p(s, L.top - 0.1, 0.08), f.p(s, 0.3, 0.08), 0.04, 5, C.copper, KIND.sheet);
        m.tube(f.p(s, 0.3, 0.08), f.p(s, 0.12, 0.24), 0.04, 5, C.copper, KIND.sheet);
    }
    if (busy) return;
    for (let i = 0, n = Math.floor(w / 5); i < n; i++) {
        const s = ((i + 0.3 + hash(L.seed, i, 201) * 0.4) * w) / n;
        if (s < 0.5 || s > w - 0.5 || Math.abs(s - door) < 1.3 || hash(L.seed, i, 210) < 0.4) continue;
        m.box(f, s - 0.17, s + 0.17, 0.12, 0.32, 0.03, 0.045, C.dim, KIND.sheet);
        for (const y of [0.16, 0.21, 0.26]) m.box(f, s - 0.15, s + 0.15, y, y + 0.02, 0.045, 0.058, C.copper, KIND.sheet, 'b');
    }
}

/** Quanti piani: la città vera ha palazzi alti, questa è un paese dove il cielo resta grande. */
const floors = (b: Building): number => {
    if (b.use === 'barracks' || b.use === 'public' || b.use === 'farm') return 2;
    if (b.use === 'shop' || b.use === 'shed') return 1;
    const n = Math.round(b.n ?? b.h / 3.1);
    return n >= 5 ? 4 : n >= 3 ? 3 : Math.max(1, n);
};

/** Com'è fatta una casa della fila: tinta, persiane, piani, che cosa c'è a pianterreno. */
function dress(b: Building, key: number, fixed = false): Look {
    const seed = Math.floor(hash(b.id, key, 7) * 1e6), k = (i: number): number => hash(seed, i), pick = <T,>(list: T[], i: number): T => list[Math.floor(k(i) * list.length)]!;
    const grand = b.use === 'barracks' || b.use === 'public', base = 0.42, storey = grand ? 3.7 : b.use === 'shop' ? 3.3 : 2.95, most = floors(b);
    const rows = fixed ? most : b.use === 'shop' ? (k(9) < 0.5 ? 2 : 1) : Math.max(Math.min(2, most), most - (k(9) < 0.4 ? 1 : 0) - (k(9) < 0.08 ? 1 : 0));
    return {
        seed, base, storey, rows, top: base + rows * storey + 0.38 + k(10) * 0.25, pitch: grand ? 3.3 : 2.55 + k(11) * 0.4,
        // Le caserme diventano palazzi porticati: giallo Piemonte, una tinta sola
        paint: grand ? rgb(hash(b.id, 3) < 0.5 ? '#f0cd86' : '#eec3a0') : b.use === 'farm' ? rgb('#e6bd8c') : b.use === 'shed' ? pick(['#e2b089', '#ead0a2', '#d99a78'].map(rgb), 1) : pick(PLASTERS, 1),
        trim: b.use === 'farm' ? rgb('#7a9468') : pick(SHUTTERS, 2), roll: C.frame, shutter: b.use === 'shed' ? 'none' : 'leaves', surround: true,
        rail: grand || b.use === 'shed' ? 'solid' : 'bars', lit: b.use !== 'shed',
        ground: grand || b.use === 'farm' ? 'arcade' : b.use === 'shed' ? 'gate' : b.use === 'shop' ? 'shop' : b.use === 'house' ? 'door' : k(12) < 0.34 ? 'shop' : k(12) < 0.55 ? 'gate' : k(12) < 0.68 ? 'arcade' : 'door',
    };
}

/** L'altro lato della casa: niente botteghe, una porta o solo finestre. */
const rear = (L: Look): Ground => (L.ground === 'arcade' ? 'arcade' : hash(L.seed, 13) < 0.45 ? 'door' : hash(L.seed, 13) < 0.6 ? 'shop' : 'windows');

const tileOf = (seed: number): RGB => [C.tile, C.tileOld, C.tilePale][Math.floor(hash(seed, 21) * 3)]!;

function chimney(m: Mesher, g: Frame, paint: RGB, tile: RGB): void {
    m.box(g, -0.26, 0.26, 0, 1.2, -0.21, 0.21, paint, KIND.plaster, 'u');
    m.box(g, -0.33, 0.33, 1.2, 1.27, -0.28, 0.28, C.frame, KIND.concrete, '');
    for (const s of [-0.2, 0, 0.2]) m.box(g, s - 0.05, s + 0.05, 1.27, 1.45, -0.16, 0.16, paint, KIND.plaster, 'tu');
    m.box(g, -0.34, 0.34, 1.45, 1.53, -0.28, 0.28, tile, KIND.tile, '');
}

const PITCH = 0.42, OVER = 0.6, THICK = 0.11;

/** Una falda di coppi lungo una facciata: gronda, sottogronda di legno, grondaia di rame. */
function slope(m: Mesher, f: Frame, s0: number, s1: number, y: number, run: number, tile: RGB, near: boolean): void {
    const low = y - OVER * PITCH, high = y + run * PITCH;
    m.slope([f.p(s0, low, OVER), f.p(s1, low, OVER), f.p(s1, high, -run), f.p(s0, high, -run)], UP, tile, KIND.tile);
    m.face([f.p(s0, low - THICK, OVER), f.p(s1, low - THICK, OVER), f.p(s1, low, OVER), f.p(s0, low, OVER)], f.n, near ? shade(tile, 0.85) : tile, KIND.tile);
    m.slope([f.p(s0, low - THICK, OVER), f.p(s1, low - THICK, OVER), f.p(s1, y - THICK, 0), f.p(s0, y - THICK, 0)], DOWN, C.wood, KIND.wood);
    if (!near) return;
    m.tube(f.p(s0, low - 0.05, OVER + 0.04), f.p(s1, low - 0.05, OVER + 0.04), 0.055, 5, C.copper, KIND.sheet);
    for (let s = s0 + 0.35; s < s1 - 0.1; s += 0.75) m.box(f, s - 0.045, s + 0.045, low - THICK - 0.06, y - THICK - 0.04, 0, OVER - 0.08, C.woodDark, KIND.wood, 'bt');
}

/** Una fila di case sotto un tetto a due falde spezzato: ogni casa ha la sua altezza. */
function row(m: Mesher, b: Building, ring: [number, number][], base: number, low: number, near: boolean): void {
    const span = (i: number): number => Math.hypot(ring[(i + 1) % 4]![0] - ring[i]![0], ring[(i + 1) % 4]![1] - ring[i]![1]), turn = span(0) >= span(1) ? 0 : 1, c = [0, 1, 2, 3].map((i) => ring[(i + turn) % 4]!);
    const long = Math.max(span(0), span(1)), deep = Math.min(span(0), span(1)), side = (i: number, w: number): Frame => new Frame(c[i]![0], base, c[i]![1], (c[(i + 1) % 4]![0] - c[i]![0]) / w, (c[(i + 1) % 4]![1] - c[i]![1]) / w);
    const f = side(0, long), back = side(2, long), cuts = fronts(b, 0, long), houses = cuts.slice(1).map((_, k) => dress(b, b.use === 'barracks' ? 0 : k, b.use === 'barracks')), run = Math.min(deep / 2, 5.2);
    for (const [k, L] of houses.entries()) {
        const s0 = cuts[k]!, s1 = cuts[k + 1]!, w = s1 - s0, tile = tileOf(L.seed), peak = L.top + run * PITCH, last = k === houses.length - 1;
        homeWall(m, f.at(s0, 0, 0), w, low - base, L, near, L.ground);
        homeWall(m, back.at(long - s1, 0, 0), w, low - base, L, near, rear(L));
        if (k === 0) homeWall(m, side(3, deep), deep, low - base, L, near, L.ground === 'arcade' ? 'arcade' : 'windows');
        if (last) homeWall(m, side(1, deep), deep, low - base, L, near, L.ground === 'arcade' ? 'arcade' : 'windows');
        const a = s0 - (k === 0 ? 0.3 : 0), z = s1 + (last ? 0.3 : 0);
        slope(m, f, a, z, L.top, run, tile, near);
        slope(m, back, long - z, long - a, L.top, run, tile, near);
        if (deep / 2 > run + 0.01) m.face([f.p(a, peak, -run), f.p(z, peak, -run), f.p(z, peak, run - deep), f.p(a, peak, run - deep)], UP, tile, KIND.tile);
        else if (near) m.tube(f.p(a, peak + 0.02, -run), f.p(z, peak + 0.02, -run), 0.1, 6, shade(tile, 1.1), KIND.tile);
        // Timpani in testa e muri che spuntano dalla casa vicina più bassa
        for (const [s, next, out] of [[s0, houses[k - 1], neg(f.u)], [s1, houses[k + 1], f.u]] as const) {
            const foot = next ? next.top : L.top;
            if (next && foot >= L.top) continue;
            m.face([f.p(s, L.top, 0), f.p(s, peak, -run), f.p(s, peak, run - deep), f.p(s, L.top, -deep)], out, L.paint, KIND.plaster);
            if (next) m.face([f.p(s, foot, 0), f.p(s, L.top, 0), f.p(s, L.top, -deep), f.p(s, foot, -deep)], out, L.paint, KIND.plaster);
            const edge = [f.p(s, L.top - OVER * PITCH, OVER), f.p(s, peak, -run), f.p(s, peak - 0.16, -run), f.p(s, L.top - OVER * PITCH - 0.16, OVER)].map((p) => [p[0] + out[0] * 0.3, p[1], p[2] + out[2] * 0.3] as P);
            if (!next) m.face(edge, out, shade(tile, 0.85), KIND.tile);
        }
        if (hash(L.seed, 22) < 0.7) {
            const t = run * (0.3 + hash(L.seed, 24) * 0.4), g = f.at(s0 + w * (0.25 + hash(L.seed, 23) * 0.5), L.top + t * PITCH - 0.25, -t);
            chimney(m, g, L.paint, tile);
        }
    }
}

/** Sposta un contorno in fuori (o in dentro, se negativo) tenendo gli spigoli. */
function offset(ring: [number, number][], d: number): [number, number][] {
    const n = ring.length, normal = (i: number): [number, number] => {
        const [ax, az] = ring[(i + n) % n]!, [bx, bz] = ring[(i + 1) % n]!, l = Math.hypot(bx - ax, bz - az) || 1;
        return [(bz - az) / l, -(bx - ax) / l];
    };
    return ring.map(([x, z], i) => {
        const p = normal(i - 1), q = normal(i), k = d / Math.max(0.35, 1 + p[0] * q[0] + p[1] * q[1]);
        return [x + (p[0] + q[0]) * k, z + (p[1] + q[1]) * k];
    });
}

/** Tetto di coppi che gira attorno a una pianta qualunque: da terra si vede solo la falda. */
function skirt(m: Mesher, ring: [number, number][], y: number, inset: number, tile: RGB, near: boolean, base: number): void {
    const out = offset(ring, OVER), deep = offset(ring, -inset), low = y - OVER * PITCH, high = y + inset * PITCH, n = ring.length;
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, [ax, az] = out[i]!, [bx, bz] = out[j]!, [cx, cz] = deep[j]!, [dx, dz] = deep[i]!, w = Math.hypot(ring[j]![0] - ring[i]![0], ring[j]![1] - ring[i]![1]);
        if (w < 0.05) continue;
        const f = new Frame(ring[i]![0], base, ring[i]![1], (ring[j]![0] - ring[i]![0]) / w, (ring[j]![1] - ring[i]![1]) / w);
        m.slope([[ax, base + low, az], [bx, base + low, bz], [cx, base + high, cz], [dx, base + high, dz]], UP, tile, KIND.tile);
        m.face([[ax, base + low - THICK, az], [bx, base + low - THICK, bz], [bx, base + low, bz], [ax, base + low, az]], f.n, shade(tile, 0.85), KIND.tile);
        m.slope([[ax, base + low - THICK, az], [bx, base + low - THICK, bz], [ring[j]![0], base + y - THICK, ring[j]![1]], [ring[i]![0], base + y - THICK, ring[i]![1]]], DOWN, C.wood, KIND.wood);
        if (!near) continue;
        m.tube([ax, base + low - 0.05, az], [bx, base + low - 0.05, bz], 0.055, 5, C.copper, KIND.sheet);
        for (let s = 0.4; s < w - 0.2; s += 0.75) m.box(f, s - 0.045, s + 0.045, low - THICK - 0.06, y - THICK - 0.04, 0, OVER - 0.08, C.woodDark, KIND.wood, 'bt');
    }
    lid(m, deep, base + high, tile);
}

/** Coperchio in cima alla falda. */
function lid(m: Mesher, ring: [number, number][], y: number, colour: RGB): void {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    for (const [i, p] of ring.entries()) {
        const q = ring[(i + 1) % ring.length]!;
        m.face([[p[0], y, p[1]], [q[0], y, q[1]], [cx, y, cz]], UP, colour, KIND.tile);
    }
}

/** Isolato dalla pianta articolata: stessa altezza tutto attorno, ma a ogni tratto cambia casa. */
function block(m: Mesher, b: Building, ring: [number, number][], base: number, low: number, near: boolean): void {
    const top = dress(b, 0, true).top;
    for (const [i, [ax, az]] of ring.entries()) {
        const [bx, bz] = ring[(i + 1) % ring.length]!, w = Math.hypot(bx - ax, bz - az);
        if (w < 0.05) continue;
        const f = new Frame(ax, base, az, (bx - ax) / w, (bz - az) / w), cuts = w > 6 ? fronts(b, i, w) : [0, w];
        for (let k = 0; k + 1 < cuts.length; k++) {
            const L = { ...dress(b, b.use === 'barracks' ? 0 : i * 16 + k, true), top };
            homeWall(m, f.at(cuts[k]!, 0, 0), cuts[k + 1]! - cuts[k]!, low - base, L, near, w > 6 ? L.ground : 'windows');
        }
    }
    skirt(m, ring, top, 1.3, tileOf(b.id), near, base);
}

/** I supermercati sono mercati di paese: intonaco chiaro, archi ciechi, tende con i colori dell'insegna. */
interface MarketLook {
    paint: RGB;
    awning: [RGB, RGB];
    wood: RGB;
}

const MARKETS: Record<Sign, MarketLook> = {
    lidol: { paint: rgb('#f3dfae'), awning: [rgb('#3f74b8'), rgb('#f8d565')], wood: rgb('#4a78a8') },
    insieme: { paint: rgb('#f0c9a4'), awning: [rgb('#d65f4c'), rgb('#fbf1dc')], wood: rgb('#5d8a68') },
    eurotrottola: { paint: rgb('#f4ead2'), awning: [rgb('#4a86bf'), rgb('#fbf4e4')], wood: rgb('#c98a3c') },
    mcmicio: { paint: rgb('#e9a684'), awning: [rgb('#c9473a'), rgb('#f7c74e')], wood: rgb('#8a4a34') },
};
/** Altezza dei muri dei mercati e del frontone con l'insegna. */
const WALL = 4.7, CREST = 2.75;

/** Un tratto di muro del mercato: lesene, archi ciechi, qualche finestra tonda in alto. */
function bays(m: Mesher, f: Frame, s0: number, s1: number, low: number, K: MarketLook, near: boolean, id: number): void {
    const w = s1 - s0, n = Math.max(1, Math.round(w / 4.4)), pw = w / n, light = blend(K.paint, C.frame, 0.8), zd = near ? 0.05 : 0;
    if (w < 0.05) return;
    m.wall(f, s0, s1, low, 0.5, zd, C.stone, KIND.concrete);
    m.wall(f, s0, s1, 0.5, WALL, 0, K.paint, KIND.plaster);
    if (near) m.flat(f, s0, s1, 0, zd, 0.5, true, C.stone, KIND.concrete);
    if (w < 2.4) return;
    for (let i = 0; i <= n; i++) {
        const s = Math.min(s1 - 0.21, Math.max(s0 + 0.21, s0 + i * pw));
        m.box(f, s - 0.21, s + 0.21, low, WALL - 0.34, 0, near ? 0.12 : 0.05, light, KIND.plaster, 'but');
        if (near) m.box(f, s - 0.28, s + 0.28, WALL - 0.5, WALL - 0.34, 0, 0.17, light, KIND.plaster, 'b');
    }
    for (const { s: cx, hw, k } of blinds(id, s0, s1)) {
        // Arco cieco: ghiera chiara, dentro una tinta più calda; alcuni hanno la lunetta di vetro, altri li copre un rampicante
        const spring = 2.45, steps = near ? 10 : 6, d = near ? 0.02 : 0.012;
        const inside = blend(K.paint, C.clay, 0.16), arc: P[] = [], rim: [number, number][] = [];
        for (let a = 0; a <= steps; a++) {
            const t = Math.PI * (1 - a / steps);
            arc.push(f.p(cx + Math.cos(t) * hw, spring + Math.sin(t) * hw, d));
            rim.push([Math.cos(t), Math.sin(t)]);
        }
        m.wall(f, cx - hw, cx + hw, 0.5, spring, d, inside, KIND.plaster);
        m.face(arc, f.n, k < 0.4 ? blend(C.pane, C.lamp, 0.1) : inside, k < 0.4 ? GLASS : KIND.plaster, k < 0.4 ? 0.7 : 0);
        if (near) {
            for (let a = 0; a < steps; a++) {
                const [p0, q0] = rim[a]!, [p1, q1] = rim[a + 1]!, r = hw + 0.16;
                m.face([f.p(cx + p0 * hw, spring + q0 * hw, 0.06), f.p(cx + p1 * hw, spring + q1 * hw, 0.06), f.p(cx + p1 * r, spring + q1 * r, 0.06), f.p(cx + p0 * r, spring + q0 * r, 0.06)], f.n, light, KIND.plaster);
            }
            for (const s of [cx - hw - 0.16, cx + hw]) m.box(f, s, s + 0.16, 0.5, spring, 0, 0.06, light, KIND.plaster, 'but');
            if (k < 0.4) {
                m.box(f, cx - hw, cx + hw, spring - 0.05, spring + 0.03, d, 0.08, C.frame, KIND.wood);
                for (const t of [0.25, 0.5, 0.75]) m.tube(f.p(cx, spring, 0.04), f.p(cx + Math.cos(Math.PI * t) * hw, spring + Math.sin(Math.PI * t) * hw, 0.04), 0.02, 4, C.frame, KIND.wood);
            }
        } else m.box(f, cx - hw, cx + hw, spring - 0.05, spring + 0.03, d, 0.04, light, KIND.plaster);
    }
    m.box(f, s0, s1, WALL - 0.34, WALL - 0.1, 0, 0.14, light, KIND.plaster, 'blr');
}

function backDoor(m: Mesher, f: Frame, s: number, low: number, near: boolean, paint: RGB): void {
    m.box(f, s - 0.6, s + 0.6, 0.14, 2.3, 0, 0.05, C.frame, KIND.wood);
    m.box(f, s - 0.48, s + 0.48, 0.14, 2.18, 0.05, 0.075, paint, KIND.wood, 'bu');
    m.box(f, s - 0.75, s + 0.75, low, 0.14, 0, 0.55, C.stone, KIND.concrete);
    if (near) {
        m.box(f, s + 0.3, s + 0.42, 1.1, 1.14, 0.075, 0.14, C.copper, KIND.sheet);
        for (const y of [0.4, 1.35]) m.box(f, s - 0.34, s + 0.34, y, y + 0.65, 0.075, 0.09, shade(paint, 1.12), KIND.wood, 'b');
    }
    lantern(m, f, s, 2.45);
}

/** Portone di carico con banchina, paracolpi e gradini: le misure sono le stesse dei collisori. */
function loadingBay(m: Mesher, f: Frame, s: number, low: number, near: boolean, K: MarketLook): void {
    m.box(f, s - 1.6, s + 1.6, 1.1, 4.1, 0, 0.06, K.wood, KIND.wood);
    if (near) for (let y = 1.6; y < 4; y += 0.5) m.wall(f, s - 1.6, s + 1.6, y, y + 0.03, 0.065, shade(K.wood, 0.6), KIND.wood);
    for (const [a, z] of [[s - 1.95, s - 1.6], [s + 1.6, s + 1.95]] as const) m.box(f, a, z, 1.1, 4.1, 0, 0.5, C.frame, KIND.plaster);
    awning(m, f, s - 2.3, s + 2.3, 4.5, 1.5, 0.45, K.awning, near);
    m.box(f, s - 2.6, s + 2.6, low, 1.1, 0, 2.2, C.stone, KIND.concrete, 'bu');
    for (const k of [-1.3, 1.3]) m.box(f, s + k - 0.14, s + k + 0.14, 0.55, 1.05, 2.2, 2.32, C.rubber, KIND.asphalt);
    for (let j = 0; j < 3; j++) m.box(f, s + 2.6, s + 2.6 + (3 - j) * 0.4, low, (j + 1) * 0.275, 0, 1, C.stone, KIND.concrete, 'bul');
    backDoor(m, f, s + 4.6, low, near, K.wood);
}

/** Ingresso dei mercati: vetrata arretrata, grande tenda a righe su pali, frontone curvo con l'insegna. */
function shopFront(m: Mesher, f: Frame, e: Entrance, low: number, K: MarketLook, near: boolean, id: number): void {
    const { from, to, deep } = e, head = 3.2, floor = 0.11, light = blend(K.paint, C.frame, 0.8);
    bays(m, f, 0, from, low, K, near, id);
    bays(m, f, to, e.long, low, K, near, id + 1);
    m.wall(f, from, to, head, WALL, 0, K.paint, KIND.plaster);
    m.face([f.p(from, low, 0), f.p(from, low, -deep), f.p(from, head, -deep), f.p(from, head, 0)], f.u, shade(K.paint, 0.92), KIND.plaster);
    m.face([f.p(to, low, 0), f.p(to, low, -deep), f.p(to, head, -deep), f.p(to, head, 0)], neg(f.u), shade(K.paint, 0.92), KIND.plaster);
    m.flat(f, from, to, -deep, 0, head, false, light, KIND.plaster);
    m.box(f, from, to, low, floor, -deep, 0, C.paving, KIND.paving, 'bu');
    // Vetrata con telaio di legno dipinto: arriva quasi a terra, così una gattina ci vede dentro, e ci si vede
    const n = Math.round((to - from) / 1.25), bay = (to - from) / n, mid = Math.floor(n / 2);
    for (let i = 0; i <= n; i++) {
        const s = from + i * bay, door = Math.abs(i - mid) <= 1;
        m.box(f, s - 0.045, s + 0.045, floor, head, -deep, -deep + (door ? 0.14 : 0.1), K.wood, KIND.wood, 'btu');
    }
    m.box(f, from, to, 2.32, 2.41, -deep, -deep + 0.1, K.wood, KIND.wood, 'b');
    m.box(f, from, from + (mid - 1) * bay, floor, floor + 0.07, -deep, -deep + 0.08, K.wood, KIND.wood, 'bu');
    m.box(f, from + (mid + 1) * bay, to, floor, floor + 0.07, -deep, -deep + 0.08, K.wood, KIND.wood, 'bu');
    m.box(f, from + (mid - 1) * bay, from + (mid + 1) * bay, 2.41, 2.62, -deep, -deep + 0.22, light, KIND.wood, 'b');
    m.flat(f, from + (mid - 1) * bay + 0.1, from + (mid + 1) * bay - 0.1, -deep + 0.25, -0.1, floor + 0.012, true, rgb('#a5694a'), KIND.asphalt);
    shine(f, (from + to) / 2, 1.8, 17, 2.6);
    // Tenda su pali bianchi, dove stanno i collisori
    const a = from - 0.9, z = to + 0.9, out = 2.4;
    awning(m, f, a, z, head + 0.55, out, 0.75, K.awning, near);
    m.tube(f.p(a, head - 0.22, out), f.p(z, head - 0.22, out), 0.035, 6, C.frame, KIND.wood);
    for (const s of [from - 0.6, to + 0.6]) {
        m.tube(f.p(s, floor, 2.1), f.p(s, head - 0.12, 2.1), 0.07, 8, C.frame, KIND.wood);
        m.box(f, s - 0.15, s + 0.15, low, floor + 0.1, 1.95, 2.25, C.stone, KIND.concrete, 'u');
    }
    if (near) for (let i = 1; i < n; i += 2) lantern(m, f.at(0, 0, 0.02), from + i * bay, head + 0.72);
    // Frontone: sale dalla gronda con due volute e una cima tonda
    const c = (from + to) / 2, hw = signWidth(e) / 2 + 0.55, d = OVER + 0.08, y0 = WALL - 0.42, crown: [number, number][] = [[-hw, y0], [-hw, WALL + 1.25]];
    for (let i = 0; i <= 12; i++) {
        const t = Math.PI * (1 - i / 12);
        crown.push([Math.cos(t) * hw * 0.93, WALL + 1.6 + Math.sin(t) * (CREST - 1.6)]);
    }
    crown.push([hw, WALL + 1.25], [hw, y0]);
    m.face(crown.map(([s, y]) => f.p(c + s, y, d)), f.n, light, KIND.plaster);
    m.face(crown.map(([s, y]) => f.p(c + s, y, d - 0.5)), neg(f.n), K.paint, KIND.plaster);
    for (let i = 0; i + 1 < crown.length; i++) {
        const [s, y] = crown[i]!, [p, q] = crown[i + 1]!;
        m.slope([f.p(c + s, y, d - 0.5), f.p(c + s, y, d + 0.08), f.p(c + p, q, d + 0.08), f.p(c + p, q, d - 0.5)], [f.ux * (s + p), Math.max(0.1, y + q - 2 * WALL), f.uz * (s + p)], i ? C.tile : light, i ? KIND.tile : KIND.plaster);
    }
    m.flat(f, c - hw, c + hw, 0, d, y0, false, light, KIND.plaster);
}

const signWidth = (e: Entrance): number => Math.min(6, e.to - e.from + 0.4);

function market(m: Mesher, b: Building, ring: [number, number][], base: number, low: number, near: boolean): void {
    const K = MARKETS[b.sign!], e = entrance(b)!, bay = dock(b);
    for (const [i, [ax, az]] of ring.entries()) {
        const [bx, bz] = ring[(i + 1) % ring.length]!, w = Math.hypot(bx - ax, bz - az);
        if (w < 0.05) continue;
        const f = new Frame(ax, base, az, (bx - ax) / w, (bz - az) / w);
        if (Math.hypot(ax - e.ax, az - e.az) < 0.02) {
            shopFront(m, f, e, low - base, K, near, b.id);
            continue;
        }
        bays(m, f, 0, w, low - base, K, near, b.id + i);
        if (bay && bay.edge === i) loadingBay(m, f, bay.s, low - base, near, K);
        else if (w > 16) backDoor(m, f, w * (0.3 + 0.4 * hash(b.id, i, 31)), low - base, near, K.wood);
    }
    skirt(m, ring, WALL, 3, tileOf(b.id), near, base);
}

/** Tettoia di legno coperta di coppi. */
function canopy(m: Mesher, b: Building, ring: [number, number][], base: number, near: boolean): void {
    const y = Math.min(b.h, 3.9);
    skirt(m, ring, y, 1.6, C.tile, near, base);
    m.face(offset(ring, -0.05).map(([x, z]) => [x, base + y - 0.12, z] as P), DOWN, C.wood, KIND.wood);
    for (const [i, [ax, az]] of ring.entries()) {
        const [bx, bz] = ring[(i + 1) % ring.length]!, w = Math.hypot(bx - ax, bz - az);
        if (w < 0.05) continue;
        const f = new Frame(ax, base, az, (bx - ax) / w, (bz - az) / w), n = Math.max(1, Math.round(w / 5));
        m.box(f, 0, w, y - 0.42, y - 0.12, -0.24, 0, C.woodDark, KIND.wood, '');
        for (let k = 0; k < n; k++) m.box(f, (k * w) / n + 0.05, (k * w) / n + 0.27, -0.4, y - 0.4, -0.26, -0.04, C.wood, KIND.wood, 'tu');
    }
}

function construct(m: Mesher, b: Building, world: World, near: boolean): void {
    const ring = outline(b), ground = ring.map(([x, z]) => world.height(x, z)), base = footing(world, b), low = Math.min(...ground) - 0.5;
    if (b.use === 'canopy') canopy(m, b, ring, base, near);
    else if (b.sign) market(m, b, ring, base, low, near);
    else if (ring.length === 4) row(m, b, ring, base, low, near);
    else block(m, b, ring, base, low, near);
}

/** Un riquadro di mondo: da lontano facciate semplici, da vicino la geometria piena, costruita la prima volta che serve. */
class Quarter {
    readonly buildings: Building[] = [];
    readonly centre = new Vector3();
    radius = 0;
    far: Mesh | null = null;
    near: Mesh | null = null;
}

export function addBuildings(land: Land): Group {
    const group = new Group(), { world, tex } = land, material = town(tex), blocks = new Map<string, Quarter>();
    for (const b of world.buildings) {
        let x = 0, z = 0;
        for (let i = 0; i < b.p.length; i += 2) {
            x += b.p[i]! / (b.p.length / 2);
            z += b.p[i + 1]! / (b.p.length / 2);
        }
        const key = `${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`;
        let block = blocks.get(key);
        if (!block) blocks.set(key, (block = new Quarter()));
        block.buildings.push(b);
        const e = entrance(b);
        if (e && b.sign) group.add(shopSign(b, e, world));
    }
    const build = (block: Quarter, near: boolean): Mesh | null => {
        const m = new Mesher();
        sprigs = near ? new Greenery(seeded(block.buildings[0]!.id)) : null;
        for (const b of block.buildings) construct(m, b, world, near);
        const mesh = m.build(material), green = sprigs?.still(land, false);
        sprigs = null;
        if (mesh) group.add(mesh);
        // I fiori ai davanzali compaiono e spariscono con la facciata piena
        if (mesh && green) mesh.add(green);
        return mesh;
    };
    lit = [];
    for (const block of blocks.values()) {
        block.far = build(block, false);
        const sphere = block.far?.geometry.boundingSphere;
        if (sphere) block.centre.copy(sphere.center), (block.radius = sphere.radius);
    }

    for (const p of layout(world).pieces) if (p.what === 'lamp') lit.push({ x: p.x, y: p.y + 2.9, z: p.z, reach: 11, power: 2.4 });
    const [ox, oz] = PLACES.ombre;
    lit.push({ x: ox, y: world.height(ox, oz) + 0.3, z: oz, reach: 9, power: 2.6 });
    // Dentro i supermercati la luce è sempre accesa, e di notte esce dalla vetrina
    for (const b of world.buildings) {
        const e = entrance(b), mid = e && (e.from + e.to) / 2;
        if (!e || mid === null) continue;
        const y = footing(world, b) + 1.5, whole = b.sign === 'eurotrottola';
        for (const s of whole ? [5, 13.5] : [mid - 3, mid + 3]) for (const d of whole ? [6, 12, 18] : [4]) lit.push({ x: e.ax + e.ux * s - e.uz * d, y, z: e.az + e.uz * s + e.ux * d, reach: 8, power: 1.5 });
    }
    lightUp(world.play, lit);
    lit = null;

    // Una maglia invisibile che, a ogni fotogramma, decide quali riquadri mostrare al completo
    const eye = new Vector3(), speck = new Mesher();
    speck.face([[0, -50, 0], [0, -50, 0], [0, -50, 0]], UP, C.dim, 0);
    const watch = speck.build(material, false)!;
    watch.frustumCulled = false;
    watch.onBeforeRender = (_renderer, _scene, camera: Camera) => {
        if (!(camera as Camera & { isPerspectiveCamera?: boolean }).isPerspectiveCamera) return;
        eye.setFromMatrixPosition(camera.matrixWorld);
        let spare = 1;
        for (const block of blocks.values()) {
            const d = eye.distanceTo(block.centre) - block.radius;
            if (d < NEAR && !block.near && spare-- > 0) block.near = build(block, true);
            const close = d < NEAR + (block.near?.visible ? 12 : 0) && block.near !== null;
            if (block.near) block.near.visible = close;
            if (block.far) block.far.visible = !close;
        }
    };
    group.add(watch);
    return group;
}

/** L'unica superficie stampata di un supermercato: la faccia dell'insegna. */
function shopSign(b: Building, e: Entrance, world: World): Mesh {
    const base = footing(world, b), f = new Frame(e.ax, base, e.az, e.ux, e.uz), turn = Math.atan2(f.nx, f.nz), c = (e.from + e.to) / 2;
    const board = new Mesh(new PlaneGeometry(signWidth(e), signWidth(e) / 3), signFace(b.sign!));
    board.position.set(...f.p(c, WALL + 0.95, OVER + 0.11));
    board.rotation.y = turn;
    return board;
}

const faces = new Map<Sign, PaintMaterial>();

/** La faccia stampata di un'insegna: di notte è accesa. La usano il cassone sul negozio e il totem. */
export function signFace(sign: Sign): PaintMaterial {
    let m = faces.get(sign);
    if (m) return m;
    const map = signboard(sign);
    map.colorSpace = SRGBColorSpace;
    const ink = texture(map, uv()).rgb;
    faces.set(sign, (m = new PaintMaterial()));
    m.colorNode = ink.mul(0.82);
    m.emissiveNode = ink.mul(mix(float(0.04), float(0.42), mood.night));
    return m;
}
