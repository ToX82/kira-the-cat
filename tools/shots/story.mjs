// Vive la storia da sola: un giocatore automatico cammina, dà zampate, aspetta, e si controlla che ogni ricordo arrivi.
// Il mondo va avanti senza disegnare, molto più in fretta del vero. Uso: node tools/shots/story.mjs [ricordo ...]
import { chromium } from 'playwright-core';

const icd = '/usr/share/vulkan/icd.d/nvidia_icd.json';
const url = process.env.URL_GIOCO ?? 'http://127.0.0.1:5190/';

/** Gira nella pagina: gesti del giocatore automatico. */
const hands = () => {
    const g = window.gioco, { input, walker, follow, play, save, story } = g, at = () => walker.position;
    const h = (window.mano = {
        has: (id) => id in save.memories,
        /** Cambia ora e lascia che luce e notte se ne accorgano. */
        hour(at) {
            g.hour(at);
            h.step(0.1);
        },
        step(seconds) {
            input.awake = true;
            for (let i = 0; i < seconds * 60; i++) {
                input.poll(1 / 60);
                g.live(1 / 60);
            }
            input.awake = false;
        },
        /** Aspetta che succeda qualcosa. */
        until(check, limit = 60) {
            for (let t = 0; t < limit; t += 0.1) {
                if (check()) return true;
                h.step(0.1);
            }
            return check();
        },
        /** Cammina in linea retta fino a un punto; se si pianta, salta. */
        go(x, z, { run = false, close = 0.35, limit = 40, leap = false } = {}) {
            let stuck = 0;
            for (let t = 0; t < limit; t += 1 / 30) {
                const dx = x - at().x, dz = z - at().z, d = Math.hypot(dx, dz), s = Math.sin(follow.yaw), c = Math.cos(follow.yaw);
                if (d < close) break;
                const slow = run ? 1 : Math.min(1, 0.4 + d);
                input.steer(((dx * c - dz * s) / d) * slow, (-(dx * s + dz * c) / d) * slow, run);
                const was = { x: at().x, z: at().z };
                h.step(1 / 30);
                stuck = Math.hypot(at().x - was.x, at().z - was.z) < 0.004 ? stuck + 1 : 0;
                if (stuck > 8 || (leap && t < 1 / 30)) (input.do('salta'), (stuck = 0));
            }
            input.steer(0, 0, false);
            h.step(0.3);
            return Math.hypot(x - at().x, z - at().z);
        },
        /** Compare vicino a un punto, dalla parte libera più comoda, con la sorella accanto. */
        near(p, far = 2) {
            const ground = g.world.height(p.x, p.z);
            for (let i = 0; i < 16; i++) {
                const a = i * 2.4, x = p.x + Math.cos(a) * far, z = p.z + Math.sin(a) * far, y = play.floor(x, z);
                if (Math.abs(y - g.world.height(x, z)) > 0.25 || Math.abs(y - ground) > 0.6 || !play.clear(x, z, p.x, p.z)) continue;
                return g.cat(x, z, Math.atan2(p.x - x, p.z - z));
            }
            g.cat(p.x + far, p.z, -Math.PI / 2);
        },
        /** Zampata verso un punto. */
        paw(p) {
            walker.heading = Math.atan2(p.x - at().x, p.z - at().z);
            input.do('zampata');
            h.step(0.7);
        },
        what: (id) => story.happenings.find((x) => x.gives.includes(id)),
        goal: (id) => h.what(id).call(),
        /** Le cose tonde o leggere scappano: le si insegue finché non si lasciano prendere. */
        take(id) {
            const t = h.what(id).all.find((x) => x.id === id);
            for (let i = 0; i < 14 && t.state !== 'bocca'; i++) {
                h.go(t.at.x, t.at.z, { close: 0.22, limit: 8 });
                h.paw(t.at);
                h.step(1);
            }
            return t.state;
        },
    });
    g.follow.handheld = 0;
};

