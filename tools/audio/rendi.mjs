// Rende i suoni dentro Chrome senza finestre e li salva come WAV, per misurarli con tools/audio/misura.py.
// Uso: node tools/audio/rendi.mjs [voci|fusa|strumenti|effetti|ambienti|musica|aria|carico|memoria|vivo]   Più gruppi separati da virgole. Cartella: DIR_AUDIO=…
// Ogni gruppo finisce in meno di un minuto; tutti insieme no.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const wanted = (process.argv[2] ?? 'voci').split(',');
const dir = process.env.DIR_AUDIO ?? '/tmp/claude-1000/s/855065061517/scratchpad/audio';
const url = process.env.URL_AUDIO ?? 'http://127.0.0.1:5190/tools/audio/ascolta.html?prova';
const has = (name) => wanted.includes(name);

const TONES = ['chiama', 'risponde', 'curiosa', 'paura', 'felice', 'sbadiglio'];
const EFFECTS = ['salto', 'atterra', 'zampata', 'raccogli', 'posa', 'scoperta', 'carrello', 'urto', 'porte', 'tuono', 'campana', 'chiusa', 'ali', 'abbaio', 'gallina', 'corvo', 'campanellino', 'mela', 'castagna', 'bruciatore', 'fischio', 'pagina', 'tocco'];
const clips = [];
if (has('voci')) for (const who of ['kira', 'ayumi']) for (const tone of TONES) for (const seed of [1, 2, 3]) clips.push([`voci/${who}-${tone}-${seed}`, `voce/${who}/${tone}/${seed}`]);
if (has('fusa')) clips.push(['fusa/fusa', 'fusa/1'], ['fusa/russa', 'ciclo/russa']);
if (has('strumenti')) {
    for (const midi of [33, 49, 61, 73, 89]) clips.push([`strumenti/piano-${midi}`, `piano/${midi}`]);
    for (const midi of [40, 60, 80]) clips.push([`strumenti/corde-${midi}`, `corde/${midi}`]);
    for (const midi of [43, 58, 73]) clips.push([`strumenti/archi-${midi}`, `archi/${midi}`]);
    clips.push(['strumenti/campanelli', 'campanelli/84'], ['strumenti/sala', 'sala']);
}
if (has('effetti')) {
    for (const name of EFFECTS) clips.push([`effetti/${name}`, `effetto/${name}/0`]);
    for (const on of ['erba', 'pietra', 'terra', 'legno', 'lamiera', 'acqua']) clips.push([`effetti/passo-${on}`, `passo/${on}/0`]);
}
if (has('ambienti')) {
    for (const name of ['treno', 'acqua', 'pioggia', 'frigo', 'storni', 'fontana']) clips.push([`ambienti/ciclo-${name}`, `ciclo/${name}`]);
    for (const name of ['cicale', 'grilli', 'vento', 'foglie', 'voci', 'pioggia']) clips.push([`ambienti/strato-${name}`, `strato/${name}`]);
    for (let v = 0; v < 9; v++) clips.push([`ambienti/uccelli-${v}`, `uccelli/${v}/1`]);
    for (let v = 0; v < 5; v += 2) clips.push([`ambienti/rondini-${v}`, `rondini/${v}/1`], [`ambienti/stoviglie-${v}`, `stoviglie/${v}/1`]);
}

