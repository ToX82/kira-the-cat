import { expect, it } from 'vitest';
import { tour } from './helpers';

it('si va a piedi: lidol → campo → insieme → cantiere', async () => {
    expect(await tour(['lidol', 'campo', 'insieme', 'cantiere'])).toEqual([]);
}, 50000);
