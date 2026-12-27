import { Color, Vector3, type HemisphereLight, type Light } from 'three/webgpu';
import { uniform } from 'three/tsl';

/** Colori e aria di un'ora del giorno. Tra due ore vicine si sfuma. */
interface Hour {
    at: number;
    sun: string;
    power: number;
    zenith: string;
    horizon: string;
    /** Orizzonte dalla parte del sole. */
    glow: string;
    /** Luce che arriva dal cielo nelle ombre: mai grigia, mai nera. */
    shade: string;
    bounce: string;
    ambient: number;
    haze: number;
    exposure: number;
}

/** Fine estate al sud delle Alpi: cielo azzurro pieno, sole color miele, notti blu e mai nere. */
const HOURS: Hour[] = [
    { at: 0, sun: '#a9c8ff', power: 1.0, zenith: '#13284f', horizon: '#31558a', glow: '#4b74a6', shade: '#6d95d6', bounce: '#3c4763', ambient: 0.85, haze: 1.0, exposure: 1.3 },
    { at: 5.4, sun: '#a9c0f0', power: 0.7, zenith: '#1d3a68', horizon: '#6f86a8', glow: '#c99a9a', shade: '#7f9cd0', bounce: '#4d5068', ambient: 0.85, haze: 1.5, exposure: 1.25 },
    { at: 7.0, sun: '#ffb27a', power: 2.4, zenith: '#5c93c8', horizon: '#f0cdb4', glow: '#ffc08e', shade: '#a9bbdc', bounce: '#a98a68', ambient: 1.15, haze: 1.9, exposure: 1.1 },
    { at: 8.6, sun: '#ffdcaa', power: 3.9, zenith: '#4d97d2', horizon: '#cfe4e4', glow: '#ffe6ba', shade: '#a9c9e6', bounce: '#b39c6c', ambient: 1.12, haze: 1.2, exposure: 1.08 },
    { at: 12.5, sun: '#fff1d4', power: 4.4, zenith: '#3b8fd6', horizon: '#c0e0ee', glow: '#eef0dc', shade: '#acd0ec', bounce: '#b8a472', ambient: 1.05, haze: 0.8, exposure: 1.06 },
    { at: 16.8, sun: '#ffdda0', power: 4.3, zenith: '#4893d0', horizon: '#d0e2dc', glow: '#ffe4ae', shade: '#a8c6e4', bounce: '#bf9f68', ambient: 1.1, haze: 1.0, exposure: 1.08 },
    { at: 18.5, sun: '#ffbd70', power: 4.0, zenith: '#5a8dc2', horizon: '#f2d6b0', glow: '#ffc880', shade: '#a6b4da', bounce: '#c08c5c', ambient: 1.35, haze: 1.4, exposure: 1.1 },
    { at: 19.4, sun: '#ff935a', power: 2.7, zenith: '#5672b4', horizon: '#f0b498', glow: '#ff9f68', shade: '#9a9dd4', bounce: '#9a6c62', ambient: 1.25, haze: 1.5, exposure: 1.14 },
    { at: 20.3, sun: '#c9a0c8', power: 0.8, zenith: '#2f4688', horizon: '#a583aa', glow: '#e08f84', shade: '#7f8fd0', bounce: '#5a5276', ambient: 0.95, haze: 1.3, exposure: 1.25 },
    { at: 21.4, sun: '#a9c8ff', power: 0.9, zenith: '#172e5a', horizon: '#3d6096', glow: '#6a7fae', shade: '#7096d8', bounce: '#404a68', ambient: 0.88, haze: 1.0, exposure: 1.3 },
    { at: 24, sun: '#a9c8ff', power: 1.0, zenith: '#13284f', horizon: '#31558a', glow: '#4b74a6', shade: '#6d95d6', bounce: '#3c4763', ambient: 0.85, haze: 1.0, exposure: 1.3 },
];

const COLOURS = ['sun', 'zenith', 'horizon', 'glow', 'shade', 'bounce'] as const;
const NUMBERS = ['power', 'ambient', 'haze', 'exposure'] as const;

