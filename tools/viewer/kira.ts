// Prova delle gatte fuori dal gioco: stesso materiale, stessa luce, stessa finitura.
// Parametri: ?modo=passo&ora=18.4&giro=90&alza=8&dist=0.9&mira=0.11&ruota=0&ciambella=1&dorme=1, ?gatta=ayumi, ?coppia per averle tutte e due
// (e ?prova per gli scatti automatici, ?gl per WebGL, ?pelo=8 per gli strati di pelo, ?verso=0 per girare la seconda come la prima). Tasti: 1-9 andature, q w e a s d f g h i gesti, c acciambellata, z dorme.
import { DirectionalLight, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGPURenderer, type SkinnedMesh } from 'three/webgpu';
import { color, fract, min, mix, positionWorld, smoothstep } from 'three/tsl';
import { ayumiLook } from '../../src/cats/ayumi';
import { Cat, pelt, type Act } from '../../src/cats/cat';
import type { Walker } from '../../src/cats/walker';
import { quality } from '../../src/core/quality';
import { finish } from '../../src/render/finish';
import { mood, setHour } from '../../src/render/mood';
import { PaintMaterial } from '../../src/render/paint';
import { addSky } from '../../src/render/sky';
import { loadTextures } from '../../src/render/textures';

const MODES = ['ferma', 'seduta', 'acquattata', 'felpato', 'passo', 'trotto', 'galoppo', 'salto', 'tondo'] as const;
type Mode = (typeof MODES)[number];
const SPEED: Record<Mode, number> = { ferma: 0, seduta: 0, acquattata: 0, felpato: 0.45, passo: 1.15, trotto: 2.5, galoppo: 4.4, salto: 2.5, tondo: 1.15 };

interface View {
    modo: Mode;
    ora: number;
    /** Gradi attorno alla gatta: 0 da dietro, 90 dal suo fianco sinistro, 180 di fronte. */
    giro: number;
    alza: number;
    dist: number;
    mira: number;
    /** Direzione della gatta nel mondo, in gradi: cambia da dove le arriva il sole. */
    ruota: number;
    ciambella: number;
    dorme: number;
}

const options = new URLSearchParams(location.search);
const number = (name: string, fallback: number): number => Number(options.get(name) ?? fallback);
const view: View = {
    modo: (options.get('modo') as Mode | null) ?? 'ferma',
    ora: number('ora', 17.9), giro: number('giro', 115), alza: number('alza', 10), dist: number('dist', 0.9), mira: number('mira', 0.11), ruota: number('ruota', 0), ciambella: number('ciambella', 0), dorme: number('dorme', 0),
};

const canvas = document.querySelector<HTMLCanvasElement>('#scena')!;
// Se il processo grafico del browser si riavvia mentre la pagina si apre, il primo tentativo va a vuoto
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
Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 1, far: 60 });
sun.shadow.normalBias = 0.004;
sun.shadow.radius = 2.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
scene.add(sun, sun.target, sky);
addSky(scene, tex);

// Terra battuta con una riga ogni 25 cm: se un piede scivola, lo si vede
const soil = new PaintMaterial();
const cell = fract(positionWorld.xz.mul(4)).sub(0.5).abs();
const line = smoothstep(0.012, 0.004, min(cell.x, cell.y).sub(0.5).abs());
soil.colorNode = mix(color('#7a6a58'), color('#4a4038'), line);
const ground = new Mesh(new PlaneGeometry(600, 600), soil);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

pelt.layers = number('pelo', pelt.layers);
const white = options.get('gatta') === 'ayumi';
const kira = await Cat.load(tex, white ? await ayumiLook() : {});
scene.add(kira);
const still = (): Pick<Walker, 'position' | 'velocity' | 'heading' | 'grounded' | 'pitch' | 'roll'> => ({ position: new Vector3(), velocity: new Vector3(), heading: 0, grounded: true, pitch: 0, roll: 0 });
const walker = still();
// L'altra sorella, ferma accanto: acciambellate devono comporsi
const other = options.has('coppia') ? await Cat.load(tex, white ? {} : await ayumiLook()) : null, beside = still();
if (other) scene.add(other);
const PAIR = { x: number('px', 0.07), z: number('pz', 0.11) };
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

