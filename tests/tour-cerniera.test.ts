import { expect, it } from 'vitest';
import { tour } from './helpers';

it('si va a piedi: cantiere → boschetto', async () => {
    expect(await tour(['cantiere', 'boschetto'])).toEqual([]);
}, 50000);
