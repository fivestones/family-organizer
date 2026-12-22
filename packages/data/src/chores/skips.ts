import { currentDevice } from '../powersync/current';
import { readChores, toChores, toCompletion } from '../powersync/chores';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow } from '../powersync/rows';
import { all, sqlFor } from '../powersync/sql';
import { dayToDate, isDay } from './family-day';
import { isSkipped, occurrencesBetween, plannedBetween } from './occurrences';
import { isDone } from './schedule';
import { movedTurn } from './turns';
import type { Chore, ChoreCompletion, ChoreSkip, Day } from './types';

// "Not today": a chore called off for a day, for everyone on it (docs/chore-walkthroughs/large-families/
// implementation-plan.md, "8. Not today"). Nobody has it to do, and nobody is charged for it.

const isDueOn = (chore: Chore, day: Day) => occurrencesBetween(chore, dayToDate(day), dayToDate(day)).length > 0;

/** The chores that can be called off for a day: due, and not checked off by anyone. */
export function skippableOn<T extends Chore>(chores: readonly T[], completions: readonly ChoreCompletion[], day: Day): T[] {
    const done = new Set(completions.filter((completion) => completion.dateDue === day && isDone(completion)).map((completion) => completion.choreId));
    return chores.filter((chore) => !done.has(chore.id) && isDueOn(chore, day));
}

/** The chores called off for a day that would have been due on it. */
export const skippedOn = <T extends Chore>(chores: readonly T[], day: Day): T[] => chores.filter((chore) => isSkipped(chore, day) && plannedBetween(chore, dayToDate(day), dayToDate(day)).length > 0);

/** A chore called off for a day: what the form shows, and what saving it comes to. */
export function withSkip<T extends Chore>(chore: T, day: Day, entry: Partial<Omit<ChoreSkip, 'day'>> & Pick<ChoreSkip, 'enteredOn'>): T {
    const others = chore.skips?.filter((skip) => skip.day !== day) ?? [];
    const skip: ChoreSkip = { reason: null, skippedBy: null, skippedAt: '', ...entry, day };
    return { ...chore, skips: [...others, skip].sort((left, right) => (left.day < right.day ? -1 : 1)) };
}

/** Whether a day called off can be put back: until the turn that waited has come, since the turns after it would change with it. */
export function canPutBack(chore: Chore, day: Day, today: Day): boolean {
    if (!isSkipped(chore, day)) return false;
    const moved = movedTurn(chore, day);
    return !moved?.to || moved.to > today;
}

export interface SkipInput {
    choreIds: readonly string[];
    day: Day;
    reason?: string | null;
    /** The family's. */
    today: Day;
}

/** Calls chores off for a day, in one step. One already checked off, off already, or not due that day is left alone. Returns those it called off. */
export async function skipChores({ choreIds, day, reason, today }: SkipInput): Promise<string[]> {
    const device = currentDevice();
    if (!isDay(day)) throw new Error('Choose a valid day.');
    return mutate(device, 'skipChores', async (writer) => {
        const chosen = new Set(choreIds);
        const rows = await all(writer, sqlFor.selectFrom('chore_completions').selectAll().where('date_due', '=', day));
        const open = skippableOn(toChores(await readChores(writer)), rows.map(toCompletion), day).filter((chore) => chosen.has(chore.id));
        const entry = { day, reason: reason?.trim() || null, entered_on: today, skipped_by: device.principal.familyMemberId, skipped_at: device.now().toISOString() };
        for (const chore of open) await insertRow(device, writer, 'chore_skips', { chore_id: chore.id, ...entry });
        return open.map((chore) => chore.id);
    });
}

/** Puts chores that were called off for a day back on it, with the turns that followed. */
export async function putBackChores(choreIds: readonly string[], day: Day, today: Day): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'putBackChores', async (writer) => {
        const chosen = new Set(choreIds);
        for (const chore of toChores(await readChores(writer))) {
            if (!chosen.has(chore.id) || !isSkipped(chore, day)) continue;
            if (!canPutBack(chore, day, today)) throw new Error(`The turn that waited for ${chore.title} has come. Putting it back would change turns already past.`);
            await deleteRow(device, writer, 'chore_skips', `${chore.id}.${day}`);
        }
    });
}
