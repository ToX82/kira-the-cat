import {
    BufferAttribute, BufferGeometry, DataTexture, DataUtils, Group, HalfFloatType, LinearFilter, Mesh, RedFormat, Vector4, type Node,
} from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraViewMatrix, color, float, floor, Fn, fract, fwidth, max, min, mix, normalize, normalWorldGeometry, positionWorld, saturate, sin, smoothstep, step, texture, uniformArray, varying, vec2, vec3 } from 'three/tsl';
import { mood } from '../render/mood';
import { fromCamera, PaintMaterial } from '../render/paint';
import { tinge } from '../render/palette';
import { air } from '../render/sky';
import { coat, KIND, type Painted } from '../render/surface';
import type { Textures } from '../render/textures';
import type { World } from './data';
import { PLACES } from './places';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** Tutto ciò che gli shader devono sapere del suolo in un punto. */
export class Land {
    private readonly heightMap: DataTexture;
    private readonly coverData: Uint8ClampedArray;
    private readonly edgeData: Uint8ClampedArray;

    constructor(readonly world: World, readonly tex: Textures) {
        const half = Uint16Array.from(world.heights, (h) => DataUtils.toHalfFloat(h));
        this.heightMap = new DataTexture(half, world.grid, world.grid, RedFormat, HalfFloatType);
        this.heightMap.minFilter = this.heightMap.magFilter = LinearFilter;
        this.heightMap.needsUpdate = true;

        const sheet = ({ image }: { image: unknown }): CanvasRenderingContext2D => {
            const from = image as HTMLImageElement, canvas = document.createElement('canvas');
            canvas.width = from.width;
            canvas.height = from.height;
            const g = canvas.getContext('2d', { willReadFrequently: true })!;
            g.drawImage(from, 0, 0);
            return g;
        };
        const cover = sheet(tex.cover), { width, height } = cover.canvas, picture = cover.getImageData(0, 0, width, height);
        this.coverData = picture.data;
        this.mow();
        cover.putImageData(picture, 0, 0);
        tex.cover.image = cover.canvas;
        tex.cover.needsUpdate = true;
        this.edgeData = sheet(tex.ground).getImageData(0, 0, tex.ground.width, tex.ground.height).data;
    }

    /** Dove succede qualcosa l'erba è bassa: una radura dai bordi morbidi, così incontri e tesori si vedono. */
    private mow(): void {
        const cell = this.world.size / Math.sqrt(this.coverData.length / 4), core = 2.4, edge = 6;
        for (const [px, pz] of Object.values(PLACES)) for (let dx = -edge; dx <= edge; dx += cell) for (let dz = -edge; dz <= edge; dz += cell) {
            const d = Math.hypot(dx, dz), t = Math.min(1, Math.max(0, (d - core) / (edge - core))), keep = 0.07 / this.world.grassMax * 255, i = this.pixel(this.coverData, px + dx, pz + dz);
            const now = this.coverData[i]!;
            if (now > keep) this.coverData[i] = keep + (now - keep) * t * t * (3 - 2 * t);
        }
    }

    /** Il punto della mappa in una immagine quadrata: indice del primo canale. */
    private pixel(data: Uint8ClampedArray, x: number, z: number): number {
        const n = Math.sqrt(data.length / 4), { x0, z0, size } = this.world, cell = (v: number): number => Math.min(n - 1, Math.max(0, Math.floor((v / size) * n)));
        return (cell(z - z0) * n + cell(x - x0)) * 4;
    }

    /** Che cosa si calpesta: i colori della mappa sono distanze, e sotto 128 si è dentro. */
    groundAt(x: number, z: number): 'erba' | 'pietra' | 'terra' {
        const i = this.pixel(this.edgeData, x, z), d = this.edgeData;
        if (d[i]! < 128 || d[i + 1]! < 128) return 'pietra';
        return d[i + 2]! < 128 || this.coverAt(x, z) < 0.03 ? 'terra' : 'erba';
    }

    /** Altezza dell'erba in metri, per la camera e le gatte. */
    coverAt(x: number, z: number): number {
        return (this.coverData[this.pixel(this.coverData, x, z)]! / 255) * this.world.grassMax;
    }

