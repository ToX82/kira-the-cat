// Banco d'ascolto e di prova dei suoni. A mano: pulsanti e cursori. Da tools/audio/rendi.mjs: l'oggetto `prova`.
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { bake } from '../../src/audio/bake';
import { EFFECT_NAMES, LOOP_NAMES } from '../../src/audio/effects';
import { Sound, type Air, type Effect, type Ground, type Loop, type Tone, type Voice, type Zone } from '../../src/audio/sound';

const TONES: Tone[] = ['chiama', 'risponde', 'curiosa', 'paura', 'felice', 'sbadiglio'];
const GROUNDS: Ground[] = ['erba', 'pietra', 'terra', 'legno', 'lamiera', 'acqua'];
const ZONES: Zone[] = ['paese', 'campo', 'bosco', 'parco', 'cascina', 'frutteto', 'ferrovia', 'campi', 'negozio'];
const THEMES = ['', 'scoperta', 'acqua', 'stelle', 'temporale'] as const;
type ThemeName = 'scoperta' | 'acqua' | 'stelle' | 'temporale' | null;

/** WAV a 16 bit in base64: per portare il suono fuori dal browser. */
function wav(channels: Float32Array[], rate: number): string {
    const n = channels[0].length, c = channels.length, bytes = new Uint8Array(44 + n * c * 2), v = new DataView(bytes.buffer);
    const text = (at: number, s: string): void => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
    text(0, 'RIFF');
    v.setUint32(4, 36 + n * c * 2, true);
    text(8, 'WAVEfmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, c, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * c * 2, true);
    v.setUint16(32, c * 2, true);
    v.setUint16(34, 16, true);
    text(36, 'data');
    v.setUint32(40, n * c * 2, true);
    const pcm = new Int16Array(bytes.buffer, 44, n * c);
    for (let k = 0; k < c; k++) for (let i = 0, ch = channels[k]; i < n; i++) pcm[i * c + k] = Math.round(Math.max(-1, Math.min(1, ch[i])) * 32767);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

const DAY: Air = { hour: 11, night: 0, rain: 0, wind: 0.3, zone: 'campo', speed: 0, calm: 0.7, indoors: 0 };

interface Event { t: number; voice?: [Voice, Tone]; play?: Effect; step?: Ground; strength?: number; at?: [number, number, number]; theme?: ThemeName; air?: Partial<Air> }
interface Scene { seconds: number; air?: Partial<Air>; theme?: ThemeName; loops?: Partial<Record<Loop, number>>; purr?: number; events?: Event[]; seed?: number; volume?: Partial<Sound['volume']>; drift?: number; step?: number; light?: boolean }

const prova = {
    /** Un suono solo, così come esce dalla ricetta. */
    clip(key: string, sr = 48000): { wav: string; ms: number; seconds: number; bytes: number } {
        const before = performance.now(), baked = bake(key, sr), ms = performance.now() - before;
        return { wav: wav(baked.channels, baked.rate), ms, seconds: baked.channels[0].length / baked.rate, bytes: baked.channels.length * baked.channels[0].length * 4 };
    },

    /** Una scena intera attraverso il motore vero, fuori tempo reale: il gioco chiamerebbe `update` allo stesso modo. */
    async scene(s: Scene): Promise<{ wav: string; ms: number; nodes: number; voices: number; loops: number; beds: number }> {
        const rate = 48000, ctx = new OfflineAudioContext(2, Math.floor(s.seconds * rate), rate), sound = new Sound(ctx, s.seed ?? 7, s.light ?? false), camera = new PerspectiveCamera();
        camera.position.set(0, 0.4, 2);
        camera.updateMatrixWorld();
        Object.assign(sound.volume, s.volume ?? {});
        const air: Air = { ...DAY, ...s.air }, events = [...(s.events ?? [])].sort((a, b) => a.t - b.t), most = { nodes: 0, voices: 0, loops: 0, beds: 0 };
        sound.wake();
        sound.theme(s.theme ?? null);
        const tick = (t: number, dt: number): void => {
            if (s.drift) air.hour = (air.hour + (dt * s.drift) / 3600) % 24;
            while (events.length && events[0].t <= t) {
                const e = events.shift()!, at = new Vector3(...(e.at ?? [0, 0, 0]));
                if (e.air) Object.assign(air, e.air);
                if (e.theme !== undefined) sound.theme(e.theme);
                if (e.voice) sound.voice(e.voice[0], e.voice[1], at);
                if (e.play) sound.play(e.play, at, e.strength ?? 1);
                if (e.step) sound.step(e.step, at, e.strength ?? 1);
            }
            for (const [name, level] of Object.entries(s.loops ?? {})) sound.loop(name as Loop, null, level);
            if (s.purr) sound.purr(s.purr, new Vector3(0, 0, 1.2));
            sound.update(dt, camera, air);
            const load = sound.load;
            for (const k of Object.keys(most) as (keyof typeof most)[]) most[k] = Math.max(most[k], load[k]);
        };
        tick(0, 0.1);
        const step = s.step ?? 0.1;
        for (let t = step; t < s.seconds - 0.01; t += step) void ctx.suspend(t).then(() => {
            tick(t, step);
            void ctx.resume();
        });
        const before = performance.now(), out = await ctx.startRendering(), ms = performance.now() - before;
        return { wav: wav([out.getChannelData(0), out.getChannelData(1)], rate), ms, ...most };
    },
};
// ——— Ascolto a mano ———
const sound = new Sound(), camera = new PerspectiveCamera(), air: Air = { ...DAY }, here = new Vector3(0, 0, 0.5), on = new Map<Loop, number>(), bench = document.querySelector<HTMLElement>('#banco')!;
camera.position.set(0, 0.4, 2);
camera.updateMatrixWorld();
let purring = 0;
addEventListener('pointerdown', () => sound.wake(), true);

const section = (title: string): HTMLElement => {
    const h = document.createElement('h2'), box = document.createElement('div');
    h.textContent = title;
    bench.append(h, box);
    return box;
};
const button = (box: HTMLElement, label: string, press: (b: HTMLButtonElement) => void): void => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => press(b));
    box.append(b);
};
const slider = (box: HTMLElement, label: string, min: number, max: number, value: number, change: (v: number) => void): void => {
    const l = document.createElement('label'), input = document.createElement('input'), shown = document.createElement('span');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String((max - min) / 200), value: String(value) });
    shown.textContent = ` ${value}`;
    input.addEventListener('input', () => {
        change(Number(input.value));
        shown.textContent = ` ${Number(input.value).toFixed(2)}`;
    });
    l.append(`${label} `, input, shown);
    box.append(l);
};
const choice = <T extends string>(box: HTMLElement, label: string, values: readonly T[], change: (v: T) => void): void => {
    const l = document.createElement('label'), select = document.createElement('select');
    for (const v of values) select.add(new Option(v || 'nessuno', v));
    select.addEventListener('change', () => change(select.value as T));
    l.append(`${label} `, select);
    box.append(l);
};