/** Scene intere attraverso il motore: [nome, descrizione]. */
const scenes = [];
const cats = (from) => [
    { t: from, voice: ['kira', 'chiama'], at: [0, 0, 0] }, { t: from + 1.6, voice: ['ayumi', 'risponde'], at: [3, 0, -2] }, { t: from + 3, voice: ['ayumi', 'curiosa'], at: [2, 0, 0] },
    { t: from + 4.2, voice: ['kira', 'felice'], at: [0, 0, 0] }, { t: from + 5.4, voice: ['ayumi', 'paura'], at: [1, 0, 0] }, { t: from + 6.6, voice: ['kira', 'sbadiglio'], at: [0, 0, 0] },
];
if (has('musica')) {
    scenes.push(['scene/musica-giorno', { seconds: 120, seed: 11, air: { hour: 10.5, zone: 'campo', calm: 0.8, wind: 0.2 }, volume: { effetti: 0 } }]);
    scenes.push(['scene/musica-notte', { seconds: 120, seed: 12, air: { hour: 23, night: 1, zone: 'campi', calm: 0.9, wind: 0.1 }, volume: { effetti: 0 } }]);
    scenes.push(['scene/musica-paese-pomeriggio', { seconds: 60, seed: 13, air: { hour: 14.5, zone: 'paese', calm: 0.6 }, volume: { effetti: 0 } }]);
    scenes.push(['scene/musica-temi', { seconds: 75, seed: 14, air: { hour: 19.5, zone: 'campi', calm: 0.8 }, volume: { effetti: 0 }, events: [{ t: 12, theme: 'scoperta' }, { t: 28, theme: 'acqua' }, { t: 52, theme: 'stelle' }] }]);
}
if (has('aria')) {
    scenes.push(['scene/aria-giorno-campi', { seconds: 30, seed: 21, air: { hour: 14, zone: 'campi', wind: 0.4 }, volume: { musica: 0 } }]);
    scenes.push(['scene/aria-mattino-bosco', { seconds: 30, seed: 22, air: { hour: 7, zone: 'bosco', wind: 0.5 }, volume: { musica: 0 } }]);
    scenes.push(['scene/aria-sera-paese', { seconds: 40, seed: 23, air: { hour: 19.97, zone: 'paese', wind: 0.2 }, drift: 120, volume: { musica: 0 } }]);
    scenes.push(['scene/aria-notte-campo', { seconds: 30, seed: 24, air: { hour: 23.5, night: 1, zone: 'campo', wind: 0.15 }, volume: { musica: 0 } }]);
    scenes.push(['scene/aria-zone', { seconds: 40, seed: 25, air: { hour: 15, zone: 'campi', wind: 0.3 }, volume: { musica: 0 }, events: [{ t: 12, air: { zone: 'paese' } }, { t: 26, air: { zone: 'negozio', indoors: 1 } }] }]);
    scenes.push(['scene/gioco', {
        seconds: 30, seed: 31, air: { hour: 17, zone: 'parco', wind: 0.3 }, purr: 0,
        events: [...cats(3), ...Array.from({ length: 40 }, (_, i) => ({ t: 11 + i * 0.16, step: ['erba', 'pietra', 'terra', 'legno'][Math.floor(i / 10)], at: [0, 0, 0], strength: 0.8 })),
            { t: 18, play: 'salto' }, { t: 18.5, play: 'atterra' }, { t: 19.5, play: 'zampata' }, { t: 20, play: 'carrello', at: [2, 0, 0] }, { t: 22, play: 'raccogli' }, { t: 23, play: 'scoperta' }, { t: 23, theme: 'scoperta' }, { t: 26, play: 'abbaio', at: [8, 0, 0] }],
    }]);
}
if (has('carico')) {
    scenes.push(['scene/quasi-vuoto', { seconds: 60, seed: 40, air: { hour: 3, night: 1, zone: 'negozio', wind: 0 }, volume: { musica: 0 }, step: 1 }]);
    // Il caso peggiore: musica, tutti gli strati, pioggia, tuoni, cicli, voci e passi insieme
    scenes.push(['scene/carico', {
        seconds: 60, seed: 41, air: { hour: 19.99, zone: 'paese', wind: 0.8, rain: 0.9, calm: 0.9 }, drift: 60, theme: 'acqua', purr: 1, loops: { pioggia: 1, acqua: 1, fontana: 1, treno: 0.6 },
        events: [...cats(5), ...cats(20), ...cats(40), ...Array.from({ length: 300 }, (_, i) => ({ t: 2 + i * 0.19, step: 'acqua', at: [0, 0, 0] })), ...Array.from({ length: 40 }, (_, i) => ({ t: 3 + i * 1.4, play: EFFECTS[i % EFFECTS.length], at: [i % 5, 0, 0] }))],
    }]);
    // La stessa scena con un aggiornamento al secondo: toglie dal conto il costo delle fermate del rendering fuori tempo reale
    scenes.push(['scene/carico-rado', { ...scenes[scenes.length - 1][1], step: 1 }]);
    scenes.push(['scene/carico-rado-telefono', { ...scenes[scenes.length - 1][1], light: true }]);
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
try {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    page.on('console', (m) => {
        if (m.type() === 'error') failed++;
        if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}] ${m.text().slice(0, 600)}`);
    });
    page.on('pageerror', (e) => {
        failed++;
        console.log(`[errore] ${e.stack ?? e.message}`);
    });
    await page.goto(url);
    await page.waitForFunction(() => document.body.classList.contains('pronta'));
    // Se Vite ricarica la pagina a metà (un file appena cambiato), si aspetta e si riprova
    const run = async (work, arg) => {
        for (let left = 3; ; left--) {
            try {
                await page.waitForFunction(() => document.body.classList.contains('pronta'));
                return await page.evaluate(work, arg);
            } catch (error) {
                if (!left || !/destroyed|navigation/i.test(String(error))) throw error;
            }
        }
    };
    const save = (name, b64) => {
        const file = `${dir}/${name}.wav`;
        mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
        writeFileSync(file, Buffer.from(b64, 'base64'));
    };
    let spent = 0, long = 0, bytes = 0;
    for (const [name, key] of clips) {
        const made = await run((k) => prova.clip(k), key);
        save(name, made.wav);
        spent += made.ms;
        long += made.seconds;
        bytes += made.bytes;
    }
    if (clips.length) console.log(`${clips.length} suoni, ${long.toFixed(1)} s di audio calcolati in ${spent.toFixed(0)} ms`);
    if (clips.length) console.log(`  memoria dei campioni resi: ${(bytes / 1e6).toFixed(1)} MB`);
    for (const [name, scene] of scenes) {
        const made = await run((s) => prova.scene(s), scene);
        save(name, made.wav);
        console.log(`${name}: ${scene.seconds} s resi in ${made.ms.toFixed(0)} ms (${((made.ms / 10) / scene.seconds).toFixed(2)}% di un processore), al più ${made.nodes} nodi, ${made.voices} voci, ${made.loops} cicli, ${made.beds} strati`);
    }
    if (has('memoria')) {
        // Tutto ciò che il motore può chiedere in una partita intera: quanto pesa e quanto ci mette a prepararsi
        const keys = ['sala', 'sala/piccola', 'fusa/1', 'campanelli/84'];
        for (const who of ['kira', 'ayumi']) for (const tone of TONES) keys.push(`voce/${who}/${tone}/1`, `voce/${who}/${tone}/2`);
        for (const name of EFFECTS) keys.push(`effetto/${name}/0`, `effetto/${name}/1`);
        for (const on of ['erba', 'pietra', 'terra', 'legno', 'lamiera', 'acqua']) for (let v = 0; v < 4; v++) keys.push(`passo/${on}/${v}`);
        for (const name of ['treno', 'acqua', 'pioggia', 'frigo', 'storni', 'fontana', 'russa']) keys.push(`ciclo/${name}`);
        for (const name of ['cicale', 'grilli', 'vento', 'foglie', 'voci', 'pioggia']) keys.push(`strato/${name}`);
        for (let v = 0; v < 9; v++) keys.push(`uccelli/${v}/1`);
        for (let v = 0; v < 5; v++) keys.push(`rondini/${v}/1`, `stoviglie/${v}/1`);
        for (const midi of [33, 37, 41, 45, 49, 53, 57, 61, 65, 69, 73, 77, 81, 85, 89]) keys.push(`piano/${midi}`);
        for (const midi of [40, 45, 50, 55, 60, 65, 70, 75, 80]) keys.push(`corde/${midi}`);
        for (const midi of [43, 48, 53, 58, 63, 68, 73]) keys.push(`archi/${midi}`);
        const groups = {};
        for (const key of keys) {
            const made = await run((k) => { const m = prova.clip(k); return { ms: m.ms, bytes: m.bytes, seconds: m.seconds }; }, key), g = (groups[key.split('/')[0]] ??= { n: 0, ms: 0, bytes: 0, worst: 0 });
            g.n++;
            g.ms += made.ms;
            g.bytes += made.bytes;
            g.worst = Math.max(g.worst, made.ms);
        }
        let ms = 0, bytes = 0;
        for (const [name, g] of Object.entries(groups)) {
            console.log(`${name.padEnd(11)} ${String(g.n).padStart(3)} campioni  ${(g.bytes / 1e6).toFixed(1).padStart(5)} MB  ${g.ms.toFixed(0).padStart(5)} ms (il più lento ${g.worst.toFixed(0)} ms)`);
            ms += g.ms;
            bytes += g.bytes;
        }
        console.log(`in tutto ${keys.length} campioni, ${(bytes / 1e6).toFixed(1)} MB, ${ms.toFixed(0)} ms di calcolo`);
    }
    if (has('vivo')) {
        // In tempo reale, col lavoratore: primo gesto, tutto acceso insieme, poi pausa
        const t0 = Date.now();
        await page.mouse.click(300, 10);
        await run(() => prova.busy());
        let ready = 0;
        for (let i = 0; i < 80; i++) {
            await page.waitForTimeout(250);
            const l = await run(() => prova.live());
            if (!ready && l.pending === 0 && l.beds >= 4) ready = Date.now() - t0;
            if (i % 8 === 7 || (ready && i > 20)) console.log(`vivo dopo ${((Date.now() - t0) / 1000).toFixed(1)} s: stato ${l.state}, ${l.nodes} nodi, ${l.voices} voci, ${l.loops} cicli, ${l.beds} strati, ${l.pending} campioni in lavorazione`);
            if (ready && i > 20) break;
        }
        console.log(`tutti i campioni pronti dopo ${ready} ms dal primo gesto`);
        await run(() => prova.pause(true));
        await page.waitForTimeout(400);
        console.log(`in pausa: stato ${(await run(() => prova.live())).state}`);
        await run(() => prova.pause(false));
        await page.waitForTimeout(300);
        console.log(`ripreso: stato ${(await run(() => prova.live())).state}`);
    }
} finally {
    await browser.close();
}
if (failed) process.exitCode = 1;
