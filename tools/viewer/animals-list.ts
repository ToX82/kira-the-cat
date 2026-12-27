// Gli animali che il visualizzatore sa mostrare, con gli stati che si possono richiamare.
import { BoxGeometry, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, Vector3, type Object3D } from 'three/webgpu';
import { oldCatLook, type Animals, type Near, type OldCat } from '../../src/animals';
import { Cat } from '../../src/cats/cat';
import type { Textures } from '../../src/render/textures';

export interface Subject {
    root: Object3D;
    update(dt: number, near: Near): void;
    /** Dove guarda la telecamera. */
    focus(): Vector3;
    states: Record<string, (view: { kira: [number, number]; passo: number }) => void>;
    dist: number;
    mira: number;
}

export function subjects(animals: Animals, tex: Textures): Record<string, () => Subject> {
    return {
        cane: () => {
            const dog = animals.dog();
            dog.mind.auto = false;
            dog.onBark = () => console.info('bau');
            return {
                root: dog, update: (dt, near) => dog.update(dt, near), focus: () => dog.position, dist: 2.6, mira: 0.35,
                states: {
                    dorme: () => dog.sleep(), 'alza la testa': () => dog.wake(), 'si alza': () => dog.stand(), abbaia: () => dog.bark(),
                    scodinzola: () => dog.wag(4), 'si sdraia': () => dog.lie(),
                    'da solo': () => (dog.mind.auto = true), 'si fida': () => (dog.calm = 0.8), 'non si fida': () => (dog.calm = 0),
                },
            };
        },
        galline: () => {
            const root = new Group(), hens = [animals.hen('fulva'), animals.hen('bianca'), animals.hen('barrata')], middle = new Vector3();
            hens.forEach((hen, i) => {
                hen.place(i * 0.7 - 0.7, 0, (i % 2) * 0.5, i * 2.1);
                hen.onCluck = () => console.info('coccodè');
                root.add(hen);
            });
            return {
                root, update: (dt, near) => hens.forEach((hen) => hen.update(dt, near)), dist: 2.2, mira: 0.2,
                focus: () => middle.set(0, 0, 0).add(hens[0]!.position).add(hens[1]!.position).add(hens[2]!.position).divideScalar(3),
                states: {
                    scappa: () => hens.forEach((hen) => hen.scare(new Vector3(0.2, 0, -2))),
                    'arriva Kira': (view) => Object.assign(view, { kira: [0, 0], passo: 4.4 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
        piccioni: () => {
            const flock = animals.pigeons(10).place(0, 0, 0), middle = new Vector3();
            flock.onWings = () => console.info('frullo');
            return {
                root: flock, update: (dt, near) => flock.update(dt, near), dist: 4, mira: 0.3,
                focus: () => middle.copy(flock.mind.birds[0]!.at).multiplyScalar(0.3),
                states: {
                    'via!': () => flock.scatter(new Vector3(0, 0, -3)),
                    'arriva Kira': (view) => Object.assign(view, { kira: [0, 0], passo: 4.4 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
        storni: () => {
            const flock = animals.starlings(new URLSearchParams(location.search).has('leggero')).place(0, 45, 110), middle = new Vector3(0, 45, 110);
            let wanted = 1;
            return {
                root: flock, focus: () => middle, dist: 150, mira: 0,
                update: (dt, near) => {
                    flock.level += Math.sign(wanted - flock.level) * Math.min(Math.abs(wanted - flock.level), dt / 6);
                    flock.update(dt, near);
                },
                states: { compaiono: () => (wanted = 1), spariscono: () => (wanted = 0), 'metà': () => (wanted = 0.5) },
            };
        },
        riccio: () => {
            const hog = animals.hedgehog().place(0, 0, 0, 0.6);
            hog.onCurl = () => console.info('palla');
            return {
                root: hog, update: (dt, near) => hog.update(dt, near), focus: () => hog.position, dist: 0.75, mira: 0.05,
                states: {
                    'si appallottola': () => hog.curl(), 'si riapre': () => hog.open(),
                    'arriva Kira': (view) => Object.assign(view, { kira: [hog.position.x, hog.position.z], passo: 4.4 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
        airone: () => {
            const heron = animals.heron().place(0, 0, 0, 0.4);
            heron.onWings = () => console.info('ali');
            return {
                root: heron, update: (dt, near) => heron.update(dt, near), focus: () => heron.position, dist: 2.6, mira: 0.5,
                states: {
                    'vola via': () => heron.flee(new Vector3(0, 0, -4)), torna: () => heron.comeBack(),
                    cammina: () => { heron.mind.state = 'passo'; heron.mind.goal.set(1.5, 0, 1.2); },
                },
            };
        },
        corvo: () => {
            const root = new Group(), crow = animals.crow().place(0, 0, 0, 0.5);
            const thing = new Mesh(new SphereGeometry(0.022, 10, 6), new MeshStandardNodeMaterial({ color: '#c9a23a', roughness: 0.4 }));
            thing.scale.y = 0.35;
            thing.position.set(0.7, 0.008, 0.5);
            root.add(crow, thing);
            crow.onTake = () => { crow.beak.add(thing); thing.position.set(0, 0, 0.012); console.info('preso'); };
            crow.onLand = () => console.info('posato');
            crow.onCaw = () => console.info('cra');
            return {
                root, update: (dt, near) => crow.update(dt, near), focus: () => crow.position, dist: 1.5, mira: 0.15,
                states: {
                    prende: () => crow.fetch(new Vector3(0.7, 0, 0.5)), 'vola al palo': () => crow.flyTo(new Vector3(-3, 2.2, 3)),
                    'torna giù': () => crow.flyTo(new Vector3(0, 0, 0)), gracchia: () => crow.caw(),
                    'arriva Kira': (view) => Object.assign(view, { kira: [crow.position.x, crow.position.z], passo: 4.4 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
        lucertola: () => {
            const root = new Group(), lizard = animals.lizard().place(0, 0.6, 0.001, 0).wall(0, 1);
            const wall = new Mesh(new BoxGeometry(3, 1.2, 0.3), new MeshStandardNodeMaterial({ color: '#b9a37e', roughness: 1 }));
            wall.position.set(0, 0.6, -0.15);
            wall.receiveShadow = true;
            root.add(wall, lizard);
            const at = new Vector3();
            return {
                root, update: (dt, near) => lizard.update(dt, near), dist: 0.45, mira: 0,
                focus: () => at.set(lizard.mind.u, 0.6 + lizard.mind.v, 0),
                states: {
                    scatto: () => lizard.dart(), sparisce: () => lizard.hide(), ricompare: () => lizard.show(),
                    'arriva Kira': (view) => Object.assign(view, { kira: [0, 0.5], passo: 4.4 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
        rondini: () => {
            const birds = animals.swallows(8, 9).place(0, 0, 0), middle = new Vector3(0, 1.5, 0);
            return { root: birds, update: (dt, near) => birds.update(dt, near), focus: () => middle, dist: 16, mira: 0, states: { tutte: () => (birds.level = 1), 'metà': () => (birds.level = 0.5) } };
        },
        farfalle: () => {
            const flowers = [new Vector3(-0.5, 0.25, 0), new Vector3(0.3, 0.3, 0.3), new Vector3(0.6, 0.2, -0.4), new Vector3(-0.2, 0.35, -0.5), new Vector3(0, 0.28, 0.6), new Vector3(-0.7, 0.3, 0.5)];
            const root = new Group(), flies = animals.butterflies(flowers), middle = new Vector3(0, 0.35, 0);
            for (const [i, flower] of flowers.entries()) {
                const stem = new Mesh(new BoxGeometry(0.008, flower.y, 0.008), new MeshStandardNodeMaterial({ color: '#5d7a3c' }));
                stem.position.set(flower.x, flower.y / 2, flower.z);
                const head = new Mesh(new SphereGeometry(0.035, 8, 5), new MeshStandardNodeMaterial({ color: ['#c98ab0', '#d9c25a', '#b59ad6'][i % 3]! }));
                head.scale.y = 0.4;
                head.position.copy(flower);
                root.add(stem, head);
            }
            root.add(flies);
            return { root, update: (dt, near) => flies.update(dt, near), focus: () => middle, dist: 1.8, mira: 0, states: { tutte: () => (flies.level = 1), nessuna: () => (flies.level = 0) } };
        },
        gatto: () => {
            // La gatta si carica a parte: finché non c'è, il muretto è vuoto
            const root = new Group(), top = new Vector3(0, 0.5, 0);
            const wall = new Mesh(new BoxGeometry(1.6, 0.5, 0.4), new MeshStandardNodeMaterial({ color: '#b9a37e', roughness: 1 }));
            wall.position.y = 0.25;
            wall.receiveShadow = true;
            root.add(wall);
            let old: OldCat | null = null;
            void oldCatLook().then((look) => Cat.load(tex, look)).then((cat) => {
                old = animals.oldCat(cat).place(0, 0.5, 0, 0.5);
                old.onWake = () => console.info('si sveglia');
                root.add(old);
            });
            return {
                root, update: (dt, near) => old?.update(dt, near), focus: () => top, dist: 0.9, mira: 0.08,
                states: {
                    'arriva Kira': (view) => Object.assign(view, { kira: [0.3, 1], passo: 0 }),
                    'Kira via': (view) => Object.assign(view, { kira: [30, 0], passo: 0 }),
                },
            };
        },
    };
}
