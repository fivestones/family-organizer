import { currentDevice } from '../powersync/current';
import { readChores, readMorning, toChores, toCompletion, writeCompletion } from '../powersync/chores';
import { useLiveRead } from '../powersync/live';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor, type Reader } from '../powersync/sql';
import { toTimeOff } from '../powersync/chore-rows';
import type { QueryResult, ReadOptions } from '../query-result';
import { backOn, isDayOff, lastDayOff } from './away';
import { addDays, dayToDate, isDay } from './family-day';
import { dayKey, occurrencesBetween } from './occurrences';
import { firstCompletion, isDone, peopleOn } from './schedule';
import { inOrder, rotates } from './turns';
import type { Chore, ChoreCompletion, ChoreTimeOff, Day, TimeOff, TimeOffJob } from './types';
import { termsOn } from './versions';

// Time off: someone is away for some days, and who does their chores on them
// (docs/chore-walkthroughs/large-families/implementation-plan.md, "6. Time off that covers only the days off").

export interface TimeOffChange extends Pick<TimeOff, 'memberId' | 'firstDay' | 'returnDay' | 'everyChore' | 'coverBy'>, Partial<Pick<TimeOff, 'repeatWeeks' | 'daysHere' | 'lastDay' | 'fromAfternoon'>> {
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
    /** The chores that belong to the morning (`morningChores`), for someone who changes over in the afternoon. */
    morning?: ReadonlySet<string>;
}

/** The days a change comes to, for a chore. */
const daysOff = (change: TimeOffChange, isMorning: boolean) => ({
    firstDay: change.firstDay,
    returnDay: change.returnDay,
    repeatWeeks: change.repeatWeeks ?? null,
    daysHere: change.daysHere ?? [],
    lastDay: change.lastDay ?? null,
    fromAfternoon: change.fromAfternoon ?? false,
    aDayLater: isMorning && Boolean(change.fromAfternoon),
});

/** What a time off not saved yet is called in a preview. */
const NEW = 'new';

/**
 * The family's chores with a time off made or changed: what the form shows, and what saving it keeps. A day that has
 * already been done stays with whoever did it, a day that is over and was not done is nobody's, and a day over under
 * the time off as it was before stays as it was.
 */
