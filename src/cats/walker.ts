import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import { STEP } from '../world/physics';

export interface Wish {
    /** Direzione nel mondo, lunghezza da 0 a 1. */
    x: number;
    z: number;
    run: boolean;
    sneak: boolean;
    jump: boolean;
}

/** Una palla alta quanto una gatta acquattata: passa sotto le auto, e in piedi il resto è solo posa. */
const RADIUS = 0.085, SKIN = 0.012, SOLE = RADIUS + SKIN;
/** Sotto un soffitto più basso di così si acquatta da sola. */
const STANDING = 0.31;
/** Oltre questa pendenza non ci si tiene: dal lunotto si scivola giù. */
const STEEP = (40 * Math.PI) / 180;
const GRAVITY = 11.5;
/** Fin qui sale da sola con un saltino; oltre serve saltare davvero. */
const LEDGE = 0.32;
/** Le gatte fanno gruppo a sé e non si urtano tra loro: nessuna può bloccare l'altra. Tutto il resto le ferma come sempre. */
const CATS = 0x0002_fffd;
const SPEED = { sneak: 0.45, duck: 0.8, walk: 1.15, dash: 1.9, run: 4.4 };

const kept = (real: number, asked: number): number => Math.sign(asked) * Math.min(Math.abs(asked), Math.max(0, real * Math.sign(asked)));

/** Il corpo fisico di una gatta: cammina, corre, salta, sale i marciapiedi. */
export class Walker {
    readonly position = new Vector3();
    readonly velocity = new Vector3();
    /** Direzione del muso, in radianti attorno a y. */
    heading = 0;
    grounded = false;
    /** Passo felpato, anche da ferma. */
    sneaking = false;
    /** Spazio libero sopra i piedi, qui e un passo avanti e indietro; oltre il metro non interessa. */
    headroom = 1;
    /** Pendenza sotto le zampe rispetto al muso: davanti più in alto, fianco sinistro più in alto. */
    pitch = 0;
    roll = 0;
    /** Di quanto la palla resta sollevata dal piano su cui poggia: nullo in piano, qualche centimetro sul parabrezza. */
    private gap = 0;
    private readonly body: RAPIER.RigidBody;
    private readonly collider: RAPIER.Collider;
    private readonly control: RAPIER.KinematicCharacterController;
    private readonly last = new Vector3();
    private readonly now = new Vector3();
    private rest = 0;
    private air = 0;
    private wantsJump = 0;
    private hopping = 0;
    /** Secondi che restano di un balzo già deciso. */
    private flight = 0;
    private readonly drives: boolean;

    /** @param drives se è questo corpo a far avanzare il mondo fisico: con due gatte lo fa una sola, o tutto andrebbe a velocità doppia */
    constructor(private readonly physics: RAPIER.World, at: Vector3, { drives = true }: { drives?: boolean } = {}) {
        this.drives = drives;
        this.body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
        this.collider = physics.createCollider(RAPIER.ColliderDesc.ball(RADIUS).setCollisionGroups(CATS), this.body);
        this.control = physics.createCharacterController(SKIN);
        this.control.enableSnapToGround(0.14);
        this.control.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
        this.control.setMinSlopeSlideAngle(STEEP);
        this.control.setApplyImpulsesToDynamicBodies(true);
        this.control.setCharacterMass(1.6);
        this.place(at);
    }

    place(at: Vector3): void {
        this.now.set(at.x, at.y + SOLE + 0.02, at.z);
        this.last.copy(this.now);
        this.velocity.set(0, 0, 0);
        this.body.setTranslation(this.now, true);
        this.position.copy(at);
    }

    /** Un balzo misurato: atterra proprio su quel punto, anche più in alto di quanto si salti alla cieca. */
    bound(to: Vector3): void {
        const { x, y, z } = this.position, over = 0.3, up = Math.max(0, to.y - y) + over, down = Math.max(over, y + up - to.y);
        const time = Math.sqrt((2 * up) / GRAVITY) + Math.sqrt((2 * down) / GRAVITY);
        this.velocity.set((to.x - x) / time, Math.sqrt(2 * GRAVITY * up), (to.z - z) / time);
        this.heading = Math.atan2(to.x - x, to.z - z);
        this.flight = time;
        this.air = 1;
    }

