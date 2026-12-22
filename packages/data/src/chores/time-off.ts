import { currentDevice } from '../powersync/current';
import { readChores, toChores, toCompletion, writeCompletion } from '../powersync/chores';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, updateRow } from '../powersync/rows';
import { all, sqlFor, type Reader } from '../powersync/sql';
import { toTimeOff } from '../powersync/chore-rows';
import type { QueryResult, ReadOptions } from '../query-result';
import { addDays, dayToDate, isDay } from './family-day';
import { dayKey, occurrencesBetween } from './occurrences';
import { firstCompletion, isDone, peopleOn } from './schedule';
import { inOrder, isDayOff, rotates } from './turns';
import type { Chore, ChoreCompletion, ChoreTimeOff, Day, TimeOff, TimeOffJob } from './types';
import { termsOn } from './versions';

// Time off: someone is away for some days, and who does their chores on them
// (docs/chore-walkthroughs/large-families/implementation-plan.md, "6. Time off that covers only the days off").

export interface TimeOffChange extends Pick<TimeOff, 'memberId' | 'firstDay' | 'returnDay' | 'everyChore' | 'coverBy'> {
    /** The one being changed. */
    id?: string;
    owesTurns: boolean;
    /** The chores chosen, and any covered in a way of their own. With `everyChore`, one left out goes by `coverBy`. */
    jobs: readonly TimeOffJob[];
    /** Days already over go to whoever stands in as well. Otherwise nobody owes them. */
    coverPast?: boolean;
    /** Completions of theirs in these dates that are to be undone. The others stay, and so do their days. */
    takeBack?: readonly string[];
}

interface Known {
    /** The family's. */
    today: Day;
    /** Those of the days off, at least. */
    completions: readonly ChoreCompletion[];
}

/** What a time off not saved yet is called in a preview. */
const NEW = 'new';

/**
 * The family's chores with a time off made or changed: what the form shows, and what saving it keeps. A day that has
 * already been done stays with whoever did it, a day that is over and was not done is nobody's, and a day over under
 * the time off as it was before stays as it was.
 */
export function withTimeOff(chores: readonly Chore[], change: TimeOffChange, { today, completions }: Known): Chore[] {
    const id = change.id ?? NEW;
    const jobs = new Map(change.jobs.map((job) => [job.choreId, job.cover]));
    const undone = new Set(change.takeBack);
    const done = completions.filter((completion) => isDone(completion) && !undone.has(completion.id) && isDayOff(change, completion.dateDue));

    return chores.map((chore) => {
        const previous = chore.timeOff?.find((off) => off.id === id);
        const others = chore.timeOff?.filter((off) => off.id !== id) ?? [];
        const cover = jobs.get(chore.id);
        if (!cover && !change.everyChore) return previous ? { ...chore, timeOff: others } : chore;
        const off: ChoreTimeOff = {
            id,
            memberId: change.memberId,
            firstDay: change.firstDay,
            returnDay: change.returnDay,
            everyChore: change.everyChore,
            cover: !cover || cover.kind === 'usual' ? { kind: 'usual', memberId: change.coverBy } : cover,
            owesFrom: change.owesTurns ? (previous?.owesFrom ?? today) : null,
            days: {},
            createdAt: previous?.createdAt ?? null,
        };
        const present = { ...chore, timeOff: others };
        const covered = { ...chore, timeOff: inOrder([...others, off]) };

        const days: Record<Day, string | null> = {};
        for (const date of occurrencesBetween(chore, dayToDate(change.firstDay), dayToDate(addDays(change.returnDay, -1)))) {
            const day = dayKey(date);
            const terms = termsOn(chore, day);
            if (terms.isUpForGrabs || !peopleOn(present, date).includes(change.memberId)) continue;
            const marks = done.filter((completion) => completion.choreId === chore.id && completion.dateDue === day);
            const shared = terms.assigneeIds.length > 1 && !rotates(terms);
            let kept: string | null | undefined;
            if (marks.some((mark) => mark.completedBy === change.memberId)) kept = change.memberId;
            else if (shared) continue;
            else if (marks.length > 0) kept = firstCompletion(marks)!.completedBy;
            else if (day < today) kept = previous && isDayOff(previous, day) ? (peopleOn(chore, date)[0] ?? null) : change.coverPast ? undefined : null;
            if (kept !== undefined && (peopleOn(covered, date)[0] ?? null) !== kept) days[day] = kept;
        }
        return Object.keys(days).length > 0 ? { ...chore, timeOff: inOrder([...others, { ...off, days }]) } : covered;
    });
}

/** The family's chores as they would be had a time off never been entered. */
export const withoutTimeOff = (chores: readonly Chore[], id: string): Chore[] =>
    chores.map((chore) => (chore.timeOff?.some((off) => off.id === id) ? { ...chore, timeOff: chore.timeOff.filter((off) => off.id !== id) } : chore));

