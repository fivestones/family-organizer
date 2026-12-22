import { writeCompletion } from '../powersync/chores';
import { CHORE_TABLES } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { insertRow, updateRow } from '../powersync/rows';
import type { ClientDatabase } from '../powersync/schema';
import { all, first, fromJson, sqlFor, type Reader, type Writer } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { readChoreBoard, toChoreBoard, type ChoreBoard } from './board';
import { countdownRunId, isCountdownRunLive, type CountdownRunChange } from './runner';
import type { ChoreCompletionResult, CountdownRun, CountdownRunStoppedReason, Day } from './types';

// The countdown's runs: one per person per family day, read beside the chore board they run through, and changed
// as the countdown starts, moves on, gets more time and stops.

type RunRow = ClientDatabase['countdown_runs'];

const STOP_REASONS: readonly CountdownRunStoppedReason[] = ['user', 'timeout', 'day_boundary', 'finished'];

export function toCountdownRun(row: RunRow): CountdownRun {
    const skipped = fromJson(row.skipped_chore_ids);
    return {
        id: row.id,
        familyMemberId: row.family_member_id ?? '',
        day: row.day ?? '',
        routineId: row.routine_id,
        status: row.status === 'running' ? 'running' : 'stopped',
        currentChoreId: row.current_chore_id,
        skippedChoreIds: Array.isArray(skipped) ? skipped.filter((id): id is string => typeof id === 'string') : [],
        startedAt: row.started_at ?? '',
        stepStartedAt: row.step_started_at,
        stepExtensionSecs: row.step_extension_secs ?? 0,
        stepExtensionCount: row.step_extension_count ?? 0,
        lastInteractionAt: row.last_interaction_at,
        stoppedAt: row.stopped_at,
        stoppedReason: STOP_REASONS.includes(row.stopped_reason as CountdownRunStoppedReason) ? (row.stopped_reason as CountdownRunStoppedReason) : null,
    };
}

/** A day's board, with the day's runs and any run a device left running on an earlier day. */
export interface CountdownDay extends ChoreBoard {
    runs: readonly CountdownRun[];
}

interface RawCountdownDay {
    board: Awaited<ReturnType<typeof readChoreBoard>>;
    runs: RunRow[];
}

export async function readCountdownDay(reader: Reader, day: Day): Promise<RawCountdownDay> {
    return {
        board: await readChoreBoard(reader, day),
        runs: await all<RunRow>(
            reader,
            sqlFor
                .selectFrom('countdown_runs')
                .selectAll()
                .where((where) => where.or([where('day', '=', day), where('status', '=', 'running')]))
                .orderBy('day')
                .orderBy('family_member_id')
        ),
    };
}

export function toCountdownDay(day: Day, raw: RawCountdownDay): CountdownDay {
    return { ...toChoreBoard(day, raw.board), runs: raw.runs.map(toCountdownRun) };
}

const emptyDay = (day: Day): CountdownDay => ({ day, chores: [], completions: [], routines: [], markers: [], runs: [] });

export const COUNTDOWN_TABLES = [...CHORE_TABLES, 'chore_completions', 'routines', 'routine_steps', 'routine_marker_statuses', 'countdown_runs'] as const;

/** Live. A day's chore board and its countdown runs, at one moment. */
export function useCountdownDay(day: Day, options?: ReadOptions): QueryResult<CountdownDay> {
    return useLiveRead(currentDevice().db, COUNTDOWN_TABLES, (reader) => readCountdownDay(reader, day), (raw) => toCountdownDay(day, raw), emptyDay(day), [day], options);
}

/** The step someone's countdown is on, and how long it is meant to take. */
export interface RunningStep {
    run: CountdownRun;
    durationSecs: number | null;
}