    update(dt: number, wish: Wish): void {
        if (wish.jump) this.wantsJump = 0.14; // un salto chiesto un attimo prima di atterrare vale lo stesso
        this.rest = Math.min(this.rest + dt, 0.1);
        while (this.rest >= STEP) {
            this.rest -= STEP;
            this.step(wish);
        }
        const t = this.rest / STEP;
        this.position.lerpVectors(this.last, this.now, t);
        this.position.y -= SOLE + this.gap;
    }

    /** Si acquatta da sola per infilarsi in un passaggio basso. */
    get ducking(): boolean {
        return this.headroom < STANDING;
    }

    private ray(x: number, y: number, z: number, up: number, far: number): number | null {
        return this.physics.castRay(new RAPIER.Ray({ x, y, z }, { x: 0, y: up, z: 0 }), far, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)?.timeOfImpact ?? null;
    }

    /** Che cosa c'è sopra la schiena e com'è inclinato ciò che sta sotto le zampe. */
    private feel(): void {
        const s = Math.sin(this.heading), c = Math.cos(this.heading), { x, y, z } = this.now, foot = y - SOLE;
        this.headroom = 1;
        for (const d of [-0.2, 0, 0.3]) {
            const up = this.ray(x + s * d, y, z + c * d, 1, 0.9);
            // Zero vuol dire che lì c'è un muro, non un soffitto: davanti a un muro si può saltare
            if (up) this.headroom = Math.min(this.headroom, y - foot + up);
        }
        const soft = Math.min(1, 12 * STEP);
        let pitch = 0, roll = 0, gap = 0;
        if (this.grounded) {
            const floor = (ahead: number, side: number): number | null => {
                const t = this.ray(x + s * ahead + c * side, y + 0.12, z + c * ahead - s * side, -1, SOLE + 0.32);
                return t === null ? null : y + 0.12 - t;
            };
            const slope = (a: number | null, b: number | null, wide: number): number => (a === null || b === null ? 0 : Math.max(-0.75, Math.min(0.75, Math.atan2(a - b, wide))));
            pitch = slope(floor(0.09, 0), floor(-0.09, 0), 0.18);
            roll = slope(floor(0, 0.05), floor(0, -0.05), 0.1);
            const under = floor(0, 0);
            if (under !== null) gap = Math.max(0, Math.min(0.06, foot - under));
        }
        this.pitch += (pitch - this.pitch) * soft;
        this.roll += (roll - this.roll) * soft;
        this.gap += (gap - this.gap) * soft;
    }

