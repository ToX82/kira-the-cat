// Tutto il suono del gioco, sintetizzato con la Web Audio API: nessun file, nessuna libreria.
// I campioni si preparano in background (baker.ts) e qui si suonano soltanto: pochi nodi, nessuno creato a ogni fotogramma.
import type { Camera, Vector3 } from 'three/webgpu';
import { BEDS, Blend, EVERY, layers, VARIANTS, type Air, type Layer, type Zone } from './ambience';
import { bake } from './bake';
import { between, clamp, mix, rng, type Rng } from './dsp';
import type { Effect, Ground, Loop } from './effects';
import { SAMPLED, sampleFor, type Instrument } from './instruments';
import { Composer, type Mood, type Note, type Theme } from './music';
import type { Tone, Voice } from './voices';

export type { Air, Effect, Ground, Loop, Tone, Voice, Zone };

const TONES: Tone[] = ['chiama', 'risponde', 'curiosa', 'paura', 'felice', 'sbadiglio'];
const GROUNDS: Ground[] = ['erba', 'pietra', 'terra', 'legno', 'lamiera', 'acqua'];

/** Forza di ogni effetto e distanza (in metri) entro cui si sente pieno; oltre cala con la distanza. */
const EFFECT: Record<Effect, [gain: number, reach: number, variants: number]> = {
    salto: [0.22, 3, 2], atterra: [0.3, 3, 2], zampata: [0.3, 3, 2], raccogli: [0.3, 3, 1], posa: [0.3, 3, 1], scoperta: [0.34, 6, 1], carrello: [0.4, 5, 1], urto: [0.4, 4, 2],
    porte: [0.35, 5, 1], tuono: [0.8, 80, 2], campana: [0.5, 45, 1], chiusa: [0.5, 6, 1], ali: [0.35, 5, 2], abbaio: [0.55, 8, 2], gallina: [0.28, 5, 2], corvo: [0.32, 9, 2],
    campanellino: [0.25, 3, 1], mela: [0.35, 4, 2], castagna: [0.3, 3, 2], bruciatore: [0.4, 35, 1], fischio: [0.42, 60, 1], pagina: [0.3, 3, 1], tocco: [0.22, 3, 1],
};
const LOOP: Record<Loop, [gain: number, reach: number]> = { treno: [0.7, 25], acqua: [0.4, 4], pioggia: [0.4, 4], frigo: [0.25, 2.5], storni: [0.4, 22], fontana: [0.35, 3], russa: [0.45, 2.2] };
const BED: Partial<Record<Layer, number>> = { cicale: 0.2, grilli: 0.28, vento: 0.4, foglie: 0.2, voci: 0.16, frigo: 0.07, pioggia: 0.55 };
const SPARSE: Partial<Record<Layer, number>> = { uccelli: 0.2, rondini: 0.15, stoviglie: 0.08, tuoni: 0.45 };
const NOTE: Record<Instrument, number> = { piano: 0.85, corde: 0.58, archi: 0.44, campanelli: 0.4 };
/** Chi vince quando le voci sono troppe: le gatte, poi gli effetti, poi i passi, poi i rumori dell'aria. */
const RANK = { cat: 3, effect: 2, step: 1, air: 0 };

export interface Sounding { id: number; rank: number; loud: number; until: number }

/** Limite alle voci contemporanee: se è pieno, entra solo chi conta più della voce più debole, che lascia il posto. */
export class Voices {
    readonly live: Sounding[] = [];
    private count = 0;

    constructor(readonly limit: number) {}

    admit(now: number, rank: number, loud: number, until: number): { id: number; stolen: number | null } | null {
        for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].until <= now) this.live.splice(i, 1);
        let stolen: number | null = null;
        if (this.live.length >= this.limit) {
            let weak = this.live[0];
            for (const v of this.live) if (v.rank < weak.rank || (v.rank === weak.rank && v.loud < weak.loud)) weak = v;
            if (weak.rank > rank || (weak.rank === rank && weak.loud >= loud)) return null;
            this.drop(weak.id);
            stolen = weak.id;
        }
        const id = ++this.count;
        this.live.push({ id, rank, loud, until });
        return { id, stolen };
    }

    drop(id: number): void {
        const i = this.live.findIndex((v) => v.id === id);
        if (i >= 0) this.live.splice(i, 1);
    }
}

