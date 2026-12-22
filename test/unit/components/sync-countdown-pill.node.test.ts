import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings } from '@family-organizer/shared-core';
import { countdownChoresOn, offsetToTimestampMs, planCountdowns, timestampMsToOffset, type Chore, type ChoreCompletion, type CountdownSlot } from '@family-organizer/data';
import { countdownPill, mostUrgent } from '@/components/sync/chores/countdown-pill';
import { aChore, aCompletion } from '../../utils/chores';

// What the pill beside a timed chore says. The first three cases are the Kesslers', from the large-family walkthrough.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
});

const schedule = getDefaultScheduleSettings();

/** Everyone's slots for one chore on a day. */
function slotsOf(chore: Chore, day: string, now: Date, completions: ChoreCompletion[] = []): CountdownSlot[] {
    const date = new Date(`${day}T00:00:00Z`);
    const plan = planCountdowns({
        chores: countdownChoresOn([chore], completions, date, now),
        markers: [],
        allChores: [chore],
        completions,
        countdownSettings: DEFAULT_COUNTDOWN_SETTINGS,
        schedule,
        now,
        date,
    });
    return Object.values(plan.timelines).flatMap((timeline) => timeline.slots);
}

describe('the Kesslers’ pills', () => {
    const hens = aChore({ id: 'hens', title: 'Shut the hens in at dusk', assigneeIds: ['jonah'], estimatedDurationSecs: 300, startDate: '2027-03-01', timing: { mode: 'between_times', startTime: '18:45', endTime: '19:30' } });

    it('the hens at 8:15 PM on the day the clocks go forward, 45 minutes after the window closed: over, not "in 10m"', () => {
        process.env.TZ = 'America/New_York';
        const at = (time: string) => new Date(`2027-03-14T${time}:00`);
        const [slot] = slotsOf(hens, '2027-03-14', at('20:15'));
        expect(new Date(slot!.countdownEndMs)).toEqual(at('19:30'));
        expect(countdownPill(slot!, at('20:15').getTime())).toEqual({ state: 'over', text: '+45m 0s over' });
        expect(countdownPill(slot!, at('19:15').getTime())).toEqual({ state: 'upcoming', text: 'in 10m 0s' });
    });

    it('the goats at 7:30 AM: over, however long the page had been asleep since last night', () => {
        const goats = aChore({ id: 'goats', title: 'Milk the goats (morning)', assigneeIds: ['ezra'], estimatedDurationSecs: 900, startDate: '2027-03-01', timing: { mode: 'between_times', startTime: '06:15', endTime: '07:15' } });
        const morning = new Date('2027-03-03T07:30:00');
        const [slot] = slotsOf(goats, '2027-03-03', new Date('2027-03-02T19:30:00'));
        expect(countdownPill(slot!, morning.getTime())).toEqual({ state: 'over', text: '+15m 0s over' });
    });

    it('babysitting that Abigail has won: done, for nobody else to be late with', () => {
        const babysit = aChore({ id: 'sit', title: 'Babysit', assigneeIds: ['abigail', 'ezra', 'naomi'], isUpForGrabs: true, estimatedDurationSecs: 600, startDate: '2027-03-19', rrule: null, timing: { mode: 'after_time', time: '18:30' } });
        const now = new Date('2027-03-19T20:55:00');
        const slots = slotsOf(babysit, '2027-03-19', now, [aCompletion('sit', 'abigail', '2027-03-19')]);
        expect(slots.map((slot) => slot.personId)).toEqual(['abigail']);
        expect(countdownPill(mostUrgent(slots, now.getTime())!, now.getTime())).toEqual({ state: 'done', text: 'Done' });
    });
});

