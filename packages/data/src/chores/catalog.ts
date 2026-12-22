import type { Row } from '../policy';
import { CHORE_TABLES, readChore, readChores, toChores } from '../powersync/chores';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, rowId, updateRow } from '../powersync/rows';
import { all, sqlFor, type Writer } from '../powersync/sql';
import type { Device } from '../powersync/device';
import type { QueryResult, ReadOptions } from '../query-result';
import { withEdit, type ChoreChanges } from './edits';
import { cancelEnd, cancelPause, endChore, pauseChore, restartChore, resumeChore, type ChoreSchedule } from './pause';
import type { Chore, ChoreOnDay, ChorePauseState, ChoreTerms, ChoreTiming, ChoreVersion, Day } from './types';
import { choreOn, VERSION_GROUPS } from './versions';

// The family's chores as a catalog: every chore there is, and making, changing and removing one. A parent's to
// change; everyone's to read. Each change is one local transaction.

const EMPTY: Chore[] = [];
const EMPTY_DAY: ChoreOnDay[] = [];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Live. Every chore with its versions, in the family's order. */
export function useChores(options?: ReadOptions): QueryResult<Chore[]> {
    return useLiveRead(currentDevice().db, [...CHORE_TABLES], readChores, toChores, EMPTY, [], options);
}

/** Live. Every chore as it is on a day, in the family's order. */
export function useChoresOn(day: Day, options?: ReadOptions): QueryResult<ChoreOnDay[]> {
    return useLiveRead(currentDevice().db, [...CHORE_TABLES], readChores, (raw) => toChores(raw).map((chore) => choreOn(chore, day)), EMPTY_DAY, [day], options);
}

/** What is true of a chore on every day it is due. A change to any of these changes them all, past days too. */
export interface ChoreFacts {
    title: string;
    description: string | null;
    exdates: readonly Day[];
    pauseState: ChorePauseState | null;
    hideFromDayList: boolean;
    estimatedDurationSecs: number | null;
    timing: ChoreTiming;
}

/** What a chore is made of. Changing a chore gives any of these; what is left out stays as it is. */
export interface ChoreDetails extends ChoreFacts, ChoreTerms {}

export type NewChore = Pick<ChoreDetails, 'title' | 'startDate'> & Partial<ChoreDetails>;

const time = (value: string | null | undefined): string | null => (value ? value : null);

/** A chore's timing as the columns that hold it. Every column is given, so a change of mode clears what the old one used. */
function timingColumns(timing: ChoreTiming): Row {
    const columns: Record<string, unknown> = {
        timing_mode: timing.mode,
        timing_window_key: null,
        timing_time: null,
        timing_start_time: null,
        timing_end_time: null,
        timing_marker_key: null,
        timing_chore_id: null,
        timing_event: null,
        timing_fallback_time: null,
    };
    switch (timing.mode) {
        case 'named_window':
            columns.timing_window_key = timing.windowKey;
            break;
        case 'before_time':
        case 'after_time':
            columns.timing_time = time(timing.time);
            break;
        case 'between_times':
            columns.timing_start_time = time(timing.startTime);
            columns.timing_end_time = time(timing.endTime);
            break;
        case 'before_marker':
        case 'after_marker':
            columns.timing_marker_key = timing.markerKey;
            columns.timing_event = timing.event;
            columns.timing_fallback_time = time(timing.fallbackTime);
            break;
        case 'before_chore':
        case 'after_chore':
            columns.timing_chore_id = timing.choreId;
            columns.timing_event = timing.event;
            columns.timing_fallback_time = time(timing.fallbackTime);
            break;
        default:
            break;
    }
    return columns;
}

function factColumns(details: Partial<ChoreFacts>): Row {
    const row: Record<string, unknown> = {};
    if (details.title !== undefined) {
        const title = typeof details.title === 'string' ? details.title.trim() : '';
        if (!title) throw new Error('A chore needs a title.');
        row.title = title;
    }
    if (details.description !== undefined) row.description = details.description;
    if (details.exdates !== undefined) row.exdates = [...details.exdates];
    if (details.pauseState !== undefined) row.pause_state = details.pauseState;
    if (details.hideFromDayList !== undefined) row.hide_from_day_list = details.hideFromDayList;
    if (details.estimatedDurationSecs !== undefined) row.estimated_duration_secs = details.estimatedDurationSecs;
    if (details.timing !== undefined) Object.assign(row, timingColumns(details.timing));
    return row;
}

