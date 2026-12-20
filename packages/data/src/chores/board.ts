import { readChoreDay, toChoreDay } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Chore, ChoreCompletion, Day, Routine, RoutineMarkerStatus } from './types';

// The chore board: everything the day list, the countdown and the sequence view draw a day from, read at one
// moment. Which chores fall due that day, and for whom, is worked out from it by `schedule.ts`.

type RoutineRow = ClientDatabase['routines'];
type StepRow = Pick<ClientDatabase['routine_steps'], 'routine_id' | 'chore_id' | 'position'>;
type MarkerRow = ClientDatabase['routine_marker_statuses'];

export interface ChoreBoard {
    day: Day;
    /** Every chore, with who it is assigned to, in the family's order. */
    chores: readonly Chore[];
    /** What has been done about each on the day. */
    completions: readonly ChoreCompletion[];
    /** Every routine, with its chores in order. */
    routines: readonly Routine[];
    /** When the household's moments happened on the day. */
    markers: readonly RoutineMarkerStatus[];
}

interface RawBoard {
    day: Awaited<ReturnType<typeof readChoreDay>>;
    routines: RoutineRow[];
    steps: StepRow[];
    markers: MarkerRow[];
}

export async function readRoutines(reader: Reader): Promise<{ routines: RoutineRow[]; steps: StepRow[] }> {
    return {
        routines: await all<RoutineRow>(reader, sqlFor.selectFrom('routines').selectAll().orderBy('sort_order').orderBy('name').orderBy('id')),
        steps: await all<StepRow>(reader, sqlFor.selectFrom('routine_steps').select(['routine_id', 'chore_id', 'position']).orderBy('position').orderBy('chore_id')),
    };
}

export function toRoutines(raw: { routines: RoutineRow[]; steps: StepRow[] }): Routine[] {
    const choresOf = new Map<string, string[]>();
    for (const step of raw.steps) {
        if (!step.routine_id || !step.chore_id) continue;
        const list = choresOf.get(step.routine_id) ?? [];
        if (!list.includes(step.chore_id)) list.push(step.chore_id);
        choresOf.set(step.routine_id, list);
    }
    return raw.routines.map((row) => ({
        id: row.id,
        name: row.name ?? '',
        onStepOverrun: row.on_step_overrun === 'advance' ? 'advance' : 'wait',
        sortOrder: row.sort_order ?? 0,
        createdAt: row.created_at ?? '',
        choreIds: choresOf.get(row.id) ?? [],
    }));
}

export function toMarkerStatus(row: MarkerRow): RoutineMarkerStatus {
    return {
        day: row.day ?? '',
        markerKey: row.marker_key ?? '',
        startedAt: row.started_at,
        startedBy: row.started_by,
        completedAt: row.completed_at,
        completedBy: row.completed_by,
    };
}

/** Everything on one day's board, at one moment. */
export async function readChoreBoard(reader: Reader, day: Day): Promise<RawBoard> {
    return {
        day: await readChoreDay(reader, day),
        ...(await readRoutines(reader)),
        markers: await all<MarkerRow>(reader, sqlFor.selectFrom('routine_marker_statuses').selectAll().where('day', '=', day).orderBy('marker_key')),
    };
}

export function toChoreBoard(day: Day, raw: RawBoard): ChoreBoard {
    const { chores, completions } = toChoreDay(day, raw.day);
    return { day, chores, completions, routines: toRoutines(raw), markers: raw.markers.map(toMarkerStatus) };
}

const emptyBoard = (day: Day): ChoreBoard => ({ day, chores: [], completions: [], routines: [], markers: [] });

/** Live. The chore board for one day. */
export function useChoreBoard(day: Day, options?: ReadOptions): QueryResult<ChoreBoard> {
    return useLiveRead(
        currentDevice().db,
        ['chores', 'chore_time_off', 'chore_assignees', 'chore_completions', 'routines', 'routine_steps', 'routine_marker_statuses'],
        (reader) => readChoreBoard(reader, day),
        (raw) => toChoreBoard(day, raw),
        emptyBoard(day),
        [day],
        options
    );
}
