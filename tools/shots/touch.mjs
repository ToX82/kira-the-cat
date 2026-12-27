// Prova con le dita su uno schermo da telefono simulato. Uso: node tools/shots/touch.mjs [indirizzo]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const url = process.argv[2] ?? 'http://127.0.0.1:5190/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl'] });
const errors = [];
mkdirSync('shots/touch', { recursive: true });
try {
    for (const [name, width, height] of [['orizzontale', 844, 390], ['verticale', 390, 844]]) {
        const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })).newPage();
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(url + '?prova&fermo');
        await page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 40000 });
        await page.waitForTimeout(1800);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
        const state = () => page.evaluate(() => ({ x: gioco.walker.position.x, y: gioco.walker.position.y, z: gioco.walker.position.z, v: Math.hypot(gioco.walker.velocity.x, gioco.walker.velocity.z), yaw: gioco.follow.yaw }));
        const L = [width * 0.2, height * 0.65], R = [width * 0.7, height * 0.4], out = [];
        await page.screenshot({ path: `shots/touch/${name}-inizio.jpg`, type: 'jpeg' });

        await touch('touchStart', [1, ...L]);
        await touch('touchMove', [1, L[0], L[1] - 50]);
        await page.waitForTimeout(700);
        out.push(`cammina ${(await state()).v.toFixed(2)} m/s`);
        await touch('touchMove', [1, L[0], L[1] - 80]);
        await page.waitForTimeout(700);
        const running = await state();
        out.push(`corre ${running.v.toFixed(2)} m/s`);
        await touch('touchStart', [1, L[0], L[1] - 80], [2, ...R]);
        for (let i = 1; i <= 10; i++) await touch('touchMove', [1, L[0], L[1] - 80], [2, R[0] + i * 10, R[1]]);
        await page.waitForTimeout(150);
        const turned = await state();
        out.push(`gira ${(((turned.yaw - running.yaw) * 180) / Math.PI).toFixed(0)}° correndo a ${turned.v.toFixed(2)}`);
        await page.screenshot({ path: `shots/touch/${name}-corsa.jpg`, type: 'jpeg' });
        await touch('touchEnd');
        await page.waitForTimeout(900);
        const still = await state();
        out.push(`lascia: ${still.v.toFixed(2)} m/s`);
        await page.getByRole('button', { name: 'Salta' }).tap();
        let top = still.y;
        for (let i = 0; i < 14; i++) {
            await page.waitForTimeout(35);
            top = Math.max(top, (await state()).y);
        }
        out.push(`salta ${(top - still.y).toFixed(2)} m`);
        await page.evaluate(() => gioco.cat(24, -60, 0)); // in piazza: la corsa di prima può finire contro un muro
        await page.getByRole('button', { name: 'Acquatta' }).tap();
        await touch('touchStart', [1, ...L]);
        await touch('touchMove', [1, L[0], L[1] - 80]);
        await page.waitForTimeout(800);
        out.push(`acquattata ${(await state()).v.toFixed(2)} m/s`);
        await touch('touchEnd');
        const fps = await page.evaluate(() => new Promise((done) => {
            let n = 0;
            const t = performance.now(), tick = () => (++n, performance.now() - t > 1500 ? done(n / 1.5) : requestAnimationFrame(tick));
            tick();
        }));
        const about = await page.evaluate(() => `${gioco.profile}, scala ${gioco.info().scale}, ${(gioco.info().triangles / 1e6).toFixed(2)} M triangoli, sicura: ${isSecureContext}, blocco mouse: ${!!document.pointerLockElement}`);
        console.log(`${name}: ${out.join(' | ')} | ${fps.toFixed(0)} fps (${about})`);
        await page.context().close();
    }
} finally {
    await browser.close();
}
console.log(errors.length ? errors.join('\n').slice(0, 1500) : 'nessun errore in console');
if (errors.length) process.exitCode = 1;
