import { currentDevice } from '../powersync/current';
import { CHORE_TABLES, readChoreDay, toChoreDay } from '../powersync/chores';
import { useLiveRead } from '../powersync/live';
import type { QueryResult, ReadOptions } from '../query-result';
import type { ChoreDay, Day } from './types';

/** Live. Every chore with its assignees, and what has been done about each on the given day. */
export function useChoreDay(day: Day, options?: ReadOptions): QueryResult<ChoreDay> {
    return useLiveRead(
        currentDevice().db,
        [...CHORE_TABLES, 'chore_completions'],
        (reader) => readChoreDay(reader, day),
        (raw) => toChoreDay(day, raw),
        { day, chores: [], completions: [] } as ChoreDay,
        [day],
        options
    );
}