/** Quanto resta di un suono a `distance` metri, se entro `reach` si sente pieno. Come la curva dei PannerNode. */
export const fall = (distance: number, reach: number): number => reach / (reach + Math.max(0, distance - reach));

interface Waiting { since: number; then: ((buffer: AudioBuffer) => void)[] }

/** Magazzino dei campioni. Li chiede al lavoratore in background; se non c'è, li prepara da sé uno per volta. */
class Bank {
    private readonly made = new Map<string, AudioBuffer>();
    private readonly waiting = new Map<string, Waiting>();
    private readonly queue: string[] = [];
    private worker: Worker | null = null;

    constructor(private readonly ctx: BaseAudioContext, private readonly background: boolean) {
        if (!background) return;
        try {
            this.worker = new Worker(new URL('./baker.ts', import.meta.url), { type: 'module' });
            this.worker.onmessage = ({ data }: MessageEvent<{ key: string; channels: Float32Array[]; rate: number }>) => this.store(data.key, data.channels, data.rate);
            this.worker.onerror = () => {
                // Senza lavoratore si fa in casa: tutto ciò che era in attesa torna in coda
                this.worker = null;
                this.queue.push(...this.waiting.keys());
            };
        } catch {
            this.worker = null;
        }
    }

    get pending(): number {
        return this.waiting.size;
    }

    /** Il campione se è pronto; altrimenti lo mette in lavorazione. */
    get(key: string): AudioBuffer | undefined {
        const ready = this.made.get(key);
        if (ready) return ready;
        if (!this.waiting.has(key)) {
            this.waiting.set(key, { since: this.ctx.currentTime, then: [] });
            if (!this.background) {
                const baked = bake(key, this.ctx.sampleRate);
                this.store(key, baked.channels, baked.rate);
            } else if (this.worker) this.worker.postMessage({ key, rate: this.ctx.sampleRate });
            else this.queue.push(key);
        }
        return this.made.get(key);
    }

    /** Suona appena pronto, ma solo se nel frattempo non è passato troppo tempo: un passo in ritardo è peggio di un passo muto. */
    use(key: string, then: (buffer: AudioBuffer) => void, patience = 0.25): void {
        const ready = this.get(key);
        if (ready) return then(ready);
        const since = this.ctx.currentTime;
        this.waiting.get(key)?.then.push((buffer) => {
            if (this.ctx.currentTime - since <= patience) then(buffer);
        });
    }

    forget(key: string): void {
        this.made.delete(key);
    }

    /** Senza lavoratore: un campione per fotogramma. */
    tick(): void {
        const key = this.queue.shift();
        if (key === undefined || this.made.has(key)) return;
        const baked = bake(key, this.ctx.sampleRate);
        this.store(key, baked.channels, baked.rate);
    }

    private store(key: string, channels: Float32Array[], rate: number): void {
        const buffer = this.ctx.createBuffer(channels.length, channels[0].length, rate);
        channels.forEach((c, i) => buffer.getChannelData(i).set(c));
        this.made.set(key, buffer);
        const waiting = this.waiting.get(key);
        this.waiting.delete(key);
        for (const then of waiting?.then ?? []) then(buffer);
    }
}

interface Running { source: AudioBufferSourceNode; gain: GainNode; panner: PannerNode; set: number; idle: number }
interface Shot { gain: number; rank: number; rate?: number; at?: Vector3; pan?: number; reach?: number; when?: number; into?: AudioNode }

/** Curva del limitatore finale: dritta fino a 0,7, poi piega senza mai superare 1. L'ingresso arriva dimezzato. */
function knee(): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) {
        const x = ((i / (curve.length - 1)) * 2 - 1) * 2, a = Math.abs(x);
        curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
    }
    return curve;
}

export class Sound {
    /** 0–1, modificabili in ogni momento. */
    volume = { tutto: 0.8, musica: 0.7, effetti: 0.9 };

    private ctx: BaseAudioContext | null = null;
    private bank!: Bank;
    private readonly r: Rng;
    private readonly voices: Voices;
    private readonly composer: Composer;
    private readonly blend = new Blend();

