// Prova di gioco vera: tasti premuti nel browser, non chiamate interne.
import { chromium } from 'playwright-core';
const icd = '/usr/share/vulkan/icd.d/nvidia_icd.json';
const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan', '--disable-vulkan-surface'],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
const errors = [];
try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:5190/?prova&gpu');
    await page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 40000 });
    const where = () => page.evaluate(() => ({ ...gioco.walker.position, cam: { ...gioco.follow.camera.position }, terra: gioco.walker.grounded }));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    await page.waitForTimeout(600);
    const a = await where();
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    const b = await where();
    await page.keyboard.down('ShiftLeft');
    await page.waitForTimeout(1500);
    const c = await where();
    await page.keyboard.press('Space');
    let top = c.y;
    for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(40);
        top = Math.max(top, (await where()).y);
    }
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(900);
    const d = await where();
    await page.waitForTimeout(700);
    const e = await where();
    console.log(`cammina ${dist(a, b).toFixed(2)} m in 1,5 s | corre ${dist(b, c).toFixed(2)} m in 1,5 s | salta ${(top - c.y).toFixed(2)} m | da ferma si sposta di ${dist(d, e).toFixed(3)} m | camera a ${dist(e, e.cam).toFixed(2)} m, terra ${e.terra}`);
} finally {
    await browser.close();
}
console.log(errors.length ? errors.join('\n').slice(0, 1500) : 'nessun errore in console');
if (errors.length) process.exitCode = 1;
