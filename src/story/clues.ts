import type { Memory } from './memories';

/** Ciò che serve sapere per vivere un ricordo. Fra graffe i gesti: a schermo diventano il tasto o il bottone di chi gioca. */
export interface Clue {
    /** Che odore ha da lontano, a dirlo quando si annusa. */
    smell: string;
    /** Che cosa fare quando si è lì. */
    todo: string;
    /** L'indovinello nell'album, finché il ricordo manca. */
    riddle: string;
    /** Da quanti metri si può già dire che cosa fare. Di solito cinque. */
    near?: number;
}

export const CLUES: Record<Memory, Clue> = {
    carrello: { smell: 'Ferro e gomma: un carrello dimenticato', todo: 'Dai una zampata al carrello {zampata} e guarda dove va.', riddle: 'Un carrello solo nel parcheggio del Lidol aspetta una spinta.' },
    porte: { smell: 'Pane e aria fresca: un supermercato', todo: 'Resta ferma davanti alle porte: si aprono da sole. Poi entra con Ayumi.', riddle: 'All’Eurotrottola il vetro si apre, ma solo per chi sa aspettare.' },
    temporale: { smell: 'Pioggia in arrivo', todo: 'Al coperto, accanto ad Ayumi. Resta ferma finché passa.', riddle: 'Un pomeriggio il cielo brontola: cerca una tenda, in due.' },
    storni: { smell: 'Aria di sera, e mille ali', todo: 'Siediti nel prato e guarda verso il tramonto.', near: 25, riddle: 'Al tramonto, dal prato in mezzo al paese, il cielo balla.' },
    nebbia: { smell: 'Terra bagnata e nebbia', todo: 'La nebbia sale. Resta vicina ad Ayumi.', riddle: 'All’alba, nei campi in fondo, non si vede più nessuno.' },
    treno: { smell: 'Ferro caldo e foglie: i binari', todo: 'Aspetta qui, accanto ai binari: il treno sta per passare.', near: 14, riddle: 'Accanto ai binari le foglie si alzano tutte insieme.' },
    cane: { smell: 'Cane! Un cane vecchio e buono', todo: 'Se abbaia non scappare. Resta ferma lì vicino, con calma, e si fiderà.', near: 8, riddle: 'Alla cascina c’è chi abbaia una volta sola.' },
    mongolfiera: { smell: 'Fuoco e stoffa, su in alto', todo: 'Alza gli occhi e vai verso la mongolfiera.', riddle: 'Una mattina limpida, sopra il frutteto, passa una luna di stoffa.' },
    acqua: { smell: 'Acqua ferma e ruggine: la chiusa', todo: 'Gira il volantino della chiusa con quattro zampate {zampata}.', riddle: 'Verso sera, nei campi, un volantino arrugginito tiene chiusa l’acqua.' },
    stelle: { smell: 'Fieno tiepido sotto il cielo', todo: 'Sali sulla balla più alta e acciambellati con Ayumi: tieni premuto {dormi}.', riddle: 'Dopo la Grande Acqua, di notte, sul fieno si dorme sotto tutte le stelle.' },

    piuma: { smell: 'Qualcosa di leggero, che sa d’uccello', todo: 'Una piuma! Prendila {zampata}.', riddle: 'Qualcosa di leggero è caduto vicino al campo.' },
    tappo: { smell: 'Metallo, e un ricordo di gazzosa', todo: 'Un tappo di bottiglia che luccica! Prendilo {zampata}.', riddle: 'Una bottiglia aperta al Lidol ha perso il suo cappello.' },
    scontrino: { smell: 'Carta e inchiostro, portati dal vento', todo: 'Lo scontrino scappa col vento: inseguilo, e riprova {zampata}.', riddle: 'Un pezzo di carta corre davanti a In’sieme.' },
    ghianda: { smell: 'Bosco, e legno dolce', todo: 'Una ghianda! Prendila {zampata}.', riddle: 'Nel boschetto è caduto qualcosa col berretto.' },
    nastro: { smell: 'Stoffa: qualcuno l’ha annodata qui', todo: 'Un nastro rosso! Prendilo {zampata}.', riddle: 'Vicino al cantiere sventola qualcosa di rosso.' },
    riccio: { smell: 'Castagne, e qualcosa che punge', todo: 'Il riccio di castagna punge e rotola via: riprova {zampata}.', riddle: 'Al parco c’è una palla di spine che non è un animale.' },
    mela: { smell: 'Mele mature', todo: 'Dai una zampata al tronco {zampata} e cadrà una mela.', riddle: 'Nel frutteto basta un colpetto al tronco giusto.' },
    campanellino: { smell: 'Ottone, e un poco di cane', todo: 'Il campanellino del cane: è un regalo. Prendilo {zampata}.', riddle: 'Un vecchio amico ne ha uno al collo, e non gli serve più.' },

    porcospino: { smell: 'Foglie smosse: qualcuno le annusa', todo: 'Vai piano, acquattata {acquatta}, e lascia che si fidi.', near: 8, riddle: 'Di notte, attorno al boschetto, le foglie camminano.' },
    airone: { smell: 'Acqua e pesce, laggiù nel fosso', todo: 'Un airone. Fermati qui e guardalo.', near: 13, riddle: 'Nel fosso dei campi c’è qualcuno fermo su una gamba sola.' },
    galline: { smell: 'Piume e granturco: le galline', todo: 'Corri in mezzo alle galline, e senti che cosa ne pensano.', near: 8, riddle: 'Alla cascina c’è chi si offende per una corsa.' },
    lucertola: { smell: 'Muro caldo e qualcosa di svelto', todo: 'C’è una lucertola sul muro. Avvicinati.', riddle: 'Sul muro al sole c’è una coda sottile, e poi non c’è più.' },
    corvo: { smell: 'Qualcosa che luccica, e un corvo che lo guarda', todo: 'Avvicinati al tappo lucente, se fai in tempo.', near: 9, riddle: 'C’è un ladro nero che ama le cose lucenti.' },
    vecchio: { smell: 'Un altro gatto, vecchio e tranquillo', todo: 'Siediti accanto al vecchio gatto con Ayumi, senza fretta.', riddle: 'Al parco un muretto ha un padrone, ed è rosso.' },

    gru: { smell: 'Vento e vernice, molto in alto', todo: 'Arrampicati fino in cima alla gru: salta di pezzo in pezzo {salta}.', near: 12, riddle: 'Dal braccio della gru si vede tutto.' },
    bombetta: { smell: 'Bronzo scaldato dal sole', todo: 'Sali sulla statua, fin sopra la bombetta {salta}.', riddle: 'Un signore di bronzo porta un cappello comodo.' },
    pilone: { smell: 'Cera e fiammiferi', todo: 'Fermati un momento davanti al lumino.', riddle: 'Di sera, fra i campi, un lumino resta acceso.' },
    fienile: { smell: 'Fieno, tanto fieno', todo: 'Salta di balla in balla fino alla più alta {salta}.', riddle: 'Alla cascina il fieno fa le scale.' },
    nido: { smell: 'Fango e paglia, sopra la testa', todo: 'Fermati e guarda in su: c’è un nido nel lampione.', riddle: 'Uno dei lampioni ha un inquilino.' },

    ombre: { smell: 'Olio di lanterna, dietro il negozio', todo: 'Passa fra la lanterna e il muro, e guarda la tua ombra.', riddle: 'Di notte, dietro In’sieme, sul muro camminano le pantere.' },
    vetrina: { smell: 'Altre due gatte? Dietro il vetro', todo: 'Avvicinati alla vetrina con Ayumi e resta ferma.', riddle: 'In una vetrina ci sono due gatte che vi somigliano molto.' },
    vapore: { smell: 'Pane appena sfornato', todo: 'Fermati sulla griglia tiepida con Ayumi.', riddle: 'Dietro il forno del Lidol la terra soffia caldo.' },
    ladra: { smell: 'Mele, tante, sul banco del mercato', todo: 'Una zampata alla cassetta delle mele {zampata}: nessuno guarda.', riddle: 'Al mercatino le mele sono proprio all’altezza giusta.' },
    cartello: { smell: 'Disinfettante. Brr', todo: 'Fermatevi a leggere il cartello, tutte e due.', riddle: 'C’è un cartello che fa tornare indietro.' },
};

/** Che cos'è ciò che si tiene in bocca. */
export const NAMES = {
    piuma: 'una piuma', tappo: 'un tappo di bottiglia', scontrino: 'uno scontrino', ghianda: 'una ghianda', nastro: 'un nastro rosso', riccio: 'un riccio di castagna', mela: 'una mela', campanellino: 'il campanellino',
} as const satisfies Partial<Record<Memory, string>>;

/** Quanto è lontano, detto da una gatta. */
export function howFar(metres: number): string {
    return metres < 7 ? 'è qui' : metres < 40 ? 'a pochi passi' : metres < 130 ? 'non lontano' : metres < 320 ? 'un po’ lontano' : 'lontano, un bel giro';
}