for (const who of ['kira', 'ayumi'] as const) {
    const box = section(`Voce di ${who === 'kira' ? 'Kira' : 'Ayumi'}`);
    for (const tone of TONES) button(box, tone, () => sound.voice(who, tone, here));
}
const cats = section('Fusa e cicli');
button(cats, 'fusa', (b) => b.classList.toggle('on', (purring = purring ? 0 : 1) > 0));
for (const name of LOOP_NAMES) button(cats, name, (b) => {
    on.set(name, on.get(name) ? 0 : 1);
    b.classList.toggle('on', on.get(name)! > 0);
});
const fx = section('Effetti');
for (const name of EFFECT_NAMES) button(fx, name, () => sound.play(name, here));
const steps = section('Passi');
for (const ground of GROUNDS) button(steps, ground, () => {
    for (let i = 0; i < 6; i++) setTimeout(() => sound.step(ground, here, 1), i * 170);
});
const world = section('Aria e musica');
choice(world, 'zona', ZONES, (v) => (air.zone = v));
choice(world, 'tema', THEMES, (v) => sound.theme((v || null) as ThemeName));
slider(world, 'ora', 0, 24, air.hour, (v) => {
    air.hour = v;
    air.night = v < 5 || v > 21.5 ? 1 : v < 6.5 ? (6.5 - v) / 1.5 : v > 20 ? (v - 20) / 1.5 : 0;
});
slider(world, 'pioggia', 0, 1, 0, (v) => (air.rain = v));
slider(world, 'vento', 0, 1, air.wind, (v) => (air.wind = v));
slider(world, 'quiete', 0, 1, air.calm, (v) => (air.calm = v));
slider(world, 'al chiuso', 0, 1, 0, (v) => (air.indoors = v));
const volumes = section('Volumi');
slider(volumes, 'tutto', 0, 1, sound.volume.tutto, (v) => (sound.volume.tutto = v));
slider(volumes, 'musica', 0, 1, sound.volume.musica, (v) => (sound.volume.musica = v));
slider(volumes, 'effetti', 0, 1, sound.volume.effetti, (v) => (sound.volume.effetti = v));
button(volumes, 'pausa', (b) => sound.pause(b.classList.toggle('on')));

const status = document.querySelector<HTMLElement>('#stato')!;
let before = performance.now(), shown = 0;
const frame = (): void => {
    const now = performance.now(), dt = Math.min(0.1, (now - before) / 1000);
    before = now;
    for (const [name, level] of on) sound.loop(name, null, level);
    sound.purr(purring, here);
    sound.update(dt, camera, air);
    if (now - shown > 500) {
        shown = now;
        const l = sound.load;
        if (l.nodes) status.textContent = `Nodi vivi ${l.nodes} · voci ${l.voices} · cicli ${l.loops} · strati ${l.beds} · campioni in lavorazione ${l.pending}`;
    }
    requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
Object.assign(window, {
    prova: {
        ...prova,
        /** Il motore vero, in tempo reale, col lavoratore in background: accende tutto e dice quanto pesa. */
        live(): Sound['load'] & { state: string } {
            return { ...sound.load, state: (sound as unknown as { ctx: AudioContext | null }).ctx?.state ?? 'spento' };
        },
        busy(): void {
            air.rain = 0.9;
            air.wind = 0.8;
            air.zone = 'paese';
            air.hour = 19.5;
            purring = 1;
            for (const name of LOOP_NAMES) on.set(name, 1);
            for (const who of ['kira', 'ayumi'] as const) for (const tone of TONES) sound.voice(who, tone, here);
            for (const name of EFFECT_NAMES) sound.play(name, here);
        },
        pause: (on: boolean) => sound.pause(on),
    },
});
document.body.classList.add('pronta');
