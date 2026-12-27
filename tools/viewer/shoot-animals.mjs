// Fogli di controllo degli animali dal visualizzatore, senza aprire finestre.
// Uso: node tools/viewer/shoot-animals.mjs [foglio,foglio|tutti] [nvidia|intel] [gl]   Cartella: DIR_FOTO=…   Fogli da file: FOGLI=percorso.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [wanted = 'tutti', gpu = 'nvidia', gl = ''] = process.argv.slice(2);
const icd = '/usr/share/vulkan/icd.d/' + (gpu === 'intel' ? 'intel_icd.x86_64.json' : 'nvidia_icd.json');
const url = process.env.URL_ANIMALI ?? `http://127.0.0.1:5190/tools/viewer/animals.html?prova${gl ? '&gl' : ''}`;
const dir = process.env.DIR_FOTO ?? 'shots/animali';
const SHEETS = JSON.parse(readFileSync(process.env.FOGLI ?? new URL('./animals-sheets.json', import.meta.url), 'utf8'));

const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
let failed = 0;
try {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
    page.setDefaultTimeout(60000);
    page.on('console', (m) => {
        if (m.type() === 'error') failed++;
        if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}] ${m.text().slice(0, 600)}`);
    });
    page.on('pageerror', (e) => {
        failed++;
        console.log(`[errore] ${e.stack ?? e.message}`);
    });
    mkdirSync(dir, { recursive: true });
    for (const [name, { shots, columns = 3 }] of Object.entries(SHEETS)) {
        if (wanted !== 'tutti' && !wanted.split(',').includes(name)) continue;
        // Ogni foglio riparte da capo
        await page.goto(`${url}&animale=${shots[0].animale ?? 'cane'}`);
        await page.waitForFunction(() => document.body.classList.contains('pronta'));
        const image = await page.evaluate(([s, c]) => prova.sheet(s, c), [shots, columns]);
        writeFileSync(`${dir}/${name}.jpg`, Buffer.from(image.split(',')[1], 'base64'));
        const cost = await page.evaluate(() => prova.cost());
        console.log(`${dir}/${name}.jpg  (ultimo scatto: ${cost.triangles} triangoli, ${cost.calls} disegni, ${await page.evaluate(() => prova.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2')})`);
    }
} finally {
    await browser.close();
}
if (failed) process.exitCode = 1;
