import { describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings, type CountdownSettings } from '@family-organizer/shared-core';
import { offsetToTimestampMs, planCountdowns, type Chore, type CountdownChore, type CountdownPlanInput } from '@family-organizer/data';
import { aChore, aCompletion, aMarker } from '../../utils/chores';

// The same cases the old shared-core suite holds for the countdown's planner, over the data layer's own chores.

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const TEST_DATE = new Date('2026-03-31T00:00:00Z');
const SCHEDULE = getDefaultScheduleSettings(); // dayBoundary = 03:00

function makeChoreInput(overrides: Partial<CountdownChore> = {}): CountdownChore {
    return {
        id: overrides.id ?? 'chore-1',
        title: overrides.title ?? 'Test chore',
        estimatedDurationSecs: 'estimatedDurationSecs' in overrides ? overrides.estimatedDurationSecs! : 300,
        weight: overrides.weight ?? null,
        sortOrder: overrides.sortOrder ?? 0,
        isJoint: overrides.isJoint ?? false,
        assigneeIds: overrides.assigneeIds ?? ['person-a'],
        timing: overrides.timing ?? { mode: 'before_time', time: '09:00' },
        completedAt: overrides.completedAt ?? null,
        memberCompletions: overrides.memberCompletions ?? {},
    };
}

/** The chore itself, as every chore on the board is, for a chore timed against another. */
function makeChore(input: CountdownChore): Chore {
    return aChore({
        id: input.id,
        title: input.title,
        startDate: TEST_DATE.toISOString().slice(0, 10),
        timing: input.timing,
        sortOrder: input.sortOrder ?? 0,
        weight: input.weight,
        isJoint: input.isJoint,
        assigneeIds: input.assigneeIds,
    });
}

function makeInput(chores: CountdownChore[], overrides: Partial<Omit<CountdownPlanInput, 'chores'>> = {}): CountdownPlanInput {
    return {
        chores,
        markers: overrides.markers ?? [],
        allChores: overrides.allChores ?? chores.map(makeChore),
        completions: overrides.completions ?? [],
        countdownSettings: overrides.countdownSettings ?? { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 0 },
        schedule: overrides.schedule ?? SCHEDULE,
        now: overrides.now ?? new Date('2026-03-31T07:00:00'), // 7 AM local
        date: overrides.date ?? TEST_DATE,
    };
}

/**
 * Get the offset in ms from family day start (03:00) for a given local time string.
 * E.g. '09:00' with boundary 03:00 → offset = 360 minutes = 21600000 ms.
 */
function localTimeToMs(timeStr: string): number {
    return offsetToTimestampMs(parseTimeToOffset(timeStr), TEST_DATE, SCHEDULE);
}

