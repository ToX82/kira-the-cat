// Fotogrammi di controllo e misura della velocità, senza aprire finestre.
// Uso: node tools/shots/shoot.mjs [nvidia|intel|webgl] [viste separate da virgola] [--alto|--medio|--compatibile|--leggero|--minimo] [--misura]
// Una vista può avere `fai`: codice eseguito nella pagina prima dello scatto, con `gioco` a disposizione.
// Altre viste, nello stesso formato di views.mjs: --viste=file.json (si fotografano solo quelle).
// SCALA=0.5: pixel disegnati per pixel dello schermo (di norma 1), per misurare come gira davvero un profilo.
// Inquadratura libera: --posa=x,z,altezza,bussola,inclinazione,campo,ora (e --gatta=x,z,direzione). Cartella: DIR_FOTO=…
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { VIEWS } from './views.mjs';

const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--'))), [gpu = 'nvidia', wanted = ''] = args.filter((a) => !a.startsWith('--'));
const numbers = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1].split(',').map(Number);
const more = args.find((a) => a.startsWith('--viste='))?.slice(8);
if (more) {
    for (const name of Object.keys(VIEWS)) delete VIEWS[name];
    Object.assign(VIEWS, JSON.parse(readFileSync(more, 'utf8')));
}
const free = numbers('posa'), kitten = numbers('gatta');
if (free) VIEWS.libera = { ora: free[6] ?? 17.5, posa: free.slice(0, 6), ...(kitten && { gatta: kitten }) };
const icd = '/usr/share/vulkan/icd.d/' + (gpu === 'intel' ? 'intel_icd.x86_64.json' : 'nvidia_icd.json');
const base = process.env.URL_GIOCO ?? 'http://127.0.0.1:5190/';
const [width, height] = flags.has('--misura') ? [1920, 1080] : [1600, 900];
const query = new URLSearchParams({ prova: '', gpu: '', fermo: '', scala: process.env.SCALA ?? '1' });
if (gpu === 'webgl') query.set('gl', '');
for (const p of ['alto', 'medio', 'compatibile', 'leggero', 'minimo']) if (flags.has('--' + p)) query.set('q', p);

const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    // Le opzioni che danno la scheda vera a WebGPU fanno perdere il contesto a WebGL: servono due elenchi
    args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...(gpu === 'webgl'
        ? ['--enable-features=Vulkan']
        : ['--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--disable-vulkan-surface'])],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
let failed = 0;
try {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(60000);
    await page.routeWebSocket(/.*/, () => {}); // se intanto si salva un file, la pagina non deve ricaricarsi a metà foto
    const seen = new Set();
    const tell = (text) => {
        if (seen.has(text)) return;
        seen.add(text);
        console.log(text.slice(0, 1200));
    };
    page.on('console', (m) => {
        if (!['error', 'warning'].includes(m.type())) return;
        if (m.type() === 'error') failed++;
        tell(`[${m.type()}] ${m.text()}`);
    });
    page.on('pageerror', (e) => {
        failed++;
        tell(`[errore] ${e.stack ?? e.message}`);
    });
    const began = Date.now();
    await page.goto(`${base}?${query}`);
    await page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 55000 });
    console.log(`avvio ${((Date.now() - began) / 1000).toFixed(1)} s`, await page.evaluate(() => ({ profilo: gioco.profile, webgpu: gioco.webgpu })));
    await page.addStyleTag({ content: '#velo{display:none}' });
    const dir = process.env.DIR_FOTO ?? `shots/${gpu}`;
    mkdirSync(dir, { recursive: true });
    for (const [name, v] of Object.entries(VIEWS)) {
        if (free ? name !== 'libera' : wanted ? !wanted.split(',').includes(name) : v.extra) continue;
        await page.evaluate((v) => {
            gioco.hour(v.ora);
            if (v.gatta) gioco.cat(...v.gatta);
            if (v.fai) new Function('gioco', v.fai)(gioco); // uno stato da mettere in scena: pioggia, piena, nanna
            if (v.posa) gioco.pose(...v.posa);
            else {
                gioco.free();
                gioco.follow.yaw = v.giro ?? 0;
                gioco.follow.pitch = v.alza ?? 0.16;
                gioco.follow.snap(gioco.walker.position);
            }
        }, v);
        await page.waitForTimeout(v.attesa ?? 900);
        const fps = await page.evaluate(() => new Promise((done) => {
            let n = 0;
            const t = performance.now();
            const tick = () => (++n, performance.now() - t > 1200 ? done(n / ((performance.now() - t) / 1000)) : requestAnimationFrame(tick));
            requestAnimationFrame(tick);
        }));
        const info = await page.evaluate(() => gioco.info());
        console.log(`${name.padEnd(12)} ${fps.toFixed(0).padStart(4)} fps  ${info.drawCalls ?? info.calls} disegni  ${((info.triangles ?? 0) / 1e6).toFixed(2)} M triangoli`);
        if (!flags.has('--misura')) writeFileSync(`${dir}/${name}.jpg`, Buffer.from((await page.evaluate(() => gioco.photo())).split(',')[1], 'base64'));
    }
} finally {
    await browser.close();
}
if (failed) process.exitCode = 1;
