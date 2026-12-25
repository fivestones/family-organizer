import { toServerForm, type RefusalReason } from '../policy';
import type { QueryResult, ReadOptions } from '../query-result';
import type { SyncBackend } from '../sync/backend';
import type { Refusal } from '../sync/types';
import type { Device } from './device';
import { useLiveRead } from './live';
import { ensureUpdate, mutate } from './mutate';
import type { ClientDatabase } from './schema';
import { all, first, run, sqlFor } from './sql';

type RefusalRow = ClientDatabase['write_refusals'];
type CheckoffRow = Pick<ClientDatabase['chore_completions'], 'id' | 'chore_id' | 'date_due' | 'completed_by' | 'completed_at'>;

const NONE: readonly Refusal[] = [];
const REASONS: readonly RefusalReason[] = ['not_allowed', 'not_yours', 'column_not_allowed', 'already_claimed', 'marked_not_done', 'invalid', 'conflict', 'too_large'];

const toCheckoff = (row: CheckoffRow | undefined): Refusal['checkoff'] =>
    row?.chore_id && row.date_due
        ? { choreId: row.chore_id, day: row.date_due, completedBy: row.completed_at ? row.completed_by : null, completedAt: row.completed_at }
        : null;

const toRefusal = (row: RefusalRow, checkoff: CheckoffRow | undefined): Refusal => ({
    id: row.id,
    familyMemberId: row.family_member_id,
    mutation: row.mutation,
    reason: REASONS.includes(row.reason as RefusalReason) ? (row.reason as RefusalReason) : 'not_allowed',
    tableName: row.table_name,
    rowId: row.row_id,
    checkoff: toCheckoff(checkoff),
    refusedAt: row.refused_at ?? '',
});

export function createPowerSyncSyncBackend(device: Device): SyncBackend {
    return {
        useRefusals(options?: ReadOptions): QueryResult<readonly Refusal[]> {
            return useLiveRead(
                device.db,
                ['write_refusals', 'chore_completions'],
                async (reader) => {
                    const refusals = await all<RefusalRow>(reader, sqlFor.selectFrom('write_refusals').selectAll().where('dismissed_at', 'is', null).orderBy('refused_at', 'desc'));
                    const ids = refusals.flatMap((row) => (row.table_name === 'chore_completions' && row.row_id ? [row.row_id] : []));
                    const checkoffs = ids.length
                        ? await all<CheckoffRow>(reader, sqlFor.selectFrom('chore_completions').select(['id', 'chore_id', 'date_due', 'completed_by', 'completed_at']).where('id', 'in', ids))
                        : [];
                    return { refusals, checkoffs };
                },
                ({ refusals, checkoffs }): readonly Refusal[] => {
                    const byId = new Map(checkoffs.map((row) => [row.id, row]));
                    return refusals.map((row) => toRefusal(row, byId.get(row.row_id ?? '')));
                },
                NONE,
                [],
                options
            );
        },

        dismissRefusal(refusalId: string): Promise<void> {
            return mutate(device, 'dismissRefusal', async (writer) => {
                const current = await first<RefusalRow>(writer, sqlFor.selectFrom('write_refusals').selectAll().where('id', '=', refusalId));
                if (!current || current.dismissed_at !== null) return;
                const dismissedAt = device.now().toISOString();
                ensureUpdate(device, 'write_refusals', toServerForm('write_refusals', current), { dismissed_at: dismissedAt });
                await run(writer, sqlFor.updateTable('write_refusals').set({ dismissed_at: dismissedAt }).where('id', '=', refusalId));
            });
        },
    };
}
