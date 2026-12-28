import type { RefusalReason } from '../policy';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Refusal } from './types';

type RefusalRow = ClientDatabase['write_refusals'];
type CheckoffRow = Pick<ClientDatabase['chore_completions'], 'id' | 'chore_id' | 'date_due' | 'completed_by' | 'completed_at'>;
type ChoreRow = Pick<ClientDatabase['chores'], 'id' | 'title'>;

const NONE: readonly Refusal[] = [];
const REASONS: readonly RefusalReason[] = ['not_allowed', 'not_yours', 'column_not_allowed', 'already_claimed', 'marked_not_done', 'invalid', 'conflict', 'too_large'];

const toCheckoff = (row: CheckoffRow | undefined, titles: ReadonlyMap<string, string | null>): Refusal['checkoff'] =>
    row?.chore_id && row.date_due
        ? { choreId: row.chore_id, title: titles.get(row.chore_id) ?? null, day: row.date_due, completedBy: row.completed_at ? row.completed_by : null, completedAt: row.completed_at }
        : null;

const toRefusal = (row: RefusalRow, checkoff: Refusal['checkoff']): Refusal => ({
    id: row.id,
    familyMemberId: row.family_member_id,
    mutation: row.mutation,
    reason: REASONS.includes(row.reason as RefusalReason) ? (row.reason as RefusalReason) : 'not_allowed',
    tableName: row.table_name,
    rowId: row.row_id,
    checkoff,
    refusedAt: row.refused_at ?? '',
});

/** Live. Changes the server refused that have not been dismissed: the signed-in person's, and for a parent everyone's. */
export function useRefusals(options?: ReadOptions): QueryResult<readonly Refusal[]> {
    return useLiveRead(
        currentDevice().db,
        ['write_refusals', 'chore_completions', 'chores'],
        async (reader) => {
            const refusals = await all<RefusalRow>(reader, sqlFor.selectFrom('write_refusals').selectAll().where('dismissed_at', 'is', null).orderBy('refused_at', 'desc'));
            const ids = refusals.flatMap((row) => (row.table_name === 'chore_completions' && row.row_id ? [row.row_id] : []));
            const checkoffs = ids.length
                ? await all<CheckoffRow>(reader, sqlFor.selectFrom('chore_completions').select(['id', 'chore_id', 'date_due', 'completed_by', 'completed_at']).where('id', 'in', ids))
                : [];
            const choreIds = checkoffs.flatMap((row) => row.chore_id ?? []);
            const chores = choreIds.length ? await all<ChoreRow>(reader, sqlFor.selectFrom('chores').select(['id', 'title']).where('id', 'in', choreIds)) : [];
            return { refusals, checkoffs, chores };
        },
        ({ refusals, checkoffs, chores }): readonly Refusal[] => {
            const byId = new Map(checkoffs.map((row) => [row.id, row]));
            const titles = new Map(chores.map((chore) => [chore.id, chore.title]));
            return refusals.map((row) => toRefusal(row, toCheckoff(byId.get(row.row_id ?? ''), titles)));
        },
        NONE,
        [],
        options
    );
}
