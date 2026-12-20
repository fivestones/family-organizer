import type { AnchorEvent, Chore, ChoreCompletion, ChorePauseState, ChoreTiming } from '../chores/types';
import type { ClientDatabase } from './schema';
import { asRecord, flag, fromJson, toMinutes } from './sql';

// A chore and a completion, from their rows as a device holds them: true and false as 1 and 0, JSON as its text.
// Pure, so that the server can read its own rows into the same shapes, for sums the device and the server share.

type ChoreRow = ClientDatabase['chores'];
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

export function toChore(row: ChoreRow, assigneeIds: readonly string[], intervals: readonly ClientDatabase['chore_time_off'][] = []): Chore {
    const timeOff = intervals.filter(i => i.chore_id === row.id).map(i => ({
        id:i.id, groupId:i.group_id!, memberId:i.family_member_id!, firstDay:i.first_day!, returnDay:i.return_day!,
    }));
    const exdates = fromJson(row.exdates);
    return {
        id: row.id,
        title: row.title ?? '',
        description: row.description,
        startDate: row.start_date ?? '',
        rrule: row.rrule,
        exdates: Array.isArray(exdates) ? exdates.filter((value): value is string => typeof value === 'string') : [],
        ...(timeOff.length && {timeOff}),
        pauseState: asPauseState(fromJson(row.pause_state)),
        rotationType: row.rotation_type === 'daily' || row.rotation_type === 'weekly' || row.rotation_type === 'monthly' ? row.rotation_type : 'none',
        isJoint: flag(row.is_joint),
        isUpForGrabs: flag(row.is_up_for_grabs),
        hideFromDayList: flag(row.hide_from_day_list),
        sortOrder: row.sort_order ?? 0,
        weight: row.weight,
        rewardType: row.reward_type === 'fixed' || row.reward_type === 'weight' ? row.reward_type : null,
        rewardAmount: row.reward_amount,
        rewardCurrency: row.reward_currency,
        estimatedDurationSecs: row.estimated_duration_secs,
        timing: toTiming(row),
        createdAt: row.created_at ?? '',
        assigneeIds,
    };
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