export function withTimeOff(chores: readonly Chore[], change: TimeOffChange, { today, completions, morning }: Known): Chore[] {
    const id = change.id ?? NEW;
    const jobs = new Map(change.jobs.map((job) => [job.choreId, job.cover]));
    const undone = new Set(change.takeBack);
    const done = completions.filter((completion) => isDone(completion) && !undone.has(completion.id) && completion.dateDue >= change.firstDay);
    // Only a day that is over, or that someone has already done, can go otherwise than by the cover.
    const latest = done.reduce((last, completion) => (completion.dateDue > last ? completion.dateDue : last), today);

    return chores.map((chore) => {
        const previous = chore.timeOff?.find((off) => off.id === id);
        const others = chore.timeOff?.filter((off) => off.id !== id) ?? [];
        const cover = jobs.get(chore.id);
        if (!cover && !change.everyChore) return previous ? { ...chore, timeOff: others } : chore;
        const off: ChoreTimeOff = {
            id,
            memberId: change.memberId,
            ...daysOff(change, morning?.has(chore.id) ?? false),
            everyChore: change.everyChore,
            cover: !cover || cover.kind === 'usual' ? { kind: 'usual', memberId: change.coverBy } : cover,
            owesFrom: change.owesTurns ? (previous?.owesFrom ?? today) : null,
            days: {},
            createdAt: previous?.createdAt ?? null,
        };
        const present = { ...chore, timeOff: others };
        const covered = { ...chore, timeOff: inOrder([...others, off]) };

        const days: Record<Day, string | null> = {};
        const last = lastDayOff(off);
        for (const date of occurrencesBetween(chore, dayToDate(change.firstDay), dayToDate(last && last < latest ? last : latest))) {
            const day = dayKey(date);
            if (!isDayOff(off, day)) continue;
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

/** The family's chores as they would be had a time off never been entered, or with one that repeats stopped: `from` is then the first day that is not off. */
export const withoutTimeOff = (chores: readonly Chore[], id: string, from?: Day): Chore[] =>
    chores.map((chore) =>
        chore.timeOff?.some((off) => off.id === id)
            ? { ...chore, timeOff: chore.timeOff.flatMap((off) => (off.id !== id ? [off] : from && from > off.firstDay ? [{ ...off, lastDay: addDays(from, -1) }] : [])) }
            : chore
    );

/** The completions of theirs inside the days off, on days that would otherwise go to someone else or to nobody. */
export const doneWhileOff = (chores: readonly Chore[], change: TimeOffChange, { completions, morning }: Omit<Known, 'today'>): ChoreCompletion[] => {
    const covered = new Set(change.everyChore ? chores.map((chore) => chore.id) : change.jobs.map((job) => job.choreId));
    const upForGrabs = (completion: ChoreCompletion) => termsOn(chores.find((chore) => chore.id === completion.choreId)!, completion.dateDue).isUpForGrabs;
    return completions.filter((each) => isDone(each) && each.completedBy === change.memberId && covered.has(each.choreId) && isDayOff(daysOff(change, morning?.has(each.choreId) ?? false), each.dateDue) && !upForGrabs(each));
};

/** Saves a time off, new or changed, in one step. `today` is the family's. */
export async function saveTimeOff(change: TimeOffChange, today: Day): Promise<string> {
    const device = currentDevice();
    if (!isDay(change.firstDay) || !isDay(change.returnDay) || change.firstDay >= change.returnDay) throw new Error('The day they are back must come after the first day off.');
    const { repeatWeeks, daysHere, lastDay, fromAfternoon } = daysOff(change, false);
    const cycleEnds = repeatWeeks && addDays(change.firstDay, repeatWeeks * 7);
    if (cycleEnds && !backOn({ ...change, repeatWeeks, daysHere, lastDay: null }, change.firstDay)) throw new Error('They must be here on at least one day before it comes round again.');
    if (lastDay && lastDay < change.firstDay) throw new Error('The last day must not come before the first day off.');
    if (!change.everyChore && change.jobs.length === 0) throw new Error('Choose at least one chore.');
    return mutate(device, 'saveTimeOff', async (writer) => {
        const raw = await readChores(writer);
        if (change.id && !raw.timeOff.some((row) => row.id === change.id)) throw new Error('This time off has been removed. Close it and look again.');
        const rows = await all(
            writer,
            sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '>=', change.firstDay).where('completed_at', 'is not', null)
        );
        const completions = rows.map(toCompletion);
        const next = withTimeOff(toChores(raw), change, { today, completions, morning: new Set(fromAfternoon ? await readMorning(writer) : []) });

        const id = change.id ?? device.createId();
        const held = raw.timeOff.find((row) => row.id === id);
        const columns = {
            first_day: change.firstDay,
            return_day: change.returnDay,
            every_chore: change.everyChore,
            cover_by: change.coverBy,
            owes_from: change.owesTurns ? (held?.owes_from ?? today) : null,
            repeat_weeks: repeatWeeks,
            days_here: repeatWeeks ? daysHere : [],
            last_day: repeatWeeks ? lastDay : null,
            from_afternoon: fromAfternoon,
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

/**
 * Takes a time off away: every day of it is as though it had never been entered. One that repeats can be stopped instead:
 * `from` is then the first day that is not off, and the days before it stay as they were.
 */
export async function cancelTimeOff(id: string, from?: Day): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'cancelTimeOff', async (writer) => {
        const held = await first(writer, sqlFor.selectFrom('time_off').select('first_day').where('id', '=', id));
        if (from && held && from > (held.first_day ?? '')) {
            await updateRow(device, writer, 'time_off', id, { last_day: addDays(from, -1) });
            return;
        }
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
