import { familyDay, dayToDate, isDay } from '../chores/family-day';
import { SETTING_DEFINITIONS } from '../settings/definitions';
import { isSkipped } from '../chores/occurrences';
import { assigneesOn } from '../chores/schedule';
import { choreOn, termsOn } from '../chores/versions';
import { completionId as recordId } from '../chores/completion-id';
import type { ChoresBackend } from '../chores/backend';
import type { Chore, ChoreCompletionInput, ChoreCompletionResult, ChoreDay, Day } from '../chores/types';
import { toServerForm } from '../policy';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Device } from './device';
import { useLiveRead } from './live';
import { ensureInsert, ensureUpdate, mutate } from './mutate';
import type { ClientDatabase } from './schema';
import { all, first, fromJson, run, sqlFor, type Reader, type Writer } from './sql';
import { morningIn, toChores, toCompletion, type RawChores } from './chore-rows';

export { toChores, toCompletion };

type CompletionRow = ClientDatabase['chore_completions'];

interface RawChoreDay extends RawChores {
    completions: CompletionRow[];
}

/** The tables a chore is read from. */
export const CHORE_TABLES = ['chores', 'chore_versions', 'chore_skips', 'time_off', 'time_off_jobs', 'settings'] as const;

/** Every chore with its versions, the days it is called off for and everyone's time off, in the family's order; or one. */
export async function readChores(reader: Reader, choreId?: string): Promise<RawChores> {
    let chores = sqlFor.selectFrom('chores').selectAll().orderBy('sort_order').orderBy('id');
    let versions = sqlFor.selectFrom('chore_versions').selectAll().orderBy('effective_from');
    let skips = sqlFor.selectFrom('chore_skips').selectAll().orderBy('day');
    let timeOffJobs = sqlFor.selectFrom('time_off_jobs').selectAll().orderBy('id');
    if (choreId !== undefined) {
        chores = chores.where('id', '=', choreId);
        versions = versions.where('chore_id', '=', choreId);
        skips = skips.where('chore_id', '=', choreId);
        timeOffJobs = timeOffJobs.where('chore_id', '=', choreId);
    }
    const timeOff = await all(reader, sqlFor.selectFrom('time_off').selectAll().orderBy('id'));
    return {
        chores: await all(reader, chores),
        versions: await all(reader, versions),
        skips: await all(reader, skips),
        timeOff,
        timeOffJobs: await all(reader, timeOffJobs),
        morning: timeOff.some((off) => off.from_afternoon) ? await readMorning(reader) : [],
    };
}

/** The chores that belong to the morning. It takes every chore to say, because one can be timed against another. */
export async function readMorning(reader: Reader): Promise<string[]> {
    const schedule = await first(reader, sqlFor.selectFrom('settings').select('value').where('id', '=', SETTING_DEFINITIONS.householdSchedule.name));
    return morningIn(await all(reader, sqlFor.selectFrom('chores').selectAll()), schedule?.value);
}

/** One chore, or `null` when there is no such chore. */
export const readChore = async (reader: Reader, choreId: string): Promise<Chore | null> => toChores(await readChores(reader, choreId))[0] ?? null;

/** Three flat reads, each on an indexed column, taken at one moment. */
export async function readChoreDay(reader: Reader, day: Day): Promise<RawChoreDay> {
    return {
        ...(await readChores(reader)),
        completions: await all<CompletionRow>(reader, sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '=', day).orderBy('id')),
    };
}

export function toChoreDay(day: Day, raw: RawChoreDay): ChoreDay {
    return { day, chores: toChores(raw).map((chore) => choreOn(chore, day)), completions: raw.completions.map(toCompletion) };
}