    private master!: GainNode;
    private music!: GainNode;
    private effects!: GainNode;
    private air!: GainNode;
    private outdoors!: BiquadFilterNode;
    private musicTone!: BiquadFilterNode;
    private pans: AudioNode[] = [];

    private readonly sounding = new Map<number, { source: AudioBufferSourceNode; gain: GainNode }>();
    private readonly loops = new Map<string, Running>();
    private readonly beds = new Map<Layer, { source: AudioBufferSourceNode; gain: GainNode; set: number; idle: number }>();
    private readonly due: Partial<Record<Layer, number>> = {};
    private readonly pool = new Map<string, number[]>();
    private readonly lastStep = { time: -1 };
    private scheduled: { source: AudioBufferSourceNode; at: number }[] = [];
    private readonly ear = { x: 0, y: 0, z: 0 };
    private nodes = 0;
    /** Quanto si è al chiuso, ammorbidito: entrare in negozio non deve tagliare l'aria di colpo. */
    private inside = 0;
    private seeds = 1;
    private paused = false;
    private hidden = false;
    private themeName: Theme | null = null;
    private mood: Mood = { hour: 12, night: 0, rain: 0, zone: 'campo', calm: 0.5, theme: null };
    private phraseAt = 0;
    private lastHour = -1;
    private set = { master: -1, music: -1, effects: -1, air: -1, outdoors: -1, tone: -1 };

    /** In gioco non servono argomenti. Per le prove si passa un contesto fuori tempo reale e un seme. `light`: telefono, cioè meno voci e sala più piccola. */
    constructor(private readonly given?: BaseAudioContext, seed = Date.now(), private readonly light = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) {
        this.r = rng(seed);
        this.composer = new Composer(seed + 1);
        this.voices = new Voices(light ? 10 : 16);
    }

    /** Quanto pesa il suono in questo momento: nodi vivi, voci, cicli, campioni in lavorazione. */
    get load(): { nodes: number; voices: number; loops: number; beds: number; pending: number } {
        return { nodes: this.nodes, voices: this.voices.live.length, loops: this.loops.size, beds: this.beds.size, pending: this.ctx ? this.bank.pending : 0 };
    }

