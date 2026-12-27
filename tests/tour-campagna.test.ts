import { expect, it } from 'vitest';
import { tour } from './helpers';

it('si va a piedi: toto → frutteto → ferrovia → campi', async () => {
    expect(await tour(['toto', 'frutteto', 'ferrovia', 'campi'])).toEqual([]);
}, 50000);
