import { describe, expect, it } from 'vitest';
import { Blend, layers, LAYERS, type Air } from '../src/audio/ambience';
import { bake } from '../src/audio/bake';
import { EFFECT_NAMES, LOOP_NAMES } from '../src/audio/effects';
import { SAMPLED, sampleFor } from '../src/audio/instruments';
import { Composer, plan, type Mood } from '../src/audio/music';
import { fall, Sound, Voices } from '../src/audio/sound';
import { meow } from '../src/audio/voices';

const day: Air = { hour: 14, night: 0, rain: 0, wind: 0.3, zone: 'campi', speed: 0, calm: 0.7, indoors: 0 };
const mood: Mood = { hour: 10, night: 0, rain: 0, zone: 'campo', calm: 0.8, theme: null };
const SCALES = { ionio: [0, 2, 4, 5, 7, 9, 11], lidio: [0, 2, 4, 6, 7, 9, 11], misolidio: [0, 2, 4, 5, 7, 9, 10], dorico: [0, 2, 3, 5, 7, 9, 10], eolio: [0, 2, 3, 5, 7, 8, 10] };

/** Fondamentale di un tratto di suono, con l'autocorrelazione. */
function pitch(x: Float32Array, sr: number, from: number): number {
    const n = Math.floor(0.03 * sr), a = Math.floor(from * sr);
    const from0 = Math.floor(sr / 1300), sums: number[] = [];
    for (let l = from0; l < Math.floor(sr / 500); l++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += x[a + i] * x[a + i + l];
        sums.push(sum);
    }
    // Il primo picco che vale quasi quanto il massimo: così non si scambia la nota con la sua ottava sotto
    const best = Math.max(...sums), lag = from0 + sums.findIndex((v, i) => v > 0.85 * best && v >= (sums[i - 1] ?? v) && v >= (sums[i + 1] ?? v));
    return sr / lag;
}

