// Prova degli animali fuori dal gioco: stesso materiale, stessa luce, stessa finitura.
// Parametri: ?animale=cane&stato=abbaia&ora=17&giro=120&alza=10&dist=2.4&mira=0.4&ruota=0&kira=6,0&passo=1 (?prova per gli scatti, ?gl per WebGL)
import { DirectionalLight, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, SphereGeometry, Vector2, Vector3, WebGPURenderer, type Object3D } from 'three/webgpu';
import { color, fract, min, mix, positionWorld, smoothstep } from 'three/tsl';
import { loadAnimals, type Near } from '../../src/animals';
import { quality } from '../../src/core/quality';
import { finish } from '../../src/render/finish';
import { mood, setHour } from '../../src/render/mood';
import { PaintMaterial } from '../../src/render/paint';
import { addSky } from '../../src/render/sky';
import { loadTextures } from '../../src/render/textures';
import { subjects, type Subject } from './animals-list';

interface View {
    animale: string;
    stato: string;
    ora: number;
    /** Gradi attorno all'animale: 0 da dietro, 90 dal suo fianco sinistro, 180 di fronte. */
    giro: number;
    alza: number;
    dist: number;
    mira: number;
    /** Sposta la mira in avanti lungo l'animale, in metri: per guardare la testa. */
    avanti: number;
    /** Dove va Kira (x, z in metri rispetto all'animale) e a che velocità ci va (0: subito). */
    kira: [number, number];
    passo: number;
    pioggia: number;
    /** Segue l'animale o resta sul punto di partenza. */
    segue: boolean;
    segno: boolean;
}

const options = new URLSearchParams(location.search);
const number = (name: string, fallback: number): number => Number(options.get(name) ?? fallback);
const view: View = {
    animale: options.get('animale') ?? 'cane', stato: options.get('stato') ?? '',
    ora: number('ora', 16.5), giro: number('giro', 120), alza: number('alza', 10), dist: number('dist', 0), mira: number('mira', -1), avanti: number('avanti', 0),
    kira: (options.get('kira') ?? '30,0').split(',').map(Number) as [number, number], passo: number('passo', 0), pioggia: number('pioggia', 0),
    segue: options.get('segue') !== '0', segno: options.get('segno') !== '0',
};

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
sun.shadow.normalBias = 0.006;
sun.shadow.radius = 2.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
scene.add(sun, sun.target, sky);
addSky(scene, tex);

// Terra chiara con una riga ogni mezzo metro: se un piede scivola, lo si vede
const soil = new PaintMaterial();
const cell = fract(positionWorld.xz.mul(2)).sub(0.5).abs();
const line = smoothstep(0.012, 0.004, min(cell.x, cell.y).sub(0.5).abs());
soil.colorNode = mix(color('#8f8263'), color('#75694f'), line);
const ground = new Mesh(new PlaneGeometry(600, 600), soil);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Kira, per finta: un sasso nero grande come lei
const dark = new PaintMaterial();
dark.colorNode = color('#17191e');
const kira = new Mesh(new SphereGeometry(0.1, 16, 10), dark);
kira.scale.set(0.8, 1.1, 2);
kira.castShadow = true;
scene.add(kira);

const animals = await loadAnimals(tex);
const list = subjects(animals, tex);
let subject: Subject | null = null, shown = '';
const kiraAt = new Vector3(30, 0, 0), ayumiAt = new Vector3(60, 0, 60), home = new Vector3(), aim = new Vector3();
const near: Near = { kira: kiraAt, ayumi: ayumiAt, fast: 0, hour: view.ora, night: 0, rain: 0, time: 0, floor: () => 0 };

