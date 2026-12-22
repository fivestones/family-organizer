import { afterEach, describe, expect, it } from 'vitest';
import { choreMatchesCatalogFilter, getChoreCatalogState } from '@/components/sync/chores/chore-catalog';
import { startingPoint } from '@/components/sync/chores/duplicate';
import { daysOf, sameTitleLines } from '@/components/sync/chores/same-title';
import { endChore, pauseChore } from '@family-organizer/data/chores/pause';
import { aChore, changedFrom, aTimeOff } from '../../utils/chores';

// Telling jobs apart in a list, starting one from another, and what the list of all chores says about each.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const NAMES = new Map([
    ['anna', 'Anna'],
    ['dominic', 'Dominic'],
    ['patrick', 'Patrick'],
    ['grace', 'Grace'],
    ['thomas', 'Thomas'],
]);
const today = '2027-03-22';

describe('jobs with the same title', () => {
    // The Brennans' cover jobs, as entered the day Bernadette was born.
    const teas = [
        aChore({ id: 'wed', title: 'Cook tea', assigneeIds: ['anna'], startDate: '2027-03-01', rrule: 'FREQ=WEEKLY;BYDAY=WE' }),
        aChore({ id: 'tue', title: 'Cook tea', assigneeIds: ['dominic'], startDate: '2027-03-23', rrule: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270413' }),
        aChore({ id: 'thu', title: 'cook tea ', assigneeIds: ['anna'], startDate: '2027-03-25', rrule: 'FREQ=WEEKLY;BYDAY=TH;UNTIL=20270408' }),
        aChore({ id: 'sat', title: 'Cook tea', assigneeIds: ['patrick'], startDate: '2027-03-27', rrule: 'FREQ=WEEKLY;BYDAY=SA;COUNT=3' }),
    ];
    const visits = ['2027-03-23', '2027-03-25', '2027-04-01'].map((startDate) =>
        aChore({ id: startDate, title: 'Tidy the front room for the midwife', assigneeIds: ['grace', 'thomas'], startDate, rrule: null })
    );

    it('each say their people and their own first and last days', () => {
        for (const zone of ['America/New_York', 'Europe/London', 'Pacific/Auckland']) {
            process.env.TZ = zone;
            expect(Object.fromEntries(sameTitleLines([...teas, ...visits, aChore({ id: 'bins', title: 'Put the bins out' })], NAMES, today))).toEqual({
                wed: 'Anna · from Wed, Mar 3',
                tue: 'Dominic · Tue, Mar 23 to Tue, Apr 13',
                thu: 'Anna · Thu, Mar 25 to Thu, Apr 8',
                sat: 'Patrick · Sat, Mar 27 to Sat, Apr 10',
                '2027-03-23': 'Grace, Thomas · Tue, Mar 23',
                '2027-03-25': 'Grace, Thomas · Thu, Mar 25',
                '2027-04-01': 'Grace, Thomas · Thu, Apr 1',
            });
        }
    });

    it('say their time of day too when the people and the days are the same', () => {
        const twice = [
            aChore({ id: 'am', title: 'Feed the dog', assigneeIds: ['anna'], startDate: '2027-03-01', timing: { mode: 'before_time', time: '09:00' } }),
            aChore({ id: 'pm', title: 'Feed the dog', assigneeIds: ['anna'], startDate: '2027-03-01', timing: { mode: 'after_time', time: '17:00' } }),
        ];
        const lines = sameTitleLines(twice, NAMES, today);
        expect(lines.get('am')).toContain('Anna · from Mon, Mar 1 · Before 9:00 AM');
        expect(lines.get('pm')).toContain('Anna · from Mon, Mar 1 · After 5:00 PM');
    });

    it('name the year of a day outside this one, and one day for a repeat that only happens once', () => {
        expect(daysOf(aChore({ startDate: '2026-12-28', rrule: 'FREQ=DAILY;UNTIL=20270102' }), today)).toBe('Mon, Dec 28, 2026 to Sat, Jan 2');
        expect(daysOf(aChore({ startDate: '2027-03-25', rrule: 'FREQ=DAILY;COUNT=1' }), today)).toBe('Thu, Mar 25');
    });
});

describe('a copy to start a new chore from', () => {
    const skipped = { exdates: ['2027-03-29'], timeOff: [aTimeOff('anna', '2027-03-29', '2027-04-05')] };

    it('begins at the next turn, in the same weeks, and leaves the pause, skipped days and time off behind', () => {
        const bins = aChore({ id: 'bins', title: 'Bins', assigneeIds: ['anna'], weight: 2, startDate: '2027-03-01', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', ...skipped });
        const paused = { ...bins, ...pauseChore(bins, { from: '2027-03-29', backOn: '2027-04-12', today }) };
        const copy = startingPoint(paused, today);
        expect(copy).toMatchObject({ title: 'Bins', weight: 2, assigneeIds: ['anna'], startDate: '2027-03-29', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', exdates: [], pauseState: null });
        expect(copy).not.toHaveProperty('timeOff');
        // Due today, it begins today.
        expect(startingPoint(aChore({ ...bins, startDate: '2027-03-08' }), today).startDate).toBe(today);
    });

    it('is of the job as it is now, and of one that has ended as it was', () => {
        const pans = changedFrom(aChore({ startDate: '2027-03-01', assigneeIds: ['anna', 'grace'], weight: 2 }), '2027-03-15', { assigneeIds: ['anna'], weight: 3 });
        expect(startingPoint(pans, today)).toMatchObject({ assigneeIds: ['anna'], weight: 3, startDate: today });
        const ended = { ...pans, ...endChore(pans, { lastDay: '2027-03-18', today, changedBy: null }) };
        expect(startingPoint(ended, today)).toMatchObject({ assigneeIds: ['anna'], isEnded: false, startDate: today });
    });

    it('keeps a start still to come, and starts one that is over again today, without its end', () => {
        expect(startingPoint(aChore({ startDate: '2027-04-01', rrule: null }), today).startDate).toBe('2027-04-01');
        expect(startingPoint(aChore({ startDate: '2027-03-01', rrule: null }), today)).toMatchObject({ startDate: today, rrule: null });
        expect(startingPoint(aChore({ startDate: '2027-03-01', rrule: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270310' }), today)).toMatchObject({ startDate: today, rrule: 'FREQ=WEEKLY;BYDAY=TU' });
    });
});

describe('the list of all chores', () => {
    it('reads a pause by the day it is, west of UTC too', () => {
        for (const zone of ['America/New_York', 'Pacific/Auckland']) {
            process.env.TZ = zone;
            const piano = aChore({ startDate: '2027-03-01' });
            const paused = { ...piano, ...pauseChore(piano, { from: '2027-03-29', backOn: '2027-04-12', today }) };
            expect(getChoreCatalogState(paused, '2027-03-28')).toMatchObject({ status: 'active', auxiliaryBadge: 'Pause scheduled', occursToday: true });
            expect(getChoreCatalogState(paused, '2027-03-29')).toMatchObject({ status: 'paused', statusBadge: 'Paused until Mon, Apr 12', occursToday: false });
            expect(getChoreCatalogState(paused, '2027-04-12')).toMatchObject({ status: 'active', auxiliaryBadge: null, occursToday: true });
        }
    });

    it('says when a chore is going to end, and that it has', () => {
        const piano = aChore({ startDate: '2027-03-01' });
        const ending = { ...piano, ...endChore(piano, { lastDay: '2027-03-28', today, changedBy: null }) };
        expect(getChoreCatalogState(ending, '2027-03-28')).toMatchObject({ status: 'active', auxiliaryBadge: 'End scheduled', occursToday: true });
        expect(getChoreCatalogState(ending, '2027-03-29')).toMatchObject({ status: 'ended', occursToday: false });
    });

    it('sorts one-time, later and finished chores into their filters', () => {
        const state = (chore: Parameters<typeof aChore>[0]) => getChoreCatalogState(aChore(chore), today);
        expect(state({ startDate: '2027-03-29' })).toMatchObject({ status: 'starts_later', statusBadge: 'Starts Mon, Mar 29' });
        expect(state({ startDate: today, rrule: null })).toMatchObject({ status: 'active', isOneTime: true, auxiliaryBadge: 'One-time • Today' });
        expect(state({ startDate: '2027-03-01', rrule: 'FREQ=DAILY;UNTIL=20270310' }).status).toBe('ended');
        expect(choreMatchesCatalogFilter(state({ startDate: '2027-03-01', rrule: null }), 'one_time')).toBe(true);
        expect(choreMatchesCatalogFilter(state({ startDate: '2027-03-29' }), 'active')).toBe(false);
    });
});