/** The part of a change that can hold from a day on, checked. */
function termsIn(details: Partial<ChoreDetails>): ChoreChanges {
    const terms: Record<string, unknown> = {};
    for (const field of VERSION_GROUPS.flat()) if (details[field] !== undefined) terms[field] = details[field];
    const changes = terms as ChoreChanges;
    if (changes.startDate !== undefined && (typeof changes.startDate !== 'string' || !DAY.test(changes.startDate))) throw new Error('A chore needs the day it starts, as YYYY-MM-DD.');
    if (changes.rrule !== undefined) changes.rrule = changes.rrule ? changes.rrule.replace(/^RRULE:/i, '') : null;
    if (changes.assigneeIds) changes.assigneeIds = Array.from(new Set(changes.assigneeIds));
    return changes;
}

/** A version as the columns that hold it, with those it says nothing about empty. */
const versionColumns = (version: ChoreVersion): Row => ({
    start_date: version.startDate ?? null,
    rrule: version.rrule ?? null,
    is_ended: version.isEnded ?? null,
    assignee_ids: version.assigneeIds ? [...version.assigneeIds] : null,
    rotation_type: version.rotationType ?? null,
    starts_with: version.startsWith ?? null,
    is_joint: version.isJoint ?? null,
    is_up_for_grabs: version.isUpForGrabs ?? null,
    reward_type: version.rewardType ?? null,
    weight: version.weight ?? null,
    reward_amount: version.rewardAmount ?? null,
    reward_currency: version.rewardCurrency ?? null,
    changed_by: version.changedBy,
    changed_at: version.changedAt,
});

/** Writes what a chore's versions have become. Only what differs is written, so another device's change to the same day stands beside it. */
async function writeVersions(device: Device, writer: Writer, choreId: string, before: readonly ChoreVersion[], after: readonly ChoreVersion[]): Promise<void> {
    for (const version of after) {
        const held = before.find((other) => other.from === version.from);
        if (held === version) continue;
        const key = { chore_id: choreId, effective_from: version.from };
        if (held) await updateRow(device, writer, 'chore_versions', rowId('chore_versions', key), versionColumns(version));
        else await insertRow(device, writer, 'chore_versions', { ...key, ...versionColumns(version) });
    }
}

/** Adds a chore inside a mutation already under way, after every other in the family's order. Answers with its id. */
export async function writeNewChore(device: Device, writer: Writer, chore: NewChore): Promise<string> {
    const facts = factColumns({ timing: { mode: 'anytime' }, ...chore });
    const terms = termsIn({
        rrule: null, isEnded: false, assigneeIds: [], rotationType: 'none', isJoint: false, isUpForGrabs: false,
        rewardType: 'weight', weight: null, rewardAmount: null, rewardCurrency: null, ...chore,
    });
    const at = device.now().toISOString();
    const places = await all(writer, sqlFor.selectFrom('chores').select('sort_order'));
    const last = places.reduce((highest, row) => Math.max(highest, row.sort_order ?? 0), -1);
    const id = await insertRow(device, writer, 'chores', { id: device.createId(), ...facts, sort_order: last + 1, created_at: at });
    await writeVersions(device, writer, id, [], [{ ...terms, from: chore.startDate, changedBy: device.principal.familyMemberId, changedAt: at }]);
    return id;
}

/** Adds a chore, after every other in the family's order. Answers with its id. */
export async function addChore(chore: NewChore): Promise<string> {
    const device = currentDevice();
    // A chore with no title or start is refused before a transaction is begun.
    factColumns(chore);
    termsIn({ ...chore, startDate: chore.startDate ?? '' });
    return mutate(device, 'addChore', (writer) => writeNewChore(device, writer, chore));
}

