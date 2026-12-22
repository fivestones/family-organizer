import { describe, expect, it } from 'vitest';
import { getDefaultScheduleSettings, type SharedScheduleSettings } from '@family-organizer/shared-core';
import { fitWindowsToFamilyDay, resolveTiming, sortForDay, timingRuleKey, timingSummary, windowFitsFamilyDay, wouldCreateTimingCycle, type ChoreTiming } from '@family-organizer/data';
import { aChore, aCompletion, aMarker } from '../../utils/chores';

// The same cases the old shared-core suite holds for chore timing, over the data layer's own chores.

const timed = (id: string, title: string, timing: ChoreTiming, overrides = {}) => aChore({ id, title, startDate: '2026-03-22', assigneeIds: ['kid-a'], timing, ...overrides });
const window = (key: string): ChoreTiming => ({ mode: 'named_window', windowKey: key });
const DAY = new Date('2026-03-22T00:00:00Z');

describe('when in the day a chore is due', () => {
    it('sorts by section, then by when it is due, then by the family order', () => {
        const chores = [timed('evening', 'Evening chore', window('evening'), { sortOrder: 0 }), timed('morning-b', 'Morning B', window('morning'), { sortOrder: 2 }), timed('morning-a', 'Morning A', window('morning'), { sortOrder: 1 })];
        expect(sortForDay(chores, { date: DAY, chores }).map((entry) => entry.chore.id)).toEqual(['morning-a', 'morning-b', 'evening']);
    });

    it('sorts timed windows before anytime, and before-a-moment by its deadline', () => {
        const chores = [
            timed('anytime-chore', 'Polish the lamp', { mode: 'anytime' }),
            timed('before-bedtime', 'Brush teeth before bed', { mode: 'before_marker', markerKey: 'bedtime', event: 'completed', fallbackTime: '20:30' }),
            timed('morning-chore', 'Brush teeth in the morning', window('morning')),
            timed('before-breakfast', 'Set the table', { mode: 'before_marker', markerKey: 'breakfast', event: 'completed', fallbackTime: '08:00' }),
        ];
        const sorted = sortForDay(chores, { date: DAY, now: new Date('2026-03-22T20:30:00Z'), chores });
        expect(sorted.map((entry) => entry.chore.id)).toEqual(['morning-chore', 'before-breakfast', 'before-bedtime', 'anytime-chore']);
    });

    it('takes a moment from when it was marked, in preference to its fallback', () => {
        const chore = timed('before-breakfast', 'Set the table', { mode: 'before_marker', markerKey: 'breakfast', event: 'completed', fallbackTime: '11:00' });
        const timing = resolveTiming(chore, {
            date: DAY,
            now: new Date(2026, 2, 22, 7, 30),
            markers: [aMarker('2026-03-22', 'breakfast', { startedAt: new Date(2026, 2, 22, 8, 5).toISOString() })],
            chores: [chore],
        });
        expect(timing.label).toBe('Before Breakfast');
        expect(timing.anchorMinute).toBe(485);
        expect(timing.status).toBe('now');
    });

    it('takes a chore timed after another from when that one was done, and names it', () => {
        const source = timed('dishes', 'Wash dishes', { mode: 'anytime' });
        const anchored = timed('wipe-counters', 'Wipe counters', { mode: 'after_chore', choreId: 'dishes', event: 'completed', fallbackTime: '19:30' });
        const done = [aCompletion('dishes', 'kid-a', '2026-03-22', { completedAt: new Date(2026, 2, 22, 18, 40).toISOString() })];
        const timing = resolveTiming(anchored, { date: DAY, now: new Date(2026, 2, 22, 12, 0), chores: [source, anchored], completions: done });
        expect(timing.label).toBe('After Wash dishes');
        expect(timing.anchorMinute).toBe(18 * 60 + 40);
        expect(timing.status).toBe('upcoming');
        // Until it is done, the fallback stands in.
        expect(resolveTiming(anchored, { date: DAY, now: new Date(2026, 2, 22, 12, 0), chores: [source, anchored], completions: [] }).anchorMinute).toBe(19 * 60 + 30);
    });

    it('sorts an anytime chore at the next window edge after now', () => {
        const chores = [timed('anytime-chore', 'Anytime chore', { mode: 'anytime' }), timed('morning-chore', 'Morning chore', window('morning')), timed('evening-chore', 'Evening chore', window('evening'))];
        const morning = sortForDay(chores, { date: DAY, now: new Date('2026-03-22T10:00:00Z'), chores }).map((entry) => entry.chore.id);
        expect(morning.indexOf('morning-chore')).toBeLessThan(morning.indexOf('anytime-chore'));
        expect(morning.indexOf('anytime-chore')).toBeLessThan(morning.indexOf('evening-chore'));
        const night = sortForDay(chores, { date: DAY, now: new Date('2026-03-22T21:00:00Z'), chores }).map((entry) => entry.chore.id);
        expect(night.indexOf('evening-chore')).toBeLessThan(night.indexOf('anytime-chore'));
    });

    it('sorts a chore before another, with no fallback, just before that one’s window', () => {
        const chores = [timed('evening-chore', 'Evening chore', window('evening')), timed('before-evening', 'Before evening chore', { mode: 'before_chore', choreId: 'evening-chore', event: 'completed', fallbackTime: null }), timed('morning-chore', 'Morning chore', window('morning'))];
        expect(sortForDay(chores, { date: DAY, chores }).map((entry) => entry.chore.id)).toEqual(['morning-chore', 'before-evening', 'evening-chore']);
    });

    it('sorts a chore after another, with no fallback, just after that one’s window', () => {
        const chores = [timed('morning-chore', 'Morning chore', window('morning')), timed('after-morning', 'After morning chore', { mode: 'after_chore', choreId: 'morning-chore', event: 'completed', fallbackTime: null }), timed('evening-chore', 'Evening chore', window('evening'))];
        expect(sortForDay(chores, { date: DAY, chores }).map((entry) => entry.chore.id)).toEqual(['morning-chore', 'after-morning', 'evening-chore']);
    });

    it('follows a chain of chores timed after each other to a window', () => {
        const chores = [
            timed('evening-chore', 'Evening chore', window('evening')),
            timed('after-after-evening', 'After after evening', { mode: 'after_chore', choreId: 'middle-chore', event: 'completed', fallbackTime: null }),
            timed('middle-chore', 'Middle chore', { mode: 'after_chore', choreId: 'evening-chore', event: 'completed', fallbackTime: null }),
            timed('morning-chore', 'Morning chore', window('morning')),
        ];
        const ids = sortForDay(chores, { date: DAY, chores }).map((entry) => entry.chore.id);
        expect(ids.indexOf('morning-chore')).toBeLessThan(ids.indexOf('evening-chore'));
        expect(ids.indexOf('evening-chore')).toBeLessThan(ids.indexOf('middle-chore'));
        expect(ids.indexOf('evening-chore')).toBeLessThan(ids.indexOf('after-after-evening'));
    });

    it('sorts a chore before or after one with no time at all at the start or the end of the day', () => {
        const past = { date: new Date('2026-03-20T12:00:00Z'), now: new Date('2026-03-22T12:00:00Z') };
        const before = [timed('anytime-source', 'Anytime source', { mode: 'anytime' }), timed('before-anytime', 'Before anytime', { mode: 'before_chore', choreId: 'anytime-source', event: 'completed', fallbackTime: null }), timed('evening-chore', 'Evening chore', window('evening'))];
        expect(sortForDay(before, { ...past, chores: before })[0]?.chore.id).toBe('before-anytime');
        const after = [timed('anytime-source', 'Anytime source', { mode: 'anytime' }), timed('after-anytime', 'After anytime', { mode: 'after_chore', choreId: 'anytime-source', event: 'completed', fallbackTime: null }), timed('morning-chore', 'Morning chore', window('morning'))];
        const ids = sortForDay(after, { ...past, chores: after }).map((entry) => entry.chore.id);
        expect(ids[ids.length - 1]).toBe('after-anytime');
    });

    it('finds a loop of chores timed after each other before it is saved', () => {
        const chores = [timed('a', 'A', { mode: 'after_chore', choreId: 'b', event: 'completed', fallbackTime: null }), timed('b', 'B', { mode: 'after_chore', choreId: 'c', event: 'completed', fallbackTime: null }), timed('c', 'C', { mode: 'anytime' })];
        expect(wouldCreateTimingCycle('c', 'a', chores)).toBe(true);
        expect(wouldCreateTimingCycle('c', 'b', chores)).toBe(true);
        expect(wouldCreateTimingCycle('a', 'c', chores)).toBe(false);
    });

    it('says how each kind of timing reads, and groups chores timed alike under one rule', () => {
        expect(timingSummary(timed('w', 'W', window('morning')))).toBe('Morning • 7:00-11:00 AM');
        expect(timingSummary(timed('b', 'B', { mode: 'before_time', time: '09:30' }))).toBe('Before 9:30 AM • 3:00-9:30 AM');
        expect(timingSummary(timed('t', 'T', { mode: 'between_times', startTime: '16:00', endTime: '17:30' }))).toBe('4:00-5:30 PM');
        expect(timingRuleKey(timed('m', 'M', { mode: 'after_marker', markerKey: 'Dinner', event: 'completed', fallbackTime: null }))).toBe('after_marker:dinner');
        expect(timingRuleKey(timed('x', 'X', { mode: 'anytime' }))).toBe('anytime');
    });
});

