import { HemisphereLight, PCFShadowMap, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { fieldOfView, Follow, VIEWS } from './camera/follow';
import { loadAnimals } from './animals';
import { Sound } from './audio/sound';
import { Ayumi } from './cats/ayumi';
import { Cat, pelt } from './cats/cat';
import { Walker } from './cats/walker';
import { listen, note } from './core/diary';
import { Input } from './core/input';
import { Governor, guess, quality, type Profile } from './core/quality';
import { careFrom, isBlank, lost, retreat } from './core/rescue';
import { fresh, load, loadOptions, store, storeOptions } from './core/save';
import { Touch } from './core/touch';
import { finish } from './render/finish';
import { mood, setHour } from './render/mood';
import { addSky } from './render/sky';
import { loadTextures } from './render/textures';
import type { Memory } from './story/memories';
import { Story } from './story/story';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { addAlps } from './world/alps';
import { addBuildings } from './world/buildings';
import { loadAlps, loadWorld } from './world/data';
import { Grass } from './world/grass';
import { addGround, addSlabs, Land } from './world/ground';
import { addRailway } from './world/lines';
import { motes } from './world/motes';
import { buildPhysics } from './world/physics';
import { addProps } from './world/props';
import { loadThings } from './world/things';
import { Trees } from './world/trees';
import { Water } from './world/water';
import { Weather } from './world/weather';

/** Se il processo grafico del browser si riavvia mentre la pagina si apre, il primo tentativo va a vuoto e il secondo no. */
async function hasWebGPU(wish: GPURequestAdapterOptions): Promise<boolean> {
    if (!navigator.gpu) return false;
    for (let left = 2; left > 0; left--) {
        if (await navigator.gpu.requestAdapter(wish).catch(() => null)) return true;
        await new Promise((next) => setTimeout(next, 350));
    }
    return false;
}

function cardName(gl?: WebGL2RenderingContext): string {
    const known = gl?.getExtension('WEBGL_debug_renderer_info');
    return known ? String(gl!.getParameter(known.UNMASKED_RENDERER_WEBGL)) : '';
}

/** La fotografia per l'album: il centro del fotogramma, piccola come una cartolina. */
function snapshot(from: HTMLCanvasElement): string {
    const card = document.createElement('canvas'), wide = Math.min(from.width, (from.height * 16) / 9), high = (wide * 9) / 16;
    card.width = 320;
    card.height = 180;
    card.getContext('2d')!.drawImage(from, (from.width - wide) / 2, (from.height - high) / 2, wide, high, 0, 0, 320, 180);
    return card.toDataURL('image/jpeg', 0.78);
}

/** Un angolo riportato tra −π e π. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const NO_GRAPHICS = 'Su questo dispositivo la grafica non riesce a partire. Prova con un altro browser, per esempio Chrome o Firefox aggiornati. Tocca per provare lo stesso.';

async function start(): Promise<void> {
    listen();
    const options = new URLSearchParams(location.search), care = careFrom(location.search);
    const canvas = document.querySelector<HTMLCanvasElement>('#scena')!, choices = loadOptions(), trial = options.has('prova');
    const veil = document.querySelector<HTMLElement>('#velo')!;

    const giveUp = (): void => {
        clearTimeout(slow);
        veil.querySelector('p')!.textContent = NO_GRAPHICS;
        veil.classList.remove('via');
        veil.addEventListener('click', () => veil.classList.add('via'), { once: true });
    };
    const slow = setTimeout(() => {
        veil.querySelector('p')!.textContent = 'Ci vuole più del solito. Se non parte, controlla che nel browser sia attiva l’accelerazione hardware.';
    }, 15000);

    const handheld = matchMedia('(pointer: coarse) and (hover: none)').matches;
    const wish: GPURequestAdapterOptions = options.has('gpu') ? {} : { powerPreference: 'high-performance' };
    const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: options.has('gl') || !(await hasWebGPU(wish)), ...wish });
    await renderer.init();
    renderer.onDeviceLost = (info) => lost(`${info.api} ${info.message}`, giveUp);
    const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean; device?: GPUDevice; gl?: WebGL2RenderingContext };
    const webgpu = backend.isWebGPUBackend === true;
    const card = webgpu ? backend.device?.adapterInfo?.vendor ?? '' : cardName(backend.gl);
    const q = quality((options.get('q') as Profile | null) ?? (care ? 'minimo' : (choices.profile as Profile) || guess(webgpu, card, handheld)));
    pelt.layers = q.fur;
    note('avvio', { profilo: q.profile, prudenza: care, webgpu, card, handheld, schermo: [innerWidth, innerHeight, devicePixelRatio], browser: navigator.userAgent });

    const [world, alps, tex] = await Promise.all([loadWorld(), loadAlps(), loadTextures(q.texels)]);
    const [physics, things, animals] = await Promise.all([buildPhysics(world), loadThings(tex), loadAnimals(tex)]);
    note('mondo caricato');

    const scene = new Scene(), land = new Land(world, tex);
    SunLight.registerNode(SunLightNode);
    const sun = new SunLight(0xffffff, 3), sky = new HemisphereLight(0xffffff, 0xffffff, 1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(q.shadows, q.shadows);
    sun.shadow.camera.far = q.profile === 'alto' ? 130 : 80;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3.2;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    scene.add(sun, sky);

    addSky(scene, tex);
    addAlps(scene, alps, tex);
    scene.add(addGround(land), addSlabs(land), addBuildings(land), addRailway(land), await addProps(land));
    const grass = new Grass(land, q.grass), trees = new Trees(land, q.trees);
    scene.add(grass, trees, motes());

    const known = trial ? null : load(), save = known ?? fresh();
    if (options.has('ora')) save.hour = Number(options.get('ora'));
    const spot = (x: number, z: number): Vector3 => new Vector3(x, world.height(x, z), z);
    const home = known ? new Vector3(...save.at) : spot(save.at[0], save.at[2]);
    const walker = new Walker(physics, home), [kira, ayumi] = await Promise.all([Cat.load(tex), Ayumi.load(physics, tex, home)]);
    walker.heading = 2.4;
    scene.add(kira, ayumi.cat);
    const follow = new Follow(physics, world.height), { camera } = follow, sound = new Sound();
    follow.yaw = 0.9;
    if (choices.view in VIEWS) follow.view = choices.view;
    follow.snap(walker.position);

    const pipeline = care === 2 ? { render: () => renderer.render(scene, camera) } : finish(renderer, scene, camera, q);
    const input = new Input(canvas), fingers = navigator.maxTouchPoints > 0 && matchMedia('(any-pointer: coarse)').matches, touch = fingers ? new Touch(canvas, input) : null;
    touch?.show(false);
    if (fingers) input.device = 'dita';
    const hud = new Hud(input);
    let wanted: Memory | null = null;
    const weather = new Weather(land, q.effects ? 1 : 0.4), water = new Water(land, q.profile === 'alto' || q.profile === 'medio');
    const story = await Story.tell({ land, physics, scene, follow, kira: walker, kiraCat: kira, ayumi, sound, things, animals, weather, water, grass, save, light: !q.effects || handheld }, (id) => (wanted = id)), { play } = story;
    story.flowing = !options.has('fermo');

    const keep = (): void => {
        if (trial) return;
        if (walker.grounded) save.at = [walker.position.x, walker.position.y, walker.position.z];
        store(save);
    };
    const apply = (): void => {
        sound.volume.tutto = choices.tutto;
        sound.volume.musica = choices.musica;
        sound.volume.effetti = choices.effetti;
        input.pace = choices.pace;
        input.flip = choices.flip;
        follow.handheld = choices.handheld ? 1 : 0;
    };
    const wake = (): void => {
        menu.close();
        sound.wake();
        sound.pause(false);
        if (story.dozing) follow.pitch = follow.view === 'occhi' ? 0 : 0.16;
        story.dozing = false;
        follow.aside = 0;
        follow.staged = null;
        input.awake = true;
        touch?.show(true);
        if (!fingers) void input.lock();
    };
    /** Sul titolo le gatte si spostano a destra del menu; su uno schermo largo e basso il menu occupa di più. */
    const beside = (): number => (innerWidth > innerHeight ? 0.26 + Math.max(0, innerWidth / innerHeight - 1.78) * 0.7 : 0);
    const stop = (page: 'titolo' | 'pausa'): void => {
        input.awake = false;
        input.unlock();
        touch?.show(false);
        hud.hide();
        story.dozing = page === 'titolo';
        if (page === 'titolo') {
            follow.pitch = 0.5;
            follow.staged = 1;
            follow.aside = beside();
        }
        sound.pause(page === 'pausa');
        keep();
        menu.open(page, page === 'pausa' || known || save.seconds > 5 ? save : null);
    };
    const menu = new Menu(choices, {
        play: wake,
        title: () => {
            menu.close();
            stop('titolo');
        },
        restart: () => {
            store(fresh());
            location.reload();
        },
        options: () => {
            apply();
            storeOptions(choices);
        },
        noise: (what) => sound.play(what),
    }, fingers);
    apply();
    story.onRest = keep;
    addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && input.awake && !trial) stop('pausa');
    });
    let stale = true;
    const fit = (scale: number): void => {
        renderer.setPixelRatio(Math.min(devicePixelRatio, Math.min(devicePixelRatio, 1.5) * scale));
        renderer.setSize(innerWidth, innerHeight, false);
        camera.aspect = innerWidth / innerHeight;
        camera.fov = fieldOfView(camera.aspect);
        camera.updateProjectionMatrix();
        if (story.dozing) follow.aside = beside();
        stale = true;
    };
    const governor = new Governor(q, fit);
    if (options.has('scala')) governor.scale = Number(options.get('scala'));
    fit(governor.scale);
    addEventListener('resize', () => fit(governor.scale));

    let drawn = 0, before = performance.now(), posed: ((dt: number) => void) | null = null, photo: ((image: string) => void) | null = null, looked: ((seen: boolean) => void) | null = null;
    /** Vero appena un fotogramma mostra qualcosa. I primi possono essere vuoti mentre la scheda prepara i programmi: ci si arrende solo dopo molti, e dopo qualche secondo. */
    const visible = async (): Promise<boolean> => {
        if (webgpu) return true; // lì la tela riletta risulta vuota anche quando si vede, e i guasti arrivano da onDeviceLost
        const until = performance.now() + 4000;
        for (let empty = 0; empty < 40 || performance.now() < until; empty++) {
            if (await new Promise<boolean>((done) => (looked = done))) return true;
        }
        return false;
    };
    let unsaved = 0;
    /** Il mondo va avanti di un passo, senza disegnare. */
    const live = (dt: number): void => {
        save.seconds += dt;
        if ((unsaved += dt) > 30) {
            unsaved = 0;
            keep();
        }
        mood.time.value += dt;
        if (input.take('visuale')) {
            follow.next();
            choices.view = follow.view;
            storeOptions(choices);
        }
        const { x, y } = input.move, s = Math.sin(follow.yaw), c = Math.cos(follow.yaw), lying = kira.curl > 0.12 ? 0 : 1;
        // Con i suoi occhi si è lei: anche da ferma il corpo si volta dove si guarda, e la zampata va lì
        if (follow.inside && !x && !y) walker.heading += wrap(follow.yaw + Math.PI - walker.heading) * Math.min(1, dt * 6);
        walker.update(dt, { x: (x * c - y * s) * lying, z: (-x * s - y * c) * lying, run: input.run, sneak: input.sneak, jump: input.take('salta') && lying === 1 });
        kira.crouching = walker.sneaking;
        kira.update(dt, walker, mood.time.value);
        setHour(save.hour, sun, sky);
        Object.assign(play.deeds, { paw: input.take('zampata'), meow: input.take('miagola'), sniff: input.take('annusa'), nap: input.nap });
        story.update(dt);
        if (posed) posed(dt);
        else {
            const { position, velocity } = walker, cover = land.coverAt(position.x, position.z);
            follow.update(dt, { position, velocity, eyes: kira.eyeLevel(), cover, covered: walker.ducking, curled: !lying }, input.takeLook());
        }
        mood.focus.value = posed ? 1.5 : Math.max(0.6, camera.position.distanceTo(walker.position));
        kira.visible = !follow.inside || posed !== null;
        camera.updateMatrixWorld();
    };
    const draw = (): void => {
        grass.follow(camera.position.x, camera.position.z);
        grass.eye.value.copy(camera.position);
        trees.update(camera);
        pipeline.render();
        drawn++;
        // Un'immagine WebGPU si può leggere solo nello stesso istante in cui è disegnata
        const tell = looked;
        looked = null;
        tell?.(!isBlank(canvas));
        photo?.(canvas.toDataURL('image/jpeg', 0.92));
        photo = null;
        if (wanted) {
            save.memories[wanted] = snapshot(canvas);
            wanted = null;
            keep();
        }
    };
    renderer.setAnimationLoop(() => {
        const now = performance.now(), dt = Math.min((now - before) / 1000, 0.5);
        before = now;
        input.poll(dt);
        menu.poll();
        if (input.take('pausa')) {
            if (menu.page) menu.back();
            else stop('pausa');
        }
        // In pausa l'ultimo fotogramma resta sullo schermo e la scheda grafica riposa
        const paused = !input.awake && !story.dozing;
        if (paused && !stale) return;
        stale = false;
        if (!options.has('scala')) governor.frame(dt);
        live(Math.min(dt, 0.1));
        if (input.awake && choices.hints) hud.draw(story.coach, camera);
        else hud.hide();
        draw();
    });

    if (options.has('prova')) {
        Object.assign(window, {
            gioco: {
                profile: q.profile, webgpu, walker, follow, input, story, play, menu, save, mood, ayumi, kira, weather, water, wake, stop, live, world,
                hour: (h: number) => (save.hour = h),
                flow: (on: boolean) => (story.flowing = on),
                cat: (cx: number, cz: number, heading: number) => {
                    walker.place(new Vector3(cx, play.floor(cx, cz), cz));
                    walker.heading = heading;
                    const [ax, az] = [cx + Math.cos(heading) * 0.5, cz - Math.sin(heading) * 0.5];
                    ayumi.place(play.clear(cx, cz, ax, az, 0) ? new Vector3(ax, play.floor(ax, az), az) : walker.position);
                },
                /** Inquadratura fissa: posizione, altezza dal suolo, direzione in gradi bussola, inclinazione, campo visivo. */
                pose: (px: number, pz: number, up: number, bearing: number, tilt = 0, fov = 58) => {
                    posed = () => {
                        const b = (bearing * Math.PI) / 180, k = (tilt * Math.PI) / 180;
                        camera.position.set(px, world.height(px, pz) + up, pz);
                        camera.lookAt(camera.position.x + Math.sin(b) * Math.cos(k), camera.position.y + Math.sin(k), camera.position.z - Math.cos(b) * Math.cos(k));
                        if (camera.fov !== fov) {
                            camera.fov = fov;
                            camera.updateProjectionMatrix();
                        }
                    };
                },
                free: () => (posed = null),
                photo: () => new Promise<string>((done) => (photo = done)),
                info: () => ({ ...renderer.info.render, memory: renderer.info.memory.geometries, scale: governor.scale }),
            },
        });
    }
    if (trial) wake();
    else stop('titolo');
    await renderer.compileAsync(scene, camera);
    clearTimeout(slow);
    if (!(await visible())) return void (retreat('immagine nera') || giveUp());
    veil.classList.add('via');
    note('si vede');
    setTimeout(async () => {
        // Un guasto può spandersi di fotogramma in fotogramma: si ricontrolla a gioco avviato
        if (!(await visible())) return void (retreat('diventata nera') || giveUp());
        note('dopo sei secondi', { fotogrammi: drawn, scala: governor.scale, triangoli: renderer.info.render.triangles });
    }, 6000);
}

start().catch((error: unknown) => {
    console.error(error);
    note('fermo', String((error as Error)?.stack ?? error));
    document.querySelector('#velo p')!.textContent = 'Non riesco ad avviare il gioco: il browser deve avere WebGPU o WebGL 2 attivi. Prova ad aggiornarlo o a usare Chrome, Edge o Firefox recenti.';
});
