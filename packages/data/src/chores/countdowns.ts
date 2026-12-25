import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CountdownSettings, SharedScheduleSettings } from '@family-organizer/shared-core';
import { useFamilyMembers } from '../family/hooks';
import type { FamilyMember } from '../family/types';
import { useSetting } from '../settings/hooks';
import { countdownChoresOn, planCountdowns, type CountdownPlanInput } from './countdown';
import { dayToDate } from './family-day';
import { choresInRoutines, isHiddenFromDayList, sortRoutines } from './routines';
import {
    buildRunnerQueue,
    findCountdownRun,
    isCountdownRunLive,
    isCountdownRunStale,
    resolveRunnerState,
    runAdvanceChange,
    runExtendChange,
    runStartChange,
    runStopChange,
    runTouchChange,
    selectNextRunnerStep,
    shouldRecordRunInteraction,
    type CountdownRunChange,
    type RunnerState,
    type RunnerStep,
} from './runner';
import { finishCountdownStep, saveCountdownRun, useCountdownDay } from './runs';
import type { CountdownRun, CountdownRunStoppedReason, Day, RoutineOverrunPolicy } from './types';

// Everyone's countdown on a day, live, and what can be done to it: the website's and the phone's countdown screens are
// both drawn from this. The screen keeps the clock, asks who is there, and says what went wrong.

/** How often the queue itself is rebuilt; the clock on top of it ticks every second. */
const QUEUE_REFRESH_MS = 30_000;
/** Taps arrive in bursts; one write a minute is enough to prove someone is there. */
const INTERACTION_WRITE_INTERVAL_MS = 60_000;

export interface CountdownMember {
    id: string;
    name: string;
    photoUrls?: FamilyMember['photoUrls'];
}

/** A routine one person could run today, and how far through it they are. */
export interface MemberRoutine {
    id: string;
    name: string;
    totalCount: number;
    completedCount: number;
    /** The step starting this routine would begin; null when none is open. */
    nextStep: RunnerStep | null;
}

export interface MemberRunner {
    member: CountdownMember;
    run: CountdownRun | null;
    /** The queue the run is working through: a routine's while one is live, otherwise the day's. */
    state: RunnerState;
    /** The routine the live run belongs to, if any. */
    activeRoutine: { id: string; name: string } | null;
    /** Routines with steps on this person's plate today. */
    routines: MemberRoutine[];
    /** Whether whoever is here may start, advance or stop this member's run: a parent any, anyone else their own. */
    canControl: boolean;
    /** Nobody is logged in or picked. The buttons are there, and ask who it is first. */
    asksWho: boolean;
    /** The description of the step on screen — the live one, or the one Start would begin. */
    stepDescription: string | null;
}

export interface CountdownRunnerActions {
    /** Start the day's queue, or a routine when one is named. */
    start: (memberId: string, routineId?: string) => void;
    markDone: (memberId: string) => void;
    extend: (memberId: string) => void;
    stop: (memberId: string) => void;
}

export interface Countdowns {
    isLoading: boolean;
    error: { message?: string } | null;
    /** The moment the countdowns are worked out for. */
    nowMs: number;
    /** Everyone with something on their plate today, in family order. */
    runners: MemberRunner[];
    settings: CountdownSettings;
    actions: CountdownRunnerActions;
    /** To be called at any touch or key on the screen: it says that someone is there, for every live run they can write. */
    recordInteraction: () => void;
}

interface MemberQueues {
    day: RunnerStep[];
    routines: Array<{ id: string; name: string; onStepOverrun: RoutineOverrunPolicy; queue: RunnerStep[] }>;
}

/** What the screen gives. `askWho` and `tell` are to be the same functions from one drawing to the next. */
export interface CountdownScreen {
    /** The family's today, by the screen's own clock. */
    familyDay: { today: Day; isLoading: boolean; error?: Error | undefined };
    /** The time now, read again every second. */
    nowMs: number;
    /** Whoever is logged in, or with nobody logged in whoever is picked. */
    person: Pick<FamilyMember, 'id'> | null;
    /** Whether a parent is logged in. */
    isParent: boolean;
    /** The family's server is taking no changes, so nothing here can be started, finished or stopped. */
    isPaused?: boolean;
    /** Who is doing this: at once whoever is here, and otherwise by asking. `null` if nobody answers. */
    askWho: (about: { title: string; kind?: 'countdown'; ownerId: string }) => Promise<Pick<FamilyMember, 'id' | 'name'> | null>;
    /** Tells whoever is here something. `isProblem` when a change was lost. */
    tell: (title: string, detail: string, isProblem?: boolean) => void;
}

