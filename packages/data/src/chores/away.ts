import { addDays, daysBetween } from './family-day';
import type { ChoreTimeOff, Day, TimeOff } from './types';

// Which days a time off is. It is one stretch of days, or one that comes round again every one to four weeks: "every
// other week from Friday". For someone who only visits, it is the whole of each cycle but for the days they are here.

/** Cycles of one, two, three and four weeks all come round whole in this many days. */
export const TWELVE_WEEKS = 84;

/** What says which days are off. */
export type DaysOff = Pick<TimeOff, 'firstDay' | 'returnDay' | 'repeatWeeks' | 'daysHere' | 'lastDay'> & Partial<Pick<ChoreTimeOff, 'aDayLater'>>;

const cycleOf = (off: DaysOff) => (off.repeatWeeks ?? 0) * 7;

/** Whether a day is one of the days off. */
export function isDayOff(off: DaysOff, day: Day): boolean {
    const at = off.aDayLater ? addDays(day, -1) : day;
    if (at < off.firstDay) return false;
    if (!off.repeatWeeks) return at < off.returnDay;
    if (off.lastDay && at > off.lastDay) return false;
    // The same day of the first cycle.
    const first = addDays(off.firstDay, daysBetween(off.firstDay, at) % cycleOf(off));
    return first < off.returnDay && !off.daysHere.includes(first);
}

/** The last day that can be off, or `null` when it goes on. */
export function lastDayOff(off: DaysOff): Day | null {
    const last = off.repeatWeeks ? off.lastDay : addDays(off.returnDay, -1);
    return last && off.aDayLater ? addDays(last, 1) : last;
}

/** Whether any day from one to another is off. */
export function hasDayOff(off: DaysOff, from: Day, to: Day): boolean {
    const last = lastDayOff(off);
    const start = from > off.firstDay ? from : off.firstDay;
    const end = last && last < to ? last : to;
    // Every day of a cycle is seen in one that is whole.
    for (let day = start, seen = 0; day <= end && (!off.repeatWeeks || seen <= cycleOf(off)); day = addDays(day, 1), seen += 1) if (isDayOff(off, day)) return true;
    return false;
}

/** Whether two people are ever off on the same day in the twelve weeks from a day, in which any two cycles of one to four weeks have met. */
export function overlaps(left: DaysOff, right: DaysOff, from: Day): boolean {
    for (let ahead = 0; ahead < TWELVE_WEEKS; ahead += 1) {
        const day = addDays(from, ahead);
        if (isDayOff(left, day) && isDayOff(right, day)) return true;
    }
    return false;
}

/** The first day from `day` that is not off: `null` when there is none in a year. */
function backFrom(isOff: (day: Day) => boolean, day: Day): Day | null {
    for (let ahead = 0; ahead <= 366; ahead += 1) {
        const back = addDays(day, ahead);
        if (!isOff(back)) return back;
    }
    return null;
}

/** The day someone who is off is back, by one time off. */
export const backOn = (off: DaysOff, day: Day): Day | null => backFrom((each) => isDayOff(off, each), day);

/**
 * Whether someone is away on a day, from everything and not only from some chores, and the day they are back. One time
 * off can begin as another ends. `backOn` is `null` when they are not back within a year.
 */
export function awayOn(timeOff: readonly TimeOff[], memberId: string, day: Day): { backOn: Day | null } | null {
    const theirs = timeOff.filter((off) => off.memberId === memberId && off.everyChore);
    const isOff = (each: Day) => theirs.some((off) => isDayOff(off, each));
    return isOff(day) ? { backOn: backFrom(isOff, day) } : null;
}
