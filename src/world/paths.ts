import type { World } from './data';
import { obstacles, outline } from './props-plan';

/** Lato di una cella in metri. */
const CELL = 2;

/** La mappa a quadretti di dove una gattina passa a piedi: fuori da edifici, tronchi e arredo (auto, cassonetti, siepi, banchine). */
export class Floorplan {
    readonly nx: number;
    readonly nz: number;
    readonly full: Uint8Array;
    private readonly x0: number;
    private readonly z0: number;

    constructor(w: World) {
        const [x0, z0, x1, z1] = w.play;
        this.x0 = x0;
        this.z0 = z0;
        this.nx = Math.floor((x1 - x0) / CELL);
        this.nz = Math.floor((z1 - z0) / CELL);
        this.full = new Uint8Array(this.nx * this.nz);
        for (const b of w.buildings) {
            if (b.use === 'canopy') continue;
            const ring = outline(b), n = ring.length, xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
            const lo = [Math.min(...xs) - 1, Math.min(...zs) - 1], hi = [Math.max(...xs) + 1, Math.max(...zs) + 1];
            for (let z = Math.max(z0, lo[1]!); z < Math.min(z1, hi[1]!); z += 0.7) for (let x = Math.max(x0, lo[0]!); x < Math.min(x1, hi[0]!); x += 0.7) {
                let inside = false;
                for (let i = 0, j = n - 1; i < n; j = i++) {
                    if (zs[i]! > z !== zs[j]! > z && x < ((xs[j]! - xs[i]!) * (z - zs[i]!)) / (zs[j]! - zs[i]!) + xs[i]!) inside = !inside;
                }
                if (inside) this.fill(x, z);
            }
        }
        for (const [x, z] of obstacles(w)) this.fill(x, z);
        for (const kind of ['broad', 'apple'] as const) for (const [x, z] of w.trees[kind]) this.fill(x, z);
    }

    private fill(x: number, z: number): void {
        const i = Math.floor((x - this.x0) / CELL), j = Math.floor((z - this.z0) / CELL);
        if (i >= 0 && j >= 0 && i < this.nx && j < this.nz) this.full[j * this.nx + i] = 1;
    }

    /** La casella di un punto; chi sta fuori dalla mappa conta come sul bordo. */
    cell(x: number, z: number): number {
        const i = Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.x0) / CELL))), j = Math.min(this.nz - 1, Math.max(0, Math.floor((z - this.z0) / CELL)));
        return j * this.nx + i;
    }

    centre(c: number): [number, number] {
        return [this.x0 + ((c % this.nx) + 0.5) * CELL, this.z0 + (Math.floor(c / this.nx) + 0.5) * CELL];
    }

    /** In linea retta non c'è niente in mezzo. */
    private open(a: readonly [number, number], b: readonly [number, number]): boolean {
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL * 0.3)), from = this.cell(...a), to = this.cell(...b);
        for (let i = 1; i < n; i++) {
            const c = this.cell(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
            if (this.full[c] && c !== from && c !== to) return false;
        }
        return true;
    }

    /**
     * La strada più corta fra due punti. C'è sempre: una casella ingombra costa molto ma non è un muro,
     * perché la meta può stare in un angolo stretto o accanto a un tronco.
     */
    way(a: readonly [number, number], b: readonly [number, number]): [number, number][] {
        const { nx, full } = this, from = this.cell(...a), to = this.cell(...b), far = new Int32Array(full.length).fill(0x7fffffff);
        // Dalla meta verso chi cammina, a secchi di distanza crescente: passo dritto 5, diagonale 7, ingombro nove volte tanto
        const buckets: number[][] = Array.from({ length: 64 }, () => []);
        far[to] = 0;
        buckets[0]!.push(to);
        for (let d = 0, waiting = 1; waiting > 0 && far[from]! > d; d++) {
            const now = buckets[d % 64]!;
            for (let c = now.pop(); c !== undefined; c = now.pop()) {
                waiting--;
                if (far[c] !== d) continue;
                for (const m of this.around(c)) {
                    const cost = d + (Math.abs(m - c) === 1 || Math.abs(m - c) === nx ? 5 : 7) * (full[m] ? 9 : 1);
                    if (cost >= far[m]!) continue;
                    far[m] = cost;
                    buckets[cost % 64]!.push(m);
                    waiting++;
                }
            }
        }
        const steps: [number, number][] = [[a[0], a[1]]];
        for (let c = from; c !== to; ) {
            c = this.around(c).reduce((x, y) => (far[y]! < far[x]! ? y : x));
            steps.push(this.centre(c));
        }
        steps[steps.length - (from === to ? 0 : 1)] = [b[0], b[1]];
        // Si tira il filo: da ogni punto si va dritti al più lontano che si vede
        const path = [steps[0]!];
        for (let i = 0; i < steps.length - 1; ) {
            let next = i + 1;
            while (next + 1 < steps.length && next - i < 60 && this.open(steps[i]!, steps[next + 1]!)) next++;
            path.push(steps[next]!);
            i = next;
        }
        return path;
    }

    /** Le caselle accanto; in diagonale solo se non si striscia contro uno spigolo. */
    private around(c: number): number[] {
        const { nx, full } = this, i = c % nx, out: number[] = [];
        const w = i > 0, e = i < nx - 1, n = c >= nx, s = c < full.length - nx;
        if (w) out.push(c - 1);
        if (e) out.push(c + 1);
        if (n) out.push(c - nx);
        if (s) out.push(c + nx);
        if (n && w && !full[c - 1] && !full[c - nx]) out.push(c - nx - 1);
        if (n && e && !full[c + 1] && !full[c - nx]) out.push(c - nx + 1);
        if (s && w && !full[c - 1] && !full[c + nx]) out.push(c + nx - 1);
        if (s && e && !full[c + 1] && !full[c + nx]) out.push(c + nx + 1);
        return out;
    }
}