describe('musica', () => {
    it('sceglie tonalità e strumenti secondo ora, luogo e tema', () => {
        expect(plan({ ...mood, hour: 10 })).toMatchObject({ tonic: 55, mode: 'lidio' });
        expect(plan({ ...mood, hour: 10, zone: 'paese' }).mode).toBe('ionio');
        expect(plan({ ...mood, hour: 20 }).mode).toBe('dorico');
        expect(plan({ ...mood, hour: 14, zone: 'bosco' }).mode).toBe('dorico');
        const noon = plan({ ...mood, hour: 14, zone: 'paese' }), night = plan({ ...mood, hour: 23.5, night: 1 });
        expect(noon.corde).toBeGreaterThan(plan({ ...mood, hour: 7 }).corde);
        expect(night.campanelli).toBeGreaterThan(noon.campanelli);
        expect(night.rest[1]).toBeGreaterThan(noon.rest[1]);
        expect(night.beat).toBeGreaterThan(noon.beat);
        expect(plan({ ...mood, theme: 'acqua' }).textures.onda).toBe(1);
        expect(plan({ ...mood, theme: 'stelle' }).campanelli).toBe(1);
        const storm = plan({ ...mood, theme: 'temporale' });
        expect(storm.campanelli).toBe(0);
        expect(storm.loud).toBeLessThan(plan(mood).loud);
        expect(plan({ ...mood, rain: 0.9 }).rest).toEqual(storm.rest);
    });

    it('la quiete rallenta e fa cantare di più', () => {
        const still = plan({ ...mood, calm: 1 }), busy = plan({ ...mood, calm: 0 });
        expect(still.beat).toBeGreaterThan(busy.beat);
        expect(still.textures.canto).toBeGreaterThan(busy.textures.canto);
        expect(busy.textures.arpeggio).toBeGreaterThan(still.textures.arpeggio);
    });

    it('scrive solo note della scala, suonabili, con una pausa dopo ogni frase', () => {
        for (const m of [mood, { ...mood, hour: 23, night: 1 }, { ...mood, hour: 14, zone: 'paese' as const }, { ...mood, hour: 19.5, theme: 'acqua' as const }, { ...mood, theme: 'stelle' as const }, { ...mood, zone: 'bosco' as const, theme: 'temporale' as const }, { ...mood, zone: 'negozio' as const }]) {
            const composer = new Composer(5);
            for (let k = 0; k < 40; k++) {
                const phrase = composer.next(m), scale = SCALES[phrase.plan.mode];
                expect(phrase.notes.length).toBeGreaterThan(0);
                let end = 0;
                for (const note of phrase.notes) {
                    expect(scale).toContain((((note.midi - phrase.plan.tonic) % 12) + 12) % 12);
                    const range = SAMPLED[note.inst];
                    expect(note.midi).toBeGreaterThanOrEqual(range[0] - 5);
                    expect(note.midi).toBeLessThanOrEqual(note.inst === 'campanelli' ? 110 : range[range.length - 1] + 5);
                    expect(note.vel).toBeGreaterThan(0);
                    expect(note.vel).toBeLessThanOrEqual(1);
                    expect(note.at).toBeGreaterThanOrEqual(-0.01);
                    if (note.inst !== 'campanelli') end = Math.max(end, note.at);
                }
                // L'ultima nota parte prima della fine, e resta almeno una battuta per respirare (tranne nell'acqua, che scorre)
                expect(phrase.length).toBeGreaterThan(end + (m.theme === 'acqua' ? 0 : 6 * phrase.plan.beat * 0.9));
            }
        }
    });

    it('non si ripete mai uguale', () => {
        const composer = new Composer(9), seen = new Set<string>();
        for (let k = 0; k < 60; k++) seen.add(composer.next(mood).notes.map((n) => `${n.inst}${n.midi}@${n.at.toFixed(1)}`).join(' '));
        expect(seen.size).toBeGreaterThanOrEqual(58);
        const other = new Composer(10).next(mood), again = new Composer(9).next(mood);
        expect(other.notes.map((n) => n.midi)).not.toEqual(again.notes.map((n) => n.midi));
    });

    it('di notte lascia più silenzio che di giorno', () => {
        const share = (m: Mood): number => {
            const composer = new Composer(3);
            let played = 0, total = 0;
            for (let k = 0; k < 80; k++) {
                const phrase = composer.next(m);
                played += Math.max(...phrase.notes.map((n) => n.at));
                total += phrase.length;
            }
            return 1 - played / total;
        };
        expect(share({ ...mood, hour: 23.5, night: 1 })).toBeGreaterThan(share(mood) + 0.05);
        expect(share(mood)).toBeGreaterThan(0.2);
    });

    it('lo svolazzo della scoperta sale', () => {
        const notes = new Composer(4).flourish({ ...mood, theme: 'scoperta' }).filter((n) => n.inst === 'piano');
        for (let i = 1; i < notes.length; i++) expect(notes[i].midi).toBeGreaterThan(notes[i - 1].midi);
    });

    it('trova il campione più vicino a ogni nota', () => {
        expect(sampleFor('piano', 61)).toEqual({ key: 'piano/61', rate: 1 });
        const { key, rate } = sampleFor('piano', 63);
        expect(key).toBe('piano/61');
        expect(rate).toBeCloseTo(2 ** (2 / 12));
        for (let midi = 33; midi <= 92; midi++) expect(Math.abs(Math.log2(sampleFor('piano', midi).rate) * 12)).toBeLessThanOrEqual(3);
    });
});

