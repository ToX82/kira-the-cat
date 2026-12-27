// Quanto costa il pelo: millisecondi per fotogramma delle due gatte vicine, a 1920×1080, per numero di strati.
// Uso: node tools/viewer/cost.mjs [distanza della camera in metri] [gl]
import { chromium } from 'playwright-core';

const [dist = '1.2', gl = ''] = process.argv.slice(2);
const icd = '/usr/share/vulkan/icd.d/nvidia_icd.json';
const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...(gl
        ? ['--enable-features=Vulkan']
        : ['--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--disable-vulkan-surface'])],
    env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd },
});
try {
    for (const layers of [0, 8, 12, 16, 20, 0]) {
        const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
        await page.goto(`http://127.0.0.1:5190/tools/viewer/kira.html?coppia&px=0.16&pz=0.02&verso=0&giro=160&dist=${dist}&pelo=${layers}${gl ? '&gl' : ''}`);
        await page.waitForFunction(() => document.body.classList.contains('pronta'));
        await page.waitForTimeout(1500);
        // Il migliore di quattro campioni: sulla stessa scheda lavorano anche altri
        let ms = Infinity;
        for (let i = 0; i < 4; i++) {
            ms = Math.min(ms, await page.evaluate(() => new Promise((done) => {
                let n = 0;
                const t = performance.now();
                const tick = () => (++n, performance.now() - t > 1200 ? done((performance.now() - t) / n) : requestAnimationFrame(tick));
                requestAnimationFrame(tick);
            })));
        }
        console.log(`${String(layers).padStart(2)} strati: ${ms.toFixed(2)} ms (${(1000 / ms).toFixed(0)} fps)`);
        await page.close();
    }
} finally {
    await browser.close();
}
