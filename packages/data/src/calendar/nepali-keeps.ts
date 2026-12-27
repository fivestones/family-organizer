import { formatDay, monthDayName } from '../chores/family-day';
import type { Day } from '../chores/types';
import { inDevanagari, NEPALI_MONTH_NAMES, nepaliDayName, nepaliMonthLength, placeName, readNepali, toNepaliDay } from './nepali';
import { wayOf, type NepaliKeeping, type NepaliWay } from './nepali-repeat';

// Which of its dates an event keeps to, as a form asks it and as its details say it.

/** The Gregorian date, or one of the ways to keep to the Nepali one. */
export type KeepsTo = 'gregorian' | NepaliWay;
const WAYS: NepaliWay[] = ['nepali', 'nepaliLast', 'nepaliWeekday', 'nepaliLastWeekday'];

export function keepsToOf(nepaliStart: string | null | undefined): KeepsTo {
    const kept = readNepali(nepaliStart);
    return kept ? wayOf(kept) : 'gregorian';
}

/** The Nepali date it is to have. One that has left the last day of the month keeps to the date it is on now, and one that has left its last Saturday to whichever that is. */
export function nepaliStartAs(keeps: KeepsTo, keeping: NepaliKeeping | null): string | null {
    if (!keeping || keeps === 'gregorian') return null;
    const { ways } = keeping;
    const near: NepaliWay[] = keeps === 'nepaliWeekday' ? ['nepaliLastWeekday'] : keeps === 'nepaliLastWeekday' ? ['nepaliWeekday'] : [];
    return [keeps, ...near, ...WAYS].map((way) => ways[way]).find(Boolean) ?? null;
}

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to choose from: "June 15", "असार १", "Last day of असार" on that day, and "First Saturday of असार" for one that repeats. */
export function keepsToChoices(day: Day, { ways, place }: NepaliKeeping): Array<{ keeps: KeepsTo; name: string }> {
    const gregorian = place ? capitalized(`${placeName(place)} of ${formatDay(day, { month: 'long' })}`) : monthDayName(day);
    return [{ keeps: 'gregorian', name: gregorian }, ...WAYS.flatMap((keeps) => (ways[keeps] ? [{ keeps, name: nepaliDayName(readNepali(ways[keeps])!) }] : []))];
}

/** What keeping to a Nepali date comes to, under the choice. `null` for an event that does not. */
export function keepsToHint(nepaliStart: string | null): string | null {
    const kept = readNepali(nepaliStart);
    if (!kept) return null;
    if (kept.date === 'last') return 'It is on the last day of the month, however many days that has.';
    if (typeof kept.date === 'object') return `It is on the ${placeName(kept.date)} of the Nepali month.`;
    const moves = 'If Nepal’s calendar turns out different, this moves with it.';
    // Every month has a 29th.
    return kept.date > 29 ? `${moves} In a month without a ${kept.date}${kept.date === 32 ? 'nd' : kept.date === 31 ? 'st' : 'th'}, it is on the 1st of the next.` : moves;
}

/** Whether an event is to keep to another kind of date. One that was only moved off the last day of a month is not. */
export function keepsOtherwise(was: string | null | undefined, now: string | null, isMoved: boolean): boolean {
    const [before, after] = [keepsToOf(was), keepsToOf(now)];
    return (before === 'gregorian') !== (after === 'gregorian') || (!isMoved && before !== after);
}

/** The date an event keeps to, for its details, and why it is on another when its month is too short for it. */
export function keptInWords(nepaliStart: string | null | undefined, day: Day): { name: string; note: string | null } | null {
    const [kept, on] = [readNepali(nepaliStart), toNepaliDay(day)];
    if (!kept) return null;
    const isElsewhere = typeof kept.date === 'number' && on !== null && on.month !== kept.month;
    const length = nepaliMonthLength(kept.year, kept.month);
    return { name: nepaliDayName(kept, { withYear: true }), note: isElsewhere && length ? `${NEPALI_MONTH_NAMES[kept.month]} has ${length} days in ${inDevanagari(kept.year)}, so it is on ${nepaliDayName(on)}.` : null };
}