describe('aria', () => {
    it('cicale di giorno, grilli di notte, uccellini al mattino, rondini la sera', () => {
        const noon = layers(day), night = layers({ ...day, hour: 23.5, night: 1 }), dawn = layers({ ...day, hour: 7, zone: 'bosco' }), dusk = layers({ ...day, hour: 19, zone: 'paese' });
        expect(noon.cicale).toBeGreaterThan(0.8);
        expect(noon.grilli).toBeLessThan(0.05);
        expect(night.grilli).toBeGreaterThan(0.8);
        expect(night.cicale).toBe(0);
        expect(night.uccelli).toBe(0);
        expect(dawn.uccelli).toBeGreaterThan(0.9);
        expect(dawn.uccelli).toBeGreaterThan(layers({ ...day, hour: 15, zone: 'bosco' }).uccelli * 2);
        expect(dusk.rondini).toBeGreaterThan(0.9);
        expect(noon.rondini).toBe(0);
    });

    it('ogni zona ha la sua aria', () => {
        const town = layers({ ...day, hour: 13, zone: 'paese' }), shop = layers({ ...day, zone: 'negozio', indoors: 1, hour: 21 });
        expect(town.voci).toBeGreaterThan(0.9);
        expect(town.stoviglie).toBeGreaterThan(0.9);
        expect(layers({ ...day, hour: 16.5, zone: 'paese' }).stoviglie).toBeLessThan(0.05);
        expect(layers({ ...day, hour: 3, night: 1, zone: 'paese' }).voci).toBe(0);
        expect(layers(day).voci).toBe(0);
        expect(shop.frigo).toBe(1);
        expect(shop.cicale + shop.grilli + shop.uccelli + shop.rondini + shop.foglie).toBe(0);
        expect(layers(day).frigo).toBe(0);
        expect(layers({ ...day, zone: 'bosco', wind: 0.6 }).foglie).toBeGreaterThan(layers({ ...day, zone: 'campi', wind: 0.6 }).foglie);
    });

    it('la pioggia zittisce gli insetti e al chiuso arriva attutita', () => {
        const wet = layers({ ...day, rain: 0.8 });
        expect(wet.cicale).toBe(0);
        expect(wet.pioggia).toBeGreaterThan(0.8);
        expect(wet.tuoni).toBeGreaterThan(0.5);
        expect(layers(day).pioggia).toBe(0);
        expect(layers({ ...day, rain: 0.8, indoors: 1 }).pioggia).toBeLessThan(wet.pioggia * 0.5);
        for (const hour of [0, 6, 12, 18, 23.9]) for (const name of LAYERS) {
            const level = layers({ ...day, hour, rain: 0.5, wind: 1, indoors: 0.5 })[name];
            expect(level).toBeGreaterThanOrEqual(0);
            expect(level).toBeLessThanOrEqual(1);
        }
    });

    it('tra una zona e l’altra gli strati si dissolvono senza salti', () => {
        const blend = new Blend(2.5), fields = layers(day), town = layers({ ...day, zone: 'paese', hour: 13 });
        for (let i = 0; i < 600; i++) blend.step(1 / 60, fields);
        expect(blend.now.cicale).toBeCloseTo(fields.cicale, 1);
        let before = { ...blend.now };
        for (let i = 0; i < 60; i++) {
            const now = blend.step(1 / 60, town);
            for (const name of LAYERS) {
                expect(Math.abs(now[name] - before[name])).toBeLessThan(0.008);
                // sempre verso il nuovo livello, mai oltre
                expect((town[name] - now[name]) * (town[name] - before[name])).toBeGreaterThanOrEqual(0);
            }
            before = { ...now };
        }
        // dopo un secondo si è a metà strada circa, dopo dieci arrivati
        expect(blend.now.voci).toBeGreaterThan(town.voci * 0.25);
        expect(blend.now.voci).toBeLessThan(town.voci * 0.45);
        for (let i = 0; i < 600; i++) blend.step(1 / 60, town);
        expect(blend.now.voci).toBeCloseTo(town.voci, 1);
        // un fotogramma lunghissimo non fa superare il bersaglio
        expect(new Blend(2.5).step(100, town).voci).toBeCloseTo(town.voci, 5);
    });
});

describe('voci contemporanee', () => {
    it('non supera mai il limite', () => {
        const voices = new Voices(4);
        for (let i = 0; i < 20; i++) voices.admit(0, 1, i, 10);
        expect(voices.live.length).toBe(4);
    });

    it('fa posto a chi conta di più e rifiuta chi conta di meno', () => {
        const voices = new Voices(3);
        const steps = [0.2, 0.5, 0.1].map((loud) => voices.admit(0, 1, loud, 10)!);
        expect(steps.every((s) => s.stolen === null)).toBe(true);
        // un passo più debole di tutti non entra
        expect(voices.admit(0, 1, 0.05, 10)).toBeNull();
        // uno più forte prende il posto del più debole
        expect(voices.admit(0, 1, 0.3, 10)!.stolen).toBe(steps[2].id);
        // la voce di una gatta entra sempre, anche piano, e toglie un passo
        const cat = voices.admit(0, 3, 0.01, 10)!;
        expect(cat.stolen).toBe(steps[0].id);
        // un rumore dell'aria non scaccia nessuno
        expect(voices.admit(0, 0, 1, 10)).toBeNull();
        expect(voices.live.some((v) => v.id === cat.id)).toBe(true);
        expect(voices.live.length).toBe(3);
    });

    it('libera i posti di chi ha finito', () => {
        const voices = new Voices(2);
        voices.admit(0, 1, 1, 1);
        const second = voices.admit(0, 1, 1, 5)!;
        expect(voices.admit(2, 0, 0.1, 6)!.stolen).toBeNull();
        voices.drop(second.id);
        expect(voices.live.length).toBe(1);
    });

    it('con la distanza il suono cala, ma entro il raggio resta pieno', () => {
        expect(fall(1, 3)).toBe(1);
        expect(fall(3, 3)).toBe(1);
        expect(fall(30, 3)).toBeCloseTo(0.1);
        expect(fall(60, 3)).toBeLessThan(fall(30, 3));
    });
});

