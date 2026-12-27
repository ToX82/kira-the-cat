/** Tutto ciò che si può vivere: dieci avventure e ventiquattro scoperte. I titoli si leggono solo nell'album, a cosa fatta. */
export const MEMORIES = {
    carrello: ['avventura', 'Il carrello ribelle'],
    porte: ['avventura', 'Le porte magiche'],
    temporale: ['avventura', 'Al riparo dal temporale'],
    storni: ['avventura', 'La danza degli storni'],
    nebbia: ['avventura', 'Persa e ritrovata'],
    treno: ['avventura', 'Il treno delle foglie'],
    cane: ['avventura', 'Il vecchio cane'],
    mongolfiera: ['avventura', 'Una luna di stoffa'],
    acqua: ['avventura', 'La Grande Acqua'],
    stelle: ['avventura', 'La notte di stelle'],

    piuma: ['tesoro', 'Una piuma'],
    tappo: ['tesoro', 'Un tappo lucente'],
    scontrino: ['tesoro', 'Lo scontrino in fuga'],
    ghianda: ['tesoro', 'Una ghianda'],
    nastro: ['tesoro', 'Un nastro rosso'],
    riccio: ['tesoro', 'Un riccio di castagna'],
    mela: ['tesoro', 'Una mela'],
    campanellino: ['tesoro', 'Il campanellino'],

    porcospino: ['incontro', 'Il signore delle foglie'],
    airone: ['incontro', 'L’airone'],
    galline: ['incontro', 'Le galline offese'],
    lucertola: ['incontro', 'La lucertola'],
    corvo: ['incontro', 'Il corvo ladro'],
    vecchio: ['incontro', 'Il gatto del muretto'],

    gru: ['luogo', 'In cima al mondo'],
    bombetta: ['luogo', 'Sulla bombetta'],
    pilone: ['luogo', 'Il lumino'],
    fienile: ['luogo', 'Sul fieno più alto'],
    nido: ['luogo', 'Il nido nel lampione'],

    ombre: ['momento', 'Ombre giganti'],
    vetrina: ['momento', 'Quattro gatte'],
    vapore: ['momento', 'Il soffio caldo'],
    ladra: ['momento', 'La mela rubata'],
    cartello: ['momento', 'Meglio di no'],
} as const satisfies Record<string, readonly [Sort, string]>;

export type Sort = 'avventura' | 'tesoro' | 'incontro' | 'luogo' | 'momento';
export type Memory = keyof typeof MEMORIES;

export const ALL = Object.keys(MEMORIES) as Memory[];
export const TREASURES = ALL.filter((m) => MEMORIES[m][0] === 'tesoro');
