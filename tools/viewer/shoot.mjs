// Fogli di controllo di Kira dal visualizzatore, senza aprire finestre.
// Uso: node tools/viewer/shoot.mjs [giro|testa|pose|corsa|salto|luce|gesti|ciambella|tutti] [nvidia|intel]   Cartella: DIR_FOTO=…
// GATTA=ayumi fotografa la sorella; COPPIA=1 le mette vicine (COPPIA='px=0.1&pz=0&verso=0' sposta e gira la seconda).
// LATO=960x720 cambia la misura di ogni scatto; EXTRA='gl&pelo=8' aggiunge parametri all'indirizzo.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [wanted = 'tutti', gpu = 'nvidia'] = process.argv.slice(2);
const icd = '/usr/share/vulkan/icd.d/' + (gpu === 'intel' ? 'intel_icd.x86_64.json' : 'nvidia_icd.json');
const url = process.env.URL_KIRA ?? `http://127.0.0.1:5190/tools/viewer/kira.html?prova${process.env.GATTA ? `&gatta=${process.env.GATTA}` : ''}${process.env.COPPIA ? `&coppia&${process.env.COPPIA}` : ''}${process.env.EXTRA ? `&${process.env.EXTRA}` : ''}`;
const [wide, high] = (process.env.LATO ?? '640x480').split('x').map(Number);
const dir = process.env.DIR_FOTO ?? 'shots/kira';

const around = (extra) => [0, 60, 90, 135, 180, 270].map((giro) => ({ giro, ...extra }));
const SHEETS = {
    giro: { shots: [...around({ modo: 'ferma', dopo: 0.6, alza: 6, dist: 1.05 }), { modo: 'ferma', giro: 90, alza: 80, dist: 1.1 }, { modo: 'ferma', giro: 120, alza: 25, dist: 0.8 }, { modo: 'ferma', giro: 215, alza: 14, dist: 0.8 }] },
    testa: { shots: [150, 180, 215, 90].map((giro) => ({ modo: 'ferma', dopo: 0.3, giro, alza: 4, dist: 0.45, mira: 0.185 })), columns: 2 },
    pose: {
        shots: [
            { modo: 'seduta', dopo: 6, giro: 90 }, { modo: 'seduta', giro: 35 }, { modo: 'seduta', giro: 150 }, { modo: 'seduta', giro: 180, dist: 0.8 },
            { modo: 'acquattata', dopo: 1.5, giro: 90 }, { modo: 'acquattata', giro: 140 },
            { modo: 'felpato', dopo: 1.5, giro: 90 }, { modo: 'felpato', dopo: 0.1, giro: 90 }, { modo: 'felpato', dopo: 0.1, giro: 140 },
            { modo: 'passo', dopo: 1.5, giro: 90 }, { modo: 'passo', dopo: 0.05, giro: 90 }, { modo: 'passo', dopo: 0.05, giro: 90 }, { modo: 'passo', dopo: 0.05, giro: 140 },
            { modo: 'tondo', dopo: 1.5, giro: 60, alza: 30 }, { modo: 'tondo', dopo: 0.3, giro: 180, alza: 12 },
        ],
        columns: 4,
    },
    corsa: {
        shots: [
            ...[1.5, 0.04, 0.04, 0.04].map((dopo) => ({ modo: 'trotto', dopo, giro: 90 })),
            ...[1.5, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03].map((dopo) => ({ modo: 'galoppo', dopo, giro: 90 })), { modo: 'galoppo', dopo: 0.05, giro: 140, alza: 14 },
        ],
        columns: 4,
    },
    salto: { shots: [{ modo: 'salto', dopo: 1.52, giro: 90, dist: 1.6, mira: 0.3 }, ...Array(7).fill({ modo: 'salto', dopo: 0.11 })], columns: 4 },
    volo: { shots: [{ modo: 'salto', dopo: 1.7, giro: 90, dist: 0.7 }, { modo: 'salto', giro: 150, dist: 0.6, alza: -5 }, { modo: 'salto', dopo: 0.25, giro: 90, dist: 0.7 }, { modo: 'salto', giro: 150, dist: 0.6, alza: -5 }], columns: 2 },
    // L'atterraggio visto da vicino: inguine e ascella
    inguine: { shots: [{ modo: 'salto', dopo: 1.7, giro: 90, dist: 0.42, alza: 2 }, { modo: 'salto', giro: 200, dist: 0.42, alza: 2 }, { modo: 'salto', giro: 20, dist: 0.42, alza: 2 }, { modo: 'salto', giro: 270, dist: 0.42, alza: 2 }], columns: 2 },
    // Ogni gesto a metà e, per i più lunghi, in un secondo momento
    gesti: {
        shots: [
            { modo: 'ferma', gesto: 'zampata', dopo: 0.2, giro: 120, dist: 0.8 }, { dopo: 0.1 }, { gesto: 'miagola', dopo: 0.45, giro: 150, dist: 0.6, mira: 0.16 }, { gesto: 'annusa', dopo: 0.9, giro: 110, dist: 0.8, mira: 0.11 },
            { gesto: 'stira', dopo: 1.3, giro: 90 }, { gesto: 'sbadiglia', dopo: 1.0, giro: 150, dist: 0.6, mira: 0.16 }, { gesto: 'lava', dopo: 1.6, giro: 150, dist: 0.8, mira: 0.11 }, { dopo: 0.2, giro: 100 },
            { gesto: 'dondola', dopo: 0.6, giro: 30, alza: 20 }, { gesto: 'spavento', dopo: 0.25, giro: 90, alza: 8 }, { gesto: 'rotola', dopo: 1.4, giro: 120, alza: 20 }, { dopo: 0.3, giro: 200, alza: 30 },
        ],
        columns: 4,
    },
    yin: { shots: [{ modo: 'ferma', ciambella: 1, dorme: 1, dopo: 3, giro: 90, alza: 85, dist: 0.8, mira: 0.05 }, { giro: 140, alza: 35, dist: 0.8 }], columns: 2 },
    ciambella: {
        shots: [
            { modo: 'ferma', ciambella: 1, dopo: 3, giro: 90, alza: 85, dist: 1.0, mira: 0.05 }, { giro: 120, alza: 30, dist: 0.9 }, { giro: 230, alza: 25, dist: 0.9 },
            { dorme: 1, dopo: 1, giro: 180, alza: 18, dist: 0.7 }, { giro: 0, alza: 40, dist: 0.9 }, { ciambella: 0, dorme: 0, dopo: 0.5, giro: 120, alza: 20, dist: 0.9, mira: 0.11 },
        ],
    },
    // Da vicino e da lontano, alle tre luci: è da qui che si giudica se sono personaggi
    ritratto: { shots: [{ modo: 'ferma', dopo: 0.4, giro: 165, alza: 6, dist: 0.5, mira: 0.17 }, { giro: 215, alza: 10, dist: 0.5, mira: 0.17 }, { giro: 90, alza: 4, dist: 0.6, mira: 0.15 }, { giro: 180, alza: 12, dist: 1.0, mira: 0.12 }], columns: 2 },
    kira: { shots: [{ modo: 'ferma', dopo: 0.4, giro: 180, alza: 6, dist: 0.5, mira: 0.17 }, { giro: 150, alza: 8, dist: 0.5, mira: 0.17 }, { giro: 60, alza: 8, dist: 0.9 }, { giro: 90, alza: 8, dist: 0.9 }, { ora: 13, giro: 75, alza: 10, dist: 0.9 }, { ora: 13, giro: 180, alza: 6, dist: 0.5, mira: 0.17 }] },
    lontano: { shots: [{ modo: 'ferma', dopo: 0.4, giro: 150, alza: 14, dist: 3, mira: 0.12 }, { modo: 'seduta', dopo: 6, giro: 160, alza: 14, dist: 3.5, mira: 0.12 }, { ora: 22.5, giro: 150, alza: 12, dist: 3 }, { ora: 22.5, giro: 170, alza: 8, dist: 1 }, { ora: 13, giro: 150, alza: 14, dist: 3 }, { ora: 13, giro: 200, alza: 10, dist: 1 }] },
    luce: {
        shots: [
            { modo: 'seduta', dopo: 6, ora: 19.3, ruota: 90, giro: 180, alza: 3, dist: 0.9 }, { modo: 'seduta', ora: 19.3, ruota: 250, giro: 20, alza: 4 },
            { modo: 'ferma', dopo: 1, ora: 19.3, ruota: 180, giro: 90, alza: 3 }, { modo: 'ferma', ora: 6.6, ruota: 0, giro: 60, alza: 6 },
            { modo: 'seduta', dopo: 6, ora: 22.5, ruota: 40, giro: 140, alza: 6 }, { modo: 'ferma', dopo: 1, ora: 13, ruota: 30, giro: 120, alza: 10 },
        ],
    },
};

