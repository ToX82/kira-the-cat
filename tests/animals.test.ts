// Gli animali, senza disegnarli: le teste che decidono che cosa fanno.
import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CrowMind, DogMind, FlockMind, HedgehogMind, HenMind, HeronMind, LizardMind, type Near } from '../src/animals/minds';

const DT = 1 / 60;
const far = (): Near => ({ kira: new Vector3(40, 0, 40), ayumi: new Vector3(41, 0, 40), fast: 0, hour: 15, night: 0, rain: 0, time: 0, floor: () => 0 });

/** Fa passare il tempo; `each` può muovere Kira a ogni passo. */
function run(seconds: number, near: Near, step: (dt: number) => void, each?: (t: number) => void): void {
    for (let t = 0; t < seconds; t += DT) {
        near.time += DT;
        each?.(t);
        step(DT);
    }
}

/** Kira corre in linea retta verso un punto e ci si ferma a `stop` metri. */
function charge(near: Near, to: Vector3, pace: number, stop = 0.3): (t: number) => void {
    return () => {
        const left = Math.hypot(to.x - near.kira.x, to.z - near.kira.z);
        if (left <= stop) return void (near.fast = 0);
        const step = Math.min(pace * DT, left - stop);
        near.kira.x += ((to.x - near.kira.x) / left) * step;
        near.kira.z += ((to.z - near.kira.z) / left) * step;
        near.fast = pace;
    };
}

describe('galline', () => {
    it('beccano e camminano restando nei paraggi finché Kira è lontana', () => {
        const hen = new HenMind(3), near = far(), seen = new Set<string>();
        hen.settle(0, 0, 0, 0);
        run(60, near, (dt) => { hen.update(dt, near); seen.add(hen.state); });
        expect(seen.has('scappa')).toBe(false);
        expect(seen.has('becchetta')).toBe(true);
        expect(seen.has('cammina')).toBe(true);
        expect(Math.hypot(hen.at.x, hen.at.z)).toBeLessThan(hen.range + 1);
    });

    it('scappano starnazzando se Kira arriva di corsa, poi tornano a beccare', () => {
        const hen = new HenMind(5), near = far();
        let clucks = 0, fled = false, flutter = 0;
        hen.onCluck = () => clucks++;
        hen.settle(0, 0, 0, 0);
        near.kira.set(8, 0, 0);
        const start = hen.at.clone();
        run(4, near, (dt) => {
            hen.update(dt, near);
            fled ||= hen.state === 'scappa';
            flutter = Math.max(flutter, hen.flutter);
        }, charge(near, start, 4.4));
        expect(fled).toBe(true);
        expect(clucks).toBeGreaterThan(0);
        expect(flutter).toBeGreaterThan(0.5); // ali aperte
        expect(Math.hypot(hen.at.x - near.kira.x, hen.at.z - near.kira.z)).toBeGreaterThan(1.5);
        near.kira.set(40, 0, 40);
        near.fast = 0;
        run(12, near, (dt) => hen.update(dt, near));
        expect(hen.state).not.toBe('scappa');
    });

    it('non scappano se Kira si avvicina piano', () => {
        const hen = new HenMind(7), near = far();
        let fled = false;
        hen.settle(0, 0, 0, 0);
        near.kira.set(6, 0, 0);
        run(12, near, (dt) => { hen.update(dt, near); fled ||= hen.state === 'scappa'; }, charge(near, new Vector3(0, 0, 0), 0.5, 1.2));
        expect(fled).toBe(false);
    });
});

