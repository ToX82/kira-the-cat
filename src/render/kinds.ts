/** Materiali dipinti: l'ordine è quello degli strati della trama. */
export const SURFACES = ['plaster', 'panel', 'sheet', 'asphalt', 'paving', 'tile', 'bark', 'wood', 'concrete', 'gravel'] as const;
export type Surface = (typeof SURFACES)[number];
export const KIND = Object.fromEntries(SURFACES.map((name, i) => [name, i])) as Record<Surface, number>;

/** Lato in metri coperto da una ripetizione. */
export const METRES: Record<Surface, number> = { plaster: 4, panel: 4.8, sheet: 3, asphalt: 5, paving: 2.4, tile: 2.4, bark: 1.2, wood: 1.6, concrete: 3, gravel: 2.5 };