let speed = 0, clock = 0, sinceJump = 0;
const sim = (dt: number): void => {
    clock += dt;
    const turn = (view.ruota * Math.PI) / 180;
    if (view.modo === 'tondo') walker.heading += dt * 1.3;
    else walker.heading = turn;
    speed += (SPEED[view.modo] - speed) * Math.min(1, 8 * dt);
    walker.velocity.x = Math.sin(walker.heading) * speed;
    walker.velocity.z = Math.cos(walker.heading) * speed;
    sinceJump += dt;
    if (view.modo === 'salto' && walker.grounded && sinceJump > 1.5) {
        walker.velocity.y = 4.3 + speed * 0.12;
        walker.grounded = false;
        sinceJump = 0;
    }
    if (!walker.grounded) walker.velocity.y -= 11.5 * dt;
    walker.position.addScaledVector(walker.velocity, dt);
    if (walker.position.y <= 0) {
        walker.position.y = 0;
        walker.velocity.y = 0;
        walker.grounded = true;
    }
    kira.crouching = view.modo === 'acquattata' ? true : view.modo === 'ferma' || view.modo === 'seduta' ? false : null;
    kira.patience = view.modo === 'ferma' ? Infinity : view.modo === 'seduta' ? 0.5 : 3.5;
    mood.time.value += dt;
    kira.curl = view.ciambella;
    kira.sleeping = view.dorme > 0;
    kira.update(dt, walker as Walker, mood.time.value);
    if (!other) return;
    const s = Math.sin(walker.heading), c = Math.cos(walker.heading);
    beside.position.set(walker.position.x + c * PAIR.x + s * PAIR.z, 0, walker.position.z - s * PAIR.x + c * PAIR.z);
    beside.heading = walker.heading + (number('verso', 180) * Math.PI) / 180;
    other.patience = Infinity;
    other.curl = view.ciambella;
    other.sleeping = view.dorme > 0;
    other.update(dt, beside as Walker, mood.time.value);
};

const frame = (): void => {
    setHour(view.ora, sun, sky);
    const at = walker.position, around = ((view.giro + view.ruota) * Math.PI) / 180, up = (view.alza * Math.PI) / 180;
    camera.position.set(at.x - Math.sin(around) * Math.cos(up) * view.dist, at.y + view.mira + Math.sin(up) * view.dist, at.z - Math.cos(around) * Math.cos(up) * view.dist);
    camera.lookAt(at.x, at.y + view.mira, at.z);
    camera.updateMatrixWorld();
    mood.focus.value = Math.max(0.6, view.dist);
    sun.target.position.copy(at);
    sun.position.copy(mood.toSun.value).multiplyScalar(20).add(at);
    pipeline.render();
};

let manual = false, before = performance.now(), photo: ((image: string) => void) | null = null;
renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min((now - before) / 1000, 0.05);
    before = now;
    if (!manual) sim(dt);
    frame();
    // Un'immagine WebGPU si può leggere solo nello stesso istante in cui è disegnata
    photo?.(canvas.toDataURL('image/jpeg', 0.93));
    photo = null;
});