/** Come si arriva a ogni ricordo. Restituisce una nota da leggere se qualcosa non torna. */
const PLOTS = {
    porte: () => { const m = mano, s = gioco.story.happenings.find((x) => x.gives.includes('porte')).shop; m.near(s.step, 3); mano.hour(10); m.go(s.step.x, s.step.z); m.step(3); m.go(s.middle.x, s.middle.z, { limit: 20 }); m.step(4); return { aperto: s.open, dentro: s.inside(gioco.walker.position), ayumi: s.inside(gioco.ayumi.walker.position) }; },
    carrello: () => { const m = mano, c = m.what('carrello'); mano.hour(10); m.near(c.at, 1.6); m.go(c.at.x, c.at.z, { close: 0.7 }); m.paw(c.at); const from = c.at.clone(); let up = false; const flock = gioco.story.happenings.find((x) => x.flock).flock; m.until(() => (up ||= !flock.grounded) && m.has('carrello'), 14); return { strada: c.at.distanceTo(from), piccioni: up }; },
    vetrina: () => { const m = mano; if (m.has('vetrina')) return 'già vista passando'; mano.hour(10); const p = m.goal('vetrina'); gioco.cat(p.x, p.z, 0); m.step(9); return m.what('vetrina').held; },
    vapore: () => { const m = mano; mano.hour(10); const p = m.goal('vapore'); m.near(p, 1.6); m.go(p.x, p.z, { close: 0.15 }); m.step(14); return { ayumi: gioco.play.from(p, gioco.ayumi.walker) }; },
    ladra: () => { const m = mano; mano.hour(10); const p = m.goal('ladra'); m.near(p, 1.5); const t = gioco.play.touchables.filter((x) => x.at.distanceTo(p) < 1.3 && x.reach === 0.6)[0]; m.go(t.at.x, t.at.z, { close: 0.45, limit: 6 }); m.paw(t.at); m.step(3); return t.at.distanceTo(gioco.walker.position); },
    ombre: () => { const m = mano; mano.hour(23); const p = m.goal('ombre'); m.near(p, 1.5); m.go(p.x, p.z, { close: 0.2 }); m.step(4); return null; },
    temporale: () => { const m = mano, s = m.what('temporale'); mano.hour(15); gioco.save.day = 2; gioco.cat(12.6, -22.4, 0); m.until(() => m.goal('temporale'), 40); const p = m.goal('temporale'); if (!p) return 'nessun riparo'; gioco.cat(p.x, p.z, 0); m.until(() => m.has('temporale'), 60); m.until(() => gioco.weather.storm === 0 && gioco.mood.rain.value < 0.03, 150); return { riparo: [p.x, p.z], resta: s.left, arcobaleno: gioco.mood.rainbow.value }; },
    piuma: () => { const m = mano; m.near(m.what('piuma').all.find((t) => t.id === 'piuma').at); return m.take('piuma'); },
    tappo: () => { const m = mano; gioco.play.idle(); m.near(m.what('tappo').all.find((t) => t.id === 'tappo').at); return m.take('tappo'); },
    scontrino: () => { const m = mano; gioco.play.idle(); m.near(m.what('scontrino').all.find((t) => t.id === 'scontrino').at); return m.take('scontrino'); },
    ghianda: () => { const m = mano; gioco.play.idle(); m.near(m.what('ghianda').all.find((t) => t.id === 'ghianda').at); return m.take('ghianda'); },
    nastro: () => { const m = mano; gioco.play.idle(); m.near(m.what('nastro').all.find((t) => t.id === 'nastro').at); return m.take('nastro'); },
    riccio: () => { const m = mano; gioco.play.idle(); m.near(m.what('riccio').all.find((t) => t.id === 'riccio').at); return m.take('riccio'); },
    mela: () => { const m = mano; gioco.play.idle(); const w = m.what('mela'); m.near(w.tree, 1.8); m.go(w.tree.x, w.tree.z, { close: 0.45, limit: 6 }); m.paw(w.tree); m.step(1.5); return m.take('mela'); },
    casa: () => { const m = mano, w = m.what('piuma'); gioco.cat(12.6, -22.4, 0); if (!gioco.play.carrying) return 'niente in bocca'; m.go(w.home.x, w.home.z, { close: 0.6, limit: 12 }); m.paw(w.home); return { scatola: gioco.save.box }; },
    cane: () => { const m = mano, w = m.what('cane'); mano.hour(11); m.near(w.home, 6); m.go(w.home.x, w.home.z, { close: 2.4, limit: 12 }); m.until(() => w.given, 90); const p = w.dog.backs[0]; m.go(p.x, p.z, { close: 0.7, limit: 10 }); m.until(() => m.has('cane'), 40); return { stato: w.dog.state, calma: w.dog.calm, dato: w.given, ayumi: gioco.play.from(w.home, gioco.ayumi.walker), kira: gioco.play.from(w.home) }; },
    campanellino: () => { const m = mano; gioco.play.idle(); return m.take('campanellino'); },
    galline: () => { const m = mano, w = m.what('galline'); mano.hour(11); m.near(w.home, 6); for (let i = 0; i < 6 && !m.has('galline'); i++) { const h = w.hens[i % w.hens.length].position; m.go(h.x, h.z, { run: true, limit: 3 }); } return w.offended; },
    storni: () => { const m = mano; mano.hour(19.3); gioco.cat(58, 62, 0); m.step(6); const p = m.what('storni').flock.position, k = gioco.walker.position; gioco.follow.yaw = Math.atan2(p.x - k.x, p.z - k.z) + Math.PI; m.step(12); return { quanti: m.what('storni').flock.level, fermo: gioco.play.still }; },
    porcospino: () => { const m = mano, w = m.what('porcospino'); mano.hour(22.5); m.near(w.hedgehog.position, 4); gioco.input.crouched = true; for (let i = 0; i < 5 && !m.has('porcospino'); i++) { m.go(w.hedgehog.position.x, w.hedgehog.position.z, { close: 1.2, limit: 10 }); m.step(4); } gioco.input.crouched = false; return { stato: w.hedgehog.state, d: gioco.play.from(w.hedgehog.position) }; },
    airone: () => { const m = mano, w = m.what('airone'); mano.hour(10); m.near(w.home, 14); m.go(w.home.x, w.home.z, { close: 9.5, limit: 12 }); m.step(6); return { stato: w.heron.state, d: gioco.play.from(w.home) }; },
    lucertola: () => { const m = mano, w = m.what('lucertola'); mano.hour(12); const p = w.home; m.near(p, 3.5); m.go(p.x, p.z, { close: 0.3, limit: 10 }); m.go(w.lizard.position.x, w.lizard.position.z, { close: 0.5, limit: 6 }); m.step(3); return { stato: w.lizard.state, d: gioco.play.from(w.lizard.position), y: w.lizard.position.y - p.y }; },
    corvo: () => { const m = mano, w = m.what('corvo'); mano.hour(12); m.near(w.home, 6); m.go(w.bait.x, w.bait.z, { close: 2.6, limit: 10 }); m.step(14); return { stato: w.state, corvo: w.crow.state, alto: w.crow.position.y - w.home.y, posatoio: w.perch.y - w.home.y }; },
    vecchio: () => { const m = mano, w = m.what('vecchio'); mano.hour(12); m.near(w.home, 4); m.go(w.home.x, w.home.z, { close: 0.8, limit: 10 }); m.step(12); return { stato: w.cat.state, ayumi: gioco.play.from(w.home, gioco.ayumi.walker) }; },
    fienile: () => { const m = mano; mano.hour(11); const p = m.goal('fienile'), o = { leap: true, close: 0.2, limit: 5 }; gioco.cat(p.x, p.z, 1.57); const hay = { x: 28.2, z: 436.6 }, up = []; for (const [i, j] of [[-0.76, 0.05], [0, 0.05], [1, 0.24], [1, 0.95]]) { m.go(hay.x + i * 1.4, hay.z + j * 1.4, o); up.push(+gioco.walker.position.y.toFixed(2)); } m.step(1.5); return up; },
    bombetta: () => { const m = mano; mano.hour(11); const w = m.goal('bombetta'); gioco.walker.place(w.clone().setY(gioco.play.floor(w.x, w.z, w.y + 9))); m.step(2); return gioco.walker.position.y - w.y; },
    gru: () => { const m = mano; mano.hour(11); const w = m.goal('gru'); let best = w; for (let i = 0; i < 900; i++) { const a = i * 2.4, r = Math.sqrt(i) * 0.42, x = w.x + Math.cos(a) * r, z = w.z + Math.sin(a) * r, y = gioco.play.floor(x, z, w.y + 40); if (y > best.y) best = w.clone().set(x, y, z); } gioco.walker.place(best); m.step(2); return gioco.walker.position.y - w.y; },
    pilone: () => { const m = mano; mano.hour(22); const p = m.goal('pilone'); m.near(p, 2); m.go(p.x, p.z); m.step(4); return null; },
    nido: () => { const m = mano; mano.hour(11); const p = m.goal('nido'); m.near(p, 2); m.go(p.x, p.z); m.step(3); return null; },
    cartello: () => { const m = mano; mano.hour(11); const p = m.goal('cartello'); m.near(p, 3); m.go(p.x, p.z); m.step(6); return { ayumi: gioco.play.from(p, gioco.ayumi.walker) }; },
    treno: () => { const m = mano; mano.hour(11); const p = m.goal('treno'); gioco.cat(p.x, p.z, 0); m.until(() => m.has('treno'), 60); return { corsa: m.what('treno').run, zona: gioco.play.zone }; },
    nebbia: () => { const m = mano; gioco.cat(12.6, -22.4, 0); mano.hour(6.2); /* da lontano: chi è già nei campi la nebbia l'ha già fatta salire */ gioco.flow(false); const p = m.goal('nebbia'); gioco.cat(p.x, p.z, 0); m.until(() => m.what('nebbia').state === 'persa', 30); const hide = m.what('nebbia').hide.clone(); m.step(4); m.go(hide.x, hide.z, { close: 0.9, limit: 40 }); m.step(2); return { stato: m.what('nebbia').state, lontano: hide.distanceTo(gioco.walker.position) }; },
    mongolfiera: () => { const m = mano; gioco.flow(true); mano.hour(9); gioco.mood.cloud.value = 0; gioco.cat(200, 600, 0); m.until(() => m.has('mongolfiera'), 200); return m.what('mongolfiera').t; },
    acqua: () => { const m = mano; gioco.flow(false); mano.hour(17.5); const w = m.what('acqua'), p = m.goal('acqua'); m.near(p, 1.5); for (let i = 0; i < 6; i++) { m.go(w.at.x, w.at.z, { close: 0.95, limit: 6 }); m.paw(w.at); m.step(1.2); } m.step(50); return { giri: w.turns, livello: gioco.water.level.value }; },
    stelle: () => { const m = mano; mano.hour(23.4); const w = m.what('stelle').top, up = []; const small = [w.x + Math.cos(2.7) * 1.12, w.z - Math.sin(2.7) * 1.12]; gioco.cat(small[0] + (small[0] - w.x) * 1.4, small[1] + (small[1] - w.z) * 1.4, 0); for (const [x, z] of [small, [w.x, w.z]]) { m.go(x, z, { leap: true, close: 0.2, limit: 5 }); up.push(+(gioco.walker.position.y - w.y).toFixed(2)); } m.step(2); gioco.input.curled = true; m.step(16); gioco.input.curled = false; return { quote: up, ferma: gioco.play.still, kira: [gioco.kira.curl, gioco.play.from(w), gioco.walker.position.y - w.y], stato: gioco.ayumi.state, ora: gioco.save.hour, riposo: gioco.play.rest, ayumi: gioco.play.from(w, gioco.ayumi.walker) }; },
};
/** Tre partite in parallelo: paese, animali e altezze, campagna. */
const GAMES = [
    ['porte', 'carrello', 'vetrina', 'vapore', 'ladra', 'ombre', 'piuma', 'tappo', 'scontrino', 'casa', 'temporale'],
    ['cane', 'campanellino', 'galline', 'storni', 'porcospino', 'lucertola', 'corvo', 'vecchio', 'fienile', 'bombetta', 'gru', 'pilone', 'nido', 'cartello', 'ghianda', 'nastro', 'riccio', 'mela'],
    ['treno', 'airone', 'nebbia', 'mongolfiera', 'acqua', 'stelle'],
];