/** The completions of theirs inside the days off, on days that would otherwise go to someone else or to nobody. */
export const doneWhileOff = (chores: readonly Chore[], change: TimeOffChange, completions: readonly ChoreCompletion[]): ChoreCompletion[] => {
    const covered = new Set(change.everyChore ? chores.map((chore) => chore.id) : change.jobs.map((job) => job.choreId));
    const upForGrabs = (completion: ChoreCompletion) => termsOn(chores.find((chore) => chore.id === completion.choreId)!, completion.dateDue).isUpForGrabs;
    return completions.filter((each) => isDone(each) && each.completedBy === change.memberId && covered.has(each.choreId) && isDayOff(change, each.dateDue) && !upForGrabs(each));
};

/** Saves a time off, new or changed, in one step. `today` is the family's. */
export async function saveTimeOff(change: TimeOffChange, today: Day): Promise<string> {
    const device = currentDevice();
    if (!isDay(change.firstDay) || !isDay(change.returnDay) || change.firstDay >= change.returnDay) throw new Error('The day they are back must come after the first day off.');
    if (!change.everyChore && change.jobs.length === 0) throw new Error('Choose at least one chore.');
    return mutate(device, 'saveTimeOff', async (writer) => {
        const raw = await readChores(writer);
        if (change.id && !raw.timeOff.some((row) => row.id === change.id)) throw new Error('This time off has been removed. Close it and look again.');
        const rows = await all(
            writer,
            sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '>=', change.firstDay).where('date_due', '<', change.returnDay).where('completed_at', 'is not', null)
        );
        const completions = rows.map(toCompletion);
        const next = withTimeOff(toChores(raw), change, { today, completions });

        const id = change.id ?? device.createId();
        const held = raw.timeOff.find((row) => row.id === id);
        const columns = {
            first_day: change.firstDay,
            return_day: change.returnDay,
            every_chore: change.everyChore,
            cover_by: change.coverBy,
            owes_from: change.owesTurns ? (held?.owes_from ?? today) : null,
        };
        if (held) await updateRow(device, writer, 'time_off', id, columns);
        else await insertRow(device, writer, 'time_off', { id, family_member_id: change.memberId, ...columns, created_by: device.principal.familyMemberId, created_at: device.now().toISOString() });

        const kept = new Set<string>();
        for (const chore of next) {
            const off = chore.timeOff?.find((each) => each.id === (change.id ?? NEW));
            const chosen = change.jobs.some((job) => job.choreId === chore.id);
            // One that only goes by the time off itself needs no row.
            if (!off || (!chosen && Object.keys(off.days).length === 0)) continue;
            const row = `${id}.${chore.id}`;
            kept.add(row);
            const job = { cover: off.cover.kind === 'usual' ? null : off.cover.kind, cover_by: off.cover.kind === 'person' ? off.cover.memberId : null, days: off.days };
            if (raw.timeOffJobs.some((each) => each.id === row)) await updateRow(device, writer, 'time_off_jobs', row, job);
            else await insertRow(device, writer, 'time_off_jobs', { time_off_id: id, chore_id: chore.id, ...job });
        }
        for (const row of raw.timeOffJobs) if (row.time_off_id === id && !kept.has(row.id)) await deleteRow(device, writer, 'time_off_jobs', row.id);

        const undone = new Set(change.takeBack);
        for (const each of completions)
            if (undone.has(each.id)) await writeCompletion(device, writer, { choreId: each.choreId, memberId: each.completedBy, day: each.dateDue, markedBy: device.principal.familyMemberId }, false);
        return id;
    });
}

/** Takes a time off away: every day of it is as though it had never been entered. */
export async function cancelTimeOff(id: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'cancelTimeOff', async (writer) => {
        const jobs = await all(writer, sqlFor.selectFrom('time_off_jobs').select('id').where('time_off_id', '=', id));
        for (const job of jobs) await deleteRow(device, writer, 'time_off_jobs', job.id);
        await deleteRow(device, writer, 'time_off', id);
    });
}

const readTimeOff = async (reader: Reader) => ({
    timeOff: await all(reader, sqlFor.selectFrom('time_off').selectAll().orderBy('first_day').orderBy('id')),
    timeOffJobs: await all(reader, sqlFor.selectFrom('time_off_jobs').selectAll().orderBy('id')),
});

/** Live. Every time off, by its first day. */
export function useTimeOff(options?: ReadOptions): QueryResult<TimeOff[]> {
    return useLiveRead(currentDevice().db, ['time_off', 'time_off_jobs'], readTimeOff, toTimeOff, [], [], options);
}