    uv(xz: V2): V2 {
        return xz.sub(vec2(this.world.x0, this.world.z0)).div(this.world.size) as V2;
    }

    height(xz: V2): F {
        const { grid } = this.world;
        return texture(this.heightMap, this.uv(xz).mul((grid - 1) / grid).add(0.5 / grid)).level(float(0)).r as F;
    }

    /** Distanza in metri da asfalto (x), marciapiedi (y), sterrati (z); negativa dentro. */
    edges(xz: V2, vertex = false): V3 {
        const map = texture(this.tex.ground, this.uv(xz));
        return (vertex ? map.level(float(0)) : map).rgb.mul(255).sub(128).div(127).mul(this.world.sdfRange) as V3;
    }

    /** Altezza dell'erba in metri (x), terra nuda (y), selvatichezza (z). */
    cover(xz: V2, vertex = false): V3 {
        const map = texture(this.tex.cover, this.uv(xz));
        return (vertex ? map.level(float(0)) : map).rgb.mul(vec3(this.world.grassMax, 1, 1)) as V3;
    }

    /** Colore del prato visto da lontano: lo stesso di cui sono fatti i fili, così il passaggio non si nota. */
    meadow(xz: V2, cover: V3): V3 {
        const wide = texture(this.tex.noise, xz.mul(0.0085)).r;
        const mid = texture(this.tex.noise, xz.mul(0.043)).g;
        const tall = smoothstep(0.12, 0.5, cover.x);
        const fresh = mix(color(tinge.lawn), color(tinge.meadow), tall);
        const dry = mix(color(tinge.lawnDry), color(tinge.hay), tall);
        const patch = smoothstep(0.5, 0.78, wide.mul(0.6).add(mid.mul(0.4)).add(tall.mul(0.05)));
        return mix(fresh, dry, patch.mul(0.75)).mul(mid.mul(0.5).add(0.76)) as V3;
    }
}

/** Cubetti di porfido posati ad archi, come nelle piazze da queste parti. Da lontano si sciolgono nel loro colore medio, senza tremolare. */
function cobbles(tex: Textures, xz: V2): Painted {
    const size = 0.105, arch = 1.26;
    const across = fract(xz.x.div(arch)).sub(0.5).mul(2), row = xz.y.add(across.mul(across).mul(0.17)).div(size).toVar();
    const p = vec2(xz.x.div(size).add(step(0.5, fract(row.mul(0.5))).mul(0.5)), row).toVar(), cell = floor(p).toVar(), at = fract(p).sub(0.5).toVar();
    const any = (a: number, b: number): F => fract(sin(cell.x.mul(a).add(cell.y.mul(b))).mul(43758.55)) as F;
    const one = any(12.99, 78.23).toVar(), two = any(39.35, 11.14).toVar();
    // Vicino si vede ogni pietra; quando una pietra è più piccola di un paio di punti resta solo la tinta
    const seen = smoothstep(0.55, 0.16, max(fwidth(xz.x), fwidth(xz.y)).div(size)).toVar();
    const side = max(abs(at.x), abs(at.y)).add(min(abs(at.x), abs(at.y)).mul(0.22)), top = smoothstep(0.54, 0.4, side).toVar();
    const stone = mix(mix(color('#a8917f'), color('#97898a'), one), color('#c2a88c'), smoothstep(0.62, 1, two)).mul(two.mul(0.26).add(0.88));
    const wide = texture(tex.noise, xz.mul(0.05)).g.mul(0.2).add(0.92);
    const colour = mix(color('#a08e80'), mix(color('#7d6f64'), stone, top), seen).mul(wide);
    const round = at.mul(smoothstep(0.18, 0.5, side)).mul(seen).mul(0.85), lean = vec2(one, two).sub(0.5).mul(seen).mul(0.1);
    return { colour: colour as V3, normal: normalize(vec3(round.x.add(lean.x), 1, round.y.add(lean.y))) as V3, rough: mix(float(0.9), one.mul(0.18).add(0.5), top.mul(seen).add(seen.oneMinus().mul(0.6))) as F };
}

