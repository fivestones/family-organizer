import { familyDay, dayToDate, isDay } from '../chores/family-day';
import { SETTING_DEFINITIONS } from '../settings/definitions';
import { assigneesOn } from '../chores/schedule';
import { createChoreCompletionRecordId } from '@family-organizer/shared-core';
import type { ChoresBackend } from '../chores/backend';
import type { Chore, ChoreCompletionInput, ChoreCompletionResult, ChoreDay, Day } from '../chores/types';
import { toServerForm } from '../policy';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Device } from './device';
import { useLiveRead } from './live';
import { ensureInsert, ensureUpdate, mutate } from './mutate';
import type { ClientDatabase } from './schema';
import { all, first, flag, fromJson, run, sqlFor, type Reader, type Writer } from './sql';
import { toChore, toCompletion } from './chore-rows';

export { toChore, toCompletion };

type ChoreRow = ClientDatabase['chores'];
type CompletionRow = ClientDatabase['chore_completions'];
type AssigneeRow = Pick<ClientDatabase['chore_assignees'], 'chore_id' | 'family_member_id'>;

interface RawChoreDay {
    chores: ChoreRow[];
    assignees: AssigneeRow[];
    timeOff: ClientDatabase['chore_time_off'][];
    completions: CompletionRow[];
}

/** Every chore with who it is assigned to, in the family's order. */
export async function readChores(reader: Reader): Promise<Pick<RawChoreDay, 'chores' | 'assignees' | 'timeOff'>> {
    return {
        chores: await all<ChoreRow>(reader, sqlFor.selectFrom('chores').selectAll().orderBy('sort_order').orderBy('id')),
        timeOff: await all(reader, sqlFor.selectFrom('chore_time_off').selectAll().orderBy('id')),
        assignees: await all<AssigneeRow>(reader, sqlFor.selectFrom('chore_assignees').select(['chore_id', 'family_member_id']).orderBy('position').orderBy('family_member_id')),
    };
}

export function toChores(raw: Pick<RawChoreDay, 'chores' | 'assignees' | 'timeOff'>): Chore[] {
    return [...toChoreDay('', { ...raw, completions: [] }).chores];
}

/** Three flat reads, each on an indexed column, taken at one moment. */
export async function readChoreDay(reader: Reader, day: Day): Promise<RawChoreDay> {
    return {
        ...(await readChores(reader)),
        completions: await all<CompletionRow>(reader, sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '=', day).orderBy('id')),
    };
}

export function toChoreDay(day: Day, raw: RawChoreDay): ChoreDay {
    const assigneesOf = new Map<string, string[]>();
    for (const row of raw.assignees) {
        if (!row.chore_id || !row.family_member_id) continue;
        const list = assigneesOf.get(row.chore_id) ?? [];
        list.push(row.family_member_id);
        assigneesOf.set(row.chore_id, list);
    }
    return { day, chores: raw.chores.map((row) => toChore(row, assigneesOf.get(row.id) ?? [], raw.timeOff)), completions: raw.completions.map(toCompletion) };
}