/**
 * Changes a chore. Its title, description, time of day and the like change every day it is due. Who does it, when it
 * repeats and what it is worth change from a day on, `from`, which has to be given with any of them.
 */
export async function updateChore(choreId: string, changes: Partial<ChoreDetails>, from?: Day): Promise<void> {
    const device = currentDevice();
    const facts = factColumns(changes);
    const terms = termsIn(changes);
    const dated = Object.keys(terms).length > 0;
    if (dated && (typeof from !== 'string' || !DAY.test(from))) throw new Error('Choose the day this change applies from.');
    return mutate(device, 'updateChore', async (writer) => {
        const chore = await readChore(writer, choreId);
        if (!chore) throw new Error('That chore no longer exists.');
        await updateRow(device, writer, 'chores', choreId, facts);
        if (!dated) return;
        const edited = withEdit(chore, { from: from!, changes: terms, changedBy: device.principal.familyMemberId, changedAt: device.now().toISOString() });
        await writeVersions(device, writer, choreId, chore.versions, edited.versions);
    });
}

/** What a parent can do to when a chore runs, apart from changing its repeat. */
export type ScheduleChange =
    | { kind: 'pause'; from: Day; backOn: Day | null }
    | { kind: 'cancel-pause' }
    | { kind: 'resume'; on: Day }
    | { kind: 'end'; lastDay: Day }
    | { kind: 'cancel-end' }
    | { kind: 'restart'; on: Day };

function rescheduled(chore: Chore, change: ScheduleChange, today: Day, changedBy: string | null, now: Date): ChoreSchedule {
    switch (change.kind) {
        case 'pause':
            return pauseChore(chore, { from: change.from, backOn: change.backOn, today, now });
        case 'cancel-pause':
            return cancelPause(chore, today);
        case 'resume':
            return resumeChore(chore, { on: change.on, today, now });
        case 'end':
            return endChore(chore, { lastDay: change.lastDay, today, changedBy, now });
        case 'cancel-end':
            return cancelEnd(chore, { today, changedBy, now });
        default:
            return restartChore(chore, { on: change.on, today, changedBy, now });
    }
}

/** Pauses, resumes, ends or restarts a chore. `today` is the family's. */
export async function changeChoreSchedule(choreId: string, change: ScheduleChange, today: Day): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'changeChoreSchedule', async (writer) => {
        const chore = await readChore(writer, choreId);
        if (!chore) throw new Error('That chore no longer exists.');
        const next = rescheduled(chore, change, today, device.principal.familyMemberId, device.now());
        await updateRow(device, writer, 'chores', choreId, { exdates: [...next.exdates], pause_state: next.pauseState });
        await writeVersions(device, writer, choreId, chore.versions, next.versions);
    });
}

/** Removes a chore. What was done about it, and its place in any routine, goes with it on the server. */
export async function removeChore(choreId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeChore', async (writer) => {
        const versions = await all(writer, sqlFor.selectFrom('chore_versions').select('id').where('chore_id', '=', choreId));
        for (const row of versions) await deleteRow(device, writer, 'chore_versions', row.id);
        await deleteRow(device, writer, 'chores', choreId);
    });
}

/** Puts the chores in a new order: those named, in the order given, then the rest as they were. */
export async function reorderChores(orderedIds: readonly string[]): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'reorderChores', async (writer) => {
        const every = await all(writer, sqlFor.selectFrom('chores').select('id').orderBy('sort_order').orderBy('id'));
        const known = new Set(every.map((row) => row.id));
        const named = orderedIds.filter((id, index) => known.has(id) && orderedIds.indexOf(id) === index);
        let place = 0;
        for (const id of [...named, ...every.map((row) => row.id).filter((id) => !named.includes(id))]) await updateRow(device, writer, 'chores', id, { sort_order: place++ });
    });
}

/** Gives several chores the same timing at once, as when the window they were in is taken away. */
export async function setChoresTiming(choreIds: readonly string[], timing: ChoreTiming): Promise<void> {
    const device = currentDevice();
    const columns = timingColumns(timing);
    return mutate(device, 'setChoresTiming', async (writer) => {
        for (const id of choreIds) await updateRow(device, writer, 'chores', id, columns);
    });
}
