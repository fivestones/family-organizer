import { addDays, assigneesOn, assignmentOn, dayName, dayToDate, movedTurn, settledPeriodsMoved, skippableOn, sortRoutines, termsOn, withSkip, type Chore, type ChoreCompletion, type Day, type Routine, type SettledPeriod } from '@/lib/data';

// What "Not today" lists and says: the chores that can be called off for a day, and what calling one off does.

export interface SkipGroup {
    /** The routine's, or `null` for the chores that are in none. */
    routineId: string | null;
    title: string;
    chores: Array<{ id: string; title: string; people: readonly string[] }>;
}

/**
 * The chores that can be called off for a day: each routine with its steps in their order, then the rest. One that time
 * off has already left with nobody to do is not among them, unless someone was asked for and there is no one.
 */
export function skipGroups(chores: readonly Chore[], completions: readonly ChoreCompletion[], routines: readonly Routine[], day: Day): SkipGroup[] {
    const isSomeones = (chore: Chore) => {
        const { people, unfilled } = assignmentOn(chore, day);
        return people.length > 0 || unfilled !== null;
    };
    const open = new Map(skippableOn(chores, completions, day).filter(isSomeones).map((chore) => [chore.id, chore]));
    const taken = new Set<string>();
    const lines = (ids: Iterable<string>) =>
        Array.from(ids).flatMap((id) => {
            const chore = open.get(id);
            if (!chore || taken.has(id)) return [];
            taken.add(id);
            return [{ id, title: chore.title, people: assigneesOn(chore, dayToDate(day)) }];
        });
    const groups: SkipGroup[] = sortRoutines(routines).map((routine) => ({ routineId: routine.id, title: routine.name, chores: lines(routine.choreIds) }));
    groups.push({ routineId: null, title: groups.some((group) => group.chores.length > 0) ? 'Other chores' : 'Chores', chores: lines(open.keys()) });
    return groups.filter((group) => group.chores.length > 0);
}

/** The groups with only the chores that a search finds, by a chore's title, whom it falls to, or its routine. */
export function searchGroups(groups: readonly SkipGroup[], search: string, nameOf: (id: string) => string): SkipGroup[] {
    const wanted = search.trim().toLowerCase();
    if (!wanted) return [...groups];
    const has = (text: string) => text.toLowerCase().includes(wanted);
    return groups
        .map((group) => (group.routineId && has(group.title) ? group : { ...group, chores: group.chores.filter((chore) => has(chore.title) || chore.people.some((id) => has(nameOf(id)))) }))
        .filter((group) => group.chores.length > 0);
}

/** A day in a sentence that is about the family's today: "today", "tomorrow", "on Fri, Mar 5". */
export const onDay = (day: Day, today: Day) => (day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : day === addDays(today, -1) ? 'yesterday' : `on ${dayName(day, 'short', { today })}`);

/** What becomes of the turn of whoever was to do a chore that is called off for a day. `null` when no turn moves. */
export function movedText(chore: Chore, day: Day, today: Day, nameOf: (id: string) => string): string | null {
    const moved = movedTurn(chore, day);
    if (!moved) return null;
    const { holder, to } = moved;
    const name = nameOf(holder);
    if (!to) return `${name} has the next turn, if it is ever due again.`;
    if (to <= today) return `${name}’s turn moved to ${dayName(to, 'short', { today })}.`;
    const { rotationType } = termsOn(chore, to);
    if (rotationType !== 'daily') return `${name}’s ${rotationType === 'weekly' ? 'week' : 'month'} starts ${onDay(to, today)} instead.`;
    // Someone else does it if they are away then, and the turn is still theirs.
    return assignmentOn(chore, to).people.includes(holder) ? `${name} does it ${onDay(to, today)} instead.` : `${name}’s turn moves to ${to === addDays(today, 1) ? 'tomorrow' : dayName(to, 'short', { today })}.`;
}

export interface SkipEffects {
    /** By the chore whose turns move. */
    moved: Array<{ id: string; title: string; text: string }>;
    /** Weeks already paid that a parent will be asked about at the next payday. */
    corrected: SettledPeriod[];
}

/** What calling chores off for a day would come to. */
export function skipEffects(chores: readonly Chore[], chosen: ReadonlySet<string>, day: Day, today: Day, paid: readonly SettledPeriod[], nameOf: (id: string) => string): SkipEffects {
    const moved: SkipEffects['moved'] = [];
    const corrected = new Map<string, SettledPeriod>();
    for (const chore of chores) {
        if (!chosen.has(chore.id)) continue;
        const next = withSkip(chore, day, { enteredOn: today });
        const text = movedText(next, day, today, nameOf);
        if (text) moved.push({ id: chore.id, title: chore.title, text });
        for (const period of settledPeriodsMoved(chore, next, paid, [])) corrected.set(`${period.memberId}:${period.periodStart}`, period);
    }
    return { moved, corrected: Array.from(corrected.values()) };
}
