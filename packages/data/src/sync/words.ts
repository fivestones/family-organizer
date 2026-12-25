import type { SharedScheduleSettings } from '@family-organizer/shared-core';
import { familyDay, momentName } from '../chores/family-day';
import type { Day } from '../chores/types';
import type { RefusalReason } from '../policy';
import type { Refusal } from './types';

// How a change the server declined is told, the same on the web and on the phone.

const THINGS: Record<string, string> = {
    completeChore: 'checkoff',
    completeJointChore: 'checkoff',
    finishCountdownStep: 'checkoff',
    saveSetting: 'change to a setting',
    clearSetting: 'change to a setting',
    defineUnit: 'new unit',
};

const REASONS: Record<RefusalReason, string> = {
    already_claimed: 'Someone else claimed it first.',
    marked_not_done: 'A parent had marked it not done.',
    conflict: 'It had already changed on another device.',
    not_yours: 'It belongs to someone else.',
    not_allowed: 'Only a parent can make that change.',
    column_not_allowed: 'Only a parent can change that detail.',
    invalid: 'It could not be saved.',
    too_large: 'It was too large to save at once.',
};

type NameOf = (familyMemberId: string) => string | null | undefined;

/** Several declined changes to one thing, told once for each person who made any. Each person's are newest first, as they came. */
export function declinedByPerson(refusals: readonly Refusal[]): Refusal[][] {
    const people = new Map<string | null, Refusal[]>();
    for (const refusal of refusals) people.set(refusal.familyMemberId, [...(people.get(refusal.familyMemberId) ?? []), refusal]);
    return Array.from(people.values());
}

/** What was declined: a checkoff, or some other change. */
export const declinedThing = (refusal: Refusal): string => THINGS[refusal.mutation ?? ''] ?? 'change';

/** That it was declined, and whose it was. `readerId` is who is logged in: a parent is told of everyone's, not only their own. */
export function declinedTitle(refusal: Refusal, readerId: string | null, nameOf: NameOf): string {
    const name = refusal.familyMemberId && nameOf(refusal.familyMemberId);
    const whose = refusal.familyMemberId && refusal.familyMemberId === readerId ? 'Your' : name ? `${name}’s` : 'This';
    return `${whose} ${declinedThing(refusal)} was declined`;
}

/** Why, with who claimed the chore and when where this device knows. */
export function declinedReason(refusal: Refusal, nameOf: NameOf, clock: { today: Day; schedule: SharedScheduleSettings; timeZone: string | null }): string {
    const { checkoff } = refusal;
    const claimant = refusal.reason === 'already_claimed' && checkoff?.completedBy ? nameOf(checkoff.completedBy) : null;
    if (!claimant || !checkoff?.completedAt) return REASONS[refusal.reason];
    const doneAt = new Date(checkoff.completedAt);
    const onItsDay = familyDay(doneAt, clock.schedule, clock.timeZone) === checkoff.day;
    const when = onItsDay ? `at ${doneAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : momentName(checkoff.completedAt, 'short', { today: clock.today });
    return `${claimant} claimed it first, ${when}.`;
}
