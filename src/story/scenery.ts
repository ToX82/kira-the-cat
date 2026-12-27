import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import { Frame } from '../world/facade';
import { PLACES } from '../world/places';
import { entrance, layout } from '../world/props-plan';
import type { Thing } from '../world/things';
import { part, type Play } from './play';

const REACH: Partial<Record<Thing, number>> = { pergola: 1.9, carretto: 0.8, panchina: 0.7, tavolino: 0.35, ombrellone: 0.3, barchetta: 1, mulino: 0.4, staccionata: 1.5 };

/** Un ombrellone, due sedie, un vaso di limoni: quello che fa venire voglia di fermarsi. Restituisce i ripari dalla pioggia. */
export function scenery(play: Play): Vector3[] {
    const { land, physics, water } = play.stage, { world } = land, plan = layout(world), shelters: Vector3[] = [];
    const ball = (r: number): RAPIER.Ball => new RAPIER.Ball(r), still = { x: 0, y: 0, z: 0, w: 1 };
    /** Mette una cosa solo se lì c'è posto davvero. */
    const lay = (name: Thing, x: number, z: number, yaw = 0): Vector3 | null => {
        physics.step(); // le domande alla fisica vedono solo ciò che c'era all'ultimo passo
        const r = REACH[name] ?? 0.3, y = play.floor(x, z);
        if (y - world.height(x, z) > 0.4 || physics.intersectionWithShape({ x, y: y + r + 0.06, z }, still, ball(r))) return null;
        const at = new Vector3(x, y, z);
        play.put(name, at, yaw);
        return at;
    };
    /** Un tavolino da bar con le sue sedie e l'ombrellone. */
    const table = (x: number, z: number, turn: number): void => {
        if (!lay('tavolino', x, z, turn)) return;
        for (const a of [turn + 1.5, turn - 1.7]) lay('sedia', x + Math.sin(a) * 0.72, z + Math.cos(a) * 0.72, a + Math.PI);
        lay('ombrellone', x + Math.sin(turn) * 0.62, z + Math.cos(turn) * 0.62, turn);
    };

    // Il mercatino davanti a In'sieme: pergola, tavolini, fontanella
    const [mx, mz, my] = PLACES.mercato, f = Frame.facing(mx, 0, mz, my), by = (s: number, d: number): [number, number] => {
        const [x, , z] = f.p(s, 0, d);
        return [x, z];
    };
    const arbour = lay('pergola', ...by(-5.2, 0.4), my);
    if (arbour) shelters.push(arbour);
    table(...by(-4.6, 0.2), my + 0.5);
    table(...by(4.8, 1.6), my + 2);
    table(...by(7.4, 0.8), my - 0.7);
    const spring = lay('fontanella', ...by(-8.6, 0.6), my);
    for (const [s, d] of [[-3, -0.8], [3.4, -0.2], [9.2, 0.6]] as const) lay(s > 5 ? 'vaso_oleandro' : 'vaso_limone', ...by(s, d), s);

    // Fuori dai supermercati: due posti a sedere e i vasi
    for (const b of world.buildings) {
        const e = entrance(b);
        if (!e) continue;
        const g = new Frame(e.ax, 0, e.az, e.ux, e.uz), out = Math.atan2(g.nx, g.nz), mid = g.p((e.from + e.to) / 2, 0, -0.5);
        shelters.push(new Vector3(mid[0], play.floor(mid[0], mid[2]), mid[2]));
        for (const [s, d, what] of [[e.from - 1.6, 0.7, 'panchina'], [e.from - 3.4, 0.6, 'vaso_oleandro'], [e.to + 1, 0.6, 'vaso_limone'], [e.from - 5.4, 0.6, 'cassetta_mele']] as const) {
            const [x, , z] = g.p(s, 0, d);
            lay(what, x, z, out);
        }
    }

    // La piazzetta della statua
    const [tx, tz] = PLACES.totò;
    for (const a of [0.5, 2, 3.6, 5.2]) {
        lay('panchina', tx + Math.sin(a) * 4, tz + Math.cos(a) * 4, a + Math.PI);
        lay(a < 3 ? 'vaso_lavanda' : 'vaso_limone', tx + Math.sin(a + 0.35) * 4, tz + Math.cos(a + 0.35) * 4, a);
    }

    // Il parco: una pergola con i tavoli per la merenda
    const shade = lay('pergola', 44, 312, 0.4);
    if (shade) shelters.push(shade);
    table(44.4, 312.2, 1);
    lay('fontanella', 38, 309, 0.4);
    for (const [x, z, a] of [[30, 316, 1.2], [24, 330, 1.8], [40, 332, -2.6]] as const) lay('panchina', x, z, a);

    // La cascina
    play.put('cuccia', play.spot('cuccia'), PLACES.cuccia[2]);
    play.put('pollaio', play.spot('pollaio'), PLACES.pollaio[2]);
    for (const [what, x, z, a] of [['carretto', 34, 431, 0.6], ['cassetta_mele', 35.4, 429.6, 0.2], ['cassetta_mele', 35.2, 432.6, 1.3], ['vaso_lavanda', 26, 415, 0], ['vaso_lavanda', 26.2, 419, 0], ['ciotola', 28.8, 427.2, 0], ['fontanella', 24.5, 432, -1.5]] as const) lay(what, x, z, a);

    // I campi: il mulino a vento per l'acqua, la barca di chi va a rane
    const mill = lay('mulino', 176, 674, 0.8), wheel = mill && part(play.stage.scene.children.findLast((o) => o.name === 'mulino')!, 'girante');
    const boat = play.spot('chiusa', 28, 26), skiff = play.put('barchetta', boat, 1.9);
    for (let i = 0; i < 4; i++) lay('staccionata', 160 + i * 3.1, 655 - i * 1.6, 0.48);

    // I portici d'erba e le tettoie già sulla mappa
    for (const p of plan.pieces) if (p.what === 'shelter') shelters.push(new Vector3(p.x, p.y, p.z));
    for (const b of world.buildings) if (b.use === 'canopy') {
        const n = b.p.length / 2, x = b.p.reduce((s, v, i) => (i % 2 ? s : s + v), 0) / n, z = b.p.reduce((s, v, i) => (i % 2 ? s + v : s), 0) / n;
        shelters.push(new Vector3(x, play.floor(x, z), z));
    }

    play.during((dt) => {
        if (wheel) wheel.rotation.z += dt * 0.7;
        const afloat = water.level.value;
        skiff.position.y = boat.y + afloat * 0.05;
        skiff.rotation.z = Math.sin(play.near.time * 0.9) * 0.025 * afloat;
        play.stage.sound.loop('fontana', spring, spring && play.from(spring) < 25 ? 0.7 : 0);
        return false;
    });
    return shelters;
}