export const mood = {
    toSun: uniform(new Vector3(0, 1, 0)),
    sun: uniform(new Color()),
    zenith: uniform(new Color()),
    horizon: uniform(new Color()),
    glow: uniform(new Color()),
    shade: uniform(new Color()),
    bounce: uniform(new Color()),
    power: uniform(1),
    ambient: uniform(1),
    haze: uniform(1),
    exposure: uniform(1),
    /** 0 di giorno, 1 a notte fatta: accende finestre e stelle. */
    night: uniform(0),
    /** Nuvole di temporale, pioggia che cade, terra bagnata, banchi di nebbia, arcobaleno, notte di stelle: tutti da 0 a 1. */
    cloud: uniform(0),
    rain: uniform(0),
    wet: uniform(0),
    mist: uniform(0),
    rainbow: uniform(0),
    stars: uniform(0),
    /** Metri tra camera e Kira: lì l'obiettivo mette a fuoco. */
    focus: uniform(2),
    /** Tempo del vento in secondi: si ferma con la pausa. */
    time: uniform(0),
};

const LATITUDE = (44.37 * Math.PI) / 180;
const DECLINATION = (3.5 * Math.PI) / 180; // metà settembre
const NOON = 13.4; // mezzogiorno solare a Cuneo, ora legale

/** Posizione vera del sole a Cuneo a metà settembre. x est, z sud. */
export function sunAt(hour: number): Vector3 {
    const h = ((hour - NOON) * 15 * Math.PI) / 180;
    const up = Math.sin(LATITUDE) * Math.sin(DECLINATION) + Math.cos(LATITUDE) * Math.cos(DECLINATION) * Math.cos(h);
    const west = Math.cos(DECLINATION) * Math.sin(h);
    const south = Math.sin(LATITUDE) * Math.cos(DECLINATION) * Math.cos(h) - Math.cos(LATITUDE) * Math.sin(DECLINATION);
    return new Vector3(-west, up, south).normalize();
}

const a = new Color(), b = new Color();
const STORM = [['zenith', '#6b8096', 0.8], ['horizon', '#c3ccd0', 0.7], ['glow', '#d8d4c4', 0.6], ['shade', '#a9bccb', 0.5], ['sun', '#e6ecee', 0.6]] as const;

export function setHour(hour: number, sunLight: Light, sky: HemisphereLight): void {
    const h = ((hour % 24) + 24) % 24;
    const i = Math.max(1, HOURS.findIndex((k) => k.at > h));
    const from = HOURS[i - 1]!, to = HOURS[i]!;
    const t = (h - from.at) / (to.at - from.at);
    for (const key of COLOURS) mood[key].value.copy(a.set(from[key])).lerp(b.set(to[key]), t);
    for (const key of NUMBERS) mood[key].value = from[key] + (to[key] - from[key]) * t;

    // Il temporale ingrigisce senza spaventare: luce d'ardesia e d'argento, l'orizzonte resta chiaro
    const cloud = mood.cloud.value, day = 1 - Math.min(1, Math.max(0, 0.35 - sunAt(h).y * 5));
    if (cloud > 0) {
        for (const [key, grey, much] of STORM) mood[key].value.lerp(a.set(grey).multiplyScalar(0.18 + 0.82 * day), cloud * much);
        mood.power.value *= 1 - 0.82 * cloud;
        mood.haze.value *= 1 + 0.9 * cloud;
    }
    if (mood.mist.value > 0) {
        for (const key of ['zenith', 'horizon', 'glow', 'shade'] as const) mood[key].value.lerp(a.set('#f3e9dc').multiplyScalar(0.2 + 0.72 * day), mood.mist.value * (key === 'shade' ? 0.4 : 0.75));
        mood.power.value *= 1 - 0.5 * mood.mist.value;
    }

    const sun = sunAt(h);
    mood.night.value = Math.min(1, Math.max(0, 0.35 - sun.y * 5));
    // Di notte la stessa luce fa da luna, alta a sud: il passaggio avviene quando la sua forza è minima.
    if (sun.y < -0.035) sun.set(0.45, 0.62, 0.55).normalize();
    sun.y = Math.max(sun.y, 0.055);
    mood.toSun.value.copy(sun.normalize());

    sunLight.position.copy(sun).multiplyScalar(100);
    sunLight.color.copy(mood.sun.value);
    sunLight.intensity = mood.power.value;
    sky.color.copy(mood.shade.value);
    sky.groundColor.copy(mood.bounce.value);
    sky.intensity = mood.ambient.value * 2.5;
}
