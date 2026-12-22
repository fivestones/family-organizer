import { afterEach, describe, expect, it } from 'vitest';
import { firstOccurrences, followStartDate, savedRepeat } from '@/components/sync/chores/recurrence-start';
import { getDefaultRecurrenceUiState, serializeRecurrenceToRrule, type RecurrenceUiState } from '@/lib/recurrence';
import { aChore } from '../../utils/chores';

// A new chore's repeat on the PowerSync form follows its start date until someone sets it, and the form shows the
// first days it falls due. The Chicago walkthrough saved a Saturday van job with a Monday rule.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const weekly = (start: string): RecurrenceUiState => ({ ...getDefaultRecurrenceUiState(start), mode: 'weekly' });

describe('a new chore whose start date moves', () => {
    it('takes the weekday of the new date while the weekday is the one the old date gave', () => {
        for (const zone of ['America/Chicago', 'Asia/Kathmandu', 'UTC']) {
            process.env.TZ = zone;
            // Opened on Monday Nov 2, moved to Saturday Nov 7, then Every week.
            const moved = followStartDate(getDefaultRecurrenceUiState('2026-11-02'), '2026-11-02', '2026-11-07');
            expect(serializeRecurrenceToRrule({ ...moved, mode: 'weekly' }, '2026-11-07')).toBe('RRULE:FREQ=WEEKLY;BYDAY=SA');
        }
    });

    it('keeps weekdays someone chose', () => {
        const chosen = { ...weekly('2026-11-02'), customWeekDays: ['TU', 'TH'] };
        expect(followStartDate(chosen, '2026-11-02', '2026-11-07').customWeekDays).toEqual(['TU', 'TH']);
    });

    it('follows the day of a monthly repeat and the month of a yearly one the same way', () => {
        const moved = followStartDate(getDefaultRecurrenceUiState('2026-11-02'), '2026-11-02', '2026-12-15');
        expect(moved.customMonthDays).toEqual([15]);
        expect(moved.customYearMonths).toEqual([12]);
        expect(moved.customMonthWeekday).toBe('TU');
        const kept = followStartDate({ ...getDefaultRecurrenceUiState('2026-11-02'), customMonthDays: [1, 15] }, '2026-11-02', '2026-12-20');
        expect(kept.customMonthDays).toEqual([1, 15]);
    });

    it('changes nothing when the date does not move', () => {
        const state = weekly('2026-11-02');
        expect(followStartDate(state, '2026-11-02', '2026-11-02')).toBe(state);
    });
});

describe('the first days a chore falls due', () => {
    const dueFirst = (startDate: string, rrule: string, exdates: string[] = []) => firstOccurrences(aChore({ startDate, rrule, exdates }), startDate);

    it('are its start date and the next when the repeat includes the start', () => {
        expect(dueFirst('2026-11-07', 'RRULE:FREQ=WEEKLY;BYDAY=SA')).toEqual({
            days: ['2026-11-07', '2026-11-14'],
            startsLate: false,
        });
    });

    it('say so when the repeat begins a week or more after the start date', () => {
        for (const zone of ['America/Chicago', 'Asia/Kathmandu']) {
            process.env.TZ = zone;
            expect(dueFirst('2026-11-07', 'RRULE:FREQ=WEEKLY;BYDAY=MO')).toEqual({ days: ['2026-11-09', '2026-11-16'], startsLate: false });
            expect(dueFirst('2026-11-07', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')).toEqual({ days: ['2026-11-16', '2026-11-30'], startsLate: true });
        }
    });

    it('warn the Hayes–Trans twice, not eleven times', () => {
        // Seven weekend jobs entered to start on Friday, March 5; the two that would have begun a week late; and two
        // from the evening Bec split the custody jobs, both on days that were right.
        const entered: Array<[string, string]> = [
            ['2027-03-05', 'FREQ=WEEKLY;BYDAY=SA'],
            ['2027-03-05', 'FREQ=WEEKLY;BYDAY=SA'],
            ['2027-03-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA'],
            ['2027-03-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA'],
            ['2027-03-05', 'FREQ=WEEKLY;BYDAY=SU'],
            ['2027-03-05', 'FREQ=WEEKLY;BYDAY=SU'],
            ['2027-03-05', 'FREQ=WEEKLY;BYDAY=SA,SU'],
            ['2027-03-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'],
            ['2027-03-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'],
            ['2027-03-08', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH'],
            ['2027-03-08', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=WE'],
        ];
        const warned = entered.filter(([startDate, rrule]) => dueFirst(startDate, rrule).startsLate);
        expect(warned).toEqual([entered[7], entered[8]]);
        expect(dueFirst('2027-03-05', entered[8]![1]).days[0]).toBe('2027-03-15');
    });

    it('are one day for a repeat that stops after it, and none for one that cannot be read', () => {
        expect(dueFirst('2026-11-07', 'RRULE:FREQ=DAILY;COUNT=1').days).toEqual(['2026-11-07']);
        expect(dueFirst('2026-11-07', 'RRULE:FREQ=NOPE').days).toEqual([]);
    });

    it('are the next two from a later day, for a chore already going', () => {
        const bins = aChore({ startDate: '2026-11-02', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO' });
        expect(firstOccurrences(bins, '2026-12-02')).toEqual({ days: ['2026-12-14', '2026-12-28'], startsLate: true });
    });

    it('skip a skipped day', () => {
        expect(dueFirst('2026-11-02', 'RRULE:FREQ=DAILY', ['2026-11-02'])).toEqual({
            days: ['2026-11-03', '2026-11-04'],
            startsLate: false,
        });
    });
});

describe("a saved chore's repeat", () => {
    it('shows the weekdays it was saved with: the custody jobs, every two weeks from March 8 on weekdays', () => {
        const rule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR';
        const shown = savedRepeat(rule, '2027-03-08');
        expect(shown).toMatchObject({ mode: 'custom', customInterval: 2, customUnit: 'week', customWeekDays: ['MO', 'TU', 'WE', 'TH', 'FR'], customExpanded: true });
        expect(serializeRecurrenceToRrule(shown, '2027-03-08')).toBe(`RRULE:${rule}`);
        expect(savedRepeat('FREQ=WEEKLY;BYDAY=TU,TH', '2027-03-08')).toMatchObject({ mode: 'custom', customInterval: 1, customWeekDays: ['TU', 'TH'] });
    });

    it('keeps the plain choice when the day is the start date\'s own, and leaves every other repeat as it is read', () => {
        expect(savedRepeat('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2027-03-08').mode).toBe('biweekly');
        expect(savedRepeat('FREQ=WEEKLY;BYDAY=MO', '2027-03-08').mode).toBe('weekly');
        expect(savedRepeat('FREQ=WEEKLY;INTERVAL=3;BYDAY=FR', '2027-03-08')).toMatchObject({ mode: 'custom', customInterval: 3, customWeekDays: ['FR'] });
        expect(savedRepeat('FREQ=DAILY', '2027-03-08').mode).toBe('daily');
        expect(savedRepeat(null, '2027-03-08').mode).toBe('never');
    });

    it('carries how it ends', () => {
        expect(savedRepeat('FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270411', '2027-03-08')).toMatchObject({ repeatEndMode: 'until', repeatEndUntil: '2027-04-11' });
    });
});
