import { currentDevice } from '../powersync/current';
import { toCompletion } from '../powersync/chores';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { ChoreCompletion, Day } from './types';

// What has been done about the family's chores over a run of days, for a view that looks back or ahead further
// than one day, such as a dashboard counting what is overdue.

const NONE: ChoreCompletion[] = [];

/** Every completion due on the days from `first` to `last`, both included, by day. */
export function readChoreCompletionsBetween(reader: Reader, first: Day, last: Day): Promise<Array<ClientDatabase['chore_completions']>> {
    return all<ClientDatabase['chore_completions']>(
        reader,
        sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '>=', first).where('date_due', '<=', last).orderBy('date_due').orderBy('id')
    );
}

/** Live. Every completion due on the days from `first` to `last`, both included. */
export function useChoreCompletionsBetween(first: Day, last: Day, options?: ReadOptions): QueryResult<ChoreCompletion[]> {
    return useLiveRead(currentDevice().db, ['chore_completions'], (reader) => readChoreCompletionsBetween(reader, first, last), (rows) => rows.map(toCompletion), NONE, [first, last], options);
}