/** Quanto si è in piazza: un tappeto di porfido davanti a ogni negozio, con gli angoli smussati. Metri dal bordo, negativi dentro. */
function squares(world: World, xz: V2): F {
    const fronts = world.buildings.flatMap(({ front: f }) => (f ? [f] : [])), deep = 15;
    const middle = uniformArray(fronts.map(([ax, az, bx, bz, nx, nz]) => new Vector4((ax + bx) / 2 + nx * deep * 0.5, (az + bz) / 2 + nz * deep * 0.5, nx, nz)), 'vec4');
    const half = uniformArray(fronts.map(([ax, az, bx, bz]) => new Vector4(Math.min(20, Math.hypot(bx - ax, bz - az) / 2 + 3), deep / 2 + 1, 0, 0)), 'vec4');
    let near: F = float(999) as F;
    for (const i of fronts.keys()) {
        const m = middle.element(i) as unknown as Node<'vec4'>, h = half.element(i) as unknown as Node<'vec4'>, to = xz.sub(m.xy);
        const q = vec2(abs(to.x.mul(m.w).sub(to.y.mul(m.z))), abs(to.dot(m.zw))).sub(h.xy).add(2.5);
        near = min(near, max(q, 0).length().add(min(max(q.x, q.y), 0)).sub(2.5)) as F;
    }
    return near;
}

