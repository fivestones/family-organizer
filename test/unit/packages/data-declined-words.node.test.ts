import { describe, expect, it } from 'vitest';
import { declinedByPerson, declinedReason, declinedTitle, type Refusal } from '@family-organizer/data';

const [DANA, ELI, FAY] = ['dana', 'eli', 'fay'];
const NAMES: Record<string, string> = { dana: 'Dana', eli: 'Eli', fay: 'Fay' };
const nameOf = (id: string) => NAMES[id];
const clock = { today: '2027-03-10', schedule: { dayBoundaryTime: '00:00' } as never, timeZone: null };
const at = (day: string, time: string) => new Date(`${day}T${time}`).toISOString();
const refusal = (more: Partial<Refusal> = {}): Refusal => ({
    id: 'r', familyMemberId: ELI, mutation: 'completeChore', reason: 'already_claimed', tableName: 'chore_completions', rowId: 'c', refusedAt: '',
    checkoff: { choreId: 'laundry', title: 'Laundry', day: '2027-03-10', completedBy: FAY, completedAt: at('2027-03-10', '10:21:00') }, ...more,
});

describe('how a declined change is told', () => {
    it('says whose it was, to them and to a parent', () => {
        expect(declinedTitle(refusal(), ELI, nameOf)).toBe('Your checkoff was declined');
        expect(declinedTitle(refusal(), DANA, nameOf)).toBe('Eli’s checkoff was declined');
        expect(declinedTitle(refusal({ familyMemberId: null }), null, nameOf)).toBe('This checkoff was declined');
        expect(declinedTitle(refusal({ familyMemberId: 'left-the-family' }), DANA, nameOf)).toBe('This checkoff was declined');
        expect(declinedTitle(refusal({ mutation: 'reopenChore' }), ELI, nameOf)).toBe('Your change was declined');
        expect(declinedTitle(refusal({ mutation: 'saveSetting' }), ELI, nameOf)).toBe('Your change to a setting was declined');
    });

    it('says who claimed the chore and when, and no more than this device knows', () => {
        expect(declinedReason(refusal(), nameOf, clock)).toMatch(/^Fay claimed it first, at 10:21\sAM\.$/);
        // Done on another day than its own, it says which.
        const late = refusal({ checkoff: { ...refusal().checkoff!, day: '2027-03-08', completedAt: at('2027-03-09', '08:05:00') } });
        expect(declinedReason(late, nameOf, clock)).toMatch(/^Fay claimed it first, .*Mar 9, 8:05\sAM\.$/);
        expect(declinedReason(refusal({ checkoff: null }), nameOf, clock)).toBe('Someone else claimed it first.');
        expect(declinedReason(refusal({ reason: 'marked_not_done' }), nameOf, clock)).toBe('A parent had marked it not done.');
    });

    it('tells several about one thing once for each person', () => {
        const [a, b, c] = [refusal({ id: 'a' }), refusal({ id: 'b', familyMemberId: FAY }), refusal({ id: 'c' })];
        expect(declinedByPerson([a, b, c])).toEqual([[a, c], [b]]);
    });
});