describe('suoni', () => {
    it('prima del primo gesto ogni chiamata è innocua', () => {
        const sound = new Sound(), at = { x: 0, y: 0, z: 0 } as never, camera = { matrixWorld: { elements: new Array(16).fill(0) } } as never;
        sound.volume.musica = 0.3;
        sound.update(0.016, camera, day);
        sound.voice('kira', 'chiama', at);
        sound.play('salto', at);
        sound.play('tuono');
        sound.step('erba', at, 1);
        sound.loop('treno', at, 1);
        sound.loop('treno', null, 0);
        sound.purr(1, at);
        sound.theme('stelle');
        sound.theme(null);
        sound.pause(true);
        sound.pause(false);
        expect(sound.load.nodes).toBe(0);
    });

    it('Kira miagola più grave e più corto di Ayumi, e mai due volte uguale', () => {
        const sr = 48000, kira = [1, 2, 3, 4].map((seed) => meow('kira', 'chiama', seed, sr)), ayumi = [1, 2, 3, 4].map((seed) => meow('ayumi', 'chiama', seed, sr));
        const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
        expect(mean(kira.map((m) => m.length))).toBeLessThan(mean(ayumi.map((m) => m.length)) * 0.85);
        const low = mean(kira.map((m) => pitch(m, sr, (m.length / sr) * 0.35))), high = mean(ayumi.map((m) => pitch(m, sr, (m.length / sr) * 0.35)));
        expect(low).toBeGreaterThan(600);
        expect(low).toBeLessThan(high - 100);
        expect(high).toBeLessThan(1100);
        expect(kira[0].length).not.toBe(kira[1].length);
        // l'intonazione sale e poi scende
        const m = ayumi[0], secs = m.length / sr;
        expect(pitch(m, sr, secs * 0.3)).toBeGreaterThan(pitch(m, sr, secs * 0.06) * 1.08);
        expect(pitch(m, sr, secs * 0.3)).toBeGreaterThan(pitch(m, sr, secs * 0.85) * 1.08);
    });

    it('ogni ricetta dà campioni puliti: finiti, mai saturi, zero ai bordi dei suoni singoli', () => {
        const keys = [...EFFECT_NAMES.map((n) => `effetto/${n}/0`), ...LOOP_NAMES.map((n) => `ciclo/${n}`), ...['erba', 'pietra', 'terra', 'legno', 'lamiera', 'acqua'].map((g) => `passo/${g}/1`),
            'voce/kira/curiosa/5', 'voce/ayumi/sbadiglio/6', 'fusa/1', 'uccelli/3/1', 'rondini/1/1', 'stoviglie/2/1', 'piano/61', 'corde/60', 'archi/58', 'campanelli/84', 'sala', 'strato/grilli'];
        for (const key of keys) {
            const { channels, rate } = bake(key, 16000);
            expect([16000, 8000]).toContain(rate);
            for (const c of channels) {
                let top = 0;
                for (const v of c) top = Math.max(top, Math.abs(v));
                expect(Number.isFinite(top), key).toBe(true);
                expect(top, key).toBeLessThanOrEqual(0.9);
                expect(top, key).toBeGreaterThan(0.05);
                if (!/^(ciclo|strato|fusa|archi|sala)/.test(key)) expect(Math.abs(c[0]) + Math.abs(c[c.length - 1]), key).toBeLessThan(0.01);
            }
        }
    });
});
