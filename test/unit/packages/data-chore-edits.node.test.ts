import { describe, expect, it } from 'vitest';
import { assignedWeights, assigneesOn, choreOn, dayChanges, dayKey, dayToDate, occurrencesBetween, plannedAfter, settledPeriodsMoved, termsOn, type Chore, type Day } from '@family-organizer/data';
import { aChore, aCompletion, changedFrom } from '../../utils/chores';

// Changing a chore from a day on: what the days before keep, what carries through to a later change, and whose turn
// comes next.

const days = (chore: Chore, from: Day, to: Day) => occurrencesBetween(chore, dayToDate(from), dayToDate(to)).map(dayKey);
const turns = (chore: Chore, from: Day, to: Day) => days(chore, from, to).map((day) => assigneesOn(chore, dayToDate(day)).join('+') || '-');
const pans = aChore({ id: 'pans', title: 'Wash the pans', rotationType: 'daily', assigneeIds: ['anna', 'grace', 'patrick'], weight: 2 });

describe('a change from a day', () => {
    it('leaves every day before it exactly as it was', () => {
        const edited = changedFrom(pans, '2026-04-18', { assigneeIds: ['anna', 'grace'] });
        expect(turns(edited, '2026-03-01', '2026-04-17')).toEqual(turns(pans, '2026-03-01', '2026-04-17'));
        expect(turns(edited, '2026-04-18', '2026-05-31')).not.toContain('patrick');
        expect(edited.versions).toHaveLength(2);
    });

    it('holds only what it changed, so the rest stays free to follow the days before', () => {
        const [, version] = changedFrom(pans, '2026-04-18', { ...choreOn(pans, '2026-04-18'), weight: 5 }).versions;
        expect(version).toEqual({ from: '2026-04-18', rewardType: 'weight', weight: 5, rewardAmount: null, rewardCurrency: null, changedBy: 'parent', changedAt: '2026-04-18T12:00:00.000Z' });
    });

    it('is no change at all when nothing differs', () => {
        expect(changedFrom(pans, '2026-04-18', { weight: 2, assigneeIds: ['anna', 'grace', 'patrick'] }).versions).toBe(pans.versions);
    });

    it('from the first day, or before it, changes the chore from the start', () => {
        for (const from of ['2026-03-01', '2026-02-01']) {
            const edited = changedFrom(pans, from, { weight: 7 });
            expect(edited.versions).toHaveLength(1);
            expect(termsOn(edited, '2026-03-01').weight).toBe(7);
        }
    });

    it('from a day to come changes nothing until then', () => {
        const term = changedFrom(pans, '2026-09-01', { rrule: 'FREQ=WEEKLY;BYDAY=SA', startDate: '2026-09-01' });
        expect(turns(term, '2026-03-01', '2026-08-31')).toEqual(turns(pans, '2026-03-01', '2026-08-31'));
        expect(days(term, '2026-08-30', '2026-09-20')).toEqual(['2026-08-30', '2026-08-31', '2026-09-05', '2026-09-12', '2026-09-19']);
    });
});

describe('an edit from an earlier day', () => {
    const people = changedFrom(pans, '2026-04-18', { assigneeIds: ['anna', 'grace'] });

    it('carries through a later change to something else', () => {
        const both = changedFrom(people, '2026-04-01', { weight: 5 });
        expect(['2026-03-31', '2026-04-01', '2026-04-18', '2026-06-01'].map((day) => termsOn(both, day).weight)).toEqual([2, 5, 5, 5]);
        expect(turns(both, '2026-04-10', '2026-04-30')).toEqual(turns(people, '2026-04-10', '2026-04-30'));
    });

    it('stops at a later change to the same thing, and says so', () => {
        const planned = changedFrom(pans, '2026-05-01', { weight: 9 });
        const both = changedFrom(planned, '2026-04-01', { weight: 5 });
        expect(['2026-04-01', '2026-04-30', '2026-05-01'].map((day) => termsOn(both, day).weight)).toEqual([5, 5, 9]);
        expect(plannedAfter(planned, '2026-04-01', { weight: 5 })).toEqual(['2026-05-01']);
        expect(plannedAfter(planned, '2026-04-01', { isJoint: true })).toEqual([]);
    });

    it('changes the same day again without a second version of it', () => {
        const twice = changedFrom(people, '2026-04-18', { weight: 4 });
        expect(twice.versions).toHaveLength(2);
        expect(termsOn(twice, '2026-04-18')).toMatchObject({ weight: 4, assigneeIds: ['anna', 'grace'] });
    });
});