/** The entry the family's history gets for a chore ticked or un-ticked, with whom it affected. */
async function recordInHistory(device: Device, writer: Writer, input: ChoreCompletionInput, title: string, done: boolean, occurredAt: string): Promise<void> {
    const eventId = device.createId();
    const actorId = input.markedBy || input.memberId;
    const metadata = { choreTitle: title, completed: done, dateDue: input.day, ...(input.undo && { undo: input.undo }), ...(done && input.earlyFor && { earlyConfirmedFor: input.earlyFor }) };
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

function changeCompletion(device: Device, input: ChoreCompletionInput, done: boolean): Promise<ChoreCompletionResult> {
    return mutate(device, done ? 'completeChore' : input.undo ? 'undoChore' : 'reopenChore', (writer) => writeCompletion(device, writer, input, done));
}

/** Ticks or un-ticks a chore inside a mutation already under way, with its history entry. */
export async function writeCompletion(device: Device, writer: Writer, input: ChoreCompletionInput, done: boolean): Promise<ChoreCompletionResult> {
    const instant = device.now();
    if (!isDay(input.day)) throw new Error('Choose a valid day.');
    const { householdSchedule, householdTimeZone } = SETTING_DEFINITIONS;
    const settings = await all(writer, sqlFor.selectFrom('settings').selectAll().where('id', 'in', [householdSchedule.name, householdTimeZone.name]));
    const stored = (name: string) => fromJson(settings.find(row => row.id === name)?.value ?? null);
    const today = familyDay(instant, householdSchedule.decode(stored(householdSchedule.name)), householdTimeZone.decode(stored(householdTimeZone.name)));
    if (input.day < today && device.principal.type !== 'parent') throw new Error('Only a parent can change work on a past day.');
    if (done && input.day > today && input.earlyFor !== input.day) throw new Error('Confirm the due day before marking early.');
    if (input.earlyFor && (input.earlyFor !== input.day || input.day <= today)) throw new Error('The day changed. Check the date again.');
    const chore = await first(writer, sqlFor.selectFrom('chores').selectAll().where('id', '=', input.choreId));
    if (!chore) throw new Error('That chore no longer exists.');
    const onDay = await all<CompletionRow>(writer, sqlFor.selectFrom('chore_completions').selectAll().where('chore_id', '=', input.choreId).where('date_due', '=', input.day));
    const mine = onDay.find((row) => row.completed_by === input.memberId) ?? null;
    const upForGrabs = flag(chore.is_up_for_grabs);
    const title = chore.title ?? '';
    const occurredAt = instant.toISOString();
    const hasTimeOff = done && await first(writer, sqlFor.selectFrom('chore_time_off').select('id').where('chore_id','=',input.choreId));
    if (done && (input.earlyFor || hasTimeOff)) {
        const current = toChores(await readChores(writer)).find(c => c.id === input.choreId);
        const recipient = await first(writer, sqlFor.selectFrom('family_members').select('id').where('id', '=', input.memberId));
        if (!recipient || !current || !assigneesOn(current, dayToDate(input.day)).includes(input.memberId)) throw new Error('This chore is no longer assigned to that person on this day.');
    }
    // Whoever makes the change is on the row when it is not the person's own: a parent, or a brother or sister.
    const markedBy = input.markedBy && input.markedBy !== input.memberId ? input.markedBy : null;

    if (input.markedBy && device.principal.familyMemberId !== input.markedBy) throw new Error('The signed-in person changed.');
    if (!done) {
        if (input.undo && (mine?.id !== input.undo.id || !mine.completed_at || mine.marked_by !== markedBy || Date.parse(mine.completed_at) !== Date.parse(input.undo.at))) {
            throw new Error('This checkoff has changed. Check the latest entry before undoing.');
        }
        if (!mine || mine.completed_at === null) return { status: 'unchanged' };
        ensureUpdate(device, 'chore_completions', toServerForm('chore_completions', mine), { completed_at: null, not_done: false, marked_by: markedBy });
        await run(writer, sqlFor.updateTable('chore_completions').set({ completed_at: null, not_done: 0, marked_by: markedBy }).where('id', '=', mine.id));
        await recordInHistory(device, writer, input, title, false, occurredAt);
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

    // An up-for-grabs completion has an id worked out from its chore and day, so two devices that each make
    // one offline make the same row and the server can see that they did.
    const completionId = createChoreCompletionRecordId(input.choreId, input.day, upForGrabs, device.createId);
    const released = onDay.find((row) => row.id === completionId) ?? null;
    if (released) {
        // Someone ticked it and un-ticked it again. It is taken over, not made a second time.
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
                ['chores', 'chore_assignees', 'chore_time_off', 'chore_completions'],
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