/** Live. Everyone's countdown for the family's day. Runs move on, time out and end by themselves while it is on screen. */
export function useCountdowns({ familyDay, nowMs: tickMs, person, isParent, isPaused = false, askWho, tell }: CountdownScreen): Countdowns {
    // When something was last done here. The clock is read once a second, so without this a step just started would seem
    // to start in a moment, which is how the pause between two steps reads.
    const lastActMs = useRef(0);
    const aheadMs = lastActMs.current - tickMs;
    // No further than a tick or two: a device whose clock is put back must not wait for the old time to come round.
    const nowMs = aheadMs > 0 && aheadMs < 2_000 ? lastActMs.current : tickMs;
    const queueTick = Math.floor(nowMs / QUEUE_REFRESH_MS);
    const currentMemberId = person?.id ?? null;

    const scheduleSetting = useSetting('householdSchedule');
    const countdownSetting = useSetting('countdown');
    const scheduleSettings: SharedScheduleSettings = scheduleSetting.data;
    const settings: CountdownSettings = countdownSetting.data;

    const todayKey = familyDay.today;
    const today = useMemo(() => dayToDate(todayKey), [todayKey]);

    // Today's board and runs, plus any run a closed device left running on an earlier day.
    const familyQuery = useFamilyMembers();
    const dayQuery = useCountdownDay(todayKey);

    const isLoading = familyDay.isLoading || scheduleSetting.isLoading || countdownSetting.isLoading || familyQuery.isLoading || dayQuery.isLoading;
    const familyMembers = familyQuery.data;
    const allRuns = dayQuery.data.runs;
    const routineMarkerStatuses = dayQuery.data.markers;
    const routines = useMemo(() => sortRoutines(dayQuery.data.routines), [dayQuery.data.routines]);
    const chores = dayQuery.data.chores;
    const completions = dayQuery.data.completions;

    // --- The plan and each person's queue ---
    const engineInput: CountdownPlanInput | null = useMemo(() => {
        if (chores.length === 0) return null;
        return {
            chores: countdownChoresOn(chores, completions, today),
            markers: routineMarkerStatuses,
            allChores: chores,
            completions,
            countdownSettings: settings,
            schedule: scheduleSettings,
            now: new Date(),
            date: today,
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chores, completions, todayKey, routineMarkerStatuses, settings, scheduleSettings, queueTick]);

    const queues = useMemo(() => {
        const byMember = new Map<string, MemberQueues>();
        if (!engineInput) return byMember;
        try {
            const plan = planCountdowns(engineInput);
            // Steps folded into a routine are run from the routine, not from the day's queue.
            const inRoutines = choresInRoutines(routines);
            const foldedChoreIds = chores.filter((chore) => isHiddenFromDayList(chore, inRoutines)).map((chore) => chore.id);
            for (const member of familyMembers) {
                const personId = member.id;
                const memberQueues: MemberQueues = {
                    day: buildRunnerQueue(engineInput, { personId, plan, excludeChoreIds: foldedChoreIds }),
                    routines: routines.flatMap((routine) => {
                        const queue = buildRunnerQueue(engineInput, { personId, plan, orderedChoreIds: routine.choreIds });
                        if (queue.length === 0) return [];
                        return [{ id: routine.id, name: routine.name || 'Routine', onStepOverrun: routine.onStepOverrun, queue }];
                    }),
                };
                if (memberQueues.day.length > 0 || memberQueues.routines.length > 0) byMember.set(personId, memberQueues);
            }
        } catch (err) {
            console.error('Countdown engine error:', err);
        }
        return byMember;
    }, [engineInput, familyMembers, chores, routines]);

    const choreDescriptions = useMemo(() => new Map(chores.map((chore) => [chore.id, chore.description || null])), [chores]);

    const runners: MemberRunner[] = useMemo(
        () =>
            familyMembers.flatMap((member) => {
                const memberQueues = queues.get(member.id);
                if (!memberQueues) return [];
                const run = findCountdownRun(allRuns, member.id, todayKey);
                // A live run keeps to the routine it was started on; everything else reads the day's queue.
                const liveRoutine = isCountdownRunLive(run) ? memberQueues.routines.find((routine) => routine.id === run.routineId) ?? null : null;
                const state = resolveRunnerState({
                    queue: liveRoutine?.queue ?? memberQueues.day,
                    run,
                    settings,
                    nowMs,
                    onStepOverrun: liveRoutine?.onStepOverrun ?? 'wait',
                });
                const stepOnScreen = state.liveStep ?? state.nextStep;
                return [
                    {
                        member: { id: member.id, name: member.name || 'Unknown', photoUrls: member.photoUrls },
                        run,
                        state,
                        activeRoutine: liveRoutine ? { id: liveRoutine.id, name: liveRoutine.name } : null,
                        routines: memberQueues.routines.map((routine) => ({
                            id: routine.id,
                            name: routine.name,
                            totalCount: routine.queue.length,
                            completedCount: routine.queue.filter((step) => step.completedAtMs != null).length,
                            nextStep: selectNextRunnerStep(routine.queue, nowMs),
                        })),
                        canControl: !isPaused && (isParent || member.id === currentMemberId),
                        asksWho: !isPaused && currentMemberId === null,
                        stepDescription: stepOnScreen ? choreDescriptions.get(stepOnScreen.choreId) ?? null : null,
                    },
                ];
            }),
        [familyMembers, queues, allRuns, todayKey, settings, nowMs, isParent, isPaused, currentMemberId, choreDescriptions]
    );

    // Handlers and effects read the latest snapshot without being rebuilt every tick.
    const latest = useRef({ runners, chores, settings, todayKey });
    latest.current = { runners, chores, settings, todayKey };

    // When each run was last written from this device. A button press already
    // stamps the run, so the tap that carried it is not recorded a second time.
    const lastWriteMs = useRef(new Map<string, number>());
    const wrote = useCallback((memberId: string, day: Day) => {
        const at = Date.now();
        lastWriteMs.current.set(`${memberId}:${day}`, at);
        lastActMs.current = at;
    }, []);

    const reportFailure = useCallback(
        (err: unknown) => {
            console.error('Failed to update the countdown run:', err);
            tell('Countdown not saved', (err instanceof Error && err.message) || 'The change could not be saved. Check the connection and try again.', true);
        },
        [tell]
    );

    const writeRun = useCallback(
        async (memberId: string, day: Day, change: CountdownRunChange) => {
            wrote(memberId, day);
            try {
                await saveCountdownRun(memberId, day, change);
            } catch (err) {
                reportFailure(err);
            }
        },
        [reportFailure, wrote]
    );

    const findRunner = useCallback((memberId: string) => latest.current.runners.find((entry) => entry.member.id === memberId) ?? null, []);

    /**
     * Who is working someone's countdown: a parent anyone's, and whoever else is logged in or picked their own. With
     * nobody known to be here it asks, and the answer is used as it is given, since the screen is still the old one.
     */
    const whoRuns = useCallback(
        async (memberId: string, title?: string): Promise<string | null> => {
            const runner = findRunner(memberId);
            if (!runner) return null;
            const who = await askWho(title ? { title, ownerId: memberId } : { title: 'This', kind: 'countdown', ownerId: memberId });
            if (!who) return null;
            if (isParent || who.id === memberId) return who.id;
            const { name } = runner.member;
            tell(`This is ${name}’s countdown`, `${who.name} is checking off chores now. Only ${name} or a parent can run it.`);
            return null;
        },
        [askWho, findRunner, isParent, tell]
    );

    const start = useCallback(
        async (memberId: string, routineId?: string) => {
            if (!(await whoRuns(memberId))) return;
            const runner = findRunner(memberId);
            if (!runner || runner.state.phase === 'running') return;
            const step = routineId ? runner.routines.find((routine) => routine.id === routineId)?.nextStep : runner.state.nextStep;
            if (!step) return;
            void writeRun(memberId, latest.current.todayKey, runStartChange(step, Date.now(), routineId ?? null));
        },
        [findRunner, whoRuns, writeRun]
    );

    const stopRun = useCallback(
        (memberId: string, reason: CountdownRunStoppedReason) => {
            const runner = findRunner(memberId);
            if (!runner?.run || runner.state.phase !== 'running') return;
            void writeRun(memberId, runner.run.day, runStopChange(reason, Date.now()));
        },
        [findRunner, writeRun]
    );

    const stop = useCallback(async (memberId: string) => void ((await whoRuns(memberId)) && stopRun(memberId, 'user')), [whoRuns, stopRun]);

    const extend = useCallback(
        async (memberId: string) => {
            if (!(await whoRuns(memberId))) return;
            const runner = findRunner(memberId);
            const step = runner?.state.liveStep;
            if (!runner?.run || !step || step.durationSecs == null) return;
            void writeRun(memberId, runner.run.day, runExtendChange(runner.run, step, latest.current.settings, Date.now()));
        },
        [findRunner, whoRuns, writeRun]
    );

    const advance = useCallback(
        (memberId: string, options: { skipCurrent?: boolean } = {}) => {
            const runner = findRunner(memberId);
            if (!runner?.run || runner.state.phase !== 'running') return;
            void writeRun(memberId, runner.run.day, runAdvanceChange(runner.run, runner.state.queue, Date.now(), options));
        },
        [findRunner, writeRun]
    );

    const markDone = useCallback(
        async (memberId: string) => {
            const title = findRunner(memberId)?.state.liveStep?.title;
            const executorId = title ? await whoRuns(memberId, title) : null;
            if (!executorId) return;
            const runner = findRunner(memberId);
            const step = runner?.state.liveStep;
            const run = runner?.run;
            if (!runner || !run || !step) return;

            const { chores: currentChores, settings: currentSettings, todayKey: dateKey } = latest.current;
            const chore = currentChores.find((entry) => entry.id === step.choreId);
            if (!chore) return;

            const doneMs = Date.now();
            wrote(memberId, run.day);
            // The completion and the move to the next step land together, and the
            // next step's timer waits out the pause that celebrates this one.
            finishCountdownStep({
                memberId,
                day: dateKey,
                choreId: step.choreId,
                markedBy: executorId,
                advance: (completed) =>
                    runAdvanceChange(run, runner.state.queue, doneMs, {
                        settledChoreIds: [step.choreId],
                        startDelaySecs: completed ? currentSettings.stackBufferSecs : 0,
                    }),
            }).then((result) => {
                if (result.status !== 'claimed') return;
                const claimer = latest.current.runners.find((entry) => entry.member.id === result.claimedBy);
                tell('Already claimed', `${chore.title} was already completed by ${claimer?.member.name || 'someone else'}.`);
            }, reportFailure);
        },
        [findRunner, whoRuns, wrote, tell, reportFailure]
    );

    // --- Transitions nobody taps for ---
    // Each is keyed to the step it applies to, so a slow write is not repeated
    // on the next tick while the result is still on its way back.
    const automatic = useMemo(() => {
        const due: Array<{ key: string; apply: () => void }> = [];
        // Until the household's settings have been read, today is this device's guess, and a run on the family's real
        // day would look left over from another.
        if (isLoading || isPaused) return due;
        for (const runner of runners) {
            if (!runner.canControl || !runner.run || runner.state.phase !== 'running') continue;
            const { member, run, state } = runner;
            const stepKey = `${run.id}:${run.currentChoreId}:${run.stepStartedAt}`;
            if (state.needsAdvance) {
                due.push({ key: `${stepKey}:advance`, apply: () => advance(member.id) });
            } else if (state.overrun.timedOut) {
                due.push({ key: `${stepKey}:timeout`, apply: () => stopRun(member.id, 'timeout') });
            } else if (state.overrun.shouldAutoAdvance) {
                due.push({ key: `${stepKey}:skip`, apply: () => advance(member.id, { skipCurrent: true }) });
            }
        }
        // A run left running when its family day ended. A kid session can only sweep its own.
        for (const run of allRuns) {
            if (!isCountdownRunStale(run, todayKey)) continue;
            if (!isParent && run.familyMemberId !== currentMemberId) continue;
            due.push({
                key: `${run.id}:day_boundary`,
                apply: () => void writeRun(run.familyMemberId, run.day, runStopChange('day_boundary', Date.now())),
            });
        }
        return due;
    }, [runners, allRuns, todayKey, isLoading, isPaused, isParent, currentMemberId, advance, stopRun, writeRun]);

    const automaticKey = automatic.map((entry) => entry.key).join('|');
    const handledAutomatic = useRef(new Set<string>());
    useEffect(() => {
        const dueKeys = new Set(automatic.map((entry) => entry.key));
        for (const key of Array.from(handledAutomatic.current)) {
            if (!dueKeys.has(key)) handledAutomatic.current.delete(key);
        }
        for (const entry of automatic) {
            if (handledAutomatic.current.has(entry.key)) continue;
            handledAutomatic.current.add(entry.key);
            entry.apply();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [automaticKey]);

    // --- Idleness belongs to the run, not the device ---
    const recordInteraction = useCallback(() => {
        const now = Date.now();
        for (const runner of latest.current.runners) {
            if (!runner.canControl || !runner.run) continue;
            const key = `${runner.member.id}:${runner.run.day}`;
            if (now - (lastWriteMs.current.get(key) ?? 0) < INTERACTION_WRITE_INTERVAL_MS) continue;
            if (!shouldRecordRunInteraction(runner.run, now, INTERACTION_WRITE_INTERVAL_MS)) continue;
            lastWriteMs.current.set(key, now);
            saveCountdownRun(runner.member.id, runner.run.day, runTouchChange(now)).catch((err: unknown) => console.error('Failed to record countdown interaction:', err));
        }
    }, []);

    const actions = useMemo(() => ({ start, markDone, extend, stop }), [start, markDone, extend, stop]);

    return {
        isLoading,
        error: scheduleSetting.error || countdownSetting.error || familyDay.error || familyQuery.error || dayQuery.error || null,
        nowMs,
        runners,
        settings,
        actions,
        recordInteraction,
    };
}