describe('windows at the start of the family day', () => {
    // The family day of Mar 22 runs from 3 a.m. on the 22nd to 3 a.m. on the 23rd, by the device's clock.
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, day, hour, minute);
    const status = (timing: ChoreTiming, now: Date, schedule?: SharedScheduleSettings) =>
        resolveTiming(timed('c', 'C', timing), { date: DAY, now, schedule }).status;
    const night = window('middle_of_night');

    it('reads the stock "Middle of the night" as midnight to 3 a.m., so it is due then and not late', () => {
        expect(timingSummary(timed('a', 'A', { mode: 'anytime' }))).toBe('Anytime');
        expect(timingSummary(timed('n', 'N', night))).toBe('Middle of the night • 12:00-3:00 AM');
        expect(status(night, at(22, 12))).toBe('upcoming');
        expect(status(night, at(23, 0, 30))).toBe('now');
        expect(status(night, at(23, 2, 59))).toBe('now');
        // From 3 a.m. it is the next family day, and the 22nd's window has passed.
        expect(status(night, at(23, 3, 1))).toBe('late');
    });

    it('ends a window or deadline at the start of the next family day with this one', () => {
        expect(status({ mode: 'between_times', startTime: '00:00', endTime: '03:00' }, at(23, 1))).toBe('now');
        expect(status({ mode: 'before_time', time: '03:00' }, at(22, 23))).toBe('now');
        // A family whose day starts at 5 a.m., with a window from 1 a.m. to 5.
        const fiveAm = { ...getDefaultScheduleSettings(), dayBoundaryTime: '05:00', timeBuckets: [{ key: 'small_hours', label: 'Small hours', startMinute: 60, endMinute: 300, order: 0 }] };
        expect(status(window('small_hours'), at(23, 4, 30), fiveAm)).toBe('now');
    });

    it('fits only a window that runs past the family day’s start, and leaves a fitting schedule as it is', () => {
        const fitted = fitWindowsToFamilyDay(getDefaultScheduleSettings());
        expect(fitted.timeBuckets.map((entry) => [entry.key, entry.startMinute, entry.endMinute])).toEqual(
            getDefaultScheduleSettings().timeBuckets.map((entry) => [entry.key, entry.startMinute, entry.key === 'middle_of_night' ? 180 : entry.endMinute])
        );
        expect(fitWindowsToFamilyDay(fitted)).toBe(fitted);
        // A family whose day starts at 5 a.m. keeps midnight to 4 a.m., and early morning ends at 5.
        const late = fitWindowsToFamilyDay({ ...getDefaultScheduleSettings(), dayBoundaryTime: '05:00' });
        expect(late.timeBuckets.find((entry) => entry.key === 'middle_of_night')).toMatchObject({ startMinute: 0, endMinute: 240 });
        expect(late.timeBuckets.find((entry) => entry.key === 'early_morning')).toMatchObject({ startMinute: 240, endMinute: 300 });
    });

    it('lets a window end as the family day starts, but not run past it', () => {
        expect(windowFitsFamilyDay({ startMinute: 0, endMinute: 180 }, 180)).toBe(true);
        expect(windowFitsFamilyDay({ startMinute: 180, endMinute: 420 }, 180)).toBe(true);
        expect(windowFitsFamilyDay({ startMinute: 21 * 60, endMinute: 1440 }, 180)).toBe(true);
        expect(windowFitsFamilyDay({ startMinute: 0, endMinute: 240 }, 180)).toBe(false);
        expect(windowFitsFamilyDay({ startMinute: 120, endMinute: 22 * 60 }, 180)).toBe(false);
    });
});

