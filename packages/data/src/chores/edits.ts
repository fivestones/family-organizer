import { dayToDate } from './family-day';
import { dayKey, nextPlanned, occurrencesBetween, plannedBetween } from './occurrences';
import { assigneesOn, daysFor, isDone } from './schedule';
import { turnAfter, turnInOrder } from './turns';
import type { Chore, ChoreCompletion, ChoreTerms, ChoreVersion, Day } from './types';
import { choreStart, restartsTurns, setsGroup, stretchesOf, termsOn, VERSION_GROUPS, worthOf } from './versions';

// Changing a chore from a day on (docs/chore-walkthroughs/large-families/implementation-plan.md, "5. Edits from a date").
//
// A change is written to the version of its day, and to no other: every later day has it too, up to a version that
// changed the same thing itself. The form shows what a change would do with the very function that saves it.

export type ChoreChanges = Partial<ChoreTerms>;

export interface ChoreEdit {
    /** The first day it holds. */
    from: Day;
    changes: ChoreChanges;
    changedBy: string | null;
    /** ISO 8601. */
    changedAt: string;
}

const same = (left: unknown, right: unknown) =>
    Array.isArray(left) && Array.isArray(right) ? left.length === right.length && left.every((value, index) => value === right[index]) : (left ?? null) === (right ?? null);

/** The version a change from a day is written to. A change from the chore's first day, or before it, is to its first. */
export function versionDayFor(chore: Pick<Chore, 'versions'>, from: Day): Day {
    const first = chore.versions[0]!;
    return from <= first.from || from <= choreStart(chore) ? first.from : from;
}

/** What really differs between a chore's terms and those with changes made, each group whole. */
export function changesBetween(now: ChoreTerms, changes: ChoreChanges): ChoreChanges {
    const next = { ...now, ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) };
    const changed: Record<string, unknown> = {};
    for (const group of VERSION_GROUPS) {
        if (group.every((field) => same(next[field], now[field]))) continue;
        for (const field of group) changed[field] = next[field];
    }
    return changed as ChoreChanges;
}

const differences = (chore: Pick<Chore, 'versions'>, on: Day, changes: ChoreChanges) => changesBetween(termsOn(chore, on), changes);

const without = (chore: Chore, day: Day): Chore => ({ ...chore, versions: chore.versions.filter((version) => version.from !== day) });

/**
 * Who goes first when a chore's turns begin again on a day: whoever would have had the next turn, away or not, or, when
 * they are no longer on it, the next after them who still is. `null` when that says nothing, and the first in the list begins.
 */
function nextInTurn(before: Chore, from: Day, people: readonly string[]): string | null {
    const next = nextPlanned(before, dayToDate(from), true);
    let order: readonly string[];
    let place: number;
    if (next) {
        const terms = termsOn(before, dayKey(next));
        if (terms.rotationType === 'none' || terms.isUpForGrabs) return null;
        order = terms.assigneeIds;
        place = order.indexOf(turnInOrder(before, dayKey(next), from) ?? order[0] ?? '');
    } else {
        // It had run out. The turn after its last is next.
        const last = plannedBetween(before, dayToDate(choreStart(before)), dayToDate(from)).pop();
        if (!last) return null;
        const terms = termsOn(before, dayKey(last));
        if (terms.rotationType === 'none' || terms.isUpForGrabs) return null;
        order = terms.assigneeIds;
        place = order.indexOf(turnAfter(before, dayKey(last)) ?? order[1 % order.length] ?? '');
    }
    if (order.length === 0) return null;
    for (let step = 0; step < order.length; step += 1) {
        const person = order[(place + step) % order.length]!;
        if (people.includes(person)) return person;
    }
    return null;
}

/** A chore with a change made from a day. The same chore when nothing about it would differ. */
export function withEdit(chore: Chore, { from, changes, changedBy, changedAt }: ChoreEdit): Chore {
    const day = versionDayFor(chore, from);
    const changed = differences(chore, day, changes);
    if (Object.keys(changed).length === 0) return chore;

    const isFirst = day === chore.versions[0]!.from;
    const held = chore.versions.find((version) => version.from === day);
    const next: ChoreVersion = { ...held, ...changed, from: day, changedBy, changedAt };
    const place = (version: ChoreVersion, versions: readonly ChoreVersion[]) => [...versions.filter((other) => other.from !== version.from), version].sort((left, right) => (left.from < right.from ? -1 : 1));
    let edited: Chore = { ...chore, versions: place(next, chore.versions) };

    // Whose turn is first from here is settled now, by the turns as they would have run on, and never worked out later.
    if (!restartsTurns({ ...changed, from: day, changedBy, changedAt })) return edited;
    const turns = (version: ChoreVersion, before: Chore): ChoreVersion => ({ ...version, startsWith: nextInTurn(before, version.from, termsOn(edited, version.from).assigneeIds) });
    if (!isFirst) edited = { ...edited, versions: place(turns(next, without(chore, day)), edited.versions) };
    // A later version that begins the turns again for its own reason, but takes its people from here, begins with the
    // person these turns come to. One with people of its own keeps the person it named.
    for (const later of edited.versions) {
        if (later.from > day && restartsTurns(later) && later.assigneeIds === undefined) edited = { ...edited, versions: place(turns(later, without(edited, later.from)), edited.versions) };
    }
    return edited;
}

