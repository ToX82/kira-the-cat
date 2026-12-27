"""Scelte fatte a mano, separate dai dati della mappa: rigenerare il mondo non le tocca."""
from shapely.geometry import Point, Polygon, box

# Insegna semi-inventata → punto vicino all'edificio vero
SIGNS = [
    ('lidol', -96, -100),
    ('insieme', 12, -40),
    ('eurotrottola', 141, 172),
    ('mcmicio', 94, 67),
]

# Inclinazione dei filari rispetto agli assi, in gradi
ORCHARD_ANGLE = 33

# Il campo tra i due supermercati: erba altissima, la scena di prova del gioco
FIELD = Polygon([(-73, -138), (3, -138), (3, -68), (-73, -68)])

# (forma, altezza dell'erba in metri, terra nuda 0–1, selvatichezza 0–1)
GROUND = []

# Dove non devono nascere alberi
CLEAR = Point(0, 0).buffer(.1)


def trees():
    return []
