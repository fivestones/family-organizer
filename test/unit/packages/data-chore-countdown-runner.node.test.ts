import { describe, expect, it } from 'vitest';
import { DEFAULT_COUNTDOWN_SETTINGS, getDefaultScheduleSettings, type CountdownSettings } from '@family-organizer/shared-core';
import {
    buildRunnerQueue,
    countdownChoresOn,
    countdownRunId,
    isCountdownRunStale,
    isRunnerStepLocked,
    resolveRunnerState,
    runAdvanceChange,
    runExtendChange,
    runnerClock,
    isRunAbandoned,
    runnerOverrunStatus,
    runnerStanding,
    runStartChange,
    runStopChange,
    selectNextRunnerStep,
    shouldRecordRunInteraction,
    type ChoreOnDay,
    type ChoreCompletion,
    type CountdownChore,
    type CountdownPlanInput,
    type CountdownRun,
    type RunnerStep,
} from '@family-organizer/data';
import { aChore, aCompletion } from '../../utils/chores';

// The same cases the old shared-core suite holds for the countdown's runner, over the data layer's own chores and
// runs.

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const TEST_DATE = new Date('2026-03-31T00:00:00Z');
const DATE_KEY = '2026-03-31';
const SCHEDULE = getDefaultScheduleSettings(); // dayBoundary = 03:00
const SETTINGS: CountdownSettings = { ...DEFAULT_COUNTDOWN_SETTINGS, stackBufferSecs: 0 };
const PERSON = 'person-a';

/** A countdown chore whose completions a case can add to. */
type TestChore = CountdownChore & { memberCompletions: Record<string, string> };

/** A local wall-clock time on the test day, as an absolute timestamp. */
function at(time: string): number {
    return new Date(`${DATE_KEY}T${time.length === 5 ? `${time}:00` : time}`).getTime();
}

function iso(time: string): string {
    return new Date(at(time)).toISOString();
}

function makeChore(overrides: Partial<TestChore> = {}): TestChore {
    return {
        id: overrides.id ?? 'chore-1',
        title: overrides.title ?? overrides.id ?? 'Test chore',
        estimatedDurationSecs: 'estimatedDurationSecs' in overrides ? overrides.estimatedDurationSecs! : 600,
        weight: overrides.weight ?? null,
        sortOrder: overrides.sortOrder ?? 0,
        isJoint: overrides.isJoint ?? false,
        assigneeIds: overrides.assigneeIds ?? [PERSON],
        timing: overrides.timing ?? { mode: 'anytime' },
        completedAt: null,
        memberCompletions: { ...(overrides.memberCompletions ?? {}) },
    };
}

function before(id: string, time: string, overrides: Partial<TestChore> = {}): TestChore {
    return makeChore({ id, timing: { mode: 'before_time', time }, ...overrides });
}

function after(id: string, time: string, overrides: Partial<TestChore> = {}): TestChore {
    return makeChore({ id, timing: { mode: 'after_time', time }, ...overrides });
}

function afterChore(id: string, sourceChoreId: string, overrides: Partial<TestChore> = {}): TestChore {
    return makeChore({ id, timing: { mode: 'after_chore', choreId: sourceChoreId, event: 'completed', fallbackTime: null }, ...overrides });
}

/** The chore itself, as every chore on the board is, for a chore timed against another. */
function toChore(chore: CountdownChore): ChoreOnDay {
    return aChore({ id: chore.id, title: chore.title, startDate: DATE_KEY, timing: chore.timing, sortOrder: chore.sortOrder ?? 0, assigneeIds: chore.assigneeIds });
}

function toCompletions(chores: CountdownChore[]): ChoreCompletion[] {
    return chores.flatMap((chore) => Object.entries(chore.memberCompletions).map(([memberId, completedAt]) => aCompletion(chore.id, memberId, DATE_KEY, { completedAt })));
}

function makeInput(chores: CountdownChore[], now = '10:00'): CountdownPlanInput {
    return {
        chores,
        markers: [],
        allChores: chores.map(toChore),
        completions: toCompletions(chores),
        countdownSettings: SETTINGS,
        schedule: SCHEDULE,
        now: new Date(at(now)),
        date: TEST_DATE,
    };
}

function queueFor(chores: CountdownChore[], now = '10:00', orderedChoreIds?: string[]): RunnerStep[] {
    return buildRunnerQueue(makeInput(chores, now), { personId: PERSON, orderedChoreIds });
}

