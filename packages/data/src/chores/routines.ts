import type { FamilyMember } from '../family/types';
import { dayKey } from './occurrences';
import { assigneesOn, isDone, xpForDay } from './schedule';
import type { Chore, ChoreCompletion, Routine } from './types';

// Routines as the day sees them: which chores belong to one, and the one row the day list shows for a routine in
// place of the steps folded into it.

/** The routines in the family's order, then by name. */
export function sortRoutines<T extends Pick<Routine, 'id' | 'name' | 'sortOrder'>>(routines: readonly T[]): T[] {
    return [...routines].sort(
        (left, right) =>
            left.sortOrder - right.sortOrder ||
            left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) ||
            left.id.localeCompare(right.id)
    );
}

/** The place after every routine. */
export function nextRoutineSortOrder(routines: readonly Pick<Routine, 'sortOrder'>[]): number {
    return routines.reduce((highest, routine) => Math.max(highest, routine.sortOrder), -1) + 1;
}

/** Every chore that is a step of some routine. */
export function choresInRoutines(routines: readonly Pick<Routine, 'choreIds'>[]): Set<string> {
    const ids = new Set<string>();
    for (const routine of routines) for (const id of routine.choreIds) ids.add(id);
    return ids;
}

/**
 * Whether a chore is folded into its routine's row instead of listed by itself. Belonging to a routine is what
 * matters, and the chore's flag only says so: on a chore in no routine the flag does nothing, so taking a chore out
 * of its last routine puts it back in the day list with nothing left over to clear.
 */
export function isHiddenFromDayList(chore: Pick<Chore, 'id' | 'hideFromDayList'>, inRoutines: ReadonlySet<string>): boolean {
    return chore.hideFromDayList && inRoutines.has(chore.id);
}

export interface RoutineDayStep {
    choreId: string;
    title: string;
    /** Folded into this row rather than listed by itself. */
    hidden: boolean;
    /** Who is doing it today, and whether they have. */
    members: Array<{ id: string; name: string; done: boolean }>;
}

export interface RoutineDayMember {
    id: string;
    name: string;
    completed: number;
    total: number;
}

/**
 * What the day list shows in place of a routine's steps: its progress and its XP. XP is worked out from the
 * chores, never from the rows on screen, so folding steps away changes no totals; but the sidebar's possible XP
 * then counts chores nobody can see, which is why each row shows its own.
 */
export interface RoutineDaySummary {
    id: string;
    name: string;
    /** Steps counted once per person doing them. */
    completed: number;
    total: number;
    xpEarned: number;
    xpPossible: number;
    hiddenCount: number;
    steps: RoutineDayStep[];
    members: RoutineDayMember[];
}

/** Every routine with a step due on `date` for the people in view: one person, or `'All'`. */
export function summarizeRoutinesForDay(
    routines: readonly Routine[],
    chores: readonly Chore[],
    completions: readonly ChoreCompletion[],
    members: readonly Pick<FamilyMember, 'id' | 'name'>[],
    date: Date,
    memberId: string = 'All'
): RoutineDaySummary[] {
    const day = dayKey(date);
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    const names = new Map(members.map((member) => [member.id, member.name || 'Unknown']));
    const inRoutines = choresInRoutines(routines);
    const summaries: RoutineDaySummary[] = [];

    for (const routine of sortRoutines(routines)) {
        const steps: RoutineDayStep[] = [];
        const due: Chore[] = [];
        const tallies = new Map<string, RoutineDayMember>();

        for (const choreId of routine.choreIds.filter((id, index, ids) => ids.indexOf(id) === index)) {
            const chore = byId.get(choreId);
            if (!chore) continue;
            const assigned = assigneesOn(chore, date).filter((id) => memberId === 'All' || id === memberId);
            if (assigned.length === 0) continue;
            const done = new Set(completions.filter((entry) => entry.choreId === choreId && entry.dateDue === day && isDone(entry)).map((entry) => entry.completedBy));
            due.push(chore);
            steps.push({
                choreId,
                title: chore.title || 'Untitled chore',
                hidden: isHiddenFromDayList(chore, inRoutines),
                members: assigned.map((id) => ({ id, name: names.get(id) ?? 'Unknown', done: done.has(id) })),
            });
            for (const id of assigned) {
                const tally = tallies.get(id) ?? { id, name: names.get(id) ?? 'Unknown', completed: 0, total: 0 };
                tally.total += 1;
                if (done.has(id)) tally.completed += 1;
                tallies.set(id, tally);
            }
        }
        if (steps.length === 0) continue;

        const inOrder = members.flatMap((member) => tallies.get(member.id) ?? []);
        const xp = xpForDay(due, completions, members.map((member) => member.id), date);
        const inView = inOrder.flatMap((member) => xp[member.id] ?? []);
        summaries.push({
            id: routine.id,
            name: routine.name || 'Routine',
            completed: inOrder.reduce((sum, member) => sum + member.completed, 0),
            total: inOrder.reduce((sum, member) => sum + member.total, 0),
            xpEarned: inView.reduce((sum, stats) => sum + stats.current, 0),
            xpPossible: inView.reduce((sum, stats) => sum + stats.possible, 0),
            hiddenCount: steps.filter((step) => step.hidden).length,
            steps,
            members: inOrder,
        });
    }
    return summaries;
}
