// Gli oggetti di scena fuori dal gioco: stesso materiale, stessa luce, stessa finitura.
// Parametri: ?cosa=gru&ora=17.9&giro=35&alza=12&dist=…&mira=…&mossa=0.5 (e ?prova per gli scatti automatici, ?gl per WebGL)
import { Box3, DirectionalLight, type Group, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { color, fract, min, mix, positionWorld, smoothstep } from 'three/tsl';
import { quality } from '../../src/core/quality';
import { finish } from '../../src/render/finish';
import { mood, setHour } from '../../src/render/mood';
import { PaintMaterial } from '../../src/render/paint';
import { addSky } from '../../src/render/sky';
import { loadTextures } from '../../src/render/textures';
import { loadThings, THINGS, type Thing } from '../../src/world/things';

interface View {
    cosa: Thing;
    ora: number;
    /** Gradi attorno all'oggetto: 0 di fronte, 90 dal suo fianco. */
    giro: number;
    alza: number;
    /** Distanza in metri; 0 = quanto basta a vederlo intero. */
    dist: number;
    /** Altezza del punto guardato; negativa = metà dell'oggetto. */
    mira: number;
    /** Parti mobili: 0 a riposo, 1 a fine corsa. */
    mossa: number;
}

const options = new URLSearchParams(location.search);
const number = (name: string, fallback: number): number => Number(options.get(name) ?? fallback);
const view: View = { cosa: (options.get('cosa') as Thing | null) ?? 'scatolone', ora: number('ora', 10.5), giro: number('giro', 35), alza: number('alza', 14), dist: number('dist', 0), mira: number('mira', -1), mossa: number('mossa', 0) };

const canvas = document.querySelector<HTMLCanvasElement>('#scena')!;
let webgpu = false;
for (let left = 3; left > 0 && !webgpu && navigator.gpu && !options.has('gl'); left--) {
    webgpu = (await navigator.gpu.requestAdapter().catch(() => null)) !== null;
    if (!webgpu) await new Promise((next) => setTimeout(next, 400));
}
const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: !webgpu });
await renderer.init();
const tex = await loadTextures();
const scene = new Scene();
const sun = new DirectionalLight(0xffffff, 3), sky = new HemisphereLight(0xffffff, 0xffffff, 1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.004;
sun.shadow.radius = 2.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
scene.add(sun, sun.target, sky);
addSky(scene, tex);

// Selciato chiaro con una riga ogni metro: dà la misura
const stone = new PaintMaterial();
const cell = fract(positionWorld.xz).sub(0.5).abs();
const line = smoothstep(0.012, 0.004, min(cell.x, cell.y).sub(0.5).abs());
stone.colorNode = mix(color('#7d7a5c'), color('#5f5c45'), line);
const ground = new Mesh(new PlaneGeometry(900, 900), stone);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const things = await loadThings(tex);
/** Come si muove ogni parte: asse e corsa a `mossa` = 1 (metri o radianti). */
const MOVES: Record<string, (part: Mesh, rest: Vector3, k: number) => void> = {
    volantino: (p, _, k) => (p.rotation.y = k * Math.PI * 4),
    paratoia: (p, r, k) => (p.position.y = r.y + k * 0.75),
    girante: (p, _, k) => (p.rotation.z = k * Math.PI * 2),
    fiamma: (p, _, k) => p.scale.set(1 + k * 0.3, 0.4 + k * 1.2, 1 + k * 0.3),
    sinistra: (p, r, k) => (p.position.x = r.x - k * 0.95),
    destra: (p, r, k) => (p.position.x = r.x + k * 0.95),
    altalena: (p, _, k) => (p.rotation.x = Math.sin(k * Math.PI * 2) * 0.12),
};
let shown: Group | null = null, size = 1, middle = 0.5;
const rest = new Map<Mesh, Vector3>();
const show = (name: Thing): void => {
    if (shown) scene.remove(shown);
    shown = things.make(name);
    scene.add(shown);
    const box = new Box3().setFromObject(shown), span = box.getSize(new Vector3());
    size = span.length();
    middle = (box.min.y + box.max.y) / 2;
    ground.position.y = Math.min(box.min.y, 0) - (name === 'lucine' ? 2.2 : 0);
    rest.clear();
    for (const part of shown.children as Mesh[]) rest.set(part, part.position.clone());
    const reach = size * 0.7 + 0.3;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 + 60 });
    sun.shadow.camera.updateProjectionMatrix();
};

