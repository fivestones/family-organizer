import type { CountdownSettings } from '@family-organizer/shared-core';
import { v5 as uuidv5 } from 'uuid';
import { COUNTDOWN_DEADLINE_MODES, anchorChoreId, countdownDurationSecs, countdownTimingContext, offsetToTimestampMs, planCountdowns, type CountdownPlan, type CountdownPlanInput } from './countdown';
import { sortForDay, type TimingMode } from './timing';
import type { CountdownRun, CountdownRunStoppedReason, Day, RoutineOverrunPolicy } from './types';

// The countdown has two clocks (docs/countdown-redesign.md).
//
// The plan (countdown.ts) packs chores as late as their deadlines allow. It answers "where did I need to be by
// now?".
//
// The runner (this file) drives the ring. A step's timer is `stepStartedAt + durationSecs`, and nothing about it
// depends on the wall-clock schedule: start a 2pm chore at 10am and it still gets its own twelve minutes. The
// plan's slots are only the yardstick the runner is measured against.

const COUNTDOWN_RUN_NAMESPACE = '2f0c1d5e-7a64-4f0b-9d3c-5b8e61a4c7d2';

/** Timings whose start is a floor the runner must not cross. */
const GATED_MODES: ReadonlySet<TimingMode> = new Set<TimingMode>(['after_time', 'after_marker', 'after_chore', 'between_times', 'named_window']);

/**
 * Timings that name a part of the day rather than a moment to wait for. Starting a routine says it is time for it, so
 * its steps don't wait for theirs: a school morning begun at 6:45 runs, though the morning opens at 7:00. A step timed
 * "after" something still waits.
 */
const WINDOW_MODES: ReadonlySet<TimingMode> = new Set<TimingMode>(['between_times', 'named_window']);

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

/**
 * One run per person per family day, so its id is worked out rather than random: two devices starting the same
 * run make the same row instead of two.
 */
export function countdownRunId(familyMemberId: string, day: Day): string {
    const memberId = String(familyMemberId || '').trim();
    const date = String(day || '').trim();
    if (!memberId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error('A family member id and YYYY-MM-DD date are required for a countdown run');
    }
    return uuidv5(`${memberId}:${date}`, COUNTDOWN_RUN_NAMESPACE);
}

export function findCountdownRun(runs: readonly CountdownRun[], familyMemberId: string, day: Day): CountdownRun | null {
    return runs.find((run) => run.familyMemberId === familyMemberId && run.day === day) ?? null;
}

export function isCountdownRunLive(run: CountdownRun | null | undefined): run is CountdownRun {
    return run?.status === 'running' && !!run.currentChoreId;
}

/** A run still marked running on a family day that has ended. Any device that may write it sweeps it. */
export function isCountdownRunStale(run: CountdownRun | null | undefined, today: Day): boolean {
    return run?.status === 'running' && run.day < today;
}

