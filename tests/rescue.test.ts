import { expect, test } from 'vitest';
import { allDark, careFrom, lighter } from '../src/core/rescue';

test('si ripiega un passo alla volta e poi ci si ferma', () => {
    const first = lighter('http://casa:5191/?ora=12')!, second = lighter(first)!;
    expect(first).toBe('http://casa:5191/?ora=12&prudenza=1');
    expect(careFrom(new URL(second).search)).toBe(2);
    expect(lighter(second)).toBeNull();
});

test('un valore strano nell’indirizzo vale grafica piena', () => {
    expect(careFrom('?prudenza=boh')).toBe(0);
    expect(careFrom('?prudenza=9')).toBe(2);
});

test('nero e trasparente sono una tela vuota, la notte no', () => {
    expect(allDark([0, 0, 0, 255, 2, 3, 1, 255])).toBe(true);
    expect(allDark([0, 0, 0, 0])).toBe(true);
    expect(allDark([0, 0, 0, 255, 6, 9, 14, 255])).toBe(false);
});