describe('piccioni', () => {
    it('si alzano in stormo quando Kira corre loro addosso, e tornano dove stavano', () => {
        const flock = new FlockMind(10, 2.2, 4), near = far();
        let wings = 0;
        flock.onWings = () => wings++;
        flock.settle(0, 0, 0, 0);
        run(2, near, (dt) => flock.update(dt, near));
        expect(flock.grounded).toBe(true);
        near.kira.set(9, 0, 0);
        let highest = 0;
        run(3, near, (dt) => {
            flock.update(dt, near);
            highest = Math.max(highest, Math.min(...flock.birds.map((bird) => bird.at.y)));
        }, charge(near, new Vector3(0, 0, 0), 4.4));
        expect(wings).toBe(1);
        expect(flock.grounded).toBe(false);
        expect(highest).toBeGreaterThan(1); // tutti per aria, non uno solo
        near.kira.set(40, 0, 40);
        near.fast = 0;
        run(45, near, (dt) => flock.update(dt, near));
        expect(flock.grounded).toBe(true);
        for (const bird of flock.birds) {
            expect(bird.at.y).toBeCloseTo(0, 2);
            expect(Math.hypot(bird.at.x, bird.at.z)).toBeLessThan(flock.spread + 4);
        }
    });

    it('scatter li fa alzare a comando, e non tornano finché Kira resta lì', () => {
        const flock = new FlockMind(8, 2.2, 9), near = far();
        flock.settle(0, 0, 0, 0);
        flock.scatter(new Vector3(0, 0, -3));
        near.kira.set(0, 0, 0);
        run(25, near, (dt) => flock.update(dt, near));
        expect(flock.grounded).toBe(false);
    });
});

describe('cane', () => {
    const dog = (): { mind: DogMind; near: Near; at: Vector3; barks: () => number } => {
        const mind = new DogMind(), near = far(), at = new Vector3();
        let barks = 0;
        mind.onBark = () => barks++;
        return { mind, near, at, barks: () => barks };
    };

    it('dorme finché non arriva nessuno', () => {
        const { mind, near, at, barks } = dog();
        run(30, near, (dt) => mind.update(dt, near, at));
        expect(mind.state).toBe('dorme');
        expect(mind.lying).toBe(true);
        expect(barks()).toBe(0);
    });

    it('si alza, abbaia una volta sola, si calma e si rimette giù', () => {
        const { mind, near, at, barks } = dog();
        const seen: string[] = [];
        near.kira.set(3, 0, 0);
        near.ayumi.set(3.5, 0, 0.5);
        run(90, near, (dt) => {
            mind.update(dt, near, at);
            if (seen.at(-1) !== mind.state) seen.push(mind.state);
        });
        expect(seen).toContain('veglia');
        expect(seen).toContain('in piedi');
        expect(barks()).toBe(1);
        expect(mind.calm).toBeGreaterThan(0.9);
        expect(mind.lying).toBe(true);
        expect(mind.rise).toBeLessThan(0.05);
    });

    it('se Kira corre si calma più lentamente', () => {
        const still = dog(), restless = dog();
        for (const each of [still, restless]) each.near.kira.set(3, 0, 0);
        restless.near.fast = 4;
        run(12, still.near, (dt) => still.mind.update(dt, still.near, still.at));
        run(12, restless.near, (dt) => restless.mind.update(dt, restless.near, restless.at));
        expect(still.mind.calm).toBeGreaterThan(restless.mind.calm);
    });
});