/** The later days from which a chore already has a change of its own to something this edit changes, so that the edit stops there. */
export function plannedAfter(chore: Pick<Chore, 'versions'>, from: Day, changes: ChoreChanges): Day[] {
    const day = versionDayFor(chore, from);
    const changed = differences(chore, day, changes);
    const groups = VERSION_GROUPS.filter((group) => changed[group[0]] !== undefined);
    return chore.versions.filter((version) => version.from > day && groups.some((group) => setsGroup(version, group))).map((version) => version.from);
}

export interface DayChange {
    day: Day;
    /** Whom it fell to, and whom it falls to now: nobody on a day it is not due. */
    before: readonly string[];
    after: readonly string[];
    /** What it counts for on the day is different. */
    worth: boolean;
}

/** What a chore counts for on a day, as pay counts it, in a form to compare. One given to someone also counts when it is not done. */
const payOf = (chore: Chore, day: Day) => {
    const terms = termsOn(chore, day);
    return JSON.stringify([terms.isUpForGrabs, worthOf(terms)]);
};

/** The days between two, both included, on which two forms of a chore differ in who it falls to or what it is worth. */
export function dayChanges(before: Chore, after: Chore, from: Day, to: Day): DayChange[] {
    if (to < from) return [];
    const days = new Set<Day>();
    for (const chore of [before, after]) for (const date of occurrencesBetween(chore, dayToDate(from), dayToDate(to))) days.add(dayKey(date));
    return Array.from(days)
        .sort()
        .map((day) => {
            const date = dayToDate(day);
            return { day, before: assigneesOn(before, date), after: assigneesOn(after, date), worth: payOf(before, day) !== payOf(after, day) };
        })
        .filter((change) => change.worth || !same([...change.before].sort(), [...change.after].sort()));
}

export interface SettledPeriod {
    memberId: string;
    periodStart: Day;
    periodEnd: Day;
}

/**
 * Of the periods already settled, those whose sums a change to one chore moves: what it gives a member to do in them,
 * or what the work they did counts for.
 */
export function settledPeriodsMoved<T extends SettledPeriod>(before: Chore, after: Chore, periods: readonly T[], completions: readonly ChoreCompletion[]): T[] {
    const assigned = (chore: Chore, period: SettledPeriod) =>
        daysFor(chore, period.memberId, dayToDate(period.periodStart), dayToDate(period.periodEnd))
            .map((date) => termsOn(chore, dayKey(date)))
            .reduce((sum, terms) => sum + (terms.isUpForGrabs ? 0 : (terms.weight ?? 0)), 0);
    return periods.filter((period) => {
        if (assigned(before, period) !== assigned(after, period)) return true;
        return completions.some(
            (completion) =>
                completion.choreId === before.id &&
                completion.completedBy === period.memberId &&
                completion.dateDue >= period.periodStart &&
                completion.dateDue <= period.periodEnd &&
                isDone(completion) &&
                payOf(before, completion.dateDue) !== payOf(after, completion.dateDue)
        );
    });
}

export interface ChoreEnd {
    /** The first day it is no longer due. */
    from: Day;
    /** It has stopped already, and is not only going to. */
    reached: boolean;
}

/** Whether a chore has stopped by a day, or is going to. */
export function endOf(chore: Pick<Chore, 'versions'>, on: Day): ChoreEnd | null {
    const stretches = stretchesOf(chore.versions);
    let current = 0;
    while (current + 1 < stretches.length && stretches[current + 1]!.from <= on) current += 1;
    if (!stretches[current]!.terms.isEnded) {
        const later = stretches.slice(current + 1).find((stretch) => stretch.terms.isEnded);
        return later ? { from: later.from, reached: false } : null;
    }
    // A later version may have changed something else about an ended chore. The earliest one in the row is its end.
    while (current > 0 && stretches[current - 1]!.terms.isEnded) current -= 1;
    return { from: stretches[current]!.from, reached: true };
}