describe('whose turn it is across a change', () => {
    it('goes on with the next in line, whoever has joined or left', () => {
        // April 18 was to be Anna's: 48 days after March 1, with three in turn.
        expect(turns(pans, '2026-04-16', '2026-04-18')).toEqual(['grace', 'patrick', 'anna']);
        expect(turns(changedFrom(pans, '2026-04-18', { assigneeIds: ['grace', 'anna'] }), '2026-04-17', '2026-04-20')).toEqual(['patrick', 'anna', 'grace', 'anna']);
        // From the day that was Patrick's, with Patrick gone, it goes to the next after him.
        expect(turns(changedFrom(pans, '2026-04-17', { assigneeIds: ['grace', 'anna'] }), '2026-04-16', '2026-04-19')).toEqual(['grace', 'anna', 'grace', 'anna']);
        expect(turns(changedFrom(pans, '2026-04-17', { assigneeIds: ['anna', 'theo', 'patrick'] }), '2026-04-16', '2026-04-19')).toEqual(['grace', 'patrick', 'anna', 'theo']);
    });

    it('is not begun again by a change to what the chore is worth', () => {
        expect(turns(changedFrom(pans, '2026-04-18', { weight: 9 }), '2026-04-15', '2026-04-25')).toEqual(turns(pans, '2026-04-15', '2026-04-25'));
    });

    it('goes on when the days change', () => {
        const weekends = changedFrom(pans, '2026-04-18', { rrule: 'FREQ=WEEKLY;BYDAY=SA,SU', startDate: '2026-04-18' });
        expect(turns(weekends, '2026-04-17', '2026-04-30')).toEqual(['patrick', 'anna', 'grace', 'patrick', 'anna']);
    });

    it('keeps a week whole, and gives the next to the next person', () => {
        const weekly = aChore({ ...pans, rotationType: 'weekly' });
        // Weeks run from Sunday, March 1. April 19 begins the eighth, which is Grace's.
        const edited = changedFrom(weekly, '2026-04-22', { assigneeIds: ['grace', 'patrick'] });
        expect(turns(edited, '2026-04-18', '2026-04-27')).toEqual(['anna', ...Array(7).fill('grace'), 'patrick', 'patrick']);
    });

    it('follows an earlier change through a later one that names no people of its own', () => {
        const later = changedFrom(pans, '2026-05-01', { rrule: 'FREQ=WEEKLY;BYDAY=SA', startDate: '2026-05-01' });
        const both = changedFrom(later, '2026-04-18', { assigneeIds: ['anna', 'grace'] });
        // April 30 is Anna's, the 13th turn of two from April 18, so the first Saturday of May is Grace's.
        expect(turns(both, '2026-04-29', '2026-05-16')).toEqual(['grace', 'anna', 'grace', 'anna', 'grace']);
    });

    it('starts at the top of the list for a chore that did not rotate before', () => {
        const shared = aChore({ ...pans, rotationType: 'none' });
        expect(turns(changedFrom(shared, '2026-04-18', { rotationType: 'daily' }), '2026-04-17', '2026-04-20')).toEqual(['anna+grace+patrick', 'anna', 'grace', 'patrick']);
    });
});

describe('what a parent is shown before saving', () => {
    const before = pans;
    const after = changedFrom(pans, '2026-04-15', { assigneeIds: ['anna', 'grace'] });

    it('lists the past days that change hands or worth, and no others', () => {
        // Anna has April 15 either way. The 16th is Grace's either way, and the 17th was Patrick's.
        expect(dayChanges(before, after, '2026-04-01', '2026-04-18')).toEqual([
            { day: '2026-04-17', before: ['patrick'], after: ['anna'], worth: false },
            { day: '2026-04-18', before: ['anna'], after: ['grace'], worth: false },
        ]);
        expect(dayChanges(before, changedFrom(pans, '2026-04-17', { weight: 3 }), '2026-04-01', '2026-04-18').map(({ day, worth }) => [day, worth])).toEqual([['2026-04-17', true], ['2026-04-18', true]]);
        expect(dayChanges(before, after, '2026-04-19', '2026-04-18')).toEqual([]);
    });

    it('names whose settled pay moves: what they are given, and what they did', () => {
        const april = ['anna', 'grace', 'patrick'].map((memberId) => ({ memberId, periodStart: '2026-04-01', periodEnd: '2026-04-17' }));
        expect(settledPeriodsMoved(before, after, april, []).map(({ memberId }) => memberId)).toEqual(['anna', 'patrick']);
        const won = aChore({ ...pans, isUpForGrabs: true, rotationType: 'none' });
        const dearer = changedFrom(won, '2026-04-10', { weight: 6 });
        expect(settledPeriodsMoved(won, dearer, april, [aCompletion('pans', 'grace', '2026-04-12'), aCompletion('pans', 'patrick', '2026-04-02')]).map(({ memberId }) => memberId)).toEqual(['grace']);
    });
});

describe("the Brennans' pans", () => {
    // Patrick, Anna and Grace in turn from March 1, with Anna's turns passed on for her exams. Clare took Patrick off on
    // April 18, which used to deal every day since March 1 out again between the other two.
    const rota = aChore({
        id: 'pans',
        startDate: '2027-03-01',
        rotationType: 'daily',
        assigneeIds: ['patrick', 'anna', 'grace'],
        weight: 2,
        timeOff: [{ id: 'exams', groupId: 'exams', memberId: 'anna', firstDay: '2027-03-15', returnDay: '2027-03-20' }],
    });
    const given = (chore: Chore, from: Day, to: Day) => Object.fromEntries(['anna', 'grace', 'patrick'].map((person) => [person, assignedWeights(person, dayToDate(from), dayToDate(to), [chore]).pans]));

    it('leave the month before the change as it was, and share out the days after it between two', () => {
        const edited = changedFrom(rota, '2027-04-18', { assigneeIds: ['anna', 'grace'] });
        expect(turns(edited, '2027-03-01', '2027-04-17')).toEqual(turns(rota, '2027-03-01', '2027-04-17'));
        expect(turns(edited, '2027-04-16', '2027-04-21')).toEqual(['patrick', 'anna', 'grace', 'anna', 'grace', 'anna']);
        expect(given(edited, '2027-03-01', '2027-03-31')).toEqual({ anna: 18, grace: 22, patrick: 22 });
        expect(given(edited, '2027-04-01', '2027-04-30')).toEqual({ anna: 24, grace: 24, patrick: 12 });
    });

    it('move each of them when the change is dated into the month', () => {
        expect(given(changedFrom(rota, '2027-03-15', { assigneeIds: ['anna', 'grace'] }), '2027-03-01', '2027-03-31')).toEqual({ anna: 22, grace: 30, patrick: 10 });
    });
});