describe('riccio', () => {
    it('si appallottola se Kira arriva in fretta e si riapre se lei aspetta', () => {
        const hog = new HedgehogMind(2), near = far();
        let curls = 0;
        hog.onCurl = () => curls++;
        hog.settle(0, 0, 0, 0);
        run(5, near, (dt) => hog.update(dt, near));
        expect(hog.state).toBe('annusa');
        near.kira.set(hog.at.x + 6, 0, hog.at.z);
        run(2.5, near, (dt) => hog.update(dt, near), charge(near, hog.at.clone(), 4.4, 0.5));
        expect(hog.state).toBe('palla');
        expect(hog.curled).toBeGreaterThan(0.95);
        expect(curls).toBe(1);
        // Kira resta lì ferma: dopo qualche secondo si fida
        run(8, near, (dt) => hog.update(dt, near));
        expect(hog.state).toBe('annusa');
        expect(hog.curled).toBeLessThan(0.05);
    });

    it('resta chiuso finché Kira gli salta attorno, e non si chiude se lei arriva piano', () => {
        const hog = new HedgehogMind(2), near = far();
        hog.settle(0, 0, 0, 0);
        hog.curl();
        near.kira.set(0.6, 0, 0);
        near.fast = 3;
        run(10, near, (dt) => hog.update(dt, near));
        expect(hog.state).toBe('palla');
        const calm = new HedgehogMind(2), slow = far();
        calm.settle(0, 0, 0, 0);
        slow.kira.set(5, 0, 0);
        run(12, slow, (dt) => calm.update(dt, slow), charge(slow, new Vector3(0, 0, 0), 0.5, 0.8));
        expect(calm.state).toBe('annusa');
    });
});

describe('airone, corvo, lucertola', () => {
    it("l'airone vola via se disturbato e più tardi torna a posarsi dov'era", () => {
        const heron = new HeronMind(3), near = far();
        let wings = 0;
        heron.onWings = () => wings++;
        heron.settle(0, 0, 0, 0);
        near.kira.set(12, 0, 0);
        run(4, near, (dt) => heron.update(dt, near), charge(near, new Vector3(0, 0, 0), 4.4, 4));
        expect(wings).toBe(1);
        expect(heron.state).toBe('vola');
        expect(heron.at.y).toBeGreaterThan(1);
        near.kira.set(40, 0, 40);
        near.fast = 0;
        run(20, near, (dt) => heron.update(dt, near));
        expect(heron.away).toBe(true);
        run(120, near, (dt) => heron.update(dt, near));
        expect(['fermo', 'passo']).toContain(heron.state);
        expect(heron.at.distanceTo(heron.home)).toBeLessThan(heron.range + 0.5);
        expect(heron.at.y).toBeCloseTo(0, 3);
    });

    it('il corvo va a prendere una cosa e la porta dove gli si dice', () => {
        const crow = new CrowMind(6), near = far(), thing = new Vector3(1.2, 0, 0.8), perch = new Vector3(-4, 2.5, 3);
        const calls: string[] = [];
        let reach = 9;
        crow.onTake = () => {
            calls.push('preso');
            reach = Math.hypot(crow.at.x - thing.x, crow.at.z - thing.z);
        };
        crow.onLand = () => calls.push('posato');
        crow.settle(0, 0, 0, 0);
        crow.fetch(thing);
        run(8, near, (dt) => crow.update(dt, near));
        expect(calls).toEqual(['preso']);
        expect(reach).toBeLessThan(0.15); // la beccata cade sull'oggetto; dopo, riprende a saltellare lì attorno
        crow.flyTo(perch);
        run(8, near, (dt) => crow.update(dt, near));
        expect(calls).toEqual(['preso', 'posato']);
        expect(crow.state).toBe('posato');
        expect(crow.at.distanceTo(perch)).toBeLessThan(0.01);
    });

    it('la lucertola scatta, sparisce se Kira è addosso e ricompare quando se ne va', () => {
        const lizard = new LizardMind(4);
        let moved = 0;
        for (let t = 0; t < 30; t += DT) {
            const u = lizard.u;
            lizard.update(DT, 20);
            moved += Math.abs(lizard.u - u);
        }
        expect(moved).toBeGreaterThan(0.2);
        expect(Math.abs(lizard.u)).toBeLessThanOrEqual(lizard.range);
        for (let t = 0; t < 2; t += DT) lizard.update(DT, 0.5);
        expect(lizard.hidden).toBe(true);
        for (let t = 0; t < 5; t += DT) lizard.update(DT, 0.5);
        expect(lizard.hidden).toBe(true);
        for (let t = 0; t < 20; t += DT) lizard.update(DT, 20);
        expect(lizard.hidden).toBe(false);
    });
});