/** Convert HH:MM to family-day offset in minutes (boundary = 03:00). */
function parseTimeToOffset(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    const minuteOfDay = h * 60 + m;
    const boundary = 180; // 03:00
    return minuteOfDay >= boundary ? minuteOfDay - boundary : 1440 - boundary + minuteOfDay;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('the countdown plan', () => {
    describe('basic deadline packing', () => {
        it('places a single before_time chore ending at the deadline', () => {
            const chore = makeChoreInput({
                id: 'brush-teeth',
                title: 'Brush teeth',
                estimatedDurationSecs: 170,
                timing: { mode: 'before_time', time: '09:00' },
            });

            const result = planCountdowns(makeInput([chore]));
            const timeline = result.timelines['person-a'];

            expect(timeline).toBeDefined();
            expect(timeline.slots).toHaveLength(1);

            const slot = timeline.slots[0];
            expect(slot.choreId).toBe('brush-teeth');
            expect(slot.countdownEndMs).toBe(localTimeToMs('09:00'));
            expect(slot.durationSecs).toBe(170);
            // Start should be 170 seconds before 9:00.
            expect(slot.countdownStartMs).toBe(localTimeToMs('09:00') - 170_000);
        });

        it('stacks two chores right-to-left against the same deadline', () => {
            const chores = [
                makeChoreInput({
                    id: 'make-bed',
                    title: 'Make bed',
                    estimatedDurationSecs: 150,
                    sortOrder: 0,
                }),
                makeChoreInput({
                    id: 'brush-teeth',
                    title: 'Brush teeth',
                    estimatedDurationSecs: 170,
                    sortOrder: 1,
                }),
            ];

            const result = planCountdowns(makeInput(chores));
            const slots = result.timelines['person-a'].slots;

            expect(slots).toHaveLength(2);
            // Both share deadline 09:00. sortOrder 1 (brush teeth) is closer to deadline.
            // brush-teeth: ends at 09:00, starts at 09:00 - 170s
            // make-bed: ends at brush-teeth.start, starts at that - 150s
            expect(slots[0].choreId).toBe('make-bed');
            expect(slots[1].choreId).toBe('brush-teeth');
            expect(slots[1].countdownEndMs).toBe(localTimeToMs('09:00'));
            expect(slots[0].countdownEndMs).toBe(slots[1].countdownStartMs);
        });

        it('inserts buffer between stacked deadline chores', () => {
            const chores = [
                makeChoreInput({
                    id: 'a',
                    title: 'A',
                    estimatedDurationSecs: 60,
                    sortOrder: 0,
                }),
                makeChoreInput({
                    id: 'b',
                    title: 'B',
                    estimatedDurationSecs: 60,
                    sortOrder: 1,
                }),
            ];

            const settings: CountdownSettings = {
                ...DEFAULT_COUNTDOWN_SETTINGS,
                stackBufferSecs: 30,
            };
            const result = planCountdowns(
                makeInput(chores, { countdownSettings: settings }),
            );
            const slots = result.timelines['person-a'].slots;

            expect(slots).toHaveLength(2);
            // B ends at 09:00, A ends at B.start - 30s buffer.
            const gap = slots[1].countdownStartMs - slots[0].countdownEndMs;
            expect(gap).toBe(30_000);
        });
    });

    describe('named_window deadline', () => {
        it('uses the window end time as deadline for named_window chores', () => {
            // 'morning' window: startMinute=420 (7:00), endMinute=660 (11:00)
            const chore = makeChoreInput({
                id: 'morning-chore',
                title: 'Morning chore',
                estimatedDurationSecs: 600, // 10 min
                timing: { mode: 'named_window', windowKey: 'morning' },
            });

            const result = planCountdowns(makeInput([chore]));
            const slot = result.timelines['person-a'].slots[0];

            expect(slot.countdownEndMs).toBe(localTimeToMs('11:00'));
            expect(slot.durationSecs).toBe(600);
        });
    });

    describe('between_times deadline', () => {
        it('uses window endTime as deadline', () => {
            const chore = makeChoreInput({
                id: 'homework',
                title: 'Homework',
                estimatedDurationSecs: 1800, // 30 min
                timing: { mode: 'between_times', startTime: '15:00', endTime: '17:00' },
            });

            const result = planCountdowns(makeInput([chore]));
            const slot = result.timelines['person-a'].slots[0];

            expect(slot.countdownEndMs).toBe(localTimeToMs('17:00'));
        });
    });

    describe('start-driven packing', () => {
        it('places an after_time chore at anchor + delay', () => {
            const chore = makeChoreInput({
                id: 'after-chore',
                title: 'After school task',
                estimatedDurationSecs: 600,
                timing: { mode: 'after_time', time: '15:00' },
            });

            const settings: CountdownSettings = {
                ...DEFAULT_COUNTDOWN_SETTINGS,
                afterAnchorDefaultDelaySecs: 300, // 5 min
            };
            const result = planCountdowns(
                makeInput([chore], { countdownSettings: settings }),
            );
            const slot = result.timelines['person-a'].slots[0];

            expect(slot.countdownStartMs).toBe(localTimeToMs('15:00') + 300_000);
            expect(slot.scheduleType).toBe('start');
        });

        it('stacks multiple start-driven chores left-to-right', () => {
            const chores = [
                makeChoreInput({
                    id: 'a',
                    title: 'A',
                    estimatedDurationSecs: 120,
                    sortOrder: 0,
                    timing: { mode: 'after_time', time: '15:00' },
                }),
                makeChoreInput({
                    id: 'b',
                    title: 'B',
                    estimatedDurationSecs: 180,
                    sortOrder: 1,
                    timing: { mode: 'after_time', time: '15:00' },
                }),
            ];

            const settings: CountdownSettings = {
                ...DEFAULT_COUNTDOWN_SETTINGS,
                afterAnchorDefaultDelaySecs: 0,
                stackBufferSecs: 0,
            };
            const result = planCountdowns(
                makeInput(chores, { countdownSettings: settings }),
            );
            const slots = result.timelines['person-a'].slots;

            expect(slots).toHaveLength(2);
            expect(slots[0].choreId).toBe('a');
            expect(slots[1].choreId).toBe('b');
            expect(slots[1].countdownStartMs).toBe(slots[0].countdownEndMs);
        });
    });

    describe('per-marker delay override', () => {
        it('uses per-marker delay when configured', () => {
            const chore = makeChoreInput({
                id: 'after-breakfast',
                title: 'After breakfast chore',
                estimatedDurationSecs: 300,
                timing: { mode: 'after_marker', markerKey: 'breakfast', event: 'completed', fallbackTime: '08:30' },
            });

            const settings: CountdownSettings = {
                ...DEFAULT_COUNTDOWN_SETTINGS,
                afterAnchorDefaultDelaySecs: 300,
                perMarkerAfterDelaySecs: { breakfast: 120 }, // 2 min override
            };
            const result = planCountdowns(
                makeInput([chore], { countdownSettings: settings }),
            );
            const slot = result.timelines['person-a'].slots[0];

            // Anchor = fallback 08:30 + 120s delay.
            const expectedStart = localTimeToMs('08:30') + 120_000;
            expect(slot.countdownStartMs).toBe(expectedStart);
        });
    });

    describe('duration from weight fallback', () => {
        it('uses weight × 60 when estimatedDurationSecs is null', () => {
            const chore = makeChoreInput({
                id: 'weighted',
                title: 'Weighted chore',
                estimatedDurationSecs: null,
                weight: 3, // 3 XP = 180 seconds
            });

            const result = planCountdowns(makeInput([chore]));
            const slot = result.timelines['person-a'].slots[0];

            expect(slot.durationSecs).toBe(180);
        });

        it('skips chores with zero or negative weight and no duration', () => {
            const chores = [
                makeChoreInput({
                    id: 'zero-weight',
                    title: 'Zero weight',
                    estimatedDurationSecs: null,
                    weight: 0,
                }),
                makeChoreInput({
                    id: 'negative-weight',
                    title: 'Negative weight',
                    estimatedDurationSecs: null,
                    weight: -1,
                }),
            ];

            const result = planCountdowns(makeInput(chores));
            expect(result.timelines['person-a']).toBeUndefined();
        });
    });

    describe('completed chore exclusion', () => {
        it('excludes fully completed chores', () => {
            const chore = makeChoreInput({
                completedAt: '2026-03-31T08:00:00Z',
            });

            const result = planCountdowns(makeInput([chore]));
            expect(result.timelines['person-a']).toBeUndefined();
        });

        it('marks per-member completed chores as completed and keeps active members', () => {
            const chore = makeChoreInput({
                assigneeIds: ['person-a', 'person-b'],
                memberCompletions: { 'person-a': '2026-03-31T08:00:00Z' },
            });

            const result = planCountdowns(makeInput([chore]));
            // person-a should have a completed slot.
            expect(result.timelines['person-a']?.slots).toHaveLength(1);
            expect(result.timelines['person-a'].slots[0].state).toBe('completed');
            // person-b should have an active/upcoming slot.
            expect(result.timelines['person-b']?.slots).toHaveLength(1);
            expect(result.timelines['person-b'].slots[0].state).not.toBe('completed');
        });
    });

    describe('slot states', () => {
        it('marks slot as upcoming when now < start', () => {
            const chore = makeChoreInput({
                timing: { mode: 'before_time', time: '12:00' },
                estimatedDurationSecs: 60,
            });

            const result = planCountdowns(
                makeInput([chore], { now: new Date('2026-03-31T07:00:00') }),
            );
            expect(result.timelines['person-a'].slots[0].state).toBe('upcoming');
        });

        it('marks slot as active when now is within the slot', () => {
            const chore = makeChoreInput({
                timing: { mode: 'before_time', time: '09:00' },
                estimatedDurationSecs: 300, // 5 min before 9:00 = starts 8:55
            });

            // 8:57 is within 8:55-9:00
            const result = planCountdowns(
                makeInput([chore], { now: new Date('2026-03-31T08:57:00') }),
            );
            expect(result.timelines['person-a'].slots[0].state).toBe('active');
        });

        it('marks slot as overdue_active when now > end and not completed', () => {
            const chore = makeChoreInput({
                timing: { mode: 'before_time', time: '09:00' },
                estimatedDurationSecs: 60,
            });

            const result = planCountdowns(
                makeInput([chore], { now: new Date('2026-03-31T09:05:00') }),
            );
            expect(result.timelines['person-a'].slots[0].state).toBe('overdue_active');
        });

        it('marks slot as completed when member has completion', () => {
            const chore = makeChoreInput({
                memberCompletions: { 'person-a': '2026-03-31T08:58:00Z' },
            });

            const result = planCountdowns(makeInput([chore]));
            expect(result.timelines['person-a'].slots[0].state).toBe('completed');
        });
    });

    describe('anytime chores', () => {
        it('has no slot for an anytime chore, which has nothing to pack against', () => {
            const chore = makeChoreInput({
                timing: { mode: 'anytime' },
            });

            const result = planCountdowns(makeInput([chore]));
            expect(result.timelines['person-a']).toBeUndefined();
        });
    });

    describe('overlapping slots', () => {
        it('plans a start-driven and a deadline-driven slot where each was meant to be', () => {
            const chores = [
                // Start-driven: starts at 8:30 + 0 delay, 60 min → 8:30-9:30
                makeChoreInput({
                    id: 'start-chore',
                    title: 'Long task',
                    estimatedDurationSecs: 3600,
                    sortOrder: 0,
                    timing: { mode: 'after_time', time: '08:30' },
                }),
                // Deadline-driven: before 9:15, 10 min → 9:05-9:15
                makeChoreInput({
                    id: 'deadline-chore',
                    title: 'Quick task',
                    estimatedDurationSecs: 600,
                    sortOrder: 0,
                    timing: { mode: 'before_time', time: '09:15' },
                }),
            ];

            const settings: CountdownSettings = {
                ...DEFAULT_COUNTDOWN_SETTINGS,
                afterAnchorDefaultDelaySecs: 0,
                stackBufferSecs: 0,
            };
            const result = planCountdowns(
                makeInput(chores, { countdownSettings: settings }),
            );
            const timeline = result.timelines['person-a'];
            const startSlot = timeline.slots.find((s) => s.choreId === 'start-chore')!;
            const deadlineSlot = timeline.slots.find((s) => s.choreId === 'deadline-chore')!;

            // Neither is moved or split around the other, and nothing waits on a
            // decision: the overlap is the runner's to forecast.
            expect(startSlot.targetStartMs).toBe(localTimeToMs('08:30'));
            expect(startSlot.targetEndMs).toBe(localTimeToMs('09:30'));
            expect(deadlineSlot.targetStartMs).toBe(localTimeToMs('09:05'));
            expect(deadlineSlot.targetEndMs).toBe(localTimeToMs('09:15'));
            expect(timeline.slots.map((s) => s.state)).toEqual(['upcoming', 'upcoming']);
            expect(timeline).not.toHaveProperty('collisions');
        });
    });

    describe('joint chore constraint propagation', () => {
        it('aligns joint chore start to the earliest participant need', () => {
            // Person C: make-bed (3m) + clean-living-room (10m, joint) before 11:00
            // Person D: clean-living-room (10m, joint) + sweep-floor (5m) before 11:00
            // Person D's schedule is tighter, so clean-living-room must start at
            // 11:00 - 5m - 10m = 10:45, which pushes Person C's make-bed to 10:42.
            const chores = [
                makeChoreInput({
                    id: 'make-bed',
                    title: 'Polish the lamp',
                    estimatedDurationSecs: 180,
                    sortOrder: 0,
                    assigneeIds: ['person-c'],
                    timing: { mode: 'named_window', windowKey: 'morning' },
                }),
                makeChoreInput({
                    id: 'clean-living-room',
                    title: 'Clean the living room',
                    estimatedDurationSecs: 600,
                    sortOrder: 1,
                    isJoint: true,
                    assigneeIds: ['person-c', 'person-d'],
                    timing: { mode: 'named_window', windowKey: 'morning' },
                }),
                makeChoreInput({
                    id: 'sweep-floor',
                    title: 'Sweep the floor',
                    estimatedDurationSecs: 300,
                    sortOrder: 2,
                    assigneeIds: ['person-d'],
                    timing: { mode: 'named_window', windowKey: 'morning' },
                }),
            ];

            const result = planCountdowns(makeInput(chores));

            const personCSlots = result.timelines['person-c']?.slots ?? [];
            const personDSlots = result.timelines['person-d']?.slots ?? [];

            // Find clean-living-room for both.
            const personCLivingRoom = personCSlots.find((s) => s.choreId === 'clean-living-room');
            const personDLivingRoom = personDSlots.find((s) => s.choreId === 'clean-living-room');

            expect(personCLivingRoom).toBeDefined();
            expect(personDLivingRoom).toBeDefined();
            // Joint chore should start at the same time for both.
            expect(personCLivingRoom!.countdownStartMs).toBe(personDLivingRoom!.countdownStartMs);

            // Person D's sweep should end at 11:00, CLR before it.
            const sweepSlot = personDSlots.find((s) => s.choreId === 'sweep-floor');
            expect(sweepSlot).toBeDefined();
            expect(sweepSlot!.countdownEndMs).toBe(localTimeToMs('11:00'));

            // Person C's make-bed should be before CLR.
            const makeBedSlot = personCSlots.find((s) => s.choreId === 'make-bed');
            expect(makeBedSlot).toBeDefined();
            expect(makeBedSlot!.countdownEndMs).toBeLessThanOrEqual(personCLivingRoom!.countdownStartMs);
        });
    });

    describe('target timestamps and stacked chaining', () => {
        it('populates targetStartMs/targetEndMs equal to initial countdown times when no shift', () => {
            const chore = makeChoreInput({
                estimatedDurationSecs: 300,
                timing: { mode: 'before_time', time: '09:00' },
            });
            const result = planCountdowns(makeInput([chore]));
            const slot = result.timelines['person-a'].slots[0];
            expect(slot.targetEndMs).toBe(localTimeToMs('09:00'));
            expect(slot.targetStartMs).toBe(localTimeToMs('09:00') - 300_000);
            expect(slot.countdownStartMs).toBe(slot.targetStartMs);
            expect(slot.countdownEndMs).toBe(slot.targetEndMs);
        });

        it('completing a stacked chore late pushes the successor', () => {
            // Brush (3 min) stacked before bed (3 min), deadline 09:00, buffer 15s.
            // Right-to-left packing: bed ends at 09:00, brush ends before bed.
            const chores = [
                makeChoreInput({
                    id: 'bed',
                    estimatedDurationSecs: 180,
                    sortOrder: 1,
                }),
                makeChoreInput({
                    id: 'brush',
                    estimatedDurationSecs: 180,
                    sortOrder: 0,
                    memberCompletions: {
                        // 30s late relative to brush's target end.
                        'person-a': '2026-03-31T08:57:15',
                    },
                }),
            ];

            const result = planCountdowns(
                makeInput(chores, {
                    countdownSettings: { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 15 },
                    now: new Date('2026-03-31T08:57:30'),
                }),
            );
            const bed = result.timelines['person-a'].slots.find((s) => s.choreId === 'bed')!;

            // Target times unchanged.
            expect(bed.targetEndMs).toBe(localTimeToMs('09:00'));

            // Bed chains from brush completion: starts at 08:57:15 + 15s buffer.
            const completedMs = new Date('2026-03-31T08:57:15').getTime();
            expect(bed.countdownStartMs).toBe(completedMs + 15_000);
            expect(bed.countdownEndMs).toBe(completedMs + 15_000 + 180_000);
        });

        it('completing a stacked chore early pulls the successor earlier', () => {
            const chores = [
                makeChoreInput({
                    id: 'bed',
                    estimatedDurationSecs: 60,
                    sortOrder: 1,
                }),
                makeChoreInput({
                    id: 'brush',
                    estimatedDurationSecs: 60,
                    sortOrder: 0,
                    memberCompletions: {
                        // 30s early.
                        'person-a': '2026-03-31T08:58:15',
                    },
                }),
            ];

            const result = planCountdowns(
                makeInput(chores, {
                    countdownSettings: { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 15 },
                }),
            );
            const bed = result.timelines['person-a'].slots.find((s) => s.choreId === 'bed')!;

            const completedMs = new Date('2026-03-31T08:58:15').getTime();
            expect(bed.countdownStartMs).toBe(completedMs + 15_000); // 08:58:30
            expect(bed.countdownEndMs).toBe(completedMs + 15_000 + 60_000); // 08:59:30
            // 30s ahead.
            expect((bed.targetEndMs - bed.countdownEndMs) / 1000).toBe(30);
        });

        it('does NOT chain unstacked chores (different deadlines with a gap)', () => {
            const chores = [
                makeChoreInput({
                    id: 'dining',
                    estimatedDurationSecs: 300, // 5 min → 12:35–12:40
                    sortOrder: 0,
                    timing: { mode: 'before_time', time: '12:40' },
                    memberCompletions: {
                        'person-a': '2026-03-31T12:37:00', // 3 min early
                    },
                }),
                makeChoreInput({
                    id: 'dishes',
                    estimatedDurationSecs: 600, // 10 min → 12:50–13:00
                    sortOrder: 1,
                    timing: { mode: 'before_time', time: '13:00' },
                }),
            ];

            const result = planCountdowns(makeInput(chores));
            const dishes = result.timelines['person-a'].slots.find((s) => s.choreId === 'dishes')!;

            // Dishes should not have shifted — not stacked with dining.
            expect(dishes.countdownStartMs).toBe(dishes.targetStartMs);
            expect(dishes.countdownEndMs).toBe(dishes.targetEndMs);
        });

        it('chains through a 3-chore stack when first two are completed during countdown', () => {
            // A → B → C, all stacked with 15s buffer, deadline 09:00.
            // Each 60s. Packing (right-to-left):
            //   C: 08:59:00–09:00:00
            //   B: 08:57:45–08:58:45
            //   A: 08:56:30–08:57:30
            //
            // A completes at 08:57:00 (during its countdown) → B chains at 08:57:15
            // B completes at 08:57:45 (during its chained countdown) → C chains at 08:58:00
            const chores = [
                makeChoreInput({
                    id: 'c',
                    estimatedDurationSecs: 60,
                    sortOrder: 2,
                }),
                makeChoreInput({
                    id: 'b',
                    estimatedDurationSecs: 60,
                    sortOrder: 1,
                    memberCompletions: {
                        'person-a': '2026-03-31T08:57:45',
                    },
                }),
                makeChoreInput({
                    id: 'a',
                    estimatedDurationSecs: 60,
                    sortOrder: 0,
                    memberCompletions: {
                        'person-a': '2026-03-31T08:57:00',
                    },
                }),
            ];

            const result = planCountdowns(
                makeInput(chores, {
                    countdownSettings: { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 15 },
                    now: new Date('2026-03-31T08:58:00'),
                }),
            );
            const slotC = result.timelines['person-a'].slots.find((s) => s.choreId === 'c')!;

            // B completed at 08:57:45 → C chains at 08:58:00.
            const bCompletedMs = new Date('2026-03-31T08:57:45').getTime();
            expect(slotC.countdownStartMs).toBe(bCompletedMs + 15_000);
            expect(slotC.countdownEndMs).toBe(bCompletedMs + 15_000 + 60_000);
        });

        it('after_chore chains with buffer (not afterDelay) when anchor completes during countdown', () => {
            // Chore A (after_time 08:00, 5 min duration, afterDelay 5 min)
            // → target: 08:05–08:10. Completed at 08:08 (during countdown).
            // Chore B (after_chore anchored to A) should chain at
            // completionTime + buffer (not afterDelay).
            const choreA = makeChoreInput({
                id: 'chore-a',
                title: 'Chore A',
                estimatedDurationSecs: 300,
                timing: { mode: 'after_time', time: '08:00' },
                sortOrder: 0,
                memberCompletions: {
                    'person-a': '2026-03-31T08:08:00', // completed during countdown
                },
            });
            const choreB = makeChoreInput({
                id: 'chore-b',
                title: 'Chore B',
                estimatedDurationSecs: 300,
                timing: { mode: 'after_chore', choreId: 'chore-a', event: 'completed', fallbackTime: null },
                sortOrder: 1,
            });
            const chores = [choreA, choreB];

            const completions = [aCompletion('chore-a', 'person-a', '2026-03-31', { completedAt: '2026-03-31T08:08:00' })];

            const result = planCountdowns(
                makeInput(chores, {
                    completions,
                    countdownSettings: {
                        ...DEFAULT_COUNTDOWN_SETTINGS,
                        stackBufferSecs: 15,
                        afterAnchorDefaultDelaySecs: 300,
                    },
                    now: new Date('2026-03-31T08:09:00'),
                }),
            );
            const slotB = result.timelines['person-a'].slots.find((s) => s.choreId === 'chore-b')!;

            const completedMs = new Date('2026-03-31T08:08:00').getTime();
            expect(slotB.countdownStartMs).toBe(completedMs + 15_000);
            expect(slotB.countdownEndMs).toBe(completedMs + 15_000 + 300_000);
        });

        it('after_chore uses afterDelay with second precision when anchor completed before countdown', () => {
            // Chore A (after_time 08:00, 5 min duration, afterDelay 5 min)
            // → target: 08:05–08:10. Completed at 08:03:45 (BEFORE countdown
            // started — done from chores list). The engine should place B at
            // completionTime + afterDelay with second precision, NOT truncated
            // to the minute.
            const choreA = makeChoreInput({
                id: 'chore-a',
                title: 'Chore A',
                estimatedDurationSecs: 300,
                timing: { mode: 'after_time', time: '08:00' },
                sortOrder: 0,
                memberCompletions: {
                    'person-a': '2026-03-31T08:03:45', // 45 seconds into the minute
                },
            });
            const choreB = makeChoreInput({
                id: 'chore-b',
                title: 'Chore B',
                estimatedDurationSecs: 300,
                timing: { mode: 'after_chore', choreId: 'chore-a', event: 'completed', fallbackTime: null },
                sortOrder: 1,
            });
            const chores = [choreA, choreB];

            const completions = [aCompletion('chore-a', 'person-a', '2026-03-31', { completedAt: '2026-03-31T08:03:45' })];

            const result = planCountdowns(
                makeInput(chores, {
                    completions,
                    countdownSettings: {
                        ...DEFAULT_COUNTDOWN_SETTINGS,
                        stackBufferSecs: 15,
                        afterAnchorDefaultDelaySecs: 300,
                    },
                    now: new Date('2026-03-31T08:04:00'),
                }),
            );
            const slotB = result.timelines['person-a'].slots.find((s) => s.choreId === 'chore-b')!;

            // B's target start should be exactly 08:03:45 + 5 min = 08:08:45,
            // NOT 08:03:00 + 5 min = 08:08:00 (which is what minute truncation
            // would give). No buffer chaining since A was completed before its
            // countdown started.
            const completedMs = new Date('2026-03-31T08:03:45').getTime();
            expect(slotB.targetStartMs).toBe(completedMs + 300_000);
            expect(slotB.countdownStartMs).toBe(slotB.targetStartMs);
            expect(slotB.countdownEndMs).toBe(slotB.targetEndMs);
        });
    });

    describe('multiple people with independent timelines', () => {
        it('creates separate timelines for different people', () => {
            const chores = [
                makeChoreInput({
                    id: 'chore-a',
                    assigneeIds: ['person-a'],
                    estimatedDurationSecs: 120,
                }),
                makeChoreInput({
                    id: 'chore-b',
                    assigneeIds: ['person-b'],
                    estimatedDurationSecs: 180,
                }),
            ];

            const result = planCountdowns(makeInput(chores));

            expect(result.timelines['person-a']?.slots).toHaveLength(1);
            expect(result.timelines['person-a'].slots[0].choreId).toBe('chore-a');
            expect(result.timelines['person-b']?.slots).toHaveLength(1);
            expect(result.timelines['person-b'].slots[0].choreId).toBe('chore-b');
        });
    });

    describe('sortOrder respected', () => {
        it('uses sortOrder for ordering within same deadline', () => {
            const chores = [
                makeChoreInput({
                    id: 'z-chore',
                    title: 'Z chore',
                    sortOrder: 2,
                    estimatedDurationSecs: 60,
                }),
                makeChoreInput({
                    id: 'a-chore',
                    title: 'A chore',
                    sortOrder: 1,
                    estimatedDurationSecs: 60,
                }),
            ];

            const result = planCountdowns(makeInput(chores));
            const slots = result.timelines['person-a'].slots;

            // sortOrder 1 (a-chore) should come first (earlier in timeline).
            expect(slots[0].choreId).toBe('a-chore');
            expect(slots[1].choreId).toBe('z-chore');
        });
    });

    describe('empty input', () => {
        it('returns empty timelines for no chores', () => {
            const result = planCountdowns(makeInput([]));
            expect(Object.keys(result.timelines)).toHaveLength(0);
        });
    });

    describe('warnings', () => {
        it('warns when chores are pushed before family day start', () => {
            // Create many long chores that overflow the morning window.
            const chores = Array.from({ length: 20 }, (_, i) =>
                makeChoreInput({
                    id: `chore-${i}`,
                    title: `Chore ${i}`,
                    estimatedDurationSecs: 1800, // 30 min each = 600 min total
                    sortOrder: i,
                    timing: { mode: 'before_time', time: '09:00' },
                }),
            );

            const result = planCountdowns(makeInput(chores));
            const timeline = result.timelines['person-a'];

            expect(timeline.warnings.length).toBeGreaterThan(0);
            expect(timeline.warnings[0].severity).toBe('warning');
        });
    });

    describe('before_marker with fallback time', () => {
        it('uses fallback time when marker has not fired', () => {
            const chore = makeChoreInput({
                id: 'before-breakfast',
                title: 'Before breakfast',
                estimatedDurationSecs: 300,
                timing: { mode: 'before_marker', markerKey: 'breakfast', event: 'completed', fallbackTime: '08:00' },
            });

            const result = planCountdowns(makeInput([chore]));
            const slot = result.timelines['person-a'].slots[0];

            // Deadline = breakfast default time (08:00 from preset) or fallback.
            // The resolver uses the marker's defaultTime (08:00 from defaults).
            expect(slot.countdownEndMs).toBe(localTimeToMs('08:00'));
        });

        it('uses actual marker time when marker has fired', () => {
            const chore = makeChoreInput({
                id: 'before-breakfast',
                title: 'Before breakfast',
                estimatedDurationSecs: 300,
                timing: { mode: 'before_marker', markerKey: 'breakfast', event: 'completed', fallbackTime: '08:00' },
            });

            const markerStatus = aMarker('2026-03-31', 'breakfast', { startedAt: '2026-03-31T07:45:00', completedAt: '2026-03-31T07:45:00' });

            const result = planCountdowns(
                makeInput([chore], { markers: [markerStatus] }),
            );
            const slot = result.timelines['person-a'].slots[0];

            // Should use the actual marker time (7:45).
            expect(slot.countdownEndMs).toBe(localTimeToMs('07:45'));
        });
    });
});
