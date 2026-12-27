import { describe, expect, it } from 'vitest';
import { fieldOfView } from '../src/camera/follow';
import { guess } from '../src/core/quality';
import { REACH, stick } from '../src/core/touch';

describe('levetta', () => {
    it('ignora il tremolio e cresce con la distanza', () => {
        expect(stick(2, 2, false)).toEqual({ x: 0, y: 0, run: false });
        expect(stick(0, -REACH / 2, false).y).toBeCloseTo(0.5);
        expect(stick(-REACH * 3, 0, false).x).toBe(-1);
    });

    it('corre oltre il cerchio e smette solo rientrando', () => {
        expect(stick(REACH * 1.1, 0, false).run).toBe(false);
        expect(stick(REACH * 1.3, 0, false).run).toBe(true);
        expect(stick(REACH * 1.1, 0, true).run).toBe(true);
        expect(stick(REACH * 0.9, 0, true).run).toBe(false);
    });
});

it('allarga la vista solo sugli schermi stretti', () => {
    expect(fieldOfView(16 / 9)).toBe(58);
    expect(fieldOfView(3 / 4)).toBeGreaterThan(58);
    expect(fieldOfView(9 / 20)).toBe(80);
});

it('sui telefoni sceglie il profilo leggero', () => {
    expect(guess(false, 'Adreno (TM) 740', true)).toBe('leggero');
    expect(guess(true, 'qualcomm', true)).toBe('leggero');
});
