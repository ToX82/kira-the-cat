// Lavoratore in background: prepara i campioni senza far perdere fotogrammi al gioco.
import { bake } from './bake';

interface Ask { key: string; rate: number }

const scope = self as unknown as { onmessage: ((event: MessageEvent<Ask>) => void) | null; postMessage(message: unknown, transfer: Transferable[]): void };
scope.onmessage = ({ data }) => {
    const made = bake(data.key, data.rate);
    scope.postMessage({ key: data.key, channels: made.channels, rate: made.rate }, made.channels.map((c) => c.buffer as ArrayBuffer));
};