const pick = (): void => {
    if (shown === view.animale) return;
    if (subject) scene.remove(subject.root);
    const make = list[view.animale] ?? list.cane!;
    subject = make();
    shown = view.animale;
    scene.add(subject.root);
    kiraAt.set(view.kira[0], 0, view.kira[1]);
    if (!options.has('dist') || view.dist === 0) view.dist = subject.dist;
    if (!options.has('mira') || view.mira < 0) view.mira = subject.mira;
    bar();
};
const ask = (state: string): void => {
    view.stato = state;
    subject?.states[state]?.(view);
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

const sim = (dt: number): void => {
    pick();
    const dx = view.kira[0] - kiraAt.x, dz = view.kira[1] - kiraAt.z, far = Math.hypot(dx, dz);
    const step = view.passo > 0 ? Math.min(far, view.passo * dt) : far;
    if (far > 1e-6) kiraAt.set(kiraAt.x + (dx / far) * step, 0, kiraAt.z + (dz / far) * step);
    near.fast = view.passo > 0 && far > 1e-3 ? view.passo : 0;
    mood.time.value += dt;
    Object.assign(near, { hour: view.ora, night: mood.night.value, rain: view.pioggia, time: mood.time.value });
    subject!.update(dt, near);
    kira.position.set(kiraAt.x, 0.1, kiraAt.z);
    kira.visible = view.segno;
    if (far > 1e-3) kira.rotation.y = Math.atan2(dx, dz);
};

const frame = (): void => {
    setHour(view.ora, sun, sky);
    const yaw = subject!.root.rotation.y;
    const at = aim.copy(view.segue ? subject!.focus() : home).add(new Vector3(Math.sin(yaw) * view.avanti, 0, Math.cos(yaw) * view.avanti)), around = (view.giro * Math.PI) / 180, up = (view.alza * Math.PI) / 180;
    camera.position.set(at.x - Math.sin(around) * Math.cos(up) * view.dist, at.y + view.mira + Math.sin(up) * view.dist, at.z - Math.cos(around) * Math.cos(up) * view.dist);
    camera.lookAt(at.x, at.y + view.mira, at.z);
    camera.updateMatrixWorld();
    const box = Math.max(1.2, view.dist * 0.9);
    Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 1, far: 80 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.target.position.copy(at);
    sun.position.copy(mood.toSun.value).multiplyScalar(30).add(at);
    pipeline.render();
};

let manual = false, before = performance.now(), photo: ((image: string) => void) | null = null;
renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min((now - before) / 1000, 0.05);
    before = now;
    if (!manual) sim(dt);
    frame();
    photo?.(canvas.toDataURL('image/jpeg', 0.93));
    photo = null;
});

function bar(): void {
    const box = document.querySelector<HTMLDivElement>('#barra')!;
    box.replaceChildren();
    const button = (label: string, chosen: boolean, act: () => void): void => {
        const b = document.createElement('button');
        b.textContent = label;
        b.classList.toggle('scelto', chosen);
        b.onclick = act;
        box.append(b);
    };
    for (const name of Object.keys(list)) button(name, name === view.animale, () => (view.animale = name));
    box.append(document.createElement('span'));
    for (const state of Object.keys(subject?.states ?? {})) button(state, false, () => ask(state));
}

addEventListener('keydown', (event) => {
    if (event.key === 't') view.ora = (view.ora + 0.75) % 24;
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
const ray = new Raycaster(), pointer = new Vector2();
canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 2) return;
    pointer.set((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObject(ground as Object3D)[0];
    if (!hit) return;
    view.kira = [hit.point.x, hit.point.z];
    view.passo = event.shiftKey ? 4.4 : 1.1;
});
canvas.addEventListener('pointermove', (event) => {
    if (!(event.buttons & 1)) return;
    view.giro -= event.movementX * 0.4;
    view.alza = Math.min(85, Math.max(-5, view.alza + event.movementY * 0.3));
});
canvas.addEventListener('wheel', (event) => (view.dist = Math.min(80, Math.max(0.1, view.dist * Math.exp(event.deltaY * 0.001)))));

const frames = (count: number): Promise<void> => new Promise((done) => {
    const tick = (): void => (--count > 0 ? void requestAnimationFrame(tick) : done());
    requestAnimationFrame(tick);
});
const picture = (data: string): Promise<HTMLImageElement> => new Promise((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.src = data;
});

pick();
if (view.stato) ask(view.stato);
if (options.has('prova')) {
    Object.assign(window, {
        prova: {
            view, near, renderer,
            get subject() {
                return subject;
            },
            /** Un foglio di scatti: ognuno applica i suoi parametri, simula `dopo` secondi e fotografa. */
            sheet: async (shots: (Partial<View> & { dopo?: number })[], columns = 3, width = 640, height = 480): Promise<string> => {
                manual = true;
                const page = document.createElement('canvas'), rows = Math.ceil(shots.length / columns);
                page.width = columns * width;
                page.height = rows * height;
                const g = page.getContext('2d')!;
                for (const [i, shot] of shots.entries()) {
                    const { dopo = 0, stato, ...rest } = shot;
                    Object.assign(view, rest);
                    if (rest.animale && rest.animale !== shown) {
                        view.dist = rest.dist ?? 0;
                        view.mira = rest.mira ?? -1;
                        pick();
                        await renderer.compileAsync(scene, camera);
                    }
                    if (stato) ask(stato);
                    for (let t = 0; t < dopo; t += 1 / 120) sim(1 / 120);
                    await frames(8); // l'antialiasing nel tempo ha bisogno di qualche fotogramma fermo
                    const image = await picture(await new Promise<string>((done) => (photo = done)));
                    g.drawImage(image, (i % columns) * width, Math.floor(i / columns) * height, width, height);
                }
                return page.toDataURL('image/jpeg', 0.92);
            },
            /** Triangoli e chiamate di disegno dell'ultimo fotogramma. */
            cost: (): { triangles: number; calls: number } => {
                const info = renderer.info.render as unknown as { triangles: number; drawCalls: number };
                return { triangles: info.triangles, calls: info.drawCalls };
            },
        },
    });
}
await renderer.compileAsync(scene, camera);
document.body.classList.add('pronta');
