import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, Texture, TextureLoader } from 'three/webgpu';
import { SURFACES } from './kinds';

async function load(path: string, repeat: boolean): Promise<Texture> {
    const map = await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}${path}`);
    map.colorSpace = NoColorSpace;
    map.flipY = false;
    map.minFilter = LinearMipmapLinearFilter;
    map.anisotropy = 4;
    if (repeat) map.wrapS = map.wrapT = RepeatWrapping;
    return map;
}

/** Un materiale per strato: così muri, tetti e oggetti restano in poche chiamate di disegno. */
async function loadSurfaces(side: number): Promise<DataArrayTexture> {
    const data = new Uint8Array(side * side * 4 * SURFACES.length), canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    const images = await Promise.all(SURFACES.map((name) => load(`tex/surface/${name}.png`, false)));
    for (const [i, { image }] of images.entries()) {
        g.drawImage(image as HTMLImageElement, 0, 0, side, side);
        data.set(g.getImageData(0, 0, side, side).data, i * side * side * 4);
    }
    const map = new DataArrayTexture(data, side, side, SURFACES.length);
    map.colorSpace = NoColorSpace;
    map.wrapS = map.wrapT = RepeatWrapping;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
}

export interface Textures {
    /** Materiali dipinti, uno per strato: vedi surface.ts. */
    surfaces: DataArrayTexture;
    leaves: Texture;
    noise: Texture;
    /** I cumuli attorno all'orizzonte: rilievo, spessore, presenza. Vedi tools/world/clouds.py. */
    clouds: Texture;
    /** Distanza da asfalto, marciapiedi e sterrati. */
    ground: Texture;
    /** Altezza dell'erba, terra nuda, selvatichezza. */
    cover: Texture;
}

export async function loadTextures(side = 1024): Promise<Textures> {
    const [surfaces, leaves, noise, clouds, ground, cover] = await Promise.all([
        loadSurfaces(side),
        load('tex/leaves.png', false),
        load('tex/noise.png', true),
        load('tex/clouds.webp', true),
        load('world/ground.png', false),
        load('world/cover.png', false),
    ]);
    return { surfaces, leaves, noise, clouds, ground, cover };
}
