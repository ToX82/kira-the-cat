// Fogli di controllo degli oggetti di scena dal visualizzatore, senza aprire finestre.
// Uso: node tools/viewer/shoot-things.mjs [tutti|vicino|notte|grandi|parti|nome,nome…] [nvidia|intel]   Cartella: DIR_FOTO=…
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [wanted = 'tutti', gpu = 'nvidia'] = process.argv.slice(2);
const icd = '/usr/share/vulkan/icd.d/' + (gpu === 'intel' ? 'intel_icd.x86_64.json' : 'nvidia_icd.json');
const url = process.env.URL_COSE ?? 'http://127.0.0.1:5190/tools/viewer/things.html?prova';
const dir = process.env.DIR_FOTO ?? 'shots/things';

const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
let failed = 0;
try {
    const page = await browser.newPage({ viewport: { width: 480, height: 400 } });
    page.setDefaultTimeout(90000);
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
    const names = await page.evaluate(() => prova.names);
    const big = ['gru', 'statua', 'treno', 'mongolfiera'];
    const SHEETS = {
        tutti: names.map((cosa) => ({ cosa })),
        // Ad altezza di gatta, da un metro e mezzo al massimo
        vicino: names.map((cosa) => ({ cosa, giro: 215, alza: 3, mira: 0.25, dist: 1.6 })),
        notte: ['lucine', 'pilone', 'frigo', 'cassa', 'treno', 'mongolfiera', 'gru', 'porta'].map((cosa) => ({ cosa, ora: 22.5 })),
        grandi: big.flatMap((cosa) => [{ cosa, giro: 120, alza: 8 }, { cosa, giro: 250, alza: 30 }, { cosa, giro: 40, alza: 4, mira: 1.2, dist: 6 }]),
        parti: ['chiusa', 'mulino', 'mongolfiera', 'porta', 'treno', 'gru'].flatMap((cosa) => [{ cosa, mossa: 0 }, { cosa, mossa: 0.6 }]),
    };
    mkdirSync(dir, { recursive: true });
    const sheets = SHEETS[wanted] ? { [wanted]: SHEETS[wanted] } : wanted.includes('=') || !names.includes(wanted.split(',')[0]) ? SHEETS : { scelti: wanted.split(',').flatMap((cosa) => [{ cosa }, { cosa, giro: 215, alza: 30 }, { cosa, giro: 120, alza: 3, mira: 0.25, dist: 1.6 }]) };
    for (const [name, shots] of Object.entries(sheets)) {
        // Dodici per foglio: di più non si leggono
        for (let from = 0, n = 1; from < shots.length; from += 12, n++) {
            // Se qualcuno salva un sorgente, la pagina si ricarica a metà foglio: si aspetta e si rifà
            let image = null;
            for (let left = 4; !image; left--) {
                image = await page.evaluate((s) => prova.sheet(s, 4), shots.slice(from, from + 12)).catch((e) => (left > 0 ? null : Promise.reject(e)));
                if (!image) await page.waitForFunction(() => document.body.classList.contains('pronta') && typeof prova !== 'undefined');
            }
            const file = `${dir}/${name}${shots.length > 12 ? `-${n}` : ''}.jpg`;
            writeFileSync(file, Buffer.from(image.split(',')[1], 'base64'));
            console.log(file);
        }
    }
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