describe('a pill through the day', () => {
    const start = new Date('2027-03-03T09:00:00').getTime();
    const slot = { countdownStartMs: start, countdownEndMs: start + 600_000, deadlineMs: start + 600_000, durationSecs: 600, state: 'upcoming' } as CountdownSlot;
    const at = (minutes: number) => countdownPill(slot, start + minutes * 60_000);

    it('counts to the start, then down, then over, and after an hour over says Late', () => {
        expect(at(-90)).toEqual({ state: 'upcoming', text: 'in 1h 30m' });
        expect(at(4)).toEqual({ state: 'active', text: '6m 0s' });
        expect(at(10)).toEqual({ state: 'over', text: '+0s over' });
        expect(at(69)).toEqual({ state: 'over', text: '+59m 0s over' });
        expect(at(70)).toEqual({ state: 'late', text: 'Late' });
        expect(at(600)).toEqual({ state: 'late', text: 'Late' });
    });

    it('is not over while the chore’s window is open, though the plan wanted it done sooner to fit the rest in', () => {
        const packedEarly = { ...slot, deadlineMs: start + 45 * 60_000 };
        expect(countdownPill(packedEarly, start + 9 * 60_000)).toEqual({ state: 'active', text: '1m 0s' });
        expect(countdownPill(packedEarly, start + 20 * 60_000)).toEqual({ state: 'active', text: '25m 0s' });
        expect(countdownPill(packedEarly, start + 50 * 60_000)).toEqual({ state: 'over', text: '+5m 0s over' });
    });

    it('is late by its own window when the chore before it is checked off hours late', () => {
        const window = { mode: 'between_times', startTime: '06:15', endTime: '07:15' } as const;
        const dog = aChore({ id: 'dog', title: 'Dog', assigneeIds: ['ezra'], estimatedDurationSecs: 600, sortOrder: 0, timing: window });
        const goats = aChore({ id: 'goats', title: 'Goats', assigneeIds: ['ezra'], estimatedDurationSecs: 600, sortOrder: 1, timing: window });
        const date = new Date('2027-03-03T00:00:00Z');
        const now = new Date('2027-03-03T18:35:00');
        const done = [aCompletion('dog', 'ezra', '2027-03-03', { completedAt: new Date('2027-03-03T18:40:00').toISOString() })];
        const plan = planCountdowns({ chores: countdownChoresOn([dog, goats], done, date, now), markers: [], allChores: [dog, goats], completions: done, countdownSettings: DEFAULT_COUNTDOWN_SETTINGS, schedule, now, date });
        const next = plan.timelines.ezra!.slots.find((each) => each.choreId === 'goats')!;
        expect(next.countdownStartMs).toBeGreaterThan(now.getTime());
        expect(countdownPill(next, now.getTime())).toEqual({ state: 'late', text: 'Late' });
    });

    it('says nothing of a chore with no deadline an hour after its planned time: it can still be done', () => {
        const any = { ...slot, deadlineMs: null };
        expect(countdownPill(any, start + 15 * 60_000)).toEqual({ state: 'over', text: '+5m 0s over' });
        expect(countdownPill(any, start + 70 * 60_000)).toBeNull();
    });

    it('puts what most needs doing first, by the time it is now', () => {
        const later = { ...slot, personId: 'b', countdownStartMs: start + 3_600_000, countdownEndMs: start + 4_200_000, deadlineMs: start + 4_200_000 } as CountdownSlot;
        const done = { ...slot, personId: 'c', state: 'completed' } as CountdownSlot;
        expect(mostUrgent([done, later, { ...slot, personId: 'a' }], start + 60_000)?.personId).toBe('a');
        expect(mostUrgent([done, later], start)?.personId).toBe('b');
        expect(mostUrgent([], start)).toBeNull();
    });
});

describe('the plan’s clock', () => {
    it('reads the wall clock on the days the clocks change, there and back', () => {
        for (const [zone, days] of [
            ['America/New_York', ['2027-03-14', '2027-11-07', '2027-06-01']],
            ['Europe/London', ['2027-03-28', '2027-10-31']],
            ['Australia/Sydney', ['2027-04-04', '2027-10-03']],
        ] as const) {
            process.env.TZ = zone;
            for (const day of days) {
                const date = new Date(`${day}T00:00:00Z`);
                // The family's day starts at 3 AM, so 7:30 PM is 990 minutes in and 1 AM the next morning is 1320.
                expect(offsetToTimestampMs(990, date, schedule)).toBe(new Date(`${day}T19:30:00`).getTime());
                for (const offset of [0, 125.5, 990, 1320]) expect(timestampMsToOffset(offsetToTimestampMs(offset, date, schedule), date, schedule)).toBe(offset);
            }
        }
    });
});
