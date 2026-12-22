import { addDays, cancelPause, nextDayWithoutPause, type Chore, type Day } from '@/lib/data';

/**
 * A chore to start a new one from: everything the form shows about it, and nothing it does not. Its pause, the days it
 * skips and anyone's time off stay with the original.
 *
 * A chore that has already begun is copied from its next turn, so the copy owes nobody work, or pay, for days gone by,
 * and an every-two-weeks job keeps to the same weeks.
 */
export function startingPoint(chore: Chore, today: Day): Chore {
    const copy: Chore = { ...chore, id: '', rrule: cancelPause(chore, today).rrule, exdates: [], pauseState: null, timeOff: undefined };
    if (chore.startDate >= today) return copy;
    const next = nextDayWithoutPause({ ...copy, startDate: chore.startDate }, today, addDays(today, -1));
    // One that is over starts again today, without the end it has passed.
    return next ? { ...copy, startDate: next } : { ...copy, startDate: today, rrule: copy.rrule?.replace(/;?UNTIL=[^;]*/i, '') || null };
}