    /** Dopo il primo gesto; prima, tutto è muto e sicuro. Si può richiamare a ogni gesto: riaccende se il browser aveva spento. */
    wake(): void {
        if (!this.ctx) {
            const Context = this.given ? null : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!this.given && !Context) return;
            const ctx = this.given ?? new Context!({ latencyHint: 'interactive' });
            this.ctx = ctx;
            this.bank = new Bank(ctx, !this.given && typeof Worker === 'function');
            this.build(ctx);
            this.phraseAt = ctx.currentTime + 2.5;
            if (!this.given) {
                // Un campione di silenzio dentro il gesto: senza, l'iPhone non sblocca l'audio
                const hush = ctx.createBufferSource();
                hush.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
                hush.connect(ctx.destination);
                hush.start();
                document.addEventListener('visibilitychange', () => {
                    this.hidden = document.hidden;
                    this.hush();
                });
                this.hidden = document.hidden;
            }
            this.warm();
        }
        this.hush();
    }

    pause(on: boolean): void {
        this.paused = on;
        this.hush();
    }

    /** In pausa e in secondo piano tutto tace: una sfumata breve, poi il motore audio si ferma del tutto. */
    private hush(): void {
        const ctx = this.ctx;
        if (!ctx || !(ctx instanceof AudioContext)) return;
        const quiet = this.paused || this.hidden;
        this.master.gain.cancelScheduledValues(ctx.currentTime);
        if (quiet) {
            this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
            setTimeout(() => (this.paused || this.hidden) && ctx.state === 'running' && void ctx.suspend(), 80);
        } else {
            if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
            this.master.gain.setTargetAtTime(this.volume.tutto, ctx.currentTime, 0.06);
            this.set.master = this.volume.tutto;
        }
    }

    private make<T extends AudioNode>(node: T): T {
        this.nodes++;
        return node;
    }

    private free(...nodes: AudioNode[]): void {
        for (const n of nodes) n.disconnect();
        this.nodes -= nodes.length;
    }

    private build(ctx: BaseAudioContext): void {
        // Uscita: compressore lento e largo, poi un ginocchio morbido che non lascia passare nulla oltre il fondo scala
        const clip = ctx.createWaveShaper(), half = ctx.createGain(), squash = ctx.createDynamicsCompressor();
        clip.curve = knee();
        half.gain.value = 0.5;
        squash.threshold.value = -16;
        squash.knee.value = 12;
        squash.ratio.value = 5;
        squash.attack.value = 0.006;
        squash.release.value = 0.3;
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(squash).connect(half).connect(clip).connect(ctx.destination);

        this.music = ctx.createGain();
        this.effects = ctx.createGain();
        this.air = ctx.createGain();
        this.outdoors = ctx.createBiquadFilter();
        this.outdoors.type = 'lowpass';
        this.outdoors.Q.value = 0.5;
        this.outdoors.connect(this.air);
        this.musicTone = ctx.createBiquadFilter();
        this.musicTone.type = 'lowpass';
        this.musicTone.Q.value = 0.5;
        this.musicTone.connect(this.music);
        for (const bus of [this.music, this.effects, this.air]) bus.connect(this.master);
        this.pans = [-0.45, 0, 0.45].map((pan) => {
            if (!ctx.createStereoPanner) return this.musicTone;
            const p = ctx.createStereoPanner();
            p.pan.value = pan;
            p.connect(this.musicTone);
            return p;
        });

        // La sala: un solo riverbero per tutti
        const hall = ctx.createConvolver(), wet = ctx.createGain();
        wet.gain.value = 0.9;
        hall.connect(wet).connect(this.master);
        if (this.light) {
            // Sul telefono la sala è la spesa più grossa: una sola convoluzione, più corta
            hall.channelCount = 1;
            hall.channelCountMode = 'explicit';
        }
        for (const [bus, amount] of [[this.music, 0.5], [this.effects, 0.16], [this.air, 0.04]] as const) {
            const send = ctx.createGain();
            send.gain.value = amount;
            bus.connect(send).connect(hall);
        }
        this.bank.use(this.light ? 'sala/piccola' : 'sala', (buffer) => (hall.buffer = buffer), Infinity);
        this.nodes += 16;
    }

    /** Mette in lavorazione ciò che servirà subito, in ordine di urgenza. */
    private warm(): void {
        for (const who of ['kira', 'ayumi'] as const) for (const tone of TONES) this.refill(who, tone);
        for (const on of GROUNDS) for (let v = 0; v < 4; v++) this.bank.get(`passo/${on}/${v}`);
        for (const name of ['salto', 'atterra', 'zampata', 'tocco'] as const) this.bank.get(`effetto/${name}/0`);
        for (const inst of ['piano', 'campanelli'] as const) for (const midi of SAMPLED[inst]) this.bank.get(`${inst}/${midi}`);
        this.bank.get('fusa/1');
    }

    /** Tiene pronti due miagolii nuovi per ogni voce e tono: quello usato non torna più. */
    private refill(who: Voice, tone: Tone): void {
        const name = `${who}/${tone}`, ready = this.pool.get(name) ?? [];
        this.pool.set(name, ready);
        while (ready.length < 2) {
            const seed = Math.floor(this.r() * 1e6) + this.seeds++;
            ready.push(seed);
            this.bank.get(`voce/${name}/${seed}`);
        }
    }

    private distance(at?: Vector3): number {
        return at ? Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z) : 0;
    }

    private panner(ctx: BaseAudioContext, reach: number): PannerNode {
        const p = this.make(ctx.createPanner());
        p.panningModel = 'equalpower';
        p.distanceModel = 'inverse';
        p.refDistance = reach;
        p.rolloffFactor = 1;
        return p;
    }

    private place(p: PannerNode, x: number, y: number, z: number): void {
        if (p.positionX) {
            p.positionX.value = x;
            p.positionY.value = y;
            p.positionZ.value = z;
        } else p.setPosition(x, y, z);
    }

    /** Suona un campione una volta, se c'è posto tra le voci. */
    private shot(buffer: AudioBuffer, o: Shot): void {
        const ctx = this.ctx!, now = ctx.currentTime, when = Math.max(now, o.when ?? now), rate = o.rate ?? 1, reach = o.reach ?? 3;
        const place = this.voices.admit(now, o.rank, o.gain * fall(this.distance(o.at), reach), when + buffer.duration / rate);
        if (!place) return;
        if (place.stolen !== null) {
            const old = this.sounding.get(place.stolen);
            if (old) {
                old.gain.gain.setTargetAtTime(0, now, 0.012);
                old.source.stop(now + 0.08);
            }
        }
        const source = this.make(ctx.createBufferSource()), gain = this.make(ctx.createGain()), chain: AudioNode[] = [source, gain];
        source.buffer = buffer;
        source.playbackRate.value = rate;
        gain.gain.value = o.gain;
        if (o.at) {
            const p = this.panner(ctx, reach);
            this.place(p, o.at.x, o.at.y, o.at.z);
            chain.push(p);
        } else if (o.pan !== undefined && ctx.createStereoPanner) {
            const p = this.make(ctx.createStereoPanner());
            p.pan.value = o.pan;
            chain.push(p);
        }
        chain.reduce((a, b) => a.connect(b)).connect(o.into ?? this.effects);
        this.sounding.set(place.id, { source, gain });
        source.onended = () => {
            this.free(...chain);
            this.sounding.delete(place.id);
            this.voices.drop(place.id);
        };
        source.start(when);
    }

    voice(who: Voice, tone: Tone, at: Vector3): void {
        if (!this.ctx) return;
        const name = `${who}/${tone}`, ready = this.pool.get(name) ?? [];
        // Il primo già pronto; se nessuno lo è ancora, si aspetta un attimo il primo della fila
        const i = Math.max(0, ready.findIndex((seed) => this.bank.get(`voce/${name}/${seed}`)));
        const [seed] = ready.splice(i, 1);
        this.refill(who, tone);
        this.bank.use(`voce/${name}/${seed}`, (buffer) => this.shot(buffer, { gain: 0.55, rank: RANK.cat, at, reach: 4, rate: between(this.r, 0.985, 1.015) }), 0.4);
    }

    play(what: Effect, at?: Vector3, strength = 1): void {
        if (!this.ctx) return;
        const [gain, reach, variants] = EFFECT[what], variant = Math.floor(this.r() * variants);
        this.bank.use(`effetto/${what}/${variant}`, (buffer) => this.shot(buffer, { gain: gain * clamp(strength, 0, 1.5), rank: RANK.effect, at, reach, rate: between(this.r, 0.96, 1.04) }));
    }

    /** Passi leggerissimi: è una gattina. */
    step(on: Ground, at: Vector3, strength: number): void {
        const ctx = this.ctx;
        if (!ctx || ctx.currentTime - this.lastStep.time < 0.03) return;
        this.lastStep.time = ctx.currentTime;
        this.bank.use(`passo/${on}/${Math.floor(this.r() * 4)}`, (buffer) => this.shot(buffer, { gain: 0.11 * clamp(strength, 0, 1.5), rank: RANK.step, at, reach: 2.5, rate: between(this.r, 0.9, 1.1) }), 0.08);
    }

    /** Un ciclo che resta acceso finché `level` è sopra zero. Senza posizione suona dappertutto. */
    loop(what: Loop, at: Vector3 | null, level: number): void {
        const [gain, reach] = LOOP[what];
        this.keep(`ciclo/${what}`, at, clamp(level) * gain, reach);
    }

    /** Le fusa: si sentono solo da vicino. */
    purr(level: number, at: Vector3): void {
        this.keep('fusa/1', at, clamp(level) * 0.5, 1);
    }

    private keep(key: string, at: Vector3 | null, gain: number, reach: number): void {
        const ctx = this.ctx;
        if (!ctx) return;
        let run = this.loops.get(key);
        if (!run) {
            const buffer = gain > 0 ? this.bank.get(key) : undefined;
            if (!buffer) return;
            const source = this.make(ctx.createBufferSource()), g = this.make(ctx.createGain()), panner = this.panner(ctx, reach);
            source.buffer = buffer;
            source.loop = true;
            g.gain.value = 0;
            source.connect(g).connect(panner).connect(this.effects);
            source.start(0, this.r() * buffer.duration);
            run = { source, gain: g, panner, set: 0, idle: 0 };
            this.loops.set(key, run);
        }
        if (Math.abs(gain - run.set) > 0.004 || (gain === 0 && run.set !== 0)) {
            run.gain.gain.setTargetAtTime(gain, ctx.currentTime, 0.18);
            run.set = gain;
        }
        if (gain > 0) run.idle = 0;
        const { x, y, z } = at ?? this.ear;
        this.place(run.panner, x, y, z);
    }

    theme(name: 'scoperta' | 'acqua' | 'stelle' | 'temporale' | null): void {
        if (name === this.themeName) return;
        this.themeName = name;
        const ctx = this.ctx;
        if (!ctx) return;
        // Le note non ancora partite si ritirano; quelle che suonano finiscono da sole
        const now = ctx.currentTime;
        for (const { source, at } of this.scheduled) if (at > now + 0.05) source.stop(0);
        this.scheduled = [];
        this.phraseAt = now + (name === 'scoperta' ? 2.4 : 1.4);
        if (name === 'scoperta') for (const note of this.composer.flourish({ ...this.mood, theme: name })) this.note(note, now + 0.05);
    }

    private note(n: Note, from: number): void {
        const ctx = this.ctx!, { key, rate } = sampleFor(n.inst, n.midi), buffer = this.bank.get(key);
        if (!buffer) return;
        const source = this.make(ctx.createBufferSource()), gain = this.make(ctx.createGain()), at = from + n.at, peak = NOTE[n.inst] * n.vel ** 1.3;
        source.buffer = buffer;
        source.playbackRate.value = rate;
        if (n.inst === 'archi') {
            // Gli archi entrano ed escono piano
            source.loop = true;
            gain.gain.setValueAtTime(0, at);
            gain.gain.linearRampToValueAtTime(peak, at + Math.min(2.5, n.len * 0.4));
            gain.gain.setTargetAtTime(0, at + n.len, 0.9);
            source.start(at, this.r() * 3);
            source.stop(at + n.len + 5);
        } else {
            gain.gain.setValueAtTime(peak, at);
            gain.gain.setTargetAtTime(0, at + n.len, n.inst === 'piano' ? 0.4 : 0.6);
            source.start(at);
            source.stop(at + n.len + 2.8);
        }
        source.connect(gain).connect(this.pans[n.pan < -0.17 ? 0 : n.pan > 0.17 ? 2 : 1]);
        source.onended = () => this.free(source, gain);
        this.scheduled.push({ source, at });
    }

    private compose(now: number): void {
        if (now + 0.5 < this.phraseAt) return;
        const phrase = this.composer.next(this.mood);
        this.scheduled = this.scheduled.filter((s) => s.at > now);
        for (const note of phrase.notes) this.note(note, this.phraseAt);
        this.phraseAt = Math.max(this.phraseAt, now) + phrase.length;
    }

    /** Strati dell'aria: i cicli seguono il loro livello, gli eventi sparsi capitano più o meno spesso. */
    private weather(dt: number, air: Air): void {
        const ctx = this.ctx!, now = this.blend.step(dt, layers(air));
        for (const name of BEDS) {
            let bed = this.beds.get(name);
            if (!bed) {
                const buffer = now[name] > 0.02 ? this.bank.get(name === 'frigo' ? 'ciclo/frigo' : `strato/${name}`) : undefined;
                if (!buffer) continue;
                const source = this.make(ctx.createBufferSource()), gain = this.make(ctx.createGain());
                source.buffer = buffer;
                source.loop = true;
                gain.gain.value = 0;
                source.connect(gain).connect(name === 'frigo' ? this.air : this.outdoors);
                source.start(0, this.r() * buffer.duration);
                bed = { source, gain, set: 0, idle: 0 };
                this.beds.set(name, bed);
            }
            // Mai un salto: anche uno strato arrivato tardi entra piano
            const want = now[name] * BED[name]!;
            if (Math.abs(want - bed.set) > 0.002) {
                bed.gain.gain.setTargetAtTime(want, ctx.currentTime, 0.25);
                bed.set = want;
            }
            // Uno strato che tace da mezzo minuto (le cicale di notte) si smonta e libera la sua memoria
            bed.idle = want > 0.002 ? 0 : bed.idle + dt;
            if (bed.idle > 30) {
                bed.source.stop();
                this.free(bed.source, bed.gain);
                this.beds.delete(name);
                this.bank.forget(name === 'frigo' ? 'ciclo/frigo' : `strato/${name}`);
            }
        }
        for (const name of ['uccelli', 'rondini', 'stoviglie', 'tuoni'] as const) {
            const level = now[name];
            if (level < 0.03) continue;
            const left = (this.due[name] ?? EVERY[name]! * this.r()) - dt * level;
            this.due[name] = left;
            if (left > 0) continue;
            this.due[name] = EVERY[name]! * between(this.r, 0.35, 1.9);
            const far = between(this.r, 0.25, 1), pan = between(this.r, -0.8, 0.8);
            if (name === 'tuoni') this.bank.use('effetto/tuono/1', (buffer) => this.shot(buffer, { gain: SPARSE.tuoni! * far, rank: RANK.effect, pan, rate: between(this.r, 0.6, 0.85), into: this.outdoors }), 2);
            else this.bank.use(`${name}/${Math.floor(this.r() * VARIANTS[name]!)}/1`, (buffer) => this.shot(buffer, { gain: SPARSE[name]! * far * Math.sqrt(level), rank: RANK.air, pan, rate: between(this.r, 0.94, 1.06), into: this.outdoors }), 1);
        }
        // Le campane del paese battono le ore, di giorno
        const hour = Math.floor(air.hour);
        if (this.lastHour >= 0 && hour !== this.lastHour && hour >= 7 && hour <= 22) {
            const loud = (air.zone === 'paese' ? 0.3 : air.zone === 'negozio' ? 0.05 : 0.15) * (1 - 0.6 * air.indoors), strokes = ((hour + 11) % 12) + 1, pan = air.zone === 'paese' ? 0.1 : -0.4;
            this.bank.use('effetto/campana/0', (buffer) => {
                for (let i = 0; i < strokes; i++) this.shot(buffer, { gain: loud * between(this.r, 0.85, 1), rank: RANK.effect, pan, when: ctx.currentTime + 0.3 + i * 1.85, into: this.outdoors });
            }, 5);
        }
        this.lastHour = hour;
    }

    update(dt: number, camera: Camera, air: Air): void {
        const ctx = this.ctx;
        if (!ctx || this.paused || this.hidden) return;
        this.bank.tick();
        const now = ctx.currentTime, e = camera.matrixWorld.elements, ear = ctx.listener;
        this.ear.x = e[12];
        this.ear.y = e[13];
        this.ear.z = e[14];
        if (ear.positionX) {
            ear.positionX.value = e[12];
            ear.positionY.value = e[13];
            ear.positionZ.value = e[14];
            ear.forwardX.value = -e[8];
            ear.forwardY.value = -e[9];
            ear.forwardZ.value = -e[10];
            ear.upX.value = e[4];
            ear.upY.value = e[5];
            ear.upZ.value = e[6];
        } else {
            ear.setPosition(e[12], e[13], e[14]);
            ear.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
        }

        // Volumi e timbri: si tocca un parametro solo quando cambia davvero
        this.inside += (clamp(air.indoors) - this.inside) * (1 - Math.exp(-dt / 0.6));
        const v = this.volume, want = { master: clamp(v.tutto), music: clamp(v.musica) * 0.9, effects: clamp(v.effetti), air: clamp(v.effetti) * 0.9, outdoors: 18000 * (700 / 18000) ** this.inside, tone: mix(6200, 3400, clamp(air.night)) * mix(1, 0.75, this.inside) };
        const params = { master: this.master.gain, music: this.music.gain, effects: this.effects.gain, air: this.air.gain, outdoors: this.outdoors.frequency, tone: this.musicTone.frequency };
        for (const name of Object.keys(want) as (keyof typeof want)[]) {
            if (Math.abs(want[name] - this.set[name]) < 0.002 * Math.max(1, want[name])) continue;
            params[name].setTargetAtTime(want[name], now, 0.08);
            this.set[name] = want[name];
        }

        this.mood = { hour: air.hour, night: air.night, rain: air.rain, zone: air.zone, calm: air.calm, theme: this.themeName };
        this.compose(now);
        this.weather(dt, air);

        // Un ciclo spento da un po' si smonta: non deve costare nulla
        for (const [key, run] of this.loops) {
            if (run.set > 0) continue;
            run.idle += dt;
            if (run.idle < 1.5) continue;
            run.source.stop();
            this.free(run.source, run.gain, run.panner);
            this.loops.delete(key);
        }
    }
}
