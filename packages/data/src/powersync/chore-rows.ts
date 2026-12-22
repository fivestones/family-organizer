import { morningChores } from '../chores/timing';
import { inOrder } from '../chores/turns';
import { SETTING_DEFINITIONS } from '../settings/definitions';
import type { AnchorEvent, Chore, ChoreCompletion, ChorePauseState, ChoreSkip, ChoreTimeOff, ChoreTiming, ChoreVersion, Day, TimeOff, TimeOffCover } from '../chores/types';
import type { ClientDatabase } from './schema';
import { asRecord, flag, fromJson, toMinutes } from './sql';

// A chore and a completion, from their rows as a device holds them: true and false as 1 and 0, JSON as its text.
// Pure, so that the server can read its own rows into the same shapes, for sums the device and the server share.

type ChoreRow = ClientDatabase['chores'];
export type ChoreVersionRow = ClientDatabase['chore_versions'];
type CompletionRow = ClientDatabase['chore_completions'];
type TimeOffRow = ClientDatabase['time_off'];
type TimeOffJobRow = ClientDatabase['time_off_jobs'];
type ChoreSkipRow = ClientDatabase['chore_skips'];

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

const isCover = (value: string | null): value is 'rotation' | 'person' | 'none' => value === 'rotation' || value === 'person' || value === 'none';

/** How a time off covers a chore: in the row's own way, or in the way it covers any chore it says nothing about. */
function toCover(off: TimeOffRow, job: TimeOffJobRow | undefined): TimeOffCover {
    if (!job || !isCover(job.cover)) return { kind: 'usual', memberId: off.cover_by };
    return job.cover === 'person' ? { kind: 'person', memberId: job.cover_by } : { kind: job.cover };
}

const daysIn = (value: string | null): Day[] => {
    const days = fromJson(value);
    return Array.isArray(days) ? days.filter((day): day is string => typeof day === 'string') : [];
};

const datesOf = (row: TimeOffRow) => ({
    id: row.id,
    memberId: row.family_member_id ?? '',
    firstDay: row.first_day ?? '',
    returnDay: row.return_day ?? '',
    repeatWeeks: row.repeat_weeks,
    daysHere: daysIn(row.days_here),
    lastDay: row.last_day,
    fromAfternoon: flag(row.from_afternoon),
    everyChore: flag(row.every_chore),
    owesFrom: row.owes_from,
    createdAt: row.created_at,
});

/** Every time off with the chores it names. */
export const toTimeOff = ({ timeOff, timeOffJobs }: Pick<RawChores, 'timeOff' | 'timeOffJobs'>): TimeOff[] =>
    timeOff.map((row) => ({
        ...datesOf(row),
        coverBy: row.cover_by,
        jobs: timeOffJobs.filter((job) => job.time_off_id === row.id).map((job) => ({ choreId: job.chore_id ?? '', cover: toCover(row, job) })),
    }));

/** What gives each chore the time off that reaches it. */
function timeOffByChore({ timeOff, timeOffJobs, morning }: Pick<RawChores, 'timeOff' | 'timeOffJobs' | 'morning'>): (choreId: string) => readonly ChoreTimeOff[] {
    // Most chores have no row of their own in anyone's time off, and share one list with the others of their half of the day.
    const mornings = new Set(morning);
    const halves = [false, true].map((isMorning) => timeOffIn(timeOff, timeOffJobs, isMorning));
    return (choreId) => halves[mornings.has(choreId) ? 1 : 0]!(choreId);
}

function timeOffIn(timeOff: readonly TimeOffRow[], timeOffJobs: readonly TimeOffJobRow[], isMorning: boolean): (choreId: string) => readonly ChoreTimeOff[] {
    const usual = new Map(timeOff.map((row) => [row.id, { ...datesOf(row), cover: toCover(row, undefined), aDayLater: isMorning && flag(row.from_afternoon), days: {} }]));
    const forAll = inOrder(timeOff.flatMap((row) => (flag(row.every_chore) ? [usual.get(row.id)!] : [])));
    const rows = new Map(timeOff.map((row) => [row.id, row]));
    const jobsOf = new Map<string, TimeOffJobRow[]>();
    for (const job of timeOffJobs) if (job.chore_id && rows.has(job.time_off_id ?? '')) jobsOf.set(job.chore_id, [...(jobsOf.get(job.chore_id) ?? []), job]);
    return (choreId) => {
        const jobs = jobsOf.get(choreId);
        if (!jobs) return forAll;
        const own = jobs.map((job) => ({ ...usual.get(job.time_off_id!)!, cover: toCover(rows.get(job.time_off_id!)!, job), days: (asRecord(fromJson(job.days)) ?? {}) as Record<Day, string | null> }));
        return inOrder([...own, ...forAll.filter((off) => !own.some((each) => each.id === off.id))]);
    };
}

const toSkip = (row: ChoreSkipRow): ChoreSkip => ({ day: row.day ?? '', enteredOn: row.entered_on ?? row.day ?? '', reason: row.reason, skippedBy: row.skipped_by, skippedAt: row.skipped_at ?? '' });

/** A chore with its versions and the days it is called off for, each in the order of their days, and the time off that reaches it. */
function toChore(row: ChoreRow, versions: readonly ChoreVersionRow[], skips: readonly ChoreSkipRow[] | undefined, timeOff: readonly ChoreTimeOff[]): Chore {
    return {
        id: row.id,
        title: row.title ?? '',
        description: row.description,
        exdates: daysIn(row.exdates),
        ...(skips && { skips: skips.map(toSkip) }),
        ...(timeOff.length > 0 && { timeOff }),
        pauseState: asPauseState(fromJson(row.pause_state)),
        hideFromDayList: flag(row.hide_from_day_list),
        sortOrder: row.sort_order ?? 0,
        estimatedDurationSecs: row.estimated_duration_secs,
        timing: toTiming(row),
        createdAt: row.created_at ?? '',
        versions: versions.map(toChoreVersion),
    };
}

/** Every chore as a device or the server reads it: the chores, their versions and the days they are called off for in the order of those days, and everyone's time off. */
export interface RawChores {
    chores: ChoreRow[];
    versions: ChoreVersionRow[];
    skips: ChoreSkipRow[];
    timeOff: TimeOffRow[];
    timeOffJobs: TimeOffJobRow[];
    /** The chores that belong to the morning, which only matters to someone who changes over in the afternoon. */
    morning: string[];
}

/** The chores that belong to the morning, by every chore's row and the household's schedule as it is stored. */
export const morningIn = (rows: readonly ChoreRow[], schedule: string | null | undefined): string[] =>
    Array.from(morningChores(rows.map((row) => ({ id: row.id, timing: toTiming(row) })), SETTING_DEFINITIONS.householdSchedule.decode(fromJson(schedule ?? null)))).sort();

function byChore<T extends { chore_id: string | null }>(rows: readonly T[]): Map<string, T[]> {
    const lists = new Map<string, T[]>();
    for (const row of rows) {
        if (!row.chore_id) continue;
        const list = lists.get(row.chore_id);
        if (list) list.push(row);
        else lists.set(row.chore_id, [row]);
    }
    return lists;
}

export function toChores(raw: RawChores): Chore[] {
    const versionsOf = byChore(raw.versions);
    const skipsOf = byChore(raw.skips);
    const timeOffFor = timeOffByChore(raw);
    // A chore is made with its first version and goes with its last, so one without any is not a chore yet.
    return raw.chores.flatMap((row) => (versionsOf.has(row.id) ? [toChore(row, versionsOf.get(row.id)!, skipsOf.get(row.id), timeOffFor(row.id))] : []));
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
