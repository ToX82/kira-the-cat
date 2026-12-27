import { Vector3, type Group, type Object3D } from 'three/webgpu';
import { Festoon } from '../world/festoon';
import { town } from '../world/facade';
import { layout, wallBy } from '../world/props-plan';
import type { Thing } from '../world/things';
import { NAMES } from './clues';
import { TREASURES, type Memory } from './memories';
import { type Happening, type Play } from './play';

type State = 'attesa' | 'fuori' | 'bocca' | 'scatola';

interface Treasure {
    id: Memory;
    mesh: Object3D;
    at: Vector3;
    state: State;
    /** Scatta via dal vento o rotola: quante volte sfugge ancora prima di farsi prendere. */
    shy: number;
}

/** Posti nello scatolone: x, z, giro. */
const SEATS: [number, number, number][] = [[-0.17, 0.09, 0.4], [0.02, 0.12, 2], [0.18, 0.08, 1], [-0.19, -0.05, 3], [0.17, -0.08, 0.2], [0, -0.13, 1.3], [-0.09, 0.02, 2.4], [0.09, 0.01, 5]];

/** La tana: uno scatolone con una coperta, che si riempie di ciò che piace a due gattine. */
export class Treasures implements Happening {
    readonly gives = TREASURES;
    readonly home: Vector3;
    private readonly box: Group;
    private readonly lights: Festoon;
    private readonly all: Treasure[] = [];
    private readonly tree: Vector3;
    private shaken = 0;

    constructor(private readonly play: Play) {
        this.home = play.spot('tana');
        this.box = play.put('scatolone', this.home, 0.59);
        // Le lucine attraversano l'angolo fra i due muri, sopra lo scatolone
        const hook = (dx: number, dz: number): Vector3 => {
            const w = wallBy(play.stage.land.world, this.home.x + dx, this.home.z + dz);
            return new Vector3(w.x + w.nx * 0.05, this.home.y + 1.62, w.z + w.nz * 0.05);
        };
        this.lights = new Festoon(hook(1.9, 0.5), hook(-0.6, 1.9), town(play.stage.land.tex));
        this.lights.update(0, play.stage.save.box.length);
        play.stage.scene.add(this.lights);

        const tree = layout(play.stage.land.world).plants.filter((p) => p.what === 'apple').sort((a, b) => Math.hypot(a.x - 152, a.z - 556) - Math.hypot(b.x - 152, b.z - 556))[0]!;
        this.tree = new Vector3(tree.x, tree.y, tree.z);
        for (const id of ['piuma', 'tappo', 'scontrino', 'ghianda', 'nastro', 'riccio'] as const) this.lay(id, play.spot(id), 'fuori', id === 'scontrino' ? 4 : id === 'riccio' ? 2 : 0);
        play.put('staccionata', play.spot('nastro', 0.3, 0.12), 0.4);
        this.lay('mela', this.tree.clone().add(new Vector3(0.7, 0, 0.5)), 'attesa', 0);
        this.lay('campanellino', play.spot('cane', 0.9, 0.7), 'attesa', 0);

        play.touch(this.home, 0.75, 'Metti nello scatolone', () => play.carrying !== null, () => this.store());
        play.touch(this.tree.clone().setY(this.tree.y + 0.1), 0.6, 'Scuoti l’albero', () => play.carrying === null && this.shaken < 3, () => this.shake());
        play.idle = () => this.drop();
    }

    private lay(id: Memory, at: Vector3, state: State, shy: number): void {
        const { play } = this, mesh = play.stage.things.make(id as Thing), saved = play.stage.save.box.includes(id);
        const t: Treasure = { id, mesh, at, state: saved ? 'scatola' : state, shy };
        this.all.push(t);
        play.stage.scene.add(mesh);
        if (saved) this.seat(t);
        else {
            mesh.position.copy(at);
            mesh.visible = state !== 'attesa';
        }
        play.touch(t.at, 0.6, `Prendi ${NAMES[id as keyof typeof NAMES]}`, () => t.state === 'fuori' && play.carrying === null, () => this.take(t));
    }

    /** Il dono di qualcun altro: il campanellino del cane, la mela del ramo. */
    offer(id: Memory, at: Vector3): void {
        const t = this.all.find((x) => x.id === id)!;
        if (t.state !== 'attesa') return;
        t.state = 'fuori';
        t.at.copy(at);
        t.mesh.position.copy(at);
        t.mesh.visible = true;
    }

    private take(t: Treasure): void {
        const { play } = this;
        if (t.shy > 0) return this.escape(t);
        t.state = 'bocca';
        play.carrying = t.id;
        play.stage.kiraCat.mouth.add(t.mesh);
        t.mesh.position.set(0, 0, 0);
        t.mesh.rotation.set(0, 1.57, 0);
        play.noise(t.id === 'campanellino' ? 'campanellino' : 'raccogli', t.at);
        play.remember(t.id);
        play.stage.ayumi.release();
    }