/** Live. The step someone is on in their countdown for a day, or `null` when none is running. */
export function useRunningStep(memberId: string | null, day: Day): QueryResult<RunningStep | null> {
    return useLiveRead(
        currentDevice().db,
        ['countdown_runs', 'chores'],
        (reader) =>
            first(
                reader,
                sqlFor
                    .selectFrom('countdown_runs')
                    .leftJoin('chores', 'chores.id', 'countdown_runs.current_chore_id')
                    .selectAll('countdown_runs')
                    .select('chores.estimated_duration_secs as duration_secs')
                    .where('countdown_runs.family_member_id', '=', memberId ?? '')
                    .where('countdown_runs.day', '=', day)
            ),
        (row) => {
            const run = row ? toCountdownRun(row) : null;
            return isCountdownRunLive(run) ? { run, durationSecs: row?.duration_secs || null } : null;
        },
        null,
        [memberId, day],
        { enabled: memberId !== null }
    );
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function checked(memberId: unknown, day: unknown): { memberId: string; day: Day } {
    if (typeof memberId !== 'string' || !memberId) throw new TypeError('A countdown run needs the person it is for.');
    if (typeof day !== 'string' || !DAY.test(day)) throw new TypeError('A countdown run needs its day, as YYYY-MM-DD.');
    return { memberId, day };
}

/** The columns a change writes. */
function toColumns(change: CountdownRunChange): Record<string, unknown> {
    const columns: Record<string, unknown> = {};
    const set = (column: string, value: unknown) => {
        if (value !== undefined) columns[column] = value;
    };
    set('routine_id', change.routineId);
    set('status', change.status);
    set('current_chore_id', change.currentChoreId);
    set('skipped_chore_ids', change.skippedChoreIds === undefined ? undefined : [...change.skippedChoreIds]);
    set('started_at', change.startedAt);
    set('step_started_at', change.stepStartedAt);
    set('step_extension_secs', change.stepExtensionSecs);
    set('step_extension_count', change.stepExtensionCount);
    set('last_interaction_at', change.lastInteractionAt);
    set('stopped_at', change.stoppedAt);
    set('stopped_reason', change.stoppedReason);
    return columns;
}

/**
 * Writes a change to someone's run on a day. A run that does not exist yet is made by a change that starts one;
 * any other change to it is nothing to do. Returns the run's id, or `null` when nothing was written.
 */
async function writeRun(device: Device, writer: Writer, memberId: string, day: Day, change: CountdownRunChange): Promise<string | null> {
    const columns = toColumns(change);
    const existing = await first(writer, sqlFor.selectFrom('countdown_runs').select('id').where('family_member_id', '=', memberId).where('day', '=', day));
    if (existing) {
        await updateRow(device, writer, 'countdown_runs', existing.id, columns);
        return existing.id;
    }
    if (change.status !== 'running' || !change.startedAt) return null;
    return insertRow(device, writer, 'countdown_runs', {
        id: countdownRunId(memberId, day),
        family_member_id: memberId,
        day,
        routine_id: null,
        current_chore_id: null,
        skipped_chore_ids: [],
        step_started_at: null,
        step_extension_secs: 0,
        step_extension_count: 0,
        last_interaction_at: null,
        stopped_at: null,
        stopped_reason: null,
        ...columns,
    });
}

/** Writes a change to someone's run on a day: starting it, moving it on, more time, a tap, or stopping it. */
export async function saveCountdownRun(memberId: string, day: Day, change: CountdownRunChange): Promise<string | null> {
    const input = checked(memberId, day);
    const device = currentDevice();
    return mutate(device, 'saveCountdownRun', (writer) => writeRun(device, writer, input.memberId, input.day, change));
}

export interface FinishCountdownStepInput {
    /** Whose run, and whose chore. */
    memberId: string;
    day: Day;
    choreId: string;
    /** Who pressed Done, when that is someone else. */
    markedBy?: string | null;
    /** The change to the run, given whether the chore was marked done just now. */
    advance: (completed: boolean) => CountdownRunChange;
}

/**
 * Marks the live step's chore done and moves the run on, together. Where the chore is up for grabs and someone
 * else did it first, nothing is marked and the run still moves on; the result says who.
 */
export async function finishCountdownStep(input: FinishCountdownStepInput): Promise<ChoreCompletionResult> {
    const { memberId, day } = checked(input?.memberId, input?.day);
    if (typeof input.choreId !== 'string' || !input.choreId) throw new TypeError('Finishing a step needs its chore.');
    const device = currentDevice();
    return mutate(device, 'finishCountdownStep', async (writer) => {
        const result = await writeCompletion(device, writer, { choreId: input.choreId, memberId, day, markedBy: input.markedBy || null }, true);
        await writeRun(device, writer, memberId, day, input.advance(result.status === 'completed'));
        return result;
    });
}