    /** Altezza del gradino che sta per incontrare, 0 se non c'è o se è un muro. */
    private ledge(dx: number, dz: number, speed: number): number {
        const foot = this.now.y - SOLE, reach = RADIUS + 0.04 + speed * 0.085;
        const cast = (x: number, y: number, z: number, d: { x: number; y: number; z: number }, far: number): RAPIER.RayColliderIntersection | null =>
            this.physics.castRayAndGetNormal(new RAPIER.Ray({ x, y, z }, d), far, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
        const ahead = { x: dx, y: 0, z: dz };
        const face = cast(this.now.x, foot + 0.045, this.now.z, ahead, reach);
        if (!face || Math.abs(face.normal.y) > 0.5) return 0;
        const beyond = face.timeOfImpact + 0.05;
        const tread = cast(this.now.x + dx * beyond, foot + LEDGE + 0.1, this.now.z + dz * beyond, { x: 0, y: -1, z: 0 }, LEDGE + 0.1);
        if (!tread || tread.normal.y < 0.7) return 0;
        const top = LEDGE + 0.1 - tread.timeOfImpact;
        if (top > LEDGE || top < 0.03) return 0;
        return cast(this.now.x, foot + top + 0.1, this.now.z, ahead, beyond + RADIUS) ? 0 : top;
    }

    private step(wish: Wish): void {
        const amount = Math.hypot(wish.x, wish.z);
        this.feel();
        this.sneaking = wish.sneak || this.ducking;
        const top = amount * (wish.sneak ? SPEED.sneak : this.ducking ? (wish.run ? SPEED.dash : SPEED.duck) : wish.run ? SPEED.run : SPEED.walk);
        const tx = amount ? (wish.x / amount) * top : 0, tz = amount ? (wish.z / amount) * top : 0;
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        // Da cucciola: parte di scatto, frena un po' lunga
        this.flight = this.grounded ? Math.min(this.flight, 0.1) : Math.max(0, this.flight - STEP);
        const grip = this.flight > 0 ? 0 : (this.grounded ? (top > speed ? 9 : 6.5) : this.hopping ? 6 : 1.6) * STEP;
        this.velocity.x += (tx - this.velocity.x) * Math.min(1, grip);
        this.velocity.z += (tz - this.velocity.z) * Math.min(1, grip);

        this.wantsJump -= STEP;
        this.air = this.grounded ? 0 : this.air + STEP;
        if (this.wantsJump > 0 && this.air < 0.1 && !this.ducking) {
            this.velocity.y = 4.3 + Math.min(speed, 4) * 0.12;
            this.wantsJump = 0;
            this.air = 1;
        }
        this.hopping = Math.max(0, this.hopping - STEP);
        // Anche in aria: se il salto arriva quasi al bordo, si tira su con le zampe
        const ledge = (this.grounded || (this.velocity.y < 1 && !this.hopping && !this.flight)) && top > 0.1 ? this.ledge(tx / top, tz / top, Math.max(speed, 0.5)) : 0;
        if (ledge) {
            this.velocity.y = Math.sqrt(2 * GRAVITY * (ledge + 0.05));
            this.hopping = this.velocity.y / GRAVITY + 0.05;
        }
        this.velocity.y = Math.max(-16, this.velocity.y - GRAVITY * STEP);
        const rising = this.velocity.y > 0.5;
        if (rising) this.control.disableSnapToGround();
        else this.control.enableSnapToGround(0.14);

        this.control.computeColliderMovement(this.collider, { x: this.velocity.x * STEP, y: this.velocity.y * STEP, z: this.velocity.z * STEP }, undefined, CATS);
        const moved = this.control.computedMovement();
        this.grounded = this.control.computedGrounded() && !rising;
        if (this.grounded) this.velocity.y = Math.max(this.velocity.y, -0.6);
        else if (rising && moved.y < this.velocity.y * STEP * 0.3) this.velocity.y = 0;
        // Un muro può togliere velocità, ma il pendio non deve regalarne: da ferma non scivola
        const still = this.grounded && top === 0 && speed < 0.03 && Math.max(Math.abs(this.pitch), Math.abs(this.roll)) < STEEP;
        // Fermarla solo in pianta la farebbe affondare: sul pendio si ferma tutta
        if (still && Math.hypot(moved.x, moved.z) > 1e-4) moved.x = moved.y = moved.z = 0;
        if (!this.hopping) {
            this.velocity.x = kept(moved.x / STEP, this.velocity.x);
            this.velocity.z = kept(moved.z / STEP, this.velocity.z);
        }

        this.last.copy(this.now);
        this.now.x += moved.x;
        this.now.y += moved.y;
        this.now.z += moved.z;
        if (this.drives) {
            this.body.setNextKinematicTranslation(this.now);
            this.physics.step();
        } else {
            // Il mondo lo fa avanzare la sorella: qui basta spostare il corpo dove è arrivato
            this.body.setTranslation(this.now, true);
            this.physics.propagateModifiedBodyPositionsToColliders();
        }

        if (amount > 0.05 && speed > 0.05) {
            let turn = Math.atan2(this.velocity.x, this.velocity.z) - this.heading;
            turn = Math.atan2(Math.sin(turn), Math.cos(turn));
            this.heading += turn * Math.min(1, (this.grounded ? 9 : 3) * STEP);
        }
    }
}
