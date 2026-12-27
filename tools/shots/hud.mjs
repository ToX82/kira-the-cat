// Fotografa le parole sopra la scena in alcune situazioni, col computer e col telefono.
// Uso: node tools/shots/hud.mjs cartella [situazione ...]   DITA=1 per il telefono, IN_PIEDI=1 per tenerlo dritto, SCHERMO=360x640 per un'altra misura
// Dice anche quali parole e quali bottoni escono dallo schermo o si coprono.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [folder = '/tmp/hud', ...only] = process.argv.slice(2), icd = '/usr/share/vulkan/icd.d/nvidia_icd.json', touch = !!process.env.DITA, tall = !!process.env.IN_PIEDI;
mkdirSync(folder, { recursive: true });
/** Ogni situazione prepara la scena; poi si aspetta e si scatta. */
const SCENES = {
    inizio: () => {},
    odore: () => { gioco.cat(-108, -78, 1); gioco.follow.yaw = 1.2; gioco.input.do('annusa'); },
    tappo: () => { gioco.cat(-119.1, -83.8, -2); gioco.follow.yaw = 1; },
    bordo: () => { gioco.cat(-119.1, -83.8, -2); gioco.follow.yaw = 2.3; },
    preso: () => { gioco.cat(-119.3, -83.9, -2.1); gioco.follow.yaw = 2.6; gioco.input.do('zampata'); },
    casa: () => { const t = gioco.story.happenings.find((h) => h.gives.includes('tappo')); t.take(t.all[1]); gioco.cat(10.35, -25.75, -2.4); gioco.follow.yaw = 0.6; },
    scatola: () => { const t = gioco.story.happenings.find((h) => h.gives.includes('tappo')); for (const x of t.all.slice(0, 4)) { t.take(Object.assign(x, { shy: 0 })); t.store(); } gioco.cat(11.2, -24.4, -2.4); gioco.follow.yaw = 0.7; },
    carrello: () => { gioco.cat(-118.2, -111.6, -2.1); gioco.follow.yaw = 1.1; },
    notte: () => { gioco.hour(23); gioco.cat(30, -60, 1); gioco.follow.yaw = 2; gioco.input.do('annusa'); },
    prato: () => { gioco.cat(150, 540, 0); gioco.follow.yaw = 3.1; gioco.input.do('annusa'); },
};
const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
const errors = [];
try {
    const [wide, high] = (process.env.SCHERMO ?? '').split('x').map(Number);
    const size = high ? { width: wide, height: high } : tall ? { width: 390, height: 844 } : touch ? { width: 844, height: 390 } : { width: 1280, height: 720 };
    const page = await (await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 })).newPage();
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.stack));
    await page.routeWebSocket(/.*/, () => {});
    await page.goto(`${process.env.URL_GIOCO ?? 'http://127.0.0.1:5190/'}?prova&fermo&ora=10${touch ? '&gl&q=leggero' : ''}`);
    await page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 60000 });
    await page.waitForTimeout(1800);
    for (const [name, scene] of Object.entries(SCENES)) {
        if (only.length && !only.includes(name)) continue;
        await page.evaluate(() => gioco.play.idle());
        await page.evaluate(scene);
        await page.waitForTimeout(2600);
        // La tela WebGPU non entra nelle fotografie della pagina: si mette dietro alle parole come immagine
        await page.evaluate(async () => {
            const image = await gioco.photo(), back = document.querySelector('#dietro') ?? document.body.insertBefore(Object.assign(new Image(), { id: 'dietro' }), document.querySelector('#velo'));
            back.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
            back.src = image;
            await back.decode();
        });
        await page.screenshot({ path: `${folder}/${name}.jpg`, quality: 88, type: 'jpeg' });
        const wrong = await page.evaluate(() => {
            const seen = [...document.querySelectorAll('#voce > .viva, #tocco button')].map((e) => [e.id || e.textContent, e.getBoundingClientRect()]), out = [];
            for (const [i, [name, r]] of seen.entries()) {
                if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} esce`);
                for (const [other, o] of seen.slice(i + 1)) if (r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) out.push(`${name} copre ${other}`);
            }
            return out;
        });
        if (wrong.length) errors.push(`${name}: ${wrong.join(', ')}`);
        console.log(name.padEnd(9), await page.evaluate(() => JSON.stringify({ pensiero: gioco.story.coach.line, gesto: gioco.story.coach.prompt?.verb, ricordo: gioco.story.coach.news?.title })));
    }
} finally {
    await browser.close();
}
console.log(errors.length ? errors.slice(0, 4).join('\n').slice(0, 1800) : 'nessun errore in console');
if (errors.length) process.exitCode = 1;
