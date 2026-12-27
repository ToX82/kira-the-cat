import { appendFile, mkdir } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';

/** Raccoglie in registro/dispositivi.log ciò che annota src/core/diary.ts: serve a capire perché un telefono non parte. */
const diary: Plugin = {
    name: 'diario',
    configurePreviewServer({ middlewares }) {
        middlewares.use('/diario', (request, response) => {
            let text = '';
            request.on('data', (part: Buffer) => (text = (text + part).slice(0, 2000)));
            request.on('end', async () => {
                await mkdir('registro', { recursive: true });
                await appendFile('registro/dispositivi.log', `${new Date().toISOString()} ${request.socket.remoteAddress} ${text.replace(/\s+/g, ' ')}\n`);
                response.writeHead(204).end();
            });
        });
    },
};

export default defineConfig({
    // Percorsi relativi: la cartella dist funziona da qualunque sottodirectory.
    base: './',
    plugins: [diary],
    server: { host: '127.0.0.1', port: 5190, strictPort: true },
    preview: { host: '127.0.0.1', port: 5191, strictPort: true },
    build: { target: 'es2023', chunkSizeWarningLimit: 4000 },
});
