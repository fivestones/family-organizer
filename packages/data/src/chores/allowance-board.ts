import { readChores, toChores, toCompletion } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Chore, ChoreCompletion, Day } from './types';

// What allowance distribution works its periods out from: every chore, every completion not yet paid for, and the
// last day each member was paid for, read at one moment.

type CompletionRow = ClientDatabase['chore_completions'];

export interface AllowanceBoard {
    chores: readonly Chore[];
    /** Completions no payout has covered yet, done or not. */
    unpaidCompletions: readonly ChoreCompletion[];
    /** The latest day a member has a completion paid for, by member. */
    lastPaidDayByMember: Readonly<Record<string, Day>>;
}

interface RawAllowanceBoard {
    chores: Awaited<ReturnType<typeof readChores>>;
    unpaid: CompletionRow[];
    lastPaid: Array<{ completed_by: string | null; last_paid: string | null }>;
}

export async function readAllowanceBoard(reader: Reader): Promise<RawAllowanceBoard> {
    return {
        chores: await readChores(reader),
        unpaid: await all<CompletionRow>(reader, sqlFor.selectFrom('chore_completions').selectAll().where('allowance_awarded', '=', 0).orderBy('date_due').orderBy('id')),
        lastPaid: await all(
            reader,
            sqlFor
                .selectFrom('chore_completions')
                .select((select) => ['completed_by', select.fn.max('date_due').as('last_paid')])
                .where('allowance_awarded', '=', 1)
                .groupBy('completed_by')
        ),
    };
}

export function toAllowanceBoard(raw: RawAllowanceBoard): AllowanceBoard {
    const lastPaidDayByMember: Record<string, Day> = {};
    for (const row of raw.lastPaid) if (row.completed_by && row.last_paid) lastPaidDayByMember[row.completed_by] = row.last_paid;
    return { chores: toChores(raw.chores), unpaidCompletions: raw.unpaid.map(toCompletion), lastPaidDayByMember };
}

const EMPTY: AllowanceBoard = { chores: [], unpaidCompletions: [], lastPaidDayByMember: {} };

/** Live. Every chore, the completions not yet paid for, and when each member was last paid for. */
export function useAllowanceBoard(options?: ReadOptions): QueryResult<AllowanceBoard> {
    return useLiveRead(currentDevice().db, ['chores', 'chore_assignees', 'chore_completions'], readAllowanceBoard, toAllowanceBoard, EMPTY, [], options);
}
