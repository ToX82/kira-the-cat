import { expect, it } from 'vitest';
import { tour } from './helpers';

it('si va a piedi: boschetto → eurotrottola → parco → cascina → toto', async () => {
    expect(await tour(['boschetto', 'eurotrottola', 'parco', 'cascina', 'toto'])).toEqual([]);
}, 50000);