/** The entry the family's history gets for a chore marked done or not done, with whom it affected. */
async function recordInHistory(device: Device, writer: Writer, input: ChoreCompletionInput, title: string, done: boolean, occurredAt: string, taken?: { id: string; at: string }): Promise<void> {
    const eventId = device.createId();
    const actorId = input.markedBy || input.memberId;
    const metadata = { choreTitle: title, completed: done, dateDue: input.day, ...(input.undo && { undo: input.undo }), ...(taken && { reopened: taken }), ...(done && input.earlyFor && { earlyConfirmedFor: input.earlyFor }) };
    const event = {
        id: eventId,
        occurred_at: occurredAt,
        domain: 'chores',
        action_type: done ? 'chore_marked_done' : 'chore_marked_undone',
        summary: done && input.earlyFor ? `Completed "${title}" early for ${input.day}` : done ? `Completed "${title}"` : `Marked "${title}" not done`,
        source: 'manual',
        actor_id: actorId,
        chore_id: input.choreId,
        scheduled_for: input.day,
    };
    ensureInsert(device, 'history_events', { ...event, metadata });
    await run(writer, sqlFor.insertInto('history_events').values({ ...event, metadata: JSON.stringify(metadata) }));
    const affected = { history_event_id: eventId, family_member_id: input.memberId };
    ensureInsert(device, 'history_event_members', affected);
    await run(writer, sqlFor.insertInto('history_event_members').values({ id: `${eventId}.${input.memberId}`, ...affected }));
}

/** The family's day at an instant, by the household's settings as the device holds them. */
export async function familyDayAt(reader: Reader, instant: Date): Promise<Day> {
    const { householdSchedule, householdTimeZone } = SETTING_DEFINITIONS;
    const settings = await all(reader, sqlFor.selectFrom('settings').selectAll().where('id', 'in', [householdSchedule.name, householdTimeZone.name]));
    const stored = (name: string) => fromJson(settings.find(row => row.id === name)?.value ?? null);
    return familyDay(instant, householdSchedule.decode(stored(householdSchedule.name)), householdTimeZone.decode(stored(householdTimeZone.name)));
}

function changeCompletion(device: Device, input: ChoreCompletionInput, done: boolean): Promise<ChoreCompletionResult> {
    return mutate(device, done ? 'completeChore' : input.undo ? 'undoChore' : 'reopenChore', (writer) => writeCompletion(device, writer, input, done));
}

