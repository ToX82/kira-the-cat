import { BlendMode, MaterialBlending, type NodeMaterial } from 'three/webgpu';
import { mrt, vec4 } from 'three/tsl';

/** Che cosa scrive un materiale nelle normali e nel movimento, oltre al colore. */
const waiting = new Map<NodeMaterial, () => ReturnType<typeof mrt>>();
let split = false;

function mark<M extends NodeMaterial>(material: M, what: () => ReturnType<typeof mrt>): M {
    if (split) material.mrtNode = what();
    else waiting.set(material, what);
    return material;
}

/**
 * Pioggia, vapore, vetri, riflessi: cose che si vedono ma non sono una superficie.
 * Senza questo scriverebbero la loro normale sopra quella di ciò che sta dietro, e l'occlusione ne farebbe macchie scure.
 */
export function ghost<M extends NodeMaterial>(material: M): M {
    return mark(material, () => mrt({ normal: vec4(0), velocity: vec4(0) }));
}

/** Uccelli lontani, segni di pochi punti: lo sfocato li lascia come sono, altrimenti spariscono. Lo dice l'alfa delle normali. */
export function speck<M extends NodeMaterial>(material: M): M {
    return mark(material, () => mrt({ normal: vec4(0, 0, 1, 0) }));
}

/** Da chiamare quando il fotogramma si divide in colore, normali e movimento: fonde anche queste ultime secondo la trasparenza. */
export function splitting<T extends ReturnType<typeof mrt>>(target: T): T {
    split = true;
    for (const [m, what] of waiting) m.mrtNode = what();
    waiting.clear();
    for (const name of ['normal', 'velocity']) target.setBlendMode(name, new BlendMode(MaterialBlending));
    return target;
}