export function addGround(land: Land): Group {
    const { world, tex } = land;
    const group = new Group();
    const material = new PaintMaterial();
    const xz = positionWorld.xz;
    const tar = coat(tex, { kind: KIND.asphalt, colour: color(tinge.asphalt).rgb as V3, at: xz as V2, relief: 0.25 });
    const soil = coat(tex, { kind: KIND.gravel, colour: color(tinge.earthLight).rgb as V3, under: color(tinge.earth).rgb as V3, at: xz as V2, relief: 0.6 });
    const stones = cobbles(tex, xz as V2), square = squares(world, xz as V2).toVar();
    /** Il porfido, e la fascia di pietra chiara che lo chiude. */
    const laid = smoothstep(0.02, -0.02, square), hem = laid.mul(smoothstep(-0.36, -0.34, square));
    const edge = land.edges(xz).toVar(), cover = land.cover(xz).toVar();
    const wide = texture(tex.noise, xz.mul(0.017)).toVar(), ragged = texture(tex.noise, xz.mul(0.9)).g.sub(0.5).toVar();
    /** Quanto è strada, quanto è terra. */
    const road = smoothstep(0.03, -0.03, edge.x.add(ragged.mul(0.06)));
    const worn = smoothstep(0.5, 0.05, edge.x.min(edge.y).add(ragged.mul(0.35))).mul(0.6);
    const track = smoothstep(0.25, -0.25, edge.z.add(ragged.mul(0.6)));
    const bare = saturate(cover.y.mul(1.5).add(ragged.mul(0.4))).mul(0.85).max(worn).max(track);
    /** Dopo la pioggia la strada si scurisce e nelle conche resta un po' d'acqua, che spiana il rilievo. */
    const pool = smoothstep(0.57, 0.66, texture(tex.noise, xz.mul(0.043)).g.mul(0.72).add(wide.r.mul(0.36)).add(mood.wet.mul(0.07)).add(ragged.mul(0.03)).sub(0.05)).mul(smoothstep(0.1, 0.5, mood.wet)).toVar();
    const colour = Fn(() => {
        const mass = texture(tex.noise, xz.mul(0.31)).rg;
        const clump = mass.g.sub(0.5).mul(0.7).add(mass.r.sub(0.5).mul(0.5));
        const turf = land.meadow(xz, cover).mul(mix(float(0.62), float(0.95), smoothstep(6, 60, fromCamera))).mul(clump.mul(0.5).add(1));
        const ground = mix(turf, mix(soil.colour, soil.colour.mul(vec3(1.16, 1.12, 1.05)), track), bare);
        // Foglie e polvere si raccolgono lungo i cordoli; al centro l'asfalto è più chiaro, consumato
        const dust = smoothstep(-0.6, 0, edge.x.add(ragged.mul(0.5))).mul(0.3);
        const lane = tar.colour.mul(mix(float(0.92), float(1.1), smoothstep(0.35, 0.75, wide.r)));
        // Il ghiaino nell'asfalto: si vede solo a un palmo
        const grain = texture(tex.noise, xz.mul(1.9)).b.sub(0.5).mul(smoothstep(7, 1, fromCamera)).mul(0.1).add(1);
        const way = mix(mix(lane.mul(grain), stones.colour, laid), color(tinge.kerb).mul(0.86), hem);
        const damp = mix(way, color(tinge.dust), dust.mul(laid.mul(-0.7).add(1))).mul(mood.wet.mul(-0.42).add(1));
        const view = positionWorld.sub(cameraPosition).normalize(), ring = texture(tex.noise, xz.mul(1.7).add(mood.time.mul(0.35))).rg.sub(0.5).mul(mood.rain.mul(0.16).add(0.012));
        // L'acqua è un velo: di taglio riflette il cielo, dall'alto lascia vedere le pietre. Con le nuvole il cielo che riflette è grigio chiaro
        const clear = air(vec3(view.x.add(ring.x), view.y.abs().mul(0.7).max(0.03), view.z.add(ring.y)).normalize() as V3);
        const above = mix(clear, mood.horizon, mood.cloud.mul(0.5).add(0.25)), graze = view.y.abs().oneMinus().pow(3).mul(0.85).add(0.1);
        return mix(ground, mix(damp, above, pool.mul(graze)), road);
    })();
    material.colorNode = colour;
    material.roughNode = mix(float(0.97), mix(mix(tar.rough, stones.rough, laid.mul(hem.oneMinus())), float(0.35), mood.wet.mul(0.7)), road) as F;
    const paving = mix(mix(tar.normal, stones.normal, laid.mul(hem.oneMinus())), vec3(0, 1, 0), pool.mul(0.85));
    material.normalNode = cameraViewMatrix.transformDirection(normalize(mix(mix(vec3(0, 1, 0), soil.normal, bare), paving, road)));

    // Il terreno è diviso in riquadri: si disegnano solo quelli inquadrati
    const last = world.grid - 1, tiles = 7, step = last / tiles, cell = world.size / last;
    for (let tz = 0; tz < tiles; tz++) {
        for (let tx = 0; tx < tiles; tx++) {
            const pos = new Float32Array((step + 1) ** 2 * 3), nor = new Float32Array(pos.length);
            const index: number[] = [];
            for (let j = 0, k = 0; j <= step; j++) {
                for (let i = 0; i <= step; i++, k += 3) {
                    const x = world.x0 + (tx * step + i) * cell, z = world.z0 + (tz * step + j) * cell;
                    const dx = world.height(x - 5, z) - world.height(x + 5, z), dz = world.height(x, z - 5) - world.height(x, z + 5);
                    const l = Math.hypot(dx, 10, dz);
                    pos.set([x, world.height(x, z), z], k);
                    nor.set([dx / l, 10 / l, dz / l], k);
                    if (i < step && j < step) {
                        const a = j * (step + 1) + i, b = a + step + 1;
                        index.push(a, b, a + 1, a + 1, b, b + 1);
                    }
                }
            }
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new BufferAttribute(pos, 3));
            geometry.setAttribute('normal', new BufferAttribute(nor, 3));
            geometry.setIndex(index);
            const mesh = new Mesh(geometry, material);
            mesh.receiveShadow = true;
            group.add(mesh);
        }
    }
    group.add(plain(land));
    return group;
}

