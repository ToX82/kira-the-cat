const began = performance.now(), told = new Set<string>();

/** Annota sul server di casa che cosa succede sui dispositivi altrui. Esiste solo nella versione costruita per la rete locale. */
export function note(event: string, detail: unknown = ''): void {
    if (!import.meta.env.VITE_DIARIO) return;
    const text = `${event} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 1500);
    if (told.has(text) || told.size > 40) return;
    told.add(text);
    void fetch(`${import.meta.env.BASE_URL}diario`, { method: 'POST', keepalive: true, body: `${((performance.now() - began) / 1000).toFixed(1)}s ${text}` }).catch(() => undefined);
}

export function listen(): void {
    if (!import.meta.env.VITE_DIARIO) return;
    addEventListener('error', (e) => note('errore', `${e.message} ${e.filename}:${e.lineno}`));
    addEventListener('unhandledrejection', (e) => note('promessa', String(e.reason)));
    for (const kind of ['error', 'warn'] as const) {
        const say = console[kind].bind(console);
        console[kind] = (...words: unknown[]) => {
            note(kind, words.map(String).join(' '));
            say(...words);
        };
    }
}
