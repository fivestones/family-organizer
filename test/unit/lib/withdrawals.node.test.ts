import { describe, expect, it } from 'vitest';
import type { Withdrawal } from '@family-organizer/data';
import { outcomeInWords, reasonGiven, waitingFor, withdrawalNotice } from '@/lib/withdrawals';

const names: Record<string, string> = { eli: 'Eli', fay: 'Fay', gil: 'Gil', dana: 'Dana' };
const nameOf = (id: string) => names[id] ?? 'Someone';
const asked = (id: string, memberId: string, more: Partial<Withdrawal> = {}): Withdrawal => ({
    id,
    memberId,
    envelopeId: 'spend',
    envelopeName: 'Spend',
    amount: 5,
    currency: 'USD',
    description: 'Withdrawal',
    askedAt: '2027-03-01T00:00:00.000Z',
    outcome: null,
    decidedBy: null,
    decidedAt: null,
    note: null,
    ...more,
});

describe('withdrawals that wait for a parent', () => {
    it('are the ones nobody has answered, the oldest first', () => {
        const all = [asked('c', 'eli'), asked('b', 'fay'), asked('a', 'eli', { outcome: 'agreed' }), asked('z', 'eli')];
        expect(waitingFor(all).map(({ id }) => id)).toEqual(['z', 'b', 'c']);
        expect(waitingFor(all, 'eli').map(({ id }) => id)).toEqual(['z', 'c']);
    });

    it('are said in one line, however many there are', () => {
        expect(withdrawalNotice([asked('a', 'eli')], nameOf, [])).toBe('Eli wants to withdraw $5.00.');
        expect(withdrawalNotice([asked('a', 'eli'), asked('b', 'eli')], nameOf, [])).toBe('Eli wants to make 2 withdrawals.');
        expect(withdrawalNotice([asked('a', 'eli'), asked('b', 'fay')], nameOf, [])).toBe('Eli and Fay want to make withdrawals.');
        expect(withdrawalNotice([asked('a', 'eli'), asked('b', 'fay'), asked('c', 'gil')], nameOf, [])).toBe('Eli, Fay and Gil want to make withdrawals.');
    });

    it('give a reason only when the person did', () => {
        expect(reasonGiven(asked('a', 'eli'))).toBe('');
        expect(reasonGiven(asked('a', 'eli', { description: 'Withdrawal from Spend' }))).toBe('');
        expect(reasonGiven(asked('a', 'eli', { description: ' A kite ' }))).toBe('A kite');
    });

    it('say what came of them', () => {
        const words = (more: Partial<Withdrawal>) => outcomeInWords(asked('a', 'eli', more), nameOf);
        expect(words({})).toBe('Waiting for a parent to agree');
        expect(words({ outcome: 'agreed', decidedBy: 'dana' })).toBe('Agreed to by Dana');
        expect(words({ outcome: 'declined', decidedBy: 'dana', note: 'Not today' })).toBe('Declined by Dana: Not today');
        expect(words({ outcome: 'declined' })).toBe('Declined by a parent');
        expect(words({ outcome: 'canceled', decidedBy: 'eli' })).toBe('Taken back');
    });
});
