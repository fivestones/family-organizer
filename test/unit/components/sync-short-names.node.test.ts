import { describe, expect, it } from 'vitest';
import { shortNames } from '@/components/sync/family/short-names';

describe('what people are called where there is little room', () => {
    it('is a first name, or the whole name where two share one', () => {
        const names = shortNames([
            { id: '1', name: 'Mary Kate' },
            { id: '2', name: ' Patrick Brennan ' },
            { id: '3', name: 'Mary Rose' },
            { id: '4', name: 'Eli' },
        ]);
        expect(Array.from(names.values())).toEqual(['Mary Kate', 'Patrick', 'Mary Rose', 'Eli']);
    });
});
