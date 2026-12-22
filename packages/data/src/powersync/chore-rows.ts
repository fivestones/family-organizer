import type { AnchorEvent, Chore, ChoreCompletion, ChorePauseState, ChoreTiming, ChoreVersion } from '../chores/types';
import type { ClientDatabase } from './schema';
import { asRecord, flag, fromJson, toMinutes } from './sql';

// A chore and a completion, from their rows as a device holds them: true and false as 1 and 0, JSON as its text.
// Pure, so that the server can read its own rows into the same shapes, for sums the device and the server share.

type ChoreRow = ClientDatabase['chores'];
export type ChoreVersionRow = ClientDatabase['chore_versions'];
type CompletionRow = ClientDatabase['chore_completions'];

/** A pause as it was stored. One without the days it skips is not a pause the app can undo, and is read as none. */
function asPauseState(value: unknown): ChorePauseState | null {
    const record = asRecord(value);
    return record && Array.isArray(record.generatedExdates) && typeof record.pauseStartDate === 'string' ? (record as unknown as ChorePauseState) : null;
}

const anchorEvent = (value: string | null): AnchorEvent => (value === 'started' ? 'started' : 'completed');

/** The columns of a chore that say when in the day it is due, as the one shape its mode calls for. */
function toTiming(row: ChoreRow): ChoreTiming {
    switch (row.timing_mode) {
        case 'named_window':
            return { mode: 'named_window', windowKey: row.timing_window_key };
        case 'before_time':
        case 'after_time':
            return { mode: row.timing_mode, time: toMinutes(row.timing_time) };
        case 'between_times':
            return { mode: 'between_times', startTime: toMinutes(row.timing_start_time), endTime: toMinutes(row.timing_end_time) };
        case 'before_marker':
        case 'after_marker':
            return { mode: row.timing_mode, markerKey: row.timing_marker_key, event: anchorEvent(row.timing_event), fallbackTime: toMinutes(row.timing_fallback_time) };
        case 'before_chore':
        case 'after_chore':
            return { mode: row.timing_mode, choreId: row.timing_chore_id, event: anchorEvent(row.timing_event), fallbackTime: toMinutes(row.timing_fallback_time) };
        default:
            return { mode: 'anytime' };
    }
}

/** What changed about a chore from a day: each part of it only where the row says something of its own. */
export function toChoreVersion(row: ChoreVersionRow): ChoreVersion {
    const people = fromJson(row.assignee_ids);
    return {
        from: row.effective_from ?? '',
        ...(row.start_date !== null && { startDate: row.start_date, rrule: row.rrule }),
        ...(row.is_ended !== null && { isEnded: flag(row.is_ended) }),
        ...(Array.isArray(people) && { assigneeIds: people.filter((id): id is string => typeof id === 'string') }),
        ...((row.rotation_type === 'none' || row.rotation_type === 'daily' || row.rotation_type === 'weekly' || row.rotation_type === 'monthly') && { rotationType: row.rotation_type }),
        ...(row.starts_with !== null && { startsWith: row.starts_with }),
        ...(row.is_joint !== null && { isJoint: flag(row.is_joint) }),
        ...(row.is_up_for_grabs !== null && { isUpForGrabs: flag(row.is_up_for_grabs) }),
        ...((row.reward_type === 'fixed' || row.reward_type === 'weight') && {
            rewardType: row.reward_type,
            weight: row.weight,
            rewardAmount: row.reward_amount,
            rewardCurrency: row.reward_currency,
        }),
        changedBy: row.changed_by,
        changedAt: row.changed_at ?? '',
    };
}

/** A chore with its versions, which come in the order of their days. */
function toChore(row: ChoreRow, versions: readonly ChoreVersionRow[], intervals: readonly ClientDatabase['chore_time_off'][] = []): Chore {
    const timeOff = intervals.filter(i => i.chore_id === row.id).map(i => ({
        id:i.id, groupId:i.group_id!, memberId:i.family_member_id!, firstDay:i.first_day!, returnDay:i.return_day!,
    }));
    const exdates = fromJson(row.exdates);
    return {
        id: row.id,
        title: row.title ?? '',
        description: row.description,
        exdates: Array.isArray(exdates) ? exdates.filter((value): value is string => typeof value === 'string') : [],
        ...(timeOff.length && {timeOff}),
        pauseState: asPauseState(fromJson(row.pause_state)),
        hideFromDayList: flag(row.hide_from_day_list),
        sortOrder: row.sort_order ?? 0,
        estimatedDurationSecs: row.estimated_duration_secs,
        timing: toTiming(row),
        createdAt: row.created_at ?? '',
        versions: versions.map(toChoreVersion),
    };
}

/** Every chore as a device or the server reads it: the chores, their versions in the order of their days, and time off from them. */
export interface RawChores {
    chores: ChoreRow[];
    versions: ChoreVersionRow[];
    timeOff: ClientDatabase['chore_time_off'][];
}

export function toChores(raw: RawChores): Chore[] {
    const versionsOf = new Map<string, ChoreVersionRow[]>();
    for (const row of raw.versions) if (row.chore_id) versionsOf.set(row.chore_id, [...(versionsOf.get(row.chore_id) ?? []), row]);
    // A chore is made with its first version and goes with its last, so one without any is not a chore yet.
    return raw.chores.flatMap((row) => (versionsOf.has(row.id) ? [toChore(row, versionsOf.get(row.id)!, raw.timeOff)] : []));
}

export function toCompletion(row: CompletionRow): ChoreCompletion {
    return {
        id: row.id,
        choreId: row.chore_id ?? '',
        completedBy: row.completed_by ?? '',
        markedBy: row.marked_by,
        dateDue: row.date_due ?? '',
        completedAt: row.completed_at,
        notDone: flag(row.not_done),
        allowanceAwarded: flag(row.allowance_awarded),
    };
}
