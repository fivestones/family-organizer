import { afterEach, describe, expect, it } from 'vitest';
import { firstOccurrences, followStartDate } from '@/components/sync/chores/recurrence-start';
import { getDefaultRecurrenceUiState, serializeRecurrenceToRrule, type RecurrenceUiState } from '@/lib/recurrence';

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
    it('are its start date and the next when the repeat includes the start', () => {
        expect(firstOccurrences({ startDate: '2026-11-07', rrule: 'RRULE:FREQ=WEEKLY;BYDAY=SA', exdates: [] })).toEqual({
            days: ['2026-11-07', '2026-11-14'],
            firstIsLater: false,
        });
    });

    it('say so when the repeat begins after the start date', () => {
        for (const zone of ['America/Chicago', 'Asia/Kathmandu']) {
            process.env.TZ = zone;
            expect(firstOccurrences({ startDate: '2026-11-07', rrule: 'RRULE:FREQ=WEEKLY;BYDAY=MO', exdates: [] })).toEqual({
                days: ['2026-11-09', '2026-11-16'],
                firstIsLater: true,
            });
        }
    });

    it('are one day for a repeat that stops after it, and none for one that cannot be read', () => {
        expect(firstOccurrences({ startDate: '2026-11-07', rrule: 'RRULE:FREQ=DAILY;COUNT=1', exdates: [] }).days).toEqual(['2026-11-07']);
        expect(firstOccurrences({ startDate: '2026-11-07', rrule: 'RRULE:FREQ=NOPE', exdates: [] }).days).toEqual([]);
    });

    it('skip a skipped day', () => {
        expect(firstOccurrences({ startDate: '2026-11-02', rrule: 'RRULE:FREQ=DAILY', exdates: ['2026-11-02'] })).toEqual({
            days: ['2026-11-03', '2026-11-04'],
            firstIsLater: true,
        });
    });
});