/** Con PROVA='codice' si guarda dentro una situazione invece di vivere la storia. */
if (process.env.PROVA) {
    PLOTS.prova = new Function(process.env.PROVA);
    GAMES.push(['prova']);
}
const only = process.env.PROVA ? ['prova'] : process.argv.slice(2), errors = [];
const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
let lost = 0;
const game = async (names) => {
    const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.stack));
    await page.routeWebSocket(/.*/, () => {});
    await page.goto(`${url}?prova&fermo&q=minimo`);
    await page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 60000 });
    await page.evaluate(hands);
    for (const name of names) {
        const start = Date.now();
        const said = await page.evaluate(PLOTS[name]).catch((e) => String(e).slice(0, 300));
        const ok = name === 'prova' || name === 'casa' ? name === 'prova' || (said?.scatola?.length ?? 0) > 0 : await page.evaluate((id) => mano.has(id), name);
        if (!ok) lost++;
        console.log(`${ok ? 'sì' : 'NO'}  ${name.padEnd(13)} ${((Date.now() - start) / 1000).toFixed(1)} s  ${JSON.stringify(said)}`);
    }
    await page.close();
};
try {
    await Promise.all(GAMES.map((g) => g.filter((n) => !only.length || only.includes(n))).filter((g) => g.length).map(game));
} finally {
    await browser.close();
}
console.log(errors.length ? errors.slice(0, 5).join('\n').slice(0, 2500) : 'nessun errore in console');
if (lost || errors.length) process.exitCode = 1;
