import type { Vector3 } from 'three/webgpu';
import { CLUES, howFar, NAMES } from './clues';
import type { Guide, Lead } from './guide';
import { ALL, MEMORIES, TREASURES, type Memory } from './memories';
import type { Happening, Play } from './play';

/** Quanto resta un consiglio prima di farsi da parte. Annusando torna. */
const STAY = 14;

const NUMBERS = ['nessuno', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto'];
const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** I pensieri di Kira: poche parole che dicono che cos'è una cosa e che cosa farne. Non sa niente dello schermo. */
export class Coach {
    /** Il pensiero di adesso. Fra graffe i gesti. */
    line: string | null = null;
    /** Un ricordo appena vissuto. */
    news: { title: string; count: string } | null = null;
    /** Il gesto possibile, e dove. */
    prompt: { verb: string; at: Vector3 } | null = null;
    /** Una frase con la sua durata. Quella di un odore finisce prima, appena si arriva. */
    private said: { text: string; left: number; smell: boolean } | null = null;
    private fresh = 0;
    private advice: string | null = null;
    private age = 0;
    private mouth: Memory | null;
    private box: number;
    private walked = 0;
    private sniffed: boolean;
    /** Secondi dall'ultima scoperta o dall'ultima annusata. */
    private lost = 0;
    /** Da quanto si tiene premuto per dormire. */
    private held = 0;
    /** I gesti già spiegati da quando si è aperto il gioco. */
    private readonly told = new Set<string>();

    constructor(private readonly play: Play, private readonly happenings: readonly Happening[], private readonly guide: Guide) {
        const { save } = play.stage;
        this.mouth = play.carrying;
        this.box = save.box.length;
        this.sniffed = Object.keys(save.memories).length > 0;
        this.walked = this.sniffed ? 9 : 0;
    }

    say(text: string, seconds = 7, smell = false): void {
        this.said = { text, left: seconds, smell };
    }

    /** Un ricordo nuovo nell'album. */
    found(id: Memory): void {
        this.news = { title: MEMORIES[id][1], count: `${ALL.filter((m) => this.play.has(m)).length} su ${ALL.length}` };
        this.fresh = 7;
        this.lost = 0;
    }

    /** Kira ha annusato: che cosa sente, e quanto è lontano. */
    smell(lead: Lead | null): void {
        this.sniffed = true;
        this.lost = this.age = 0;
        if (this.play.carrying) return this.say('Odore di casa: cartone, coperta e noi due. Le zampette dorate portano allo scatolone.');
        if (!lead) return this.say(ALL.every((m) => this.play.has(m)) ? 'Conosciamo ogni odore del paese. È tutto nostro.' : 'Per ora niente di nuovo. Dormite un po’ insieme {dormi}: a un’altra ora gli odori cambiano.', 9);
        const metres = this.play.from(lead.at), clue = lead.id && CLUES[lead.id];
        if (!clue || metres < this.reach(lead.id!)) return;
        this.say(`${clue.smell}. ${capital(howFar(metres))}: segui le zampette dorate.`, 8, true);
    }

    private reach(id: Memory): number {
        return CLUES[id].near ?? 5;
    }

    /** Che cosa fare qui: prima ciò che sta succedendo, poi la cosa più vicina, se non lo dice già il cartellino. */
    private here(): string | null {
        for (const h of this.happenings) {
            const now = h.advice?.();
            if (now) return now;
        }
        if (this.play.busy > 0 || this.play.carrying || this.prompt) return null;
        let best: string | null = null, near = Infinity;
        for (const h of this.happenings) {
            const lead = this.guide.about(h), d = lead?.id ? this.play.from(lead.at) : Infinity;
            if (d < near && d < this.reach(lead!.id!)) (near = d), (best = CLUES[lead!.id!].todo);
        }
        return best;
    }

    /** Ciò che è appena cambiato in bocca o nello scatolone. */
    private watch(): void {
        const { play } = this, now = play.carrying, stored = play.stage.save.box.length;
        if (now && now !== this.mouth) this.say(`${capital(NAMES[now as keyof typeof NAMES] ?? 'qualcosa')}! A casa, nello scatolone: segui le zampette dorate.`, 10);
        if (stored > this.box) {
            const left = TREASURES.length - stored;
            this.say(left === 0 ? 'Otto tesori su otto. Adesso la tana è proprio casa nostra.' : `Al sicuro! Si è accesa una lucina: ${left === 1 ? 'manca un tesoro' : `mancano ${NUMBERS[left]} tesori`}.`, 9);
        }
        this.mouth = now;
        this.box = stored;
    }

    /** Le prime cose da sapere, una alla volta, e una mano tesa a chi gira a vuoto. */
    private first(): string | null {
        if (this.walked < 1.5) return 'Cammina {muovi}. Guardati\u00a0attorno {guarda}.';
        if (!this.sniffed) return 'Annusa l’aria {annusa}: le zampette dorate portano a qualcosa da scoprire.';
        const idle = this.lost % 150;
        return this.lost > 150 && idle < 10 && !this.guide.trail ? 'Dove si va? Annusa l’aria {annusa}.' : null;
    }

    /** La prima volta che si prova un gesto Kira dice che cosa fa. Mai sopra a un altro pensiero. */
    private teach(dt: number): void {
        const { deeds, carrying, stage: { kira } } = this.play, brief = !deeds.nap && this.held > 0 && this.held < 0.8;
        this.held = deeds.nap ? this.held + dt : 0;
        if (this.said || this.advice) return;
        if (brief) return this.say('Per dormire insieme tieni premuto {dormi}.', 6);
        const lesson = deeds.meow ? 'Miao! Ayumi risponde: segui la sua voce per ritrovarla.'
            : deeds.paw && !this.prompt && !carrying ? 'La zampata {zampata} prende e spinge le cose. Avvicinati a ciò che luccica.'
            : kira.sneaking && !kira.ducking ? 'Passo felpato: così gli animali non si spaventano.' : null;
        if (!lesson || this.told.has(lesson)) return;
        this.told.add(lesson);
        this.say(lesson, 6);
    }

    update(dt: number): void {
        const { play } = this, touch = play.reachable();
        this.prompt = touch ? { verb: touch.verb, at: touch.at } : null;
        if (play.near.fast > 0.3) this.walked += dt;
        this.lost += dt;
        this.watch();
        this.teach(dt);
        if (this.news && (this.fresh -= dt) <= 0) this.news = null;
        const advice = this.here();
        this.age = advice === this.advice ? this.age + dt : 0;
        this.advice = advice;
        if (this.said && ((this.said.left -= dt) <= 0 || (this.said.smell && (advice || this.prompt)))) this.said = null;
        this.line = play.rest > 0.5 ? null : this.said?.text ?? (advice ? (this.age < STAY ? advice : null) : this.prompt ? null : this.first());
    }
}