/** Oltre la mappa: la pianura che sfuma verso le montagne. */
function plain({ world, tex }: Land): Mesh {
    const rings = [0, 40, 120, 260, 500, 900, 1500, 2600], around = 160;
    const cx = world.x0 + world.size / 2, cz = world.z0 + world.size / 2, half = world.size / 2 - 4;
    const pos: number[] = [], index: number[] = [];
    for (const [r, out] of rings.entries()) {
        for (let i = 0; i < around; i++) {
            // Un quadrato che diventa cerchio allontanandosi
            const a = (i / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
            const square = half / Math.max(Math.abs(c), Math.abs(s));
            const radius = square + out + (half * 1.1 - square) * Math.min(1, out / 500);
            const x = cx + c * radius, z = cz + s * radius;
            pos.push(x, world.height(cx + c * square, cz + s * square) * Math.max(0, 1 - out / 1500) - (r ? 0.3 : 0.05), z);
            if (r < rings.length - 1) {
                const k = r * around + i, n = r * around + ((i + 1) % around);
                index.push(k, n, k + around, n, n + around, k + around);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const material = new PaintMaterial();
    const xz = positionWorld.xz;
    // Campi a strisce: ogni parcella ha la sua tinta
    const turned = vec2(xz.x.mul(0.83).add(xz.y.mul(0.55)), xz.y.mul(0.83).sub(xz.x.mul(0.55)));
    const plot = turned.div(vec2(64, 190)).floor();
    const pick = fract(plot.x.mul(12.9898).add(plot.y.mul(78.233)).sin().mul(43758.5));
    const fields = mix(mix(color(tinge.lawn), color(tinge.meadow), step(0.4, pick)), color(tinge.hay), step(0.74, pick));
    material.colorNode = fields.mul(texture(tex.noise, xz.mul(0.004)).g.mul(0.5).add(0.7));
    return new Mesh(geometry, material);
}

/** Marciapiedi e cordoli, estrusi dalla mappa. */
export function addSlabs({ world, tex }: Land): Group {
    const group = new Group();
    const material = new PaintMaterial();
    // I fianchi sono sempre pietra: i mattoni, visti dall'alto, lì colerebbero in strisce
    const kerb = varying(attribute<'float'>('kind', 'float')).max(smoothstep(0.75, 0.5, normalWorldGeometry.y));
    const xz = positionWorld.xz;
    // Autobloccanti posati di sbieco rispetto ai punti cardinali, come lungo la strada
    const turned = vec2(xz.x.mul(0.79).add(xz.y.mul(0.61)), xz.y.mul(0.79).sub(xz.x.mul(0.61)));
    const wide = texture(tex.noise, xz.mul(0.09)).g;
    const bricks = coat(tex, { kind: KIND.paving, colour: mix(color(tinge.paving), color(tinge.pavingWarm), wide) as V3, at: turned as V2, relief: 0.6 });
    const stone = coat(tex, { kind: KIND.concrete, colour: color(tinge.kerb).rgb as V3, under: color(tinge.kerb).rgb.mul(0.86) as V3, relief: 0.3 });
    material.colorNode = mix(bricks.colour, stone.colour, kerb);
    material.roughNode = mix(mix(bricks.rough, stone.rough, kerb), float(0.35), mood.wet.mul(0.7)) as F;
    material.normalNode = cameraViewMatrix.transformDirection(normalize(mix(bricks.normal, stone.normal, kerb)));

    for (const cell of world.slabs) {
        const pos = new Float32Array(world.slabData, cell.at, cell.vertices * 3).slice();
        const packed = new Int8Array(world.slabData, cell.at + cell.vertices * 12, cell.vertices * 4);
        const nor = new Float32Array(cell.vertices * 3), kind = new Float32Array(cell.vertices);
        for (let i = 0; i < cell.vertices; i++) {
            pos[i * 3 + 1]! += world.height(pos[i * 3]!, pos[i * 3 + 2]!);
            for (let c = 0; c < 3; c++) nor[i * 3 + c] = packed[i * 4 + c]! / 127;
            kind[i] = packed[i * 4 + 3]!;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new BufferAttribute(nor, 3));
        geometry.setAttribute('kind', new BufferAttribute(kind, 1));
        geometry.setIndex(new BufferAttribute(new Uint32Array(world.slabData, cell.at + cell.vertices * 16, cell.indices), 1));
        const mesh = new Mesh(geometry, material);
        mesh.receiveShadow = true;
        group.add(mesh);
    }
    return group;
}
