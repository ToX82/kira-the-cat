import { BufferAttribute, BufferGeometry, Group, Mesh, type Node } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, color, mix, step } from 'three/tsl';
import { mood } from '../render/mood';
import { tinge } from '../render/palette';
import type { PaintMaterial } from '../render/paint';
import type { Textures } from '../render/textures';
import { town } from './facade';
import SOLIDS from './things.json';

/** Gli oggetti di scena modellati in Blender (tools/blender/things.py). */
export const THINGS = [
    'scatolone', 'piuma', 'tappo', 'scontrino', 'ghianda', 'nastro', 'riccio', 'mela', 'campanellino', 'ciotola',
    'tavolino', 'sedia', 'ombrellone', 'panchina', 'fontanella', 'vaso_limone', 'vaso_oleandro', 'vaso_lavanda', 'pergola', 'lucine', 'cassetta_mele', 'carretto',
    'balla', 'cuccia', 'pollaio', 'scala', 'chiusa', 'pilone', 'staccionata', 'mulino', 'barchetta',
    'gru', 'statua', 'treno', 'mongolfiera',
    'scaffale', 'frigo', 'cassa', 'cesto', 'porta',
] as const;
export type Thing = (typeof THINGS)[number];

export interface Things {
    /** Una copia dell'oggetto: origine a terra, fronte verso +z. Le parti mobili sono figli col loro nome, già sul loro perno. */
    make(name: Thing): Group;
    /** Pezzi convessi contro cui si urta e su cui si cammina, nello spazio del modello; con `part`, quelli di una parte mobile attorno al suo perno. */
    solids(name: Thing, part?: string): number[][];
}

interface Shape {
    geometry: BufferGeometry;
    parts: { name: string; geometry: BufferGeometry; at: readonly [number, number, number] }[];
}

/** Colore e superficie stanno nei vertici: `_KIND` = superficie, +16 smalto lucido, +32 acceso di notte, +64 acceso sempre. */
function unpack(mesh: Mesh): BufferGeometry {
    const from = mesh.geometry, n = from.attributes.position!.count, colour = from.attributes.color, kinds = from.attributes._kind;
    if (!colour || !kinds) throw new Error(`things.glb: ${mesh.name} senza colore o tipo di superficie`);
    const paint = new Float32Array(n * 3), info = new Float32Array(n * 2), glow = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const kind = Math.round(kinds.getX(i));
        paint.set([colour.getX(i), colour.getY(i), colour.getZ(i)], i * 3);
        info[i * 2] = kind % 16;
        info[i * 2 + 1] = (kind >> 4) & 1;
        glow[i] = kind >= 64 ? 2 : kind >= 32 ? 1 : 0;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', from.attributes.position!);
    geometry.setAttribute('normal', from.attributes.normal!);
    geometry.setAttribute('paint', new BufferAttribute(paint, 3));
    geometry.setAttribute('info', new BufferAttribute(info, 2));
    // Il materiale delle carrozzerie vuole una tinta: qui è neutra
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    geometry.setAttribute('glow', new BufferAttribute(glow, 1));
    geometry.setIndex(from.index);
    geometry.computeBoundingSphere();
    return geometry;
}

const materials = new WeakMap<Textures, PaintMaterial>();

/** Il materiale di città delle cose modellate, più la luce propria: lumini, lampadine, vetri accesi di notte; fiamme e frigoriferi sempre. */
function lit(tex: Textures): PaintMaterial {
    let material = materials.get(tex);
    if (!material) {
        material = town(tex, true).clone() as PaintMaterial;
        const glow = attribute<'float'>('glow', 'float') as Node<'float'>, always = step(1.5, glow), glass = step(9.5, attribute<'vec2'>('info', 'vec2').x);
        const light = mix(attribute<'vec3'>('paint', 'vec3'), color(tinge.lamp).mul(1.25), glass);
        material.emissiveNode = light.mul(mix(step(0.5, glow).mul(mood.night), 1, always));
        materials.set(tex, material);
    }
    return material;
}

export async function loadThings(tex: Textures): Promise<Things> {
    const file = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/things.glb`), shapes = new Map<string, Shape>(), material = lit(tex);
    const parts: { whole: string; name: string; mesh: Mesh }[] = [];
    file.scene.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const [whole, name] = mesh.name.split('__') as [string, string?];
        if (name) parts.push({ whole, name, mesh });
        else shapes.set(whole, { geometry: unpack(mesh), parts: [] });
    });
    for (const { whole, name, mesh } of parts) {
        const shape = shapes.get(whole);
        if (!shape) throw new Error(`things.glb: ${name} senza ${whole}`);
        shape.parts.push({ name, geometry: unpack(mesh), at: mesh.position.toArray() });
    }
    for (const name of THINGS) if (!shapes.has(name)) throw new Error(`things.glb: manca ${name}`);

    const piece = (geometry: BufferGeometry, name: string): Mesh => {
        const mesh = new Mesh(geometry, material);
        mesh.name = name;
        mesh.castShadow = mesh.receiveShadow = true;
        return mesh;
    };
    return {
        make(name) {
            const shape = shapes.get(name)!, group = new Group();
            group.name = name;
            group.add(piece(shape.geometry, 'corpo'));
            for (const part of shape.parts) {
                const mesh = piece(part.geometry, part.name);
                mesh.position.set(...part.at);
                group.add(mesh);
            }
            return group;
        },
        solids: (name, part) => (SOLIDS as Partial<Record<string, number[][]>>)[part ? `${name}__${part}` : name] ?? [],
    };
}
