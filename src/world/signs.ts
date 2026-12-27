import { CanvasTexture, SRGBColorSpace } from 'three/webgpu';
import type { Sign } from './data';

const FONT = '"Baloo 2", "Fredoka", "Trebuchet MS", sans-serif';

function sheet(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d')!);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    return map;
}

/** Il cartello che nessuna gatta vuole vedere. */
export const vet = (): CanvasTexture => sheet(512, 512, (g) => {
    g.fillStyle = '#fbf1dc';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#4f8f7d';
    g.lineWidth = 18;
    g.strokeRect(22, 22, 468, 468);
    g.fillStyle = '#4f8f7d';
    // Una zampa con un cerotto
    for (const [x, y, rx, ry] of [[256, 218, 62, 50], [176, 158, 24, 32], [226, 112, 25, 34], [286, 112, 25, 34], [336, 158, 24, 32]] as const) {
        g.beginPath();
        g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
    }
    g.save();
    g.translate(256, 216);
    g.rotate(-0.5);
    g.fillStyle = '#f2b59b';
    g.beginPath();
    g.roundRect(-58, -17, 116, 34, 17);
    g.fill();
    g.fillStyle = '#fbe3d2';
    g.fillRect(-17, -17, 34, 34);
    g.restore();
    g.fillStyle = '#3d5f58';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 66px ${FONT}`;
    g.fillText('Veterinario', 256, 348);
    g.font = `700 46px ${FONT}`;
    g.fillText('dott.ssa Zampetti', 256, 424);
});

/** Insegne nostre, semi-inventate: ricordano quelle vere senza copiarne il marchio. */
export function signboard(sign: Sign): CanvasTexture {
    return sheet(1024, 341, (g) => {
        const fill = (c: string): void => {
            g.fillStyle = c;
            g.fillRect(0, 0, 1024, 341);
        };
        const word = (text: string, x: number, y: number, size: number, c: string, align: CanvasTextAlign = 'left'): void => {
            g.fillStyle = c;
            g.font = `800 ${size}px ${FONT}`;
            g.textAlign = align;
            g.textBaseline = 'middle';
            g.fillText(text, x, y);
        };
        const disc = (x: number, y: number, r: number, c: string): void => {
            g.fillStyle = c;
            g.beginPath();
            g.arc(x, y, r, 0, Math.PI * 2);
            g.fill();
        };
        if (sign === 'lidol') {
            fill('#234f9e');
            g.strokeStyle = '#f5c531';
            g.lineWidth = 17;
            g.lineCap = 'round';
            for (let i = 0; i < 12; i++) {
                const a = (i / 12) * Math.PI * 2;
                g.beginPath();
                g.moveTo(180 + Math.cos(a) * 98, 170 + Math.sin(a) * 98);
                g.lineTo(180 + Math.cos(a) * 126, 170 + Math.sin(a) * 126);
                g.stroke();
            }
            disc(180, 170, 80, '#f5c531');
            word('Lidol', 360, 182, 235, '#fff6df');
        } else if (sign === 'insieme') {
            fill('#fbf1dc');
            g.lineWidth = 34;
            g.lineCap = 'round';
            // Due code intrecciate, una nera e una bianca e grigia
            for (const [c, d] of [['#2b2a33', 1], ['#9aa0a8', -1]] as const) {
                g.strokeStyle = c;
                g.beginPath();
                g.moveTo(150 - d * 58, 292);
                g.bezierCurveTo(150 - d * 70, 190, 150 + d * 95, 205, 150 + d * 42, 118);
                g.bezierCurveTo(150 + d * 20, 78, 150 + d * 62, 48, 150 + d * 92, 66);
                g.stroke();
            }
            word("In'sieme", 300, 182, 172, '#cf4f3f');
        } else if (sign === 'eurotrottola') {
            fill('#f7f5ee');
            g.fillStyle = '#2e62b0';
            g.fillRect(0, 285, 1024, 56);
            g.fillStyle = '#e6a92e';
            g.beginPath();
            g.moveTo(52, 128);
            g.quadraticCurveTo(128, 62, 204, 128);
            g.quadraticCurveTo(196, 196, 128, 262);
            g.quadraticCurveTo(60, 196, 52, 128);
            g.fill();
            g.fillStyle = '#d5503c';
            g.fillRect(58, 128, 140, 26);
            g.fillStyle = '#2e62b0';
            g.fillRect(119, 34, 18, 60);
            word('Eurotrottola', 232, 160, 133, '#2e62b0');
        } else {
            fill('#a8322a');
            g.fillStyle = '#f5b92f';
            // Due orecchie da gatto al posto degli archi
            for (const x of [70, 172]) {
                g.beginPath();
                g.moveTo(x, 270);
                g.quadraticCurveTo(x + 12, 120, x + 38, 62);
                g.quadraticCurveTo(x + 92, 130, x + 104, 270);
                g.quadraticCurveTo(x + 52, 215, x, 270);
                g.fill();
            }
            word('McMicio', 318, 186, 172, '#fff0d0');
        }
    });
}
