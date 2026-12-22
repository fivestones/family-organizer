import { dayKey, occurrencesBetween, toUtcDay } from './occurrences';
import { assignmentOn } from './turns';
import type { Chore, ChoreCompletion, Day } from './types';
import { termsOn, type Scheduled } from './versions';

// Whom a chore falls to on the days it is due, and what they have done of it.

/** Whom a chore falls to on a day it is due. */
export const peopleOn = (chore: Scheduled, on: Date): string[] => [...assignmentOn(chore, dayKey(on)).people];

/** Whom a chore falls to on a day: nobody when it is not due. */
export function assigneesOn(chore: Scheduled, date: Date): string[] {
    const on = toUtcDay(date);
    return occurrencesBetween(chore, on, on).length === 0 ? [] : peopleOn(chore, on);
}

/** The days between two dates, both included, that a chore falls to someone. */
export function daysFor(chore: Scheduled, memberId: string, start: Date, end: Date): Date[] {
    return occurrencesBetween(chore, start, end).filter((day) => peopleOn(chore, day).includes(memberId));
}

export function isDueOn(chore: Scheduled, date: Date): boolean {
    return assigneesOn(chore, date).length > 0;
}

/** Whether a completion stands as done. */
export const isDone = (completion: Pick<ChoreCompletion, 'completedAt'>) => completion.completedAt !== null;

/** Whether `people` have nothing left to do of a chore on a day: each has done it, or it was up for grabs and someone has. */
export function isDoneBy(chore: Pick<Chore, 'id' | 'versions'>, completions: readonly ChoreCompletion[], day: Day, people: readonly string[]): boolean {
    const done = completions.filter((completion) => completion.choreId === chore.id && completion.dateDue === day && isDone(completion));
    if (termsOn(chore, day).isUpForGrabs) return done.length > 0;
    return people.length > 0 && people.every((person) => done.some((completion) => completion.completedBy === person));
}

/**
 * Of several completions, the one that counts: the earliest done, and among those made in the same moment the one
 * with the lowest id, so every device picks the same.
 */
export function firstCompletion<T extends Pick<ChoreCompletion, 'id' | 'completedAt'>>(completions: readonly T[]): T | null {
    let first: T | null = null;
    let firstTime = Number.POSITIVE_INFINITY;
    for (const completion of completions) {
        const parsed = new Date(completion.completedAt || '').getTime();
        const time = Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
        if (first === null || time < firstTime || (time === firstTime && completion.id.localeCompare(first.id) < 0)) {
            first = completion;
            firstTime = time;
        }
    }
    return first;
}

export interface XpTally {
    current: number;
    possible: number;
}

/**
 * Each member's XP for one day: what they could earn from the chores due to them, by weight, and what they have.
 * A chore with a fixed reward earns money, not XP. An up-for-grabs chore counts for whoever did it, or, until
 * someone has, as possible for everyone it is offered to. A negative weight takes XP away and adds nothing to what
 * is possible.
 *
 * Who completed a chore is kept on the completion, so XP earned stays with that person even if the chore's
 * schedule or rotation has changed since.
 */
export function xpForDay(chores: readonly Chore[], completions: readonly ChoreCompletion[], memberIds: readonly string[], date: Date): Record<string, XpTally> {
    const day = dayKey(date);
    const tally: Record<string, XpTally> = {};
    for (const id of memberIds) tally[id] = { current: 0, possible: 0 };
    const doneByChore = new Map<string, ChoreCompletion[]>();
    for (const completion of completions) {
        if (completion.dateDue !== day || !isDone(completion)) continue;
        const list = doneByChore.get(completion.choreId) ?? [];
        list.push(completion);
        doneByChore.set(completion.choreId, list);
    }

    for (const chore of chores) {
        const terms = termsOn(chore, day);
        if (terms.rewardType === 'fixed') continue;
        const weight = Number(terms.weight || 0);
        if (!Number.isFinite(weight) || weight === 0) continue;
        const done = doneByChore.get(chore.id) ?? [];
        const assigned = assigneesOn(chore, date);

        if (terms.isUpForGrabs) {
            const winner = firstCompletion(done);
            if (winner) {
                const entry = tally[winner.completedBy];
                if (!entry) continue;
                if (weight > 0) entry.possible += weight;
                entry.current += weight;
            } else {
                for (const id of assigned) {
                    const entry = tally[id];
                    if (entry && weight > 0) entry.possible += weight;
                }
            }
            continue;
        }

        const counted = [...assigned];
        for (const completion of done) if (!counted.includes(completion.completedBy)) counted.push(completion.completedBy);
        for (const id of counted) {
            const entry = tally[id];
            if (!entry) continue;
            if (weight > 0) entry.possible += weight;
            if (done.some((completion) => completion.completedBy === id)) entry.current += weight;
        }
    }
    return tally;
}