addEventListener('keydown', (event) => {
    const mode = MODES[Number(event.key) - 1];
    if (mode) view.modo = mode;
    const act = ({ q: 'zampata', w: 'miagola', e: 'annusa', a: 'stira', s: 'sbadiglia', d: 'lava', f: 'dondola', g: 'spavento', h: 'rotola' } as Partial<Record<string, Act>>)[event.key];
    if (act) kira.act(act);
    if (event.key === 'c') view.ciambella = 1 - view.ciambella;
    if (event.key === 'z') view.dorme = 1 - view.dorme;
    if (event.key === 't') view.ora = (view.ora + 0.75) % 24;
    if (event.key === 'r') view.ruota = (view.ruota + 30) % 360;
});
canvas.addEventListener('pointermove', (event) => {
    if (!event.buttons) return;
    view.giro -= event.movementX * 0.4;
    view.alza = Math.min(85, Math.max(-5, view.alza + event.movementY * 0.3));
});
canvas.addEventListener('wheel', (event) => (view.dist = Math.min(6, Math.max(0.15, view.dist * Math.exp(event.deltaY * 0.001)))));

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
            kira, walker, view,
            /** Un foglio di scatti: ognuno riparte da ferma, simula `dopo` secondi e fotografa. */
            sheet: async (shots: (Partial<View> & { dopo?: number; gesto?: Act })[], columns = 3, width = 640, height = 480): Promise<string> => {
                manual = true;
                const page = document.createElement('canvas'), rows = Math.ceil(shots.length / columns);
                page.width = columns * width;
                page.height = rows * height;
                const g = page.getContext('2d')!;
                for (const [i, shot] of shots.entries()) {
                    const { gesto, ...rest } = shot;
                    Object.assign(view, rest);
                    if (gesto) kira.act(gesto);
                    for (let t = 0; t < (rest.dopo ?? 0); t += 1 / 120) sim(1 / 120);
                    await frames(8); // l'antialiasing nel tempo ha bisogno di qualche fotogramma fermo
                    const image = await picture(await new Promise<string>((done) => (photo = done)));
                    g.drawImage(image, (i % columns) * width, Math.floor(i / columns) * height, width, height);
                }
                return page.toDataURL('image/jpeg', 0.92);
            },
            /** Stiramento degli spigoli della pelle rispetto al riposo, campionato lungo `seconds` dopo `lead` secondi: il peggiore e il 99,9° percentile. */
            stretch: (mode: Mode, lead: number, seconds: number): { worst: number; most: number; where: number[] } => {
                manual = true;
                view.modo = mode;
                let skin: SkinnedMesh | null = null;
                kira.traverse((part) => {
                    const mesh = part as SkinnedMesh;
                    if (mesh.isSkinnedMesh && (!skin || mesh.geometry.index!.count > skin.geometry.index!.count)) skin = mesh;
                });
                const mesh = skin as unknown as SkinnedMesh, index = mesh.geometry.index!, rest = mesh.geometry.getAttribute('position');
                const a = new Vector3(), b = new Vector3(), now: Vector3[] = Array.from({ length: rest.count }, () => new Vector3());
                for (let t = 0; t < lead; t += 1 / 120) sim(1 / 120);
                let worst = 0, most = 0, where = [0, 0, 0];
                for (let t = 0, n = 0; t < seconds || n === 0; t += 1 / 120, n++) {
                    sim(1 / 120);
                    if (n % 4) continue;
                    kira.updateMatrixWorld(true);
                    mesh.skeleton.update();
                    for (let i = 0; i < rest.count; i++) mesh.getVertexPosition(i, now[i]!);
                    const ratios: number[] = [];
                    for (let i = 0; i < index.count; i += 3) {
                        for (let k = 0; k < 3; k++) {
                            const p = index.getX(i + k), q = index.getX(i + ((k + 1) % 3));
                            const before = a.fromBufferAttribute(rest, p).distanceTo(b.fromBufferAttribute(rest, q));
                            if (before < 1e-5) continue;
                            const ratio = now[p]!.distanceTo(now[q]!) / before;
                            ratios.push(ratio);
                            if (ratio > worst) [worst, where] = [ratio, a.add(b).multiplyScalar(0.5).toArray().map((v) => Math.round(v * 1000))];
                        }
                    }
                    ratios.sort((x, y) => x - y);
                    most = Math.max(most, ratios[Math.floor(ratios.length * 0.999)]!);
                }
                return { worst, most, where };
            },
            /** Di quanto si sposta nel mondo un piede mentre appoggia: dovrebbe restare vicino a zero. */
            slip: (mode: Mode, seconds = 3): { worst: number; mean: number; samples: number; high: number; legs: string[] } => {
                manual = true;
                view.modo = mode;
                for (let t = 0; t < 2; t += 1 / 120) sim(1 / 120);
                const bones = ['fingersL', 'fingersR', 'toesL', 'toesR'].map((name) => kira.getObjectByName(name)!);
                const last = bones.map(() => new Vector3()), held = bones.map(() => false), at = new Vector3();
                let worst = 0, total = 0, samples = 0, high = 0;
                const each = bones.map(() => ({ total: 0, samples: 0, high: 0 }));
                for (let t = 0; t < seconds; t += 1 / 120) {
                    sim(1 / 120);
                    kira.updateMatrixWorld(true);
                    for (const [i, bone] of bones.entries()) {
                        bone.getWorldPosition(at);
                        // Conta solo mentre l'andatura dichiara la zampa in appoggio, dal secondo fotogramma
                        const down = kira.planted(i);
                        if (down && held[i]) {
                            const speed = Math.hypot(at.x - last[i]!.x, at.z - last[i]!.z) * 120;
                            worst = Math.max(worst, speed);
                            total += speed;
                            samples++;
                            high = Math.max(high, at.y - walker.position.y);
                            const leg = each[i]!;
                            leg.total += speed;
                            leg.samples++;
                            leg.high = Math.max(leg.high, at.y - walker.position.y);
                        }
                        held[i] = down;
                        last[i]!.copy(at);
                    }
                }
                const legs = each.map((leg) => `${(leg.total / Math.max(leg.samples, 1)).toFixed(3)} m/s a ${Math.round(leg.high * 1000)} mm`);
                return { worst, mean: samples ? total / samples : 0, samples, high, legs };
            },
        },
    });
}
await renderer.compileAsync(scene, camera);
document.body.classList.add('pronta');
