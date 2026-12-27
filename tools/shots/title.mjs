// Dal titolo al gioco come fa chi gioca: Gioca, un passo, pausa, riprendi, ricarica, continua. Mouse e dita.
// Uso: node tools/shots/title.mjs [indirizzo]
import { chromium } from 'playwright-core';
const url = process.argv[2] ?? 'http://127.0.0.1:5190/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const wrong = [];
const play = async (name, options) => {
    const page = await (await browser.newContext(options)).newPage(), touch = options.hasTouch, { width, height } = options.viewport;
    const check = (what, ok, more = '') => (console.log(`${ok ? 'sì' : 'NO'}  ${name}: ${what} ${more}`), ok || wrong.push(`${name}: ${what}`));
    page.on('pageerror', (e) => wrong.push(e.message));
    page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()));
    await page.routeWebSocket(/.*/, () => {});
    const ready = () => page.waitForFunction(() => document.querySelector('#velo')?.classList.contains('via'), null, { timeout: 40000 });
    const press = async (label) => {
        const button = page.getByRole('button', { name: label, exact: true });
        await (touch ? button.tap() : button.click());
        await page.waitForTimeout(700);
    };
    /** Quanti punti dello schermo restano coperti da un menu. */
    const covered = () => page.evaluate(() => {
        let n = 0;
        for (let x = 0.05; x < 1; x += 0.1) for (let y = 0.05; y < 1; y += 0.1) n += Number(!!document.elementFromPoint(x * innerWidth, y * innerHeight)?.closest('#menu'));
        return n;
    });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('kira-e-ayumi')));
    const view = () => page.evaluate(() => JSON.parse(localStorage.getItem('kira-e-ayumi-opzioni'))?.view);
    const pause = async () => (touch ? press('Pausa') : (await page.keyboard.press('KeyP'), await page.waitForTimeout(700)));

    await page.goto(url);
    await ready();
    const from = (await saved()).at;
    check('il titolo copre la scena', (await covered()) > 90);
    await press('Gioca');
    check('dopo Gioca la scena è libera', (await covered()) === 0);
    if (touch) {
        const cdp = await page.context().newCDPSession(page), send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ id: 1, x, y })) });
        const [x, y] = [width * 0.2, height * 0.6];
        await send('touchStart', [x, y]);
        await send('touchMove', [x, y + 70]);
        await page.waitForTimeout(2000);
        await send('touchEnd');
    } else {
        await page.keyboard.down('KeyS');
        await page.waitForTimeout(2000);
        await page.keyboard.up('KeyS');
    }
    const met = new Set();
    for (let i = 0; i < 5; i++) {
        await (touch ? press('Visuale') : page.keyboard.press('KeyV').then(() => page.waitForTimeout(250)));
        met.add(await view());
    }
    check('V passa per quattro visuali', met.size === 4 && !met.has(undefined), [...met].join(', '));
    const chosen = await view();
    await pause();
    const at = (await saved()).at;
    check('Kira si è mossa', Math.hypot(at[0] - from[0], at[2] - from[2]) > 0.8, `di ${Math.hypot(at[0] - from[0], at[2] - from[2]).toFixed(2)} m`);
    check('la pausa copre la scena', (await covered()) > 90);
    await press('Riprendi');
    check('dopo Riprendi la scena è libera', (await covered()) === 0);
    await pause();
    await page.reload();
    await ready();
    const kept = (await saved()).at;
    check('ricaricando riparte da lì', Math.hypot(at[0] - kept[0], at[2] - kept[2]) < 0.6);
    check('la visuale scelta resta', (await view()) === chosen, chosen);
    await press('Continua');
    check('dopo Continua la scena è libera', (await covered()) === 0);
};
try {
    await Promise.all([
        play('computer', { viewport: { width: 1280, height: 720 } }),
        play('telefono', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
    ]);
} finally {
    await browser.close();
}
console.log(wrong.length ? `da sistemare: ${wrong.join(' | ')}` : 'tutto a posto');
if (wrong.length) process.exitCode = 1;
