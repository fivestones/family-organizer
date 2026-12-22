import { afterEach, describe, expect, it } from 'vitest';
import { cancelPause, endChore, endConditionOf, nextDayWithoutPause, pauseChore, pauseStatus, resumeChore, type PausableChore } from '@family-organizer/data/chores/pause';
import { assigneesOn, dayKey, occurrencesBetween } from '@family-organizer/data/chores/schedule';
import { dayToDate } from '@family-organizer/data/chores/family-day';
import type { Chore, Day } from '@family-organizer/data/chores/types';

// Pausing on family days. The Kesslers paused piano for spring break from New York, and it was skipped a day early at
// both ends: the old rules wrote a UTC midnight out in the device's own zone.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const now = new Date('2027-03-20T15:00:00.000Z');
const today = '2027-03-20';
const daily = (more: Partial<PausableChore> = {}): PausableChore => ({ startDate: '2027-03-01', rrule: 'FREQ=DAILY', exdates: [], pauseState: null, ...more });
const dueDays = (chore: PausableChore, from: Day, to: Day) => occurrencesBetween(chore, dayToDate(from), dayToDate(to)).map(dayKey);

describe.each(['America/New_York', 'Europe/London', 'Australia/Sydney', 'Pacific/Auckland'])('on a device in %s', (zone) => {
    it('a pause from Monday, March 29, back Monday, April 12, skips exactly the days between', () => {
        process.env.TZ = zone;
        const paused = { ...daily(), ...pauseChore(daily(), { from: '2027-03-29', backOn: '2027-04-12', today, now }) };
        expect(paused.exdates).toHaveLength(14);
        expect([paused.exdates[0], paused.exdates.at(-1)]).toEqual(['2027-03-29', '2027-04-11']);
        expect(dueDays(paused, '2027-03-27', '2027-04-13')).toEqual(['2027-03-27', '2027-03-28', '2027-04-12', '2027-04-13']);
    });

    it('a chore ended on a day is still due on that day, and a pause with no end begins on its first', () => {
        process.env.TZ = zone;
        const ended = { ...daily(), ...endChore(daily(), { lastDay: '2027-03-31', today, now }) };
        expect(dueDays(ended, '2027-03-30', '2027-04-02')).toEqual(['2027-03-30', '2027-03-31']);
        const paused = { ...daily(), ...pauseChore(daily(), { from: '2027-03-29', backOn: null, today, now }) };
        expect(dueDays(paused, '2027-03-27', '2027-04-13')).toEqual(['2027-03-27', '2027-03-28']);
        const back = { ...daily(), ...resumeChore(paused, { on: '2027-04-12', today: '2027-04-01', now }) };
        expect(dueDays(back, '2027-03-27', '2027-04-13')).toEqual(['2027-03-27', '2027-03-28', '2027-04-12', '2027-04-13']);
    });
});

describe('what a pause remembers', () => {
    const five = daily({ rrule: 'RRULE:FREQ=DAILY;COUNT=5' });

    it('gives a chore that ends after so many times those times back later, and takes them away when undone', () => {
        const paused = pauseChore(five, { from: '2027-03-03', backOn: '2027-03-05', today: '2027-03-02', now });
        expect(paused).toEqual({
            rrule: 'FREQ=DAILY;COUNT=7',
            exdates: ['2027-03-03', '2027-03-04'],
            pauseState: {
                mode: 'bounded',
                intent: 'paused',
                pauseStartDate: '2027-03-03',
                resumeOnDate: '2027-03-05',
                generatedExdates: ['2027-03-03', '2027-03-04'],
                originalEndCondition: { type: 'count', count: 5 },
                createdAt: now.toISOString(),
            },
        });
        expect(dueDays({ ...five, ...paused }, '2027-03-01', '2027-03-31')).toHaveLength(5);
        expect(cancelPause({ ...five, ...paused }, '2027-03-02')).toEqual({ rrule: 'FREQ=DAILY;COUNT=5', exdates: [], pauseState: null });
    });

    it('leaves the days a parent skipped by hand when a pause is changed or taken away', () => {
        const byHand = daily({ exdates: ['2027-03-25'] });
        const paused = { ...byHand, ...pauseChore(byHand, { from: '2027-03-29', backOn: '2027-04-02', today, now }) };
        const shorter = pauseChore(paused, { from: '2027-03-29', backOn: '2027-03-31', today, now });
        expect(shorter.exdates).toEqual(['2027-03-25', '2027-03-29', '2027-03-30']);
        expect(cancelPause(paused, today).exdates).toEqual(['2027-03-25']);
    });

    it('keeps the days of a pause that is over when the chore is paused again', () => {
        const once = { ...daily(), ...pauseChore(daily(), { from: '2027-03-03', backOn: '2027-03-05', today: '2027-03-01', now }) };
        expect(pauseChore(once, { from: '2027-03-29', backOn: '2027-03-31', today, now }).exdates).toEqual(['2027-03-03', '2027-03-04', '2027-03-29', '2027-03-30']);
    });

    it('uses no turn of a rotation while it is paused', () => {
        const chore = { ...daily(), ...pauseChore(daily(), { from: '2027-03-03', backOn: '2027-03-05', today: '2027-03-01', now }), rotationType: 'daily', assigneeIds: ['eli', 'fay'], isUpForGrabs: false } as unknown as Chore;
        const turns = ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05'].map((day) => assigneesOn(chore, dayToDate(day)));
        expect(turns).toEqual([['eli'], ['fay'], [], [], ['eli']]);
    });

    it('does nothing to a chore that does not repeat, or that has no days left to skip', () => {
        expect(pauseChore(daily({ rrule: null }), { from: '2027-03-29', backOn: null, today, now })).toEqual({ rrule: null, exdates: [], pauseState: null });
        const over = daily({ rrule: 'FREQ=DAILY;UNTIL=20270305' });
        expect(pauseChore(over, { from: '2027-03-29', backOn: null, today, now })).toEqual({ rrule: 'FREQ=DAILY;UNTIL=20270305', exdates: [], pauseState: null });
        expect(endConditionOf(over.rrule)).toEqual({ type: 'until', value: '20270305' });
    });
});

it('says where a pause stands by the family day, and when the chore would next have been due', () => {
    const weekly = daily({ rrule: 'FREQ=WEEKLY;BYDAY=MO' });
    const paused = { ...weekly, ...pauseChore(weekly, { from: '2027-03-29', backOn: '2027-04-12', today, now }) };
    expect(['2027-03-28', '2027-03-29', '2027-04-11', '2027-04-12'].map((day) => pauseStatus(paused, day).kind)).toEqual(['scheduled', 'paused', 'paused', 'completed']);
    const ended = { ...weekly, ...endChore(weekly, { lastDay: '2027-03-29', today, now }) };
    expect(['2027-03-29', '2027-03-30'].map((day) => pauseStatus(ended, day).kind)).toEqual(['scheduled', 'ended']);
    expect(nextDayWithoutPause(paused, '2027-03-30', '2027-03-30')).toBe('2027-04-05');
});