const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
let failed = 0;
try {
    const page = await browser.newPage({ viewport: { width: wide, height: high } });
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
    mkdirSync(dir, { recursive: true });
    for (const [name, { shots, columns = 3 }] of Object.entries(SHEETS)) {
        if (wanted !== 'tutti' && !wanted.split(',').includes(name)) continue;
        // Ogni foglio riparte da capo: la gatta ferma, in piedi
        await page.evaluate(() => prova.sheet([{ modo: 'ferma', ora: 17.9, giro: 90, alza: 8, dist: 0.9, mira: 0.11, ruota: 0, ciambella: 0, dorme: 0, dopo: 1.5 }], 1, 8, 8));
        const image = await page.evaluate(([s, c, w, h]) => prova.sheet(s, c, w, h), [shots, columns, wide, high]);
        writeFileSync(`${dir}/${name}.jpg`, Buffer.from(image.split(',')[1], 'base64'));
        console.log(`${dir}/${name}.jpg`);
    }
    if (wanted === 'tutti' || wanted.split(',').includes('pelle')) {
        // Pose estreme: due salti interi, qualche ciclo di galoppo e di trotto, la seduta
        for (const [name, mode, lead, seconds] of [['salto (stacco, volo, atterraggio)', 'salto', 0.5, 3.2], ['galoppo', 'galoppo', 1.5, 0.5], ['trotto', 'trotto', 1.5, 0.5], ['seduta', 'seduta', 6, 0]]) {
            const s = await page.evaluate(([m, l, t]) => prova.stretch(m, l, t), [mode, lead, seconds]);
            console.log(`${name}: spigolo più stirato ×${s.worst.toFixed(2)}, 99,9° percentile ×${s.most.toFixed(2)}, a riposo in (${s.where.join(', ')}) mm`);
        }
    }
    if (wanted === 'tutti' || wanted.split(',').includes('passi')) {
        for (const mode of (process.env.ANDATURE ?? 'felpato,passo,tondo,trotto,galoppo').split(',')) {
            const s = await page.evaluate((m) => prova.slip(m), mode);
            console.log(`${mode}: in appoggio scivola in media ${s.mean.toFixed(3)} m/s, al più ${s.worst.toFixed(3)} m/s (${s.samples} campioni, perno alto al più ${(s.high * 1000).toFixed(0)} mm; per zampa ${s.legs.join(', ')})`);
        }
    }
} finally {
    await browser.close();
}
if (failed) process.exitCode = 1;