const camera = new PerspectiveCamera(32, 1, 0.02, 12000);
const pipeline = finish(renderer, scene, camera, quality('alto'));
const fit = (): void => {
    renderer.setPixelRatio(1);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
};
fit();
addEventListener('resize', fit);

let current: Thing | null = null;
const frame = (): void => {
    if (current !== view.cosa) show((current = view.cosa));
    setHour(view.ora, sun, sky);
    for (const [part, at] of rest) {
        if (part.name === 'corpo') continue;
        const move = MOVES[part.name] ?? ((p: Mesh, _: Vector3, k: number): void => void (p.rotation.x = k * Math.PI * 2)); // ruote
        move(part, at, view.mossa);
    }
    const around = (view.giro * Math.PI) / 180, up = (view.alza * Math.PI) / 180, far = view.dist || size * 1.25 + 0.08, aim = ground.position.y + (view.mira < 0 ? middle - ground.position.y : view.mira);
    camera.position.set(Math.sin(around) * Math.cos(up) * far, Math.max(aim + Math.sin(up) * far, ground.position.y + 0.03), Math.cos(around) * Math.cos(up) * far);
    camera.lookAt(0, aim, 0);
    camera.updateMatrixWorld();
    sun.target.position.set(0, middle, 0);
    sun.position.copy(mood.toSun.value).multiplyScalar(size * 2 + 20).add(sun.target.position);
    pipeline.render();
};

let photo: ((image: string) => void) | null = null, moving = false;
renderer.setAnimationLoop(() => {
    mood.time.value += 1 / 60;
    if (moving) view.mossa = (view.mossa + 1 / 240) % 1;
    frame();
    // Un'immagine WebGPU si può leggere solo nello stesso istante in cui è disegnata
    photo?.(canvas.toDataURL('image/jpeg', 0.93));
    photo = null;
});

addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step) view.cosa = THINGS[(THINGS.indexOf(view.cosa) + step + THINGS.length) % THINGS.length]!;
    if (event.key === 't') view.ora = (view.ora + 0.75) % 24;
    if (event.key === 'm') moving = !moving;
});
canvas.addEventListener('pointermove', (event) => {
    if (!event.buttons) return;
    view.giro -= event.movementX * 0.4;
    view.alza = Math.min(85, Math.max(-5, view.alza + event.movementY * 0.3));
});
canvas.addEventListener('wheel', (event) => (view.dist = Math.max(0.1, (view.dist || size * 1.25) * Math.exp(event.deltaY * 0.001))));

const frames = (count: number): Promise<void> => new Promise((done) => {
    const tick = (): void => (--count > 0 ? void requestAnimationFrame(tick) : done());
    requestAnimationFrame(tick);
});
const picture = (data: string): Promise<HTMLImageElement> => new Promise((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.src = data;
});

if (options.has('prova')) {
    Object.assign(window, {
        prova: {
            names: THINGS,
            /** Un foglio di scatti, ognuno col nome dell'oggetto scritto sopra. */
            sheet: async (shots: Partial<View>[], columns = 4, width = 480, height = 400): Promise<string> => {
                const page = document.createElement('canvas'), rows = Math.ceil(shots.length / columns);
                page.width = columns * width;
                page.height = rows * height;
                const g = page.getContext('2d')!;
                g.font = '15px system-ui';
                for (const [i, shot] of shots.entries()) {
                    Object.assign(view, { giro: 35, alza: 14, dist: 0, mira: -1, mossa: 0, ora: 10.5 }, shot);
                    await frames(10); // l'antialiasing nel tempo ha bisogno di qualche fotogramma fermo
                    const image = await picture(await new Promise<string>((done) => (photo = done)));
                    const x = (i % columns) * width, y = Math.floor(i / columns) * height;
                    g.drawImage(image, x, y, width, height);
                    g.fillStyle = '#fff';
                    g.fillText(view.cosa, x + 8, y + 18);
                }
                return page.toDataURL('image/jpeg', 0.9);
            },
        },
    });
}
await renderer.compileAsync(scene, camera);
document.body.classList.add('pronta');
