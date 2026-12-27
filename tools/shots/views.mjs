// Punti fissi: gli stessi a ogni fase, per vedere che cosa cambia davvero.
// gatta: x, z, direzione. posa: x, z, altezza, bussola, inclinazione, campo visivo. giro/alza: camera di gioco.
export const VIEWS = {
    campo: { ora: 18.4, gatta: [-34, -112, 2.6], giro: 2.4, alza: 0.12 },
    monviso: { ora: 8.2, gatta: [-40, -90, 2.4], posa: [-38.6, -87.6, 0.75, 316, 5, 50] },
    lidol: { ora: 9.4, gatta: [-124, -92, 1.4], posa: [-128, -88, 0.5, 58, 10, 62] },
    insieme: { ora: 16.5, gatta: [27, -62, 0], posa: [30, -72, 0.55, 192, 9, 62] },
    boschetto: { ora: 10, gatta: [86, 142, 1], giro: 1, alza: 0.05 },
    parco: { ora: 17.6, gatta: [30, 300, 0.4], giro: 3.4, alza: 0.08 },
    campi: { ora: 18.9, gatta: [205, 690, 0.6], posa: [204, 687, 0.95, 158, 4, 55] },
    notte: { ora: 22.4, gatta: [27, -62, 0], posa: [31, -74, 0.6, 190, 12, 62] },
    film: { ora: 17.9, gatta: [-124, -92, 0.9], posa: [-125.1, -91.5, 0.17, 72, 8, 44] },
    cascina: { ora: 16.8, gatta: [2, 420, 1.2], posa: [-2, 424, 0.45, 55, 9, 60] },
    condomini: { ora: 17.4, gatta: [-34, -112, 0.8], posa: [-8, -118, 0.6, 300, 12, 62] },
    alto: { ora: 17.2, posa: [-10, 60, 62, 170, -16, 60], extra: true },
    ferrovia: { ora: 18.2, posa: [300, 480, 1.4, 165, 2, 55], extra: true },
    strada: { ora: 19.1, posa: [48, 30, 0.6, 215, 6, 62], extra: true },
    cielo: { ora: 13, posa: [160, 640, 1.2, 230, 18, 65], extra: true },
};