    private escape(t: Treasure, from = this.play.stage.kira.position): void {
        t.shy--;
        const away = t.at.clone().sub(from).setY(0).normalize().applyAxisAngle(new Vector3(0, 1, 0), (Math.random() - 0.5) * 1.6), start = t.at.clone();
        const far = t.id === 'scontrino' ? 2.2 + Math.random() * 1.2 : 1.1, light = t.id === 'scontrino', spin = t.mesh.rotation.y;
        if (!light) this.play.noise('castagna', t.at, 0.5);
        this.play.glide(light ? 1.5 : 0.8, (k) => {
            const x = start.x + away.x * far * k, z = start.z + away.z * far * k, lift = light ? Math.sin(k * Math.PI) * 0.4 + Math.sin(k * 14) * 0.03 : 0;
            t.at.set(x, this.play.floor(x, z) + lift, z);
            t.mesh.position.copy(t.at);
            t.mesh.rotation.set(light ? Math.sin(k * 11) * 0.7 * (1 - k) : -k * 9 * away.z, spin + k * 5, light ? Math.cos(k * 9) * 0.5 * (1 - k) : k * 9 * away.x);
        });
    }

    private drop(): void {
        const t = this.all.find((x) => x.state === 'bocca');
        if (!t) return;
        const at = this.play.paw();
        at.y = this.play.floor(at.x, at.z, this.play.stage.kira.position.y + 0.3);
        this.free(t);
        t.state = 'fuori';
        t.at.copy(at);
        t.mesh.position.copy(at);
        t.mesh.rotation.set(0, Math.random() * 6, 0);
        this.play.noise('posa', at, 0.6);
    }

    private free(t: Treasure): void {
        this.play.stage.scene.add(t.mesh);
        t.mesh.scale.setScalar(1);
        this.play.carrying = null;
    }

    private store(): void {
        const { play } = this, t = this.all.find((x) => x.state === 'bocca');
        if (!t) return;
        this.free(t);
        t.state = 'scatola';
        play.stage.save.box.push(t.id);
        this.seat(t);
        play.noise('posa', this.home);
        const { ayumi, sound, follow } = play.stage, stored = play.stage.save.box.length;
        sound.voice('ayumi', 'felice', ayumi.walker.position);
        play.wait(0.5, () => ayumi.cat.act('rotola'));
        // La lucina che si accende è il premio: la si guarda
        play.wait(0.3, () => follow.show(this.lights.bulb(stored - 1), stored === TREASURES.length ? 7 : 3.5));
    }

    private seat(t: Treasure): void {
        const [x, z, turn] = SEATS[TREASURES.indexOf(t.id)]!;
        t.mesh.visible = true;
        t.mesh.position.copy(this.box.localToWorld(new Vector3(x, 0.05, z)));
        t.mesh.rotation.set(0, turn, 0);
    }

    /** Una zampata al tronco: scende una mela, poi un'altra. */
    private shake(): void {
        const { play } = this, first = this.shaken++ === 0;
        play.noise('mela', this.tree);
        for (let i = 0; i < 3; i++) play.wait(0.2 + i * 0.35, () => {
            const a = Math.random() * 6.28, r = 0.5 + Math.random() * 0.7;
            play.roll('mela', new Vector3(this.tree.x + Math.cos(a) * r, this.tree.y + 1.7, this.tree.z + Math.sin(a) * r), 0.036);
        });
        if (!first) return;
        const to = this.tree.clone().add(new Vector3(0.55, 0, 0.4));
        to.y = play.floor(to.x, to.z);
        this.offer('mela', to.clone().setY(to.y + 1.8));
        const t = this.all.find((x) => x.id === 'mela')!;
        play.glide(0.75, (k) => {
            t.at.set(to.x, to.y + 1.8 * (1 - k * k), to.z);
            t.mesh.position.copy(t.at);
        }, () => play.noise('mela', to));
    }

    /** Il tesoro più vicino che non è ancora a casa. Anche uno già preso e lasciato per strada. */
    private next(): { id: Memory; at: Vector3 } | null {
        let best: { id: Memory; at: Vector3 } | null = null, near = Infinity;
        for (const t of this.all) {
            const at = t.state === 'fuori' ? t.at : t.id === 'mela' && t.state === 'attesa' ? this.tree : null, d = at ? this.play.from(at) : Infinity;
            if (at && d < near) (near = d), (best = { id: t.id, at });
        }
        return best;
    }

    call(): Vector3 | null {
        return this.play.carrying ? this.home : this.next()?.at ?? null;
    }

    about(): Memory | null {
        return this.play.carrying ? null : this.next()?.id ?? null;
    }

    advice(): string | null {
        return this.play.carrying && this.play.from(this.home) < 4 ? 'Eccoci alla tana. Nello scatolone, con una zampata {zampata}.' : null;
    }

    update(dt: number): void {
        const { play } = this, time = play.near.time;
        this.lights.visible = play.from(this.home) < 90;
        this.lights.update(dt, play.stage.save.box.length);
        for (const t of this.all) {
            if (t.state !== 'fuori') continue;
            // Un filo d'aria li muove appena: basta a farsi notare
            if (t.id === 'piuma') t.mesh.rotation.z = Math.sin(time * 1.7) * 0.16;
            if (t.id === 'nastro') t.mesh.rotation.y = Math.sin(time * 1.3) * 0.5;
            if (t.id === 'scontrino' && t.shy > 0 && play.from(t.at) < 1.1 && play.near.fast > 0.6 && t.mesh.position.y - t.at.y < 0.02 && t.at.y < play.floor(t.at.x, t.at.z) + 0.02) this.escape(t);
        }
    }
}

