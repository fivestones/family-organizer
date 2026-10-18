import { currentDevice } from '../powersync/current';
import { recordHistory } from '../powersync/history';
import { mutate } from '../powersync/mutate';
import { insertRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor } from '../powersync/sql';
import type { Day } from './types';

// What a day's board changes besides ticking a chore: marking one as not done, the household's moments, and the
// family's order of chores as the sequence view moves them.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function checkedDay(day: unknown): Day {
    if (typeof day !== 'string' || !DAY.test(day)) throw new TypeError('A day is given as YYYY-MM-DD.');
    return day;
}

function checkedId(value: unknown, what: string): string {
    if (typeof value !== 'string' || !value) throw new TypeError(`${what} is needed.`);
    return value;
}

export interface NotDoneInput {
    choreId: string;
    /** Whose chore it is. */
    memberId: string;
    day: Day;
}

export type NotDoneResult = { status: 'marked_not_done' | 'reverted'; completionId: string };

/**
 * Marks someone's chore on a day as not done, or, where it already is, puts it back to waiting to be done. Whoever
 * does it is named on the completion when it is not their own, and in the history.
 */
export async function toggleChoreNotDone(input: NotDoneInput): Promise<NotDoneResult> {
    const choreId = checkedId(input?.choreId, 'The chore');
    const memberId = checkedId(input?.memberId, 'Whose chore it is');
    const day = checkedDay(input?.day);
    const device = currentDevice();
    const actor = device.principal.familyMemberId;
    const markedBy = actor && actor !== memberId ? actor : null;

    return mutate(device, 'toggleChoreNotDone', async (writer) => {
        const chore = await first(writer, sqlFor.selectFrom('chores').select(['id', 'title']).where('id', '=', choreId));
        if (!chore) throw new Error('That chore no longer exists.');
        const title = chore.title ?? '';
        const existing = await first(
            writer,
            sqlFor.selectFrom('chore_completions').select(['id', 'not_done']).where('chore_id', '=', choreId).where('date_due', '=', day).where('completed_by', '=', memberId)
        );

        const reverting = existing?.not_done === 1;
        let completionId: string;
        if (existing) {
            completionId = existing.id;
            await updateRow(device, writer, 'chore_completions', existing.id, { completed_at: null, not_done: !reverting, marked_by: markedBy });
        } else {
            completionId = await insertRow(device, writer, 'chore_completions', {
                id: device.createId(),
                chore_id: choreId,
                completed_by: memberId,
                marked_by: markedBy,
                date_due: day,
                completed_at: null,
                not_done: true,
                allowance_awarded: false,
            });
        }
        await recordHistory(device, writer, {
            domain: 'chores',
            actionType: reverting ? 'chore_marked_undone' : 'chore_marked_not_done',
            summary: reverting ? `Reverted "${title}" to pending` : `Marked "${title}" as not done`,
            affectedMemberIds: [memberId],
            choreId,
            scheduledFor: day,
            metadata: { choreTitle: title, notDone: !reverting, dateDue: day },
        });
        return { status: reverting ? 'reverted' : 'marked_not_done', completionId };
    });
}

export type MarkerMoment = 'started' | 'finished';

/** Records that a household moment, such as dinner, started or finished on a day, now, by whoever is signed in. */
export async function markRoutineMarker(day: Day, markerKey: string, moment: MarkerMoment): Promise<void> {
    const on = checkedDay(day);
    const key = checkedId(markerKey, 'The moment');
    if (moment !== 'started' && moment !== 'finished') throw new TypeError('A moment is marked as started or finished.');
    const device = currentDevice();
    const at = device.now().toISOString();
    const by = device.principal.familyMemberId;
    const changes = moment === 'started' ? { started_at: at, started_by: by } : { completed_at: at, completed_by: by };
    return mutate(device, 'markRoutineMarker', async (writer) => {
        if ((await updateRow(device, writer, 'routine_marker_statuses', `${on}.${key}`, changes)) === null) {
            await insertRow(device, writer, 'routine_marker_statuses', { day: on, marker_key: key, ...changes });
        }
    });
}

/** Forgets when a household moment happened on a day, so chores timed by it go back to its usual time. */
export async function clearRoutineMarker(day: Day, markerKey: string): Promise<void> {
    const on = checkedDay(day);
    const key = checkedId(markerKey, 'The moment');
    const device = currentDevice();
    return mutate(device, 'clearRoutineMarker', async (writer) => {
        await updateRow(device, writer, 'routine_marker_statuses', `${on}.${key}`, { started_at: null, started_by: null, completed_at: null, completed_by: null });
    });
}

/** Gives chores new places in the family's order, as the sequence view does when one is moved. */
export async function setChoreSortOrders(places: Readonly<Record<string, number>>): Promise<void> {
    const entries = Object.entries(places ?? {});
    for (const [id, place] of entries) {
        if (!id || typeof place !== 'number' || !Number.isFinite(place)) throw new TypeError('Each chore is given a place that is a number.');
    }
    const device = currentDevice();
    return mutate(device, 'setChoreSortOrders', async (writer) => {
        for (const [id, place] of entries) await updateRow(device, writer, 'chores', id, { sort_order: place });
    });
}

/** What removing a chore takes with it, and the task series that would stop it. */
export interface ChoreRemovalImpact {
    choreId: string;
    title: string;
    completionCount: number;
    assigneeCount: number;
    /** A chore that still schedules a task series is not removed until each series is moved. */
    taskSeries: Array<{ id: string; name: string }>;
}

/** Looks, once, at what removing a chore would take with it. `null` when there is no such chore. */
export async function readChoreRemovalImpact(choreId: string): Promise<ChoreRemovalImpact | null> {
    const id = checkedId(choreId, 'The chore');
    const db = currentDevice().db;
    return db.readTransaction(async (reader) => {
        const chore = await first(reader, sqlFor.selectFrom('chores').select(['id', 'title']).where('id', '=', id));
        if (!chore) return null;
        const completions = await all(reader, sqlFor.selectFrom('chore_completions').select('id').where('chore_id', '=', id));
        const assignees = await all(reader, sqlFor.selectFrom('chore_assignees').select('id').where('chore_id', '=', id));
        const series = await all(reader, sqlFor.selectFrom('task_series').select(['id', 'name']).where('chore_id', '=', id).orderBy('name').orderBy('id'));
        return {
            choreId: id,
            title: chore.title ?? '',
            completionCount: completions.length,
            assigneeCount: assignees.length,
            taskSeries: series.map((row) => ({ id: row.id, name: row.name || 'Untitled task series' })),
        };
    });
}

/**
 * Marks completions as paid without paying anything, as when a parent skips an allowance period: no later payout
 * counts them. A parent's to do.
 */
export async function markCompletionsPaid(completionIds: readonly string[]): Promise<void> {
    const ids = completionIds.filter((id, index) => typeof id === 'string' && id && completionIds.indexOf(id) === index);
    if (ids.length === 0) return;
    const device = currentDevice();
    return mutate(device, 'markCompletionsPaid', async (writer) => {
        for (const id of ids) await updateRow(device, writer, 'chore_completions', id, { allowance_awarded: true });
    });
}