function makeRun(overrides: Partial<CountdownRun> = {}): CountdownRun {
    return {
        id: 'run-1',
        familyMemberId: PERSON,
        day: DATE_KEY,
        routineId: null,
        status: 'running',
        currentChoreId: 'chore-1',
        skippedChoreIds: [],
        startedAt: iso('10:00'),
        stepStartedAt: iso('10:00'),
        stepExtensionSecs: 0,
        stepExtensionCount: 0,
        lastInteractionAt: iso('10:00'),
        stoppedAt: null,
        stoppedReason: null,
        ...overrides,
    };
}

function ids(steps: Array<{ choreId: string }>): string[] {
    return steps.map((step) => step.choreId);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('the countdown runner', () => {
    describe('the run record', () => {
        it('derives one id per member per family day', () => {
            expect(countdownRunId(PERSON, DATE_KEY)).toBe(countdownRunId(PERSON, DATE_KEY));
            expect(countdownRunId(PERSON, DATE_KEY)).not.toBe(countdownRunId('person-b', DATE_KEY));
            expect(countdownRunId(PERSON, DATE_KEY)).not.toBe(countdownRunId(PERSON, '2026-04-01'));
        });

        it('refuses to derive an id without a member and a date key', () => {
            expect(() => countdownRunId('', DATE_KEY)).toThrow();
            expect(() => countdownRunId(PERSON, 'today')).toThrow();
        });

        it('treats a run left running on an earlier family day as stale', () => {
            expect(isCountdownRunStale(makeRun({ day: '2026-03-30' }), DATE_KEY)).toBe(true);
            expect(isCountdownRunStale(makeRun(), DATE_KEY)).toBe(false);
            expect(isCountdownRunStale(makeRun({ day: '2026-03-30', status: 'stopped' }), DATE_KEY)).toBe(false);
        });
    });

    describe('a day\'s chores, as the countdown takes them', () => {
        const chore = (overrides: Partial<ChoreOnDay> = {}) => aChore({ id: 'c1', title: 'Chore', startDate: DATE_KEY, rrule: null, assigneeIds: [PERSON, 'person-b'], ...overrides });

        it('includes anytime and untimed chores, which the plan cannot pack', () => {
            const inputs = countdownChoresOn([chore({ id: 'vitamins' })], [], TEST_DATE);
            expect(inputs).toHaveLength(1);
            expect(inputs[0]).toMatchObject({ id: 'vitamins', timing: { mode: 'anytime' }, estimatedDurationSecs: null });
        });

        it('leaves out chores that are not due on the date', () => {
            expect(countdownChoresOn([chore({ startDate: '2026-04-02' })], [], TEST_DATE)).toEqual([]);
        });

        it('records who finished the chore today and ignores other days', () => {
            const inputs = countdownChoresOn(
                [chore()],
                [
                    aCompletion('c1', PERSON, DATE_KEY, { completedAt: iso('09:00') }),
                    aCompletion('c1', 'person-b', '2026-03-30', { completedAt: iso('09:00') }),
                    aCompletion('c1', 'person-b', DATE_KEY, { completedAt: null }),
                ],
                TEST_DATE
            );
            expect(inputs[0]?.memberCompletions).toEqual({ [PERSON]: iso('09:00') });
        });

        it('takes a claimed up-for-grabs chore off everyone else for the day', () => {
            const inputs = countdownChoresOn([chore({ isUpForGrabs: true })], [aCompletion('c1', 'person-b', DATE_KEY, { completedAt: iso('09:00') })], TEST_DATE);
            expect(inputs[0]?.assigneeIds).toEqual(['person-b']);
        });
    });

    describe('the queue', () => {
        it('queues every chore on the plate, timed or not', () => {
            const queue = queueFor([
                before('dishes', '14:00'),
                makeChore({ id: 'vitamins', estimatedDurationSecs: null }),
                makeChore({ id: 'tidy', estimatedDurationSecs: null, weight: 3 }),
            ]);

            expect(ids(queue).sort()).toEqual(['dishes', 'tidy', 'vitamins']);
            expect(queue.find((step) => step.choreId === 'vitamins')!.durationSecs).toBeNull();
            expect(queue.find((step) => step.choreId === 'tidy')!.durationSecs).toBe(180);
        });

        it('queues only the chores assigned to that person', () => {
            const queue = queueFor([before('mine', '14:00'), before('theirs', '14:00', { assigneeIds: ['person-b'] })]);
            expect(ids(queue)).toEqual(['mine']);
        });

        it('follows the day list order: earlier deadlines first', () => {
            const queue = queueFor([before('five', '17:00'), before('two', '14:00'), before('four', '16:00'), before('three', '15:00')]);
            expect(ids(queue)).toEqual(['two', 'three', 'four', 'five']);
        });

        it('carries the planner slot as the yardstick, not as the timer', () => {
            const [step] = queueFor([before('dishes', '14:00', { estimatedDurationSecs: 720 })]);
            expect(step.durationSecs).toBe(720);
            expect(step.plannedStartMs).toBe(at('13:48'));
            expect(step.plannedEndMs).toBe(at('14:00'));
            expect(step.deadlineMs).toBe(at('14:00'));
        });

        it('leaves folded routine steps out of the day queue, but not out of their routine', () => {
            const input = makeInput([before('teeth', '09:00'), before('dishes', '14:00')], '06:00');

            expect(ids(buildRunnerQueue(input, { personId: PERSON, excludeChoreIds: ['teeth'] }))).toEqual(['dishes']);
            expect(
                ids(buildRunnerQueue(input, { personId: PERSON, orderedChoreIds: ['teeth'], excludeChoreIds: ['teeth'] })),
            ).toEqual(['teeth']);
        });

        it('follows a routine’s own order and leaves everything else out', () => {
            const queue = queueFor(
                [before('teeth', '09:00'), before('dress', '08:00'), before('unrelated', '07:00')],
                '06:00',
                ['teeth', 'dress'],
            );
            expect(ids(queue)).toEqual(['teeth', 'dress']);
        });
    });

    describe('the earliest-allowed gate', () => {
        const DAY_START = at('03:00');

        it('lets before_* and anytime chores start from the beginning of the day', () => {
            const queue = queueFor([
                before('before-time', '14:00'),
                makeChore({ id: 'anytime' }),
                makeChore({ id: 'before-marker', timing: { mode: 'before_marker', markerKey: 'dinner', event: 'completed', fallbackTime: null } }),
            ]);
            for (const step of queue) {
                expect(step.earliestStartMs, step.choreId).toBe(DAY_START);
                expect(isRunnerStepLocked(step, at('10:00')), step.choreId).toBe(false);
            }
        });

        it('holds after_time and after_marker chores until their anchor', () => {
            const queue = queueFor([
                after('after-time', '16:00'),
                makeChore({ id: 'after-marker', timing: { mode: 'after_marker', markerKey: 'dinner', event: 'completed', fallbackTime: null } }),
            ]);
            const afterTime = queue.find((step) => step.choreId === 'after-time')!;
            const afterMarker = queue.find((step) => step.choreId === 'after-marker')!;

            expect(afterTime.earliestStartMs).toBe(at('16:00'));
            expect(afterMarker.earliestStartMs).toBe(at('18:30')); // Dinner's default time
            expect(isRunnerStepLocked(afterTime, at('15:59'))).toBe(true);
            expect(isRunnerStepLocked(afterTime, at('16:00'))).toBe(false);
            // A start-driven chore has no hard deadline to miss.
            expect(afterTime.deadlineMs).toBeNull();
        });

        it('holds window chores until the window opens', () => {
            const queue = queueFor([
                makeChore({ id: 'between', timing: { mode: 'between_times', startTime: '14:00', endTime: '15:00' } }),
                makeChore({ id: 'evening', timing: { mode: 'named_window', windowKey: 'evening' } }),
            ]);
            const between = queue.find((step) => step.choreId === 'between')!;
            const evening = queue.find((step) => step.choreId === 'evening')!;

            expect(between.earliestStartMs).toBe(at('14:00'));
            expect(between.deadlineMs).toBe(at('15:00'));
            expect(evening.earliestStartMs).toBe(at('17:00'));
            expect(evening.deadlineMs).toBe(at('21:00'));
        });

        it('holds an after_chore step until the chore it follows is done', () => {
            const waiting = queueFor([before('dishes', '14:00'), afterChore('sweep', 'dishes')]);
            const sweep = waiting.find((step) => step.choreId === 'sweep')!;
            expect(sweep.earliestStartMs).toBeNull();
            expect(sweep.waitingOnChoreId).toBe('dishes');
            expect(sweep.waitingOnTitle).toBe('dishes');
            expect(isRunnerStepLocked(sweep, at('23:00'))).toBe(true);

            const released = queueFor([
                before('dishes', '14:00', { memberCompletions: { [PERSON]: iso('10:05') } }),
                afterChore('sweep', 'dishes'),
            ]);
            const releasedSweep = released.find((step) => step.choreId === 'sweep')!;
            expect(releasedSweep.waitingOnChoreId).toBeNull();
            expect(isRunnerStepLocked(releasedSweep, at('10:05'))).toBe(false);
        });

        it('opens an after_chore step at its fallback time even if the anchor is undone', () => {
            const queue = queueFor([
                before('dishes', '14:00'),
                makeChore({ id: 'sweep', timing: { mode: 'after_chore', choreId: 'dishes', event: 'completed', fallbackTime: '16:00' } }),
            ]);
            const sweep = queue.find((step) => step.choreId === 'sweep')!;
            expect(sweep.earliestStartMs).toBe(at('16:00'));
            expect(sweep.waitingOnChoreId).toBe('dishes');
        });

        it('does not gate on an anchor that is not due today', () => {
            const [sweep] = queueFor([afterChore('sweep', 'not-today')]);
            expect(sweep.waitingOnChoreId).toBeNull();
            expect(isRunnerStepLocked(sweep, at('10:00'))).toBe(false);
        });

        it('lets a routine begin a step before the part of the day it is set for, with its deadline kept', () => {
            const chores = [
                makeChore({ id: 'teeth', timing: { mode: 'named_window', windowKey: 'morning' } }),
                makeChore({ id: 'bag', timing: { mode: 'between_times', startTime: '07:15', endTime: '07:45' } }),
            ];
            const routine = queueFor(chores, '06:45', ['teeth', 'bag']);
            expect(routine.map((step) => step.earliestStartMs)).toEqual([DAY_START, DAY_START]);
            expect(routine.map((step) => step.deadlineMs)).toEqual([at('11:00'), at('07:45')]);
            expect(selectNextRunnerStep(routine, at('06:45'))?.choreId).toBe('teeth');
            // The forecast runs them back to back too, rather than waiting for 7:00.
            expect(runnerStanding(routine, null, SETTINGS, at('06:45')).projection.map((entry) => entry.projectedStartMs)).toEqual([at('06:45'), at('06:55')]);

            // By themselves, in the day's own queue, the same chores wait.
            const day = queueFor(chores, '06:45');
            expect(day.map((step) => [step.choreId, step.earliestStartMs])).toEqual([
                ['teeth', at('07:00')],
                ['bag', at('07:15')],
            ]);
            expect(selectNextRunnerStep(day, at('06:45'))).toBeNull();
        });

        it('still holds a routine’s step that is timed after something', () => {
            const chores = [
                after('pill', '08:00'),
                makeChore({ id: 'tidy', timing: { mode: 'after_marker', markerKey: 'dinner', event: 'completed', fallbackTime: null } }),
                afterChore('sweep', 'dishes'),
                before('dishes', '14:00'),
            ];
            const routine = queueFor(chores, '06:45', ['pill', 'tidy', 'sweep']);
            expect(routine.map((step) => step.earliestStartMs)).toEqual([at('08:00'), at('18:30'), null]);
            expect(selectNextRunnerStep(routine, at('06:45'))).toBeNull();
        });

        it('lets routine order supersede after_chore chaining inside the routine', () => {
            const queue = queueFor([before('dishes', '14:00'), afterChore('sweep', 'dishes')], '10:00', ['sweep', 'dishes']);
            expect(ids(queue)).toEqual(['sweep', 'dishes']);
            expect(isRunnerStepLocked(queue[0], at('10:00'))).toBe(false);
        });
    });

    describe('choosing the next step', () => {
        it('works ahead through an afternoon of chores from the morning', () => {
            const chores = [before('two', '14:00'), before('three', '15:00'), before('four', '16:00'), before('five', '17:00')];
            expect(selectNextRunnerStep(queueFor(chores), at('10:00'))?.choreId).toBe('two');

            chores[0].memberCompletions[PERSON] = iso('10:08');
            expect(selectNextRunnerStep(queueFor(chores, '10:08'), at('10:08'))?.choreId).toBe('three');
        });

        it('skips a gated step and resurfaces it once it unlocks', () => {
            const chores = [
                makeChore({ id: 'gated', timing: { mode: 'between_times', startTime: '11:00', endTime: '12:00' } }),
                before('later', '15:00'),
                before('latest', '17:00'),
            ];

            expect(selectNextRunnerStep(queueFor(chores, '10:00'), at('10:00'))?.choreId).toBe('later');
            expect(selectNextRunnerStep(queueFor(chores, '11:00'), at('11:00'))?.choreId).toBe('gated');
        });

        it('returns nothing when every remaining step is still gated', () => {
            expect(selectNextRunnerStep(queueFor([after('evening', '16:00')]), at('10:00'))).toBeNull();
        });

        it('treats a chore finished in the same transaction as done', () => {
            const queue = queueFor([before('dishes', '14:00'), afterChore('sweep', 'dishes')]);
            expect(selectNextRunnerStep(queue, at('10:00'), { settledChoreIds: ['dishes'] })?.choreId).toBe('sweep');
        });
    });

    describe('the runner clock', () => {
        const [dishes] = queueFor([before('dishes', '14:00', { estimatedDurationSecs: 720 })]);
        const run = makeRun({ currentChoreId: 'dishes' });

        it('counts down the step’s own duration, not the time until its slot', () => {
            const clock = runnerClock(run, dishes, at('10:00'))!;
            expect(clock.state).toBe('running');
            expect(clock.remainingMs).toBe(720_000);
            expect(clock.endMs).toBe(at('10:12'));
            expect(runnerClock(run, dishes, at('10:06'))!.progress).toBeCloseTo(0.5);
        });

        it('counts up once the step passes zero', () => {
            const clock = runnerClock(run, dishes, at('10:15'))!;
            expect(clock.state).toBe('overrun');
            expect(clock.remainingMs).toBe(-180_000);
            expect(clock.overrunMs).toBe(180_000);
            expect(clock.progress).toBe(1);
        });

        it('adds granted extensions to the budget', () => {
            const clock = runnerClock({ ...run, stepExtensionSecs: 300 }, dishes, at('10:15'))!;
            expect(clock.state).toBe('running');
            expect(clock.remainingMs).toBe(120_000);
        });

        it('has no ring for an untimed step', () => {
            const [vitamins] = queueFor([makeChore({ id: 'vitamins', estimatedDurationSecs: null })]);
            const clock = runnerClock(makeRun({ currentChoreId: 'vitamins' }), vitamins, at('11:00'))!;
            expect(clock).toMatchObject({ state: 'untimed', endMs: null, remainingMs: null, overrunMs: 0 });
        });

        it('holds at a full budget until a delayed start arrives', () => {
            const clock = runnerClock({ ...run, stepStartedAt: iso('10:00:30') }, dishes, at('10:00'))!;
            expect(clock.state).toBe('starting');
            expect(clock.remainingMs).toBe(720_000);
            expect(clock.progress).toBe(0);
        });

        it('has no clock when the run is on a different step', () => {
            expect(runnerClock(makeRun({ currentChoreId: 'other' }), dishes, at('10:00'))).toBeNull();
        });
    });

    describe('overrun and abandonment', () => {
        // A two-minute step: the prompt threshold is max(5 min, 50% of 2 min) = 5 min.
        const [teeth] = queueFor([before('teeth', '14:00', { estimatedDurationSecs: 120 })]);
        const run = makeRun({ currentChoreId: 'teeth' });
        const status = (time: string, overrides: Partial<CountdownRun> = {}) =>
            runnerOverrunStatus({ ...run, ...overrides }, teeth, SETTINGS, at(time));

        it('stays quiet while the step is within its budget', () => {
            expect(status('10:01').prompt).toBe('none');
        });

        it('waits past zero without prompting until the threshold', () => {
            expect(status('10:06:59')).toMatchObject({ prompt: 'none', timedOut: false, shouldAutoAdvance: false });
        });

        it('asks whether you are still working once overdue and untouched', () => {
            expect(status('10:07')).toMatchObject({ prompt: 'still_working', promptSinceMs: at('10:07'), timedOut: false });
        });

        it('uses half the step’s duration when that is longer than the minimum', () => {
            const [long] = queueFor([before('long', '14:00', { estimatedDurationSecs: 1800 })]);
            const longRun = makeRun({ currentChoreId: 'long' });
            // 30 min step: threshold is 15 min, so the prompt is due at 10:45.
            expect(runnerOverrunStatus(longRun, long, SETTINGS, at('10:44')).prompt).toBe('none');
            expect(runnerOverrunStatus(longRun, long, SETTINGS, at('10:45')).prompt).toBe('still_working');
        });

        it('does not prompt someone who is overdue but present', () => {
            // A tap on any device at 10:06 proves someone is there.
            expect(status('10:07', { lastInteractionAt: iso('10:06') }).prompt).toBe('none');
            expect(status('10:11', { lastInteractionAt: iso('10:06') }).prompt).toBe('still_working');
        });

        it('does not prompt an idle run that is not yet overdue', () => {
            const [long] = queueFor([before('long', '14:00', { estimatedDurationSecs: 2700 })]);
            const abandoned = makeRun({ currentChoreId: 'long' });
            // A 45-minute chore abandoned at minute one: idle for half an hour, but still within budget.
            expect(runnerOverrunStatus(abandoned, long, SETTINGS, at('10:30')).prompt).toBe('none');
        });

        it('stops the run when the prompt goes unanswered for the grace period', () => {
            expect(status('10:16:59').timedOut).toBe(false);
            expect(status('10:17').timedOut).toBe(true);
        });

        it('knows a run nobody is at from its step alone, and never gives up one that is timed for longer or not at all', () => {
            const abandoned = (time: string, durationSecs: number | null = 120) => isRunAbandoned({ run, durationSecs }, SETTINGS, at(time));
            expect(abandoned('10:16:59')).toBe(false);
            expect(abandoned('10:17')).toBe(true);
            expect(abandoned('10:29', 1800)).toBe(false);
            expect(abandoned('20:00', null)).toBe(false);
        });

        it('offers to stop the run after repeated extensions on one step', () => {
            const extended = { stepExtensionCount: 2, stepExtensionSecs: 600, lastInteractionAt: iso('10:07') };
            // Budget is now 12 minutes, so the prompt is due again at 10:17.
            expect(status('10:16', extended).prompt).toBe('none');
            expect(status('10:17', extended).prompt).toBe('still_working_or_stop');
        });

        it('never prompts on an untimed step', () => {
            const [vitamins] = queueFor([makeChore({ id: 'vitamins', estimatedDurationSecs: null })]);
            const untimedRun = makeRun({ currentChoreId: 'vitamins' });
            expect(runnerOverrunStatus(untimedRun, vitamins, SETTINGS, at('20:00')).prompt).toBe('none');
        });

        it('moves a routine set to advance on as soon as the step’s time is up', () => {
            expect(runnerOverrunStatus(run, teeth, SETTINGS, at('10:01'), 'advance').shouldAutoAdvance).toBe(false);
            expect(runnerOverrunStatus(run, teeth, SETTINGS, at('10:02:01'), 'advance')).toMatchObject({
                prompt: 'none',
                shouldAutoAdvance: true,
            });
        });
    });

    describe('ahead/behind and the deadline forecast', () => {
        const afternoon = () => [
            before('two', '14:00'),
            before('three', '15:00'),
            before('four', '16:00'),
            before('five', '17:00'),
        ];

        it('reads hours ahead when an afternoon chore is started in the morning', () => {
            const standing = runnerStanding(queueFor(afternoon()), makeRun({ currentChoreId: 'two' }), SETTINGS, at('10:00'));
            // Planned to end at 14:00; at this pace it ends at 10:10.
            expect(standing.aheadSecs).toBe((3 * 60 + 50) * 60);
            expect(ids(standing.projection)).toEqual(['two', 'three', 'four', 'five']);
            expect(standing.projection[3].projectedEndMs).toBe(at('10:40'));
            expect(standing.firstMiss).toBeNull();
            expect(standing.tightest?.choreId).toBe('two');
        });

        it('folds an overrun into the figure in real time', () => {
            const queue = queueFor(afternoon(), '13:55');
            const run = makeRun({ currentChoreId: 'two', stepStartedAt: iso('13:45') });
            // The ten-minute step should have ended at 13:55.
            expect(runnerStanding(queue, run, SETTINGS, at('13:55')).aheadSecs).toBe(300);
            expect(runnerStanding(queue, run, SETTINGS, at('14:03')).aheadSecs).toBe(-180);
        });

        it('forecasts the first hard deadline the current pace will miss', () => {
            const chores = [before('homework', '17:00', { estimatedDurationSecs: 3600 }), before('dishes', '17:30', { estimatedDurationSecs: 1800 })];
            const queue = queueFor(chores, '16:30');
            const standing = runnerStanding(queue, makeRun({ currentChoreId: 'homework', stepStartedAt: iso('16:30') }), SETTINGS, at('16:30'));

            expect(standing.firstMiss).toMatchObject({ choreId: 'homework', marginSecs: -1800 });
            expect(standing.projection[1]).toMatchObject({ choreId: 'dishes', projectedEndMs: at('18:00'), marginSecs: -1800 });
            expect(standing.aheadSecs).toBe(-1800); // Planned to end at 17:00; at this pace it ends at 17:30.
        });

        it('puts the stack buffer between projected steps', () => {
            const buffered = { ...SETTINGS, stackBufferSecs: 30 };
            const input = { ...makeInput(afternoon()), countdownSettings: buffered };
            const queue = buildRunnerQueue(input, { personId: PERSON });
            const standing = runnerStanding(queue, makeRun({ currentChoreId: 'two' }), buffered, at('10:00'));
            expect(standing.projection[1].projectedStartMs).toBe(at('10:10:30'));
        });

        it('projects from now when no run is live', () => {
            const standing = runnerStanding(queueFor(afternoon()), null, SETTINGS, at('10:00'));
            expect(standing.projection[0]).toMatchObject({ choreId: 'two', projectedStartMs: at('10:00'), projectedEndMs: at('10:10') });
        });

        it('waits at a gate without counting the wait as ahead or behind', () => {
            const queue = queueFor([after('evening', '16:00'), makeChore({ id: 'vitamins', estimatedDurationSecs: null })]);
            const standing = runnerStanding(queue, makeRun({ currentChoreId: 'vitamins' }), SETTINGS, at('10:00'));

            expect(ids(standing.projection)).toEqual(['vitamins', 'evening']);
            expect(standing.projection[1].projectedStartMs).toBe(at('16:00'));
            expect(standing.aheadSecs).toBeNull();
        });

        it('leaves out steps that wait on a chore nobody has finished', () => {
            const queue = queueFor([afterChore('sweep', 'dishes'), before('dishes', '14:00', { assigneeIds: ['person-b'] })]);
            expect(runnerStanding(queue, null, SETTINGS, at('10:00')).projection).toEqual([]);
        });

        it('leaves finished and skipped steps out of the projection', () => {
            const chores = afternoon();
            chores[0].memberCompletions[PERSON] = iso('09:30');
            const run = makeRun({ currentChoreId: 'three', skippedChoreIds: ['four'] });
            expect(ids(runnerStanding(queueFor(chores), run, SETTINGS, at('10:00')).projection)).toEqual(['three', 'five']);
        });
    });

    describe('transitions', () => {
        const chores = () => [before('two', '14:00'), before('three', '15:00'), after('evening', '16:00')];

        it('starts a run on a step with a fresh timer', () => {
            const [two] = queueFor(chores());

            expect(runStartChange(two!, at('10:00'))).toEqual({
                routineId: null,
                status: 'running',
                currentChoreId: 'two',
                stepStartedAt: iso('10:00'),
                stepExtensionSecs: 0,
                stepExtensionCount: 0,
                skippedChoreIds: [],
                lastInteractionAt: iso('10:00'),
                startedAt: iso('10:00'),
                stoppedAt: null,
                stoppedReason: null,
            });
        });

        it('names the routine a run is started on, and never whose run it is or its day', () => {
            const [two] = queueFor(chores());
            const change = runStartChange(two!, at('10:00'), 'morning');
            expect(change.routineId).toBe('morning');
            expect(change).not.toHaveProperty('familyMemberId');
            expect(change).not.toHaveProperty('day');
        });

        it('advances to the next open step and resets the extension state', () => {
            const run = makeRun({ currentChoreId: 'two', stepExtensionSecs: 300, stepExtensionCount: 1 });
            const patch = runAdvanceChange(run, queueFor(chores()), at('10:08'), { settledChoreIds: ['two'] });

            expect(patch).toEqual({
                currentChoreId: 'three',
                stepStartedAt: iso('10:08'),
                stepExtensionSecs: 0,
                stepExtensionCount: 0,
                lastInteractionAt: iso('10:08'),
            });
        });

        it('delays the next step’s timer by the celebration pause', () => {
            const patch = runAdvanceChange(makeRun({ currentChoreId: 'two' }), queueFor(chores()), at('10:08'), {
                settledChoreIds: ['two'],
                startDelaySecs: 30,
            });
            expect(patch.stepStartedAt).toBe(iso('10:08:30'));
            expect(patch.lastInteractionAt).toBe(iso('10:08'));
        });

        it('finishes the run when only gated steps are left', () => {
            const run = makeRun({ currentChoreId: 'three' });
            const queue = queueFor([before('three', '15:00'), after('evening', '16:00')]);
            const patch = runAdvanceChange(run, queue, at('10:20'), { settledChoreIds: ['three'] });

            expect(patch).toEqual({ status: 'stopped', stoppedAt: iso('10:20'), stoppedReason: 'finished' });
        });

        it('skips the live step for a routine set to advance, and does not return to it', () => {
            const queue = queueFor(chores());
            const skipped = runAdvanceChange(makeRun({ currentChoreId: 'two' }), queue, at('10:10'), { skipCurrent: true });
            expect(skipped).toMatchObject({ currentChoreId: 'three', skippedChoreIds: ['two'] });

            const afterSkip = makeRun({ currentChoreId: 'three', skippedChoreIds: ['two'] });
            const finished = runAdvanceChange(afterSkip, queue, at('10:20'), { settledChoreIds: ['three'] });
            expect(finished.stoppedReason).toBe('finished');
        });

        it('stops without clearing the step the run ended on', () => {
            const patch = runStopChange('timeout', at('10:30'));
            expect(patch).toEqual({ status: 'stopped', stoppedAt: iso('10:30'), stoppedReason: 'timeout' });
            expect(patch).not.toHaveProperty('currentChoreId');
        });

        it('adds five minutes to a step that still has time', () => {
            const [two] = queueFor(chores());
            const patch = runExtendChange(makeRun({ currentChoreId: 'two' }), two, SETTINGS, at('10:04'));
            expect(patch).toEqual({ stepExtensionSecs: 300, stepExtensionCount: 1, lastInteractionAt: iso('10:04') });
        });

        it('gives an overrun step the full five minutes from now', () => {
            const [two] = queueFor(chores());
            const run = makeRun({ currentChoreId: 'two' });
            const extended = { ...run, ...runExtendChange(run, two, SETTINGS, at('10:13')) };

            expect(extended.stepExtensionCount).toBe(1);
            expect(runnerClock(extended, two, at('10:13'))!.remainingMs).toBe(300_000);
        });

        it('records at most one interaction a minute, and only on a live run', () => {
            const run = makeRun({ lastInteractionAt: iso('10:00') });
            expect(shouldRecordRunInteraction(run, at('10:00:30'))).toBe(false);
            expect(shouldRecordRunInteraction(run, at('10:01'))).toBe(true);
            expect(shouldRecordRunInteraction({ ...run, status: 'stopped' }, at('10:05'))).toBe(false);
            expect(shouldRecordRunInteraction(null, at('10:05'))).toBe(false);
        });
    });

    describe('the resolved state', () => {
        const chores = () => [before('two', '14:00'), before('three', '15:00'), after('evening', '16:00')];
        const resolve = (run: CountdownRun | null, source = chores(), now = '10:00') =>
            resolveRunnerState({ queue: queueFor(source, now), run, settings: SETTINGS, nowMs: at(now) });

        it('is idle with the first open step ready to start', () => {
            const state = resolve(null);
            expect(state).toMatchObject({ phase: 'idle', liveStep: null, clock: null, totalCount: 3, completedCount: 0 });
            expect(state.nextStep?.choreId).toBe('two');
            expect(ids(state.lockedSteps)).toEqual(['evening']);
        });

        it('runs the live step and previews the one after it', () => {
            const state = resolve(makeRun({ currentChoreId: 'two' }));
            expect(state.phase).toBe('running');
            expect(state.liveStep?.choreId).toBe('two');
            expect(state.clock?.remainingMs).toBe(600_000);
            expect(state.nextStep?.choreId).toBe('three');
            expect(state.needsAdvance).toBe(false);
        });

        it('goes back to idle once the run is stopped', () => {
            const state = resolve(makeRun({ currentChoreId: 'two', status: 'stopped', stoppedReason: 'user' }));
            expect(state.phase).toBe('idle');
            expect(state.nextStep?.choreId).toBe('two');
        });

        it('asks to be advanced when the live step was finished somewhere else', () => {
            const source = chores();
            source[0].memberCompletions[PERSON] = iso('10:05');
            expect(resolve(makeRun({ currentChoreId: 'two' }), source, '10:05').needsAdvance).toBe(true);
        });

        it('asks to be advanced when the live step has left the queue', () => {
            expect(resolve(makeRun({ currentChoreId: 'deleted' })).needsAdvance).toBe(true);
        });

        it('knows when everything is done', () => {
            const source = [before('two', '14:00', { memberCompletions: { [PERSON]: iso('09:00') } })];
            expect(resolve(null, source)).toMatchObject({ allDone: true, nextStep: null, completedCount: 1 });
        });
    });
});