/** Checks a chore off, or takes that back, inside a mutation already under way, with its history entry. */
export async function writeCompletion(device: Device, writer: Writer, input: ChoreCompletionInput, done: boolean): Promise<ChoreCompletionResult> {
    const instant = device.now();
    if (!isDay(input.day)) throw new Error('Choose a valid day.');
    const today = await familyDayAt(writer, instant);
    if (input.day < today && device.principal.type !== 'parent') throw new Error('Only a parent can change work on a past day.');
    if (done && input.day > today && input.earlyFor !== input.day) throw new Error('Confirm the due day before marking early.');
    if (input.earlyFor && (input.earlyFor !== input.day || input.day <= today)) throw new Error('The day changed. Check the date again.');
    const chore = await readChore(writer, input.choreId);
    if (!chore) throw new Error('That chore no longer exists.');
    const onDay = await all<CompletionRow>(writer, sqlFor.selectFrom('chore_completions').selectAll().where('chore_id', '=', input.choreId).where('date_due', '=', input.day));
    const mine = onDay.find((row) => row.completed_by === input.memberId) ?? null;
    const upForGrabs = termsOn(chore, input.day).isUpForGrabs;
    const { title } = chore;
    if (done && isSkipped(chore, input.day)) throw new Error('This chore has been skipped for that day.');
    const occurredAt = instant.toISOString();
    if (done && (input.earlyFor || chore.timeOff?.length)) {
        const recipient = await first(writer, sqlFor.selectFrom('family_members').select('id').where('id', '=', input.memberId));
        if (!recipient || !assigneesOn(chore, dayToDate(input.day)).includes(input.memberId)) throw new Error('This chore is no longer assigned to that person on this day.');
    }
    // Whoever makes the change is on the row when it is not the person's own: a parent, or a brother or sister.
    const markedBy = input.markedBy && input.markedBy !== input.memberId ? input.markedBy : null;

    const actor = device.actor();
    if (!actor) throw new Error('Pick who is checking off chores first.');
    if (input.markedBy && actor !== input.markedBy) throw new Error('Someone else is checking off chores now. Try again.');
    if (!done) {
        if (input.undo && (mine?.id !== input.undo.id || !mine.completed_at || mine.marked_by !== markedBy || Date.parse(mine.completed_at) !== Date.parse(input.undo.at))) {
            throw new Error('This checkoff has changed. Check the latest entry before undoing.');
        }
        if (!mine || mine.completed_at === null) return { status: 'unchanged' };
        ensureUpdate(device, 'chore_completions', toServerForm('chore_completions', mine), { completed_at: null, not_done: false, marked_by: markedBy });
        await run(writer, sqlFor.updateTable('chore_completions').set({ completed_at: null, not_done: 0, marked_by: markedBy }).where('id', '=', mine.id));
        await recordInHistory(device, writer, input, title, false, occurredAt, { id: mine.id, at: mine.completed_at });
        return { status: 'reopened', completionId: mine.id };
    }

    // Up for grabs: once someone has done it today, it is done for everyone.
    const doneByOther = upForGrabs ? onDay.find((row) => row.completed_at !== null && row.completed_by !== input.memberId) : undefined;
    if (doneByOther && !(mine && mine.completed_at !== null)) return { status: 'claimed', claimedBy: doneByOther.completed_by ?? '' };
    if (mine && mine.completed_at !== null) return { status: 'unchanged' };

    if (mine) {
        ensureUpdate(device, 'chore_completions', toServerForm('chore_completions', mine), { completed_at: occurredAt, not_done: false, marked_by: markedBy });
        await run(writer, sqlFor.updateTable('chore_completions').set({ completed_at: occurredAt, not_done: 0, marked_by: markedBy }).where('id', '=', mine.id));
        await recordInHistory(device, writer, input, title, true, occurredAt);
        return { status: 'completed', completionId: mine.id, ...(markedBy && {recordedAt: occurredAt}) };
    }

    const completionId = recordId(input.choreId, input.memberId, input.day, upForGrabs);
    const released = onDay.find((row) => row.id === completionId) ?? null;
    if (released) {
        // Someone checked it off and took that back. It is taken over, not made a second time.
        const changes = { completed_by: input.memberId, marked_by: markedBy, completed_at: occurredAt, not_done: false };
        ensureUpdate(device, 'chore_completions', toServerForm('chore_completions', released), changes);
        await run(writer, sqlFor.updateTable('chore_completions').set({ ...changes, not_done: 0 }).where('id', '=', completionId));
    } else {
        const completion = { id: completionId, chore_id: input.choreId, completed_by: input.memberId, marked_by: markedBy, date_due: input.day, completed_at: occurredAt };
        ensureInsert(device, 'chore_completions', { ...completion, not_done: false, allowance_awarded: false });
        await run(writer, sqlFor.insertInto('chore_completions').values({ ...completion, not_done: 0, allowance_awarded: 0 }));
    }
    await recordInHistory(device, writer, input, title, true, occurredAt);
    return { status: 'completed', completionId, ...(markedBy && {recordedAt: occurredAt}) };
}

const EMPTY_DAY = (day: Day): ChoreDay => ({ day, chores: [], completions: [] });

export function createPowerSyncChoresBackend(device: Device): ChoresBackend {
    return {
        useChoreDay(day: Day, options?: ReadOptions): QueryResult<ChoreDay> {
            return useLiveRead(
                device.db,
                [...CHORE_TABLES, 'chore_completions'],
                (reader) => readChoreDay(reader, day),
                (raw) => toChoreDay(day, raw),
                EMPTY_DAY(day),
                [day],
                options
            );
        },
        completeChore: (input) => changeCompletion(device, input, true),
        reopenChore: (input) => changeCompletion(device, input, false),
    };
}