function toMs(value?: string | null): number | null {
    if (!value) return null;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export interface RunnerStep {
    choreId: string;
    title: string;
    personId: string;
    timingMode: TimingMode;
    /** The step's own time. Null is an untimed step: no ring, advance on tap. */
    durationSecs: number | null;
    /** When it may begin, as a timestamp. Null means it waits on `waitingOnChoreId` and has no fallback time. */
    earliestStartMs: number | null;
    /** The chore this step follows, while that chore is still undone today. */
    waitingOnChoreId: string | null;
    waitingOnTitle: string | null;
    /** The deadline of a timing that has one, else null. */
    deadlineMs: number | null;
    /** The plan's latest-possible slot for this step, when it packed one. */
    plannedStartMs: number | null;
    plannedEndMs: number | null;
    /** When this person finished the step today, else null. */
    completedAtMs: number | null;
    isJoint: boolean;
}

export interface RunnerQueueOptions {
    personId: string;
    /**
     * A routine's chores in order. When given, only these chores are queued, in this order. The order supersedes
     * `after_chore` chaining between them, and a step may begin before the part of the day it is set for.
     */
    orderedChoreIds?: readonly string[] | null;
    /** Chores to leave out of the day's own queue: routine steps folded into their routine, which run from it. */
    excludeChoreIds?: Iterable<string> | null;
    /** A plan already worked out from the same input, to avoid packing twice. */
    plan?: CountdownPlan | null;
}

/**
 * Everything on one person's plate for the day, in the order the runner works through it. The day's own queue
 * follows the day list's order (late, then now, then still to come), so the countdown never disagrees with the
 * list beside it.
 */
export function buildRunnerQueue(input: CountdownPlanInput, options: RunnerQueueOptions): RunnerStep[] {
    const { personId } = options;
    const routineOrder = options.orderedChoreIds ? options.orderedChoreIds.map(String) : null;
    const routineChoreIds = new Set(routineOrder ?? []);
    const excludedChoreIds = new Set(routineOrder ? [] : Array.from(options.excludeChoreIds ?? []));
    const todaysChoresById = new Map(input.chores.map((chore) => [chore.id, chore]));

    const mine = input.chores.filter(
        (chore) => chore.assigneeIds.includes(personId) && (!routineOrder || routineChoreIds.has(chore.id)) && !excludedChoreIds.has(chore.id)
    );
    if (mine.length === 0) return [];

    const plan = options.plan ?? planCountdowns(input);
    const plannedSlots = new Map((plan.timelines[personId]?.slots ?? []).map((slot) => [slot.choreId, slot]));

    const context = countdownTimingContext(input);
    const dayStartMs = offsetToTimestampMs(0, input.date, input.schedule);
    const toTimestamp = (offset: number | null) => (offset == null ? null : offsetToTimestampMs(offset, input.date, input.schedule));

    // A chore with no place in the family's order sorts after every chore that has one.
    const sorted = sortForDay(
        mine.map((chore) => ({ ...chore, sortOrder: chore.sortOrder ?? Number.POSITIVE_INFINITY })),
        context
    );

    const steps = sorted.map(({ chore, timing }): RunnerStep => {
        const timingMode = chore.timing.mode;
        const planned = plannedSlots.get(chore.id);

        let earliestStartMs: number | null = dayStartMs;
        let waitingOnChoreId: string | null = null;

        if (timingMode === 'after_chore') {
            const anchorId = anchorChoreId(chore.timing);
            const anchor = anchorId ? todaysChoresById.get(anchorId) : undefined;
            const anchorIsDone = !!anchor && Object.keys(anchor.memberCompletions).length > 0;
            if (anchorId && routineChoreIds.has(anchorId)) {
                // Routine order already places this step after its anchor.
            } else if (anchor && !anchorIsDone) {
                waitingOnChoreId = anchor.id;
                earliestStartMs = toTimestamp(timing.startOffset);
            } else if (anchorIsDone) {
                earliestStartMs = toTimestamp(timing.startOffset) ?? dayStartMs;
            }
            // An anchor that is not due today can never be finished, so it holds nothing back.
        } else if (GATED_MODES.has(timingMode) && !(routineOrder && WINDOW_MODES.has(timingMode))) {
            earliestStartMs = toTimestamp(timing.startOffset) ?? dayStartMs;
        }

        return {
            choreId: chore.id,
            title: chore.title,
            personId,
            timingMode,
            durationSecs: countdownDurationSecs(chore),
            earliestStartMs,
            waitingOnChoreId,
            waitingOnTitle: waitingOnChoreId ? todaysChoresById.get(waitingOnChoreId)?.title ?? null : null,
            deadlineMs: COUNTDOWN_DEADLINE_MODES.has(timingMode) ? toTimestamp(timing.endOffset) : null,
            plannedStartMs: planned?.targetStartMs ?? null,
            plannedEndMs: planned?.targetEndMs ?? null,
            completedAtMs: toMs(chore.memberCompletions[personId]),
            isJoint: chore.isJoint,
        };
    });

    if (!routineOrder) return steps;

    const position = new Map(routineOrder.map((choreId, index) => [choreId, index]));
    return steps.sort((left, right) => (position.get(left.choreId) ?? 0) - (position.get(right.choreId) ?? 0));
}

export interface RunnerSelectionOptions {
    /** Chores to pass over: skipped steps, or the step being left. */
    excludeChoreIds?: Iterable<string>;
    /** Chores finished in the same transaction as this selection. The queue was built before that write, so they count as done here. */
    settledChoreIds?: Iterable<string>;
}

/** True while the step may not begin yet. */
export function isRunnerStepLocked(step: RunnerStep, nowMs: number, settledChoreIds?: Iterable<string>): boolean {
    if (step.waitingOnChoreId && settledChoreIds && new Set(settledChoreIds).has(step.waitingOnChoreId)) return false;
    return step.earliestStartMs == null || step.earliestStartMs > nowMs;
}

/**
 * The next step the runner may begin: the first unfinished step that may begin now. A step that may not is passed
 * over, not waited on, and because selection always starts from the top it comes back on the first advance after
 * it may.
 */
export function selectNextRunnerStep(queue: readonly RunnerStep[], nowMs: number, options: RunnerSelectionOptions = {}): RunnerStep | null {
    const excluded = new Set(options.excludeChoreIds ?? []);
    const settled = new Set(options.settledChoreIds ?? []);
    return (
        queue.find(
            (step) => step.completedAtMs == null && !excluded.has(step.choreId) && !settled.has(step.choreId) && !isRunnerStepLocked(step, nowMs, settled)
        ) ?? null
    );
}

// ---------------------------------------------------------------------------
// The runner's clock
// ---------------------------------------------------------------------------

export type RunnerClockState = 'untimed' | 'starting' | 'running' | 'overrun';

export interface RunnerClock {
    state: RunnerClockState;
    startMs: number;
    /** `stepStartedAt + duration + extensions`. Null for an untimed step. */
    endMs: number | null;
    /** Positive while time remains, negative once the step is counting up. */
    remainingMs: number | null;
    /** How far past its time the step is; 0 while within it. */
    overrunMs: number;
    /** 0 → 1 through the step's time. */
    progress: number;
}

export function runnerClock(run: CountdownRun | null | undefined, step: RunnerStep | null | undefined, nowMs: number): RunnerClock | null {
    if (!run || !step || run.currentChoreId !== step.choreId) return null;
    const startMs = toMs(run.stepStartedAt);
    if (startMs == null) return null;

    if (step.durationSecs == null) {
        return { state: 'untimed', startMs, endMs: null, remainingMs: null, overrunMs: 0, progress: 0 };
    }

    const budgetMs = (step.durationSecs + Math.max(0, run.stepExtensionSecs)) * 1000;
    const endMs = startMs + budgetMs;
    const remainingMs = endMs - Math.max(nowMs, startMs);
    const overrunMs = Math.max(0, nowMs - endMs);
    return {
        state: nowMs < startMs ? 'starting' : overrunMs > 0 ? 'overrun' : 'running',
        startMs,
        endMs,
        remainingMs: nowMs >= endMs ? endMs - nowMs : remainingMs,
        overrunMs,
        progress: budgetMs > 0 ? Math.max(0, Math.min(1, (nowMs - startMs) / budgetMs)) : 1,
    };
}

// ---------------------------------------------------------------------------
// Overrun and abandonment
// ---------------------------------------------------------------------------

export type RunnerOverrunPrompt = 'none' | 'still_working' | 'still_working_or_stop';

export interface RunnerOverrunStatus {
    prompt: RunnerOverrunPrompt;
    /** When the prompt became due; null while none is. */
    promptSinceMs: number | null;
    /** The prompt went unanswered past its grace: stop the run as `timeout`. */
    timedOut: boolean;
    /** A routine set to `advance` moves on: this step's time is up. */
    shouldAutoAdvance: boolean;
}

const NO_OVERRUN: RunnerOverrunStatus = { prompt: 'none', promptSinceMs: null, timedOut: false, shouldAutoAdvance: false };

/**
 * A step that reaches zero counts up and waits; nothing is marked or skipped. Telling a long chore from an
 * abandoned one needs both halves of the test, overdue and idle: a slow chore is overdue but someone is there, and
 * a long chore abandoned at minute one is idle but not overdue.
 */
export function runnerOverrunStatus(
    run: CountdownRun | null | undefined,
    step: RunnerStep | null | undefined,
    settings: CountdownSettings,
    nowMs: number,
    onStepOverrun: RoutineOverrunPolicy | null = 'wait'
): RunnerOverrunStatus {
    const clock = runnerClock(run, step, nowMs);
    if (!run || !step || !clock || clock.endMs == null || clock.overrunMs <= 0) return NO_OVERRUN;
    if (onStepOverrun === 'advance') return { ...NO_OVERRUN, shouldAutoAdvance: true };

    const thresholdMs = Math.max(settings.overrunPromptMinSecs, settings.overrunPromptFraction * (step.durationSecs ?? 0)) * 1000;
    const lastInteractionMs = toMs(run.lastInteractionAt) ?? clock.startMs;
    const promptSinceMs = Math.max(clock.endMs, lastInteractionMs) + thresholdMs;
    if (nowMs < promptSinceMs) return NO_OVERRUN;

    return {
        prompt: run.stepExtensionCount >= settings.overrunStopOfferAfterExtensions ? 'still_working_or_stop' : 'still_working',
        promptSinceMs,
        timedOut: nowMs >= promptSinceMs + settings.overrunPromptGraceSecs * 1000,
        shouldAutoAdvance: false,
    };
}

/**
 * Whether a live run has been left. It would have stopped by now, had the countdown been on a screen to stop it: its
 * step ran out, it asked whether anyone was there, and nobody answered.
 */
export function isRunAbandoned({ run, durationSecs }: { run: CountdownRun; durationSecs: number | null }, settings: CountdownSettings, nowMs: number): boolean {
    return runnerOverrunStatus(run, { choreId: run.currentChoreId, durationSecs } as RunnerStep, settings, nowMs).timedOut;
}

// ---------------------------------------------------------------------------
// Ahead or behind, and the deadline forecast
// ---------------------------------------------------------------------------

export interface RunnerProjectionEntry {
    choreId: string;
    title: string;
    projectedStartMs: number;
    projectedEndMs: number;
    deadlineMs: number | null;
    /** `deadline − projected end` in seconds; negative means the deadline is missed. */
    marginSecs: number | null;
}

export interface RunnerStanding {
    /**
     * Seconds ahead (+) or behind (−) of the plan's latest-possible schedule, measured on the first planned step
     * the current pace reaches. Null when nothing reachable is planned.
     */
    aheadSecs: number | null;
    /** Where the current pace puts every remaining step, in the order they would run. */
    projection: RunnerProjectionEntry[];
    /** The first deadline the current pace misses. */
    firstMiss: RunnerProjectionEntry | null;
    /** The deadline with the least room to spare. */
    tightest: RunnerProjectionEntry | null;
}

/**
 * Carry the current pace forward through the rest of the queue: the live step to its (possibly overrun) end, then
 * each remaining step in turn, waiting until one may begin when none may yet.
 */
export function runnerStanding(queue: readonly RunnerStep[], run: CountdownRun | null | undefined, settings: CountdownSettings, nowMs: number): RunnerStanding {
    const bufferMs = Math.max(0, settings.stackBufferSecs) * 1000;
    const skipped = new Set(run?.skippedChoreIds ?? []);
    const liveStep = isCountdownRunLive(run) ? queue.find((step) => step.choreId === run.currentChoreId) : undefined;
    const liveClock = runnerClock(run, liveStep, nowMs);

    const projection: RunnerProjectionEntry[] = [];
    let aheadSecs: number | null = null;
    let waitedAtGate = false;
    let cursorMs = nowMs;

    const project = (step: RunnerStep, startMs: number, endMs: number) => {
        projection.push({
            choreId: step.choreId,
            title: step.title,
            projectedStartMs: startMs,
            projectedEndMs: endMs,
            deadlineMs: step.deadlineMs,
            marginSecs: step.deadlineMs == null ? null : (step.deadlineMs - endMs) / 1000,
        });
        // Time spent waiting for a step to be allowed to begin is not the runner's to win or lose, so only steps
        // reached without waiting count toward ahead or behind.
        if (aheadSecs == null && !waitedAtGate && step.plannedEndMs != null) {
            aheadSecs = (step.plannedEndMs - endMs) / 1000;
        }
        cursorMs = endMs;
    };

    if (liveStep && liveClock && liveStep.completedAtMs == null) {
        project(liveStep, liveClock.startMs, Math.max(nowMs, liveClock.endMs ?? nowMs));
    }

    const pending = queue.filter((step) => step.completedAtMs == null && !skipped.has(step.choreId) && step.choreId !== liveStep?.choreId);

    while (pending.length > 0) {
        const readyMs = projection.length > 0 ? cursorMs + bufferMs : cursorMs;
        let index = pending.findIndex((step) => step.earliestStartMs != null && step.earliestStartMs <= readyMs);
        let startMs = readyMs;

        if (index === -1) {
            // None may begin yet: wait for the one that may soonest.
            let soonestMs = Infinity;
            pending.forEach((step, candidate) => {
                if (step.earliestStartMs != null && step.earliestStartMs < soonestMs) {
                    soonestMs = step.earliestStartMs;
                    index = candidate;
                }
            });
            if (index === -1) break; // Only steps waiting on an unfinished chore remain.
            startMs = soonestMs;
            waitedAtGate = true;
        }

        const [step] = pending.splice(index, 1);
        if (!step) break;
        project(step, startMs, startMs + (step.durationSecs ?? 0) * 1000);
    }

    const withDeadline = projection.filter((entry): entry is RunnerProjectionEntry & { marginSecs: number } => entry.marginSecs != null);
    return {
        aheadSecs,
        projection,
        firstMiss: withDeadline.find((entry) => entry.marginSecs < 0) ?? null,
        tightest: withDeadline.reduce<(RunnerProjectionEntry & { marginSecs: number }) | null>(
            (tightest, entry) => (!tightest || entry.marginSecs < tightest.marginSecs ? entry : tightest),
            null
        ),
    };
}

// ---------------------------------------------------------------------------
// What a countdown screen draws
// ---------------------------------------------------------------------------

export interface RunnerState {
    /** `running` while the run has a live step; otherwise `idle`. */
    phase: 'idle' | 'running';
    queue: readonly RunnerStep[];
    totalCount: number;
    completedCount: number;
    /** Every step in the queue is finished. */
    allDone: boolean;
    liveStep: RunnerStep | null;
    clock: RunnerClock | null;
    /** Idle: the step Start would begin. Running: the step after the live one. */
    nextStep: RunnerStep | null;
    /** Unfinished steps that may not begin yet. */
    lockedSteps: RunnerStep[];
    standing: RunnerStanding;
    overrun: RunnerOverrunStatus;
    /**
     * The live step was finished somewhere else (the day list, another device) or is no longer in the queue. A
     * device that may write the run should move it on.
     */
    needsAdvance: boolean;
}

export interface RunnerStateInput {
    queue: readonly RunnerStep[];
    run: CountdownRun | null | undefined;
    settings: CountdownSettings;
    nowMs: number;
    /** The live routine's overrun policy. The day's own queue always waits. */
    onStepOverrun?: RoutineOverrunPolicy | null;
}

export function resolveRunnerState(input: RunnerStateInput): RunnerState {
    const { queue, run, settings, nowMs } = input;
    const live = isCountdownRunLive(run);
    const liveStep = live ? queue.find((step) => step.choreId === run.currentChoreId) ?? null : null;
    const completedCount = queue.filter((step) => step.completedAtMs != null).length;

    return {
        phase: live ? 'running' : 'idle',
        queue,
        totalCount: queue.length,
        completedCount,
        allDone: queue.length > 0 && completedCount === queue.length,
        liveStep,
        clock: runnerClock(run, liveStep, nowMs),
        nextStep: selectNextRunnerStep(queue, nowMs, { excludeChoreIds: live ? [...run.skippedChoreIds, run.currentChoreId as string] : [] }),
        lockedSteps: queue.filter((step) => step.completedAtMs == null && step.choreId !== liveStep?.choreId && isRunnerStepLocked(step, nowMs)),
        standing: runnerStanding(queue, run, settings, nowMs),
        overrun: runnerOverrunStatus(run, liveStep, settings, nowMs, input.onStepOverrun ?? 'wait'),
        needsAdvance: live && (!liveStep || liveStep.completedAtMs != null),
    };
}

// ---------------------------------------------------------------------------
// Changes to a run. Each returns what to write to the run's row.
// ---------------------------------------------------------------------------

/** What a change writes to a run. Whose run it is and its day are fixed when it is made. */
export type CountdownRunChange = Partial<Omit<CountdownRun, 'id' | 'familyMemberId' | 'day'>>;

function stepChange(step: RunnerStep, stepStartedAt: string, nowIso: string): CountdownRunChange {
    return { currentChoreId: step.choreId, stepStartedAt, stepExtensionSecs: 0, stepExtensionCount: 0, lastInteractionAt: nowIso };
}

/** Begin a run on `step`, for the day's queue or for a routine. */
export function runStartChange(step: RunnerStep, nowMs: number, routineId: string | null = null): CountdownRunChange {
    const nowIso = new Date(nowMs).toISOString();
    return {
        routineId,
        status: 'running',
        ...stepChange(step, nowIso, nowIso),
        skippedChoreIds: [],
        startedAt: nowIso,
        stoppedAt: null,
        stoppedReason: null,
    };
}

/**
 * Stopping puts the rest of the queue back to its planned times and marks nothing done. A stop nobody pressed
 * means exactly what a pressed one does; only the reason differs.
 */
export function runStopChange(reason: CountdownRunStoppedReason, nowMs: number): CountdownRunChange {
    return { status: 'stopped', stoppedAt: new Date(nowMs).toISOString(), stoppedReason: reason };
}

export interface RunAdvanceOptions extends RunnerSelectionOptions {
    /** Leave the live step undone and move on (a routine set to `advance`). */
    skipCurrent?: boolean;
    /** Seconds before the next step's timer starts: the pause that celebrates the last one. */
    startDelaySecs?: number;
}

/** Move to the next step that may begin, or finish the run when there is none. */
export function runAdvanceChange(run: CountdownRun, queue: readonly RunnerStep[], nowMs: number, options: RunAdvanceOptions = {}): CountdownRunChange {
    const skipped = [...run.skippedChoreIds];
    if (options.skipCurrent && run.currentChoreId && !skipped.includes(run.currentChoreId)) skipped.push(run.currentChoreId);

    const next = selectNextRunnerStep(queue, nowMs, {
        excludeChoreIds: [...skipped, ...Array.from(options.excludeChoreIds ?? []), ...(run.currentChoreId ? [run.currentChoreId] : [])],
        settledChoreIds: options.settledChoreIds,
    });
    const skippedChange = options.skipCurrent ? { skippedChoreIds: skipped } : {};

    if (!next) return { ...runStopChange('finished', nowMs), ...skippedChange };

    const startsAt = new Date(nowMs + Math.max(0, options.startDelaySecs ?? 0) * 1000).toISOString();
    return { ...stepChange(next, startsAt, new Date(nowMs).toISOString()), ...skippedChange };
}

/** More time for the live step. A step already over its time gets the whole extension from now, so "+5 min" always leaves five minutes on the ring. */
export function runExtendChange(run: CountdownRun, step: RunnerStep, settings: CountdownSettings, nowMs: number): CountdownRunChange {
    const clock = runnerClock(run, step, nowMs);
    const alreadyOverSecs = Math.ceil((clock?.overrunMs ?? 0) / 1000);
    return {
        stepExtensionSecs: Math.max(0, run.stepExtensionSecs) + alreadyOverSecs + settings.stepExtensionSecs,
        stepExtensionCount: Math.max(0, run.stepExtensionCount) + 1,
        lastInteractionAt: new Date(nowMs).toISOString(),
    };
}

export function runTouchChange(nowMs: number): CountdownRunChange {
    return { lastInteractionAt: new Date(nowMs).toISOString() };
}

/** Taps come in bursts; a write a minute is enough to show someone is there. */
export function shouldRecordRunInteraction(run: CountdownRun | null | undefined, nowMs: number, minIntervalMs = 60_000): boolean {
    if (!isCountdownRunLive(run)) return false;
    const lastInteractionMs = toMs(run.lastInteractionAt);
    return lastInteractionMs == null || nowMs - lastInteractionMs >= minIntervalMs;
}
