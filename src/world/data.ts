import { dig } from './props-plan';

export type Use = 'canopy' | 'shop' | 'farm' | 'shed' | 'barracks' | 'house' | 'flats' | 'public';
export type Sign = 'lidol' | 'insieme' | 'eurotrottola' | 'mcmicio';

export interface Building {
    id: number;
    use: Use;
    /** Altezza in metri alla gronda. */
    h: number;
    /** Piani, quando ha senso contarli. */
    n: number | null;
    /** Pianta: x, z, x, z… in senso antiorario visto da sopra con z verso sud. */
    p: number[];
    /** Rettangolo del tetto a falde. */
    roof?: number[];
    sign?: Sign;
    /** Facciata d'ingresso: estremi e direzione verso l'esterno. */
    front?: [number, number, number, number, number, number];
}

interface Cell {
    cell: [number, number];
    vertices: number;
    indices: number;
    at: number;
}

interface WorldFile {
    x0: number;
    z0: number;
    size: number;
    grid: number;
    play: [number, number, number, number];
    sdfRange: number;
    grassMax: number;
    kerb: number;
    buildings: Building[];
    slabs: Cell[];
    poles: [number, number][];
    rails: number[][];
    /** x, z, scala */
    trees: Record<'broad' | 'apple' | 'bush', [number, number, number][]>;
}

export interface World extends WorldFile {
    heights: Float32Array;
    slabData: ArrayBuffer;
    /** Quota del terreno, senza marciapiedi. */
    height(x: number, z: number): number;
}

const get = async (name: string): Promise<Response> => {
    const answer = await fetch(`${import.meta.env.BASE_URL}world/${name}`);
    if (!answer.ok) throw new Error(`Non trovo world/${name} (${answer.status})`);
    return answer;
};

export function sampler(heights: Float32Array, grid: number, x0: number, z0: number, size: number) {
    const last = grid - 1;
    return (x: number, z: number): number => {
        const u = Math.min(Math.max(((x - x0) / size) * last, 0), last - 1e-4);
        const v = Math.min(Math.max(((z - z0) / size) * last, 0), last - 1e-4);
        const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
        const k = j * grid + i;
        const top = heights[k]! * (1 - a) + heights[k + 1]! * a;
        const low = heights[k + grid]! * (1 - a) + heights[k + grid + 1]! * a;
        return top * (1 - b) + low * b;
    };
}

export async function loadWorld(): Promise<World> {
    const [file, heights, slabData] = await Promise.all([
        get('world.json').then((r) => r.json() as Promise<WorldFile>),
        get('heights.bin').then((r) => r.arrayBuffer()).then((b) => new Float32Array(b)),
        get('slabs.bin').then((r) => r.arrayBuffer()),
    ]);
    const world = { ...file, heights, slabData, height: sampler(heights, file.grid, file.x0, file.z0, file.size) };
    dig(world);
    return world;
}

export interface Alps {
    positions: Float32Array;
    normals: Int8Array;
    /** Quota vera in metri, distanza vera in metri diviso 2. */
    info: Uint16Array;
    index: Uint32Array;
}

export async function loadAlps(): Promise<Alps> {
    const [size, data] = await Promise.all([
        get('alps.json').then((r) => r.json() as Promise<{ vertices: number; indices: number }>),
        get('alps.bin').then((r) => r.arrayBuffer()),
    ]);
    const n = size.vertices;
    return {
        positions: new Float32Array(data, 0, n * 3),
        normals: new Int8Array(data, n * 12, n * 4),
        info: new Uint16Array(data, n * 16, n * 2),
        index: new Uint32Array(data, n * 20, size.indices),
    };
}

/** Numeri casuali ripetibili: lo stesso mondo a ogni avvio. */
export function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
