import { monthDayName } from '../chores/family-day';
import type { Day } from '../chores/types';
import { inDevanagari, NEPALI_MONTH_NAMES, nepaliDayName, nepaliMonthLength, readNepali, toNepaliDay } from './nepali';
import type { NepaliKeeping } from './nepali-repeat';

// Which of its dates an event keeps to, as a form asks it and as its details say it.

/** The Gregorian date, the Nepali one, or the last day of the Nepali month. */
export type KeepsTo = 'gregorian' | 'nepali' | 'nepaliLast';

export function keepsToOf(nepaliStart: string | null | undefined): KeepsTo {
    const kept = readNepali(nepaliStart);
    return !kept ? 'gregorian' : kept.date === 'last' ? 'nepaliLast' : 'nepali';
}

/** The Nepali date it is to have. One that has left the last day of the month keeps to the date it is on now. */
export function nepaliStartAs(keeps: KeepsTo, keeping: NepaliKeeping | null): string | null {
    if (!keeping || keeps === 'gregorian') return null;
    return (keeps === 'nepaliLast' && keeping.last) || keeping.date;
}

/** What there is to choose from: "June 15", "असार १", and "Last day of असार" on that day. */
export function keepsToChoices(day: Day, { date, last }: NepaliKeeping): Array<{ keeps: KeepsTo; name: string }> {
    const nameOf = (nepaliStart: string) => nepaliDayName(readNepali(nepaliStart)!);
    return [{ keeps: 'gregorian', name: monthDayName(day) }, { keeps: 'nepali', name: nameOf(date) }, ...(last ? [{ keeps: 'nepaliLast' as const, name: nameOf(last) }] : [])];
}

/** What keeping to a Nepali date comes to, under the choice. `null` for an event that does not. */
export function keepsToHint(nepaliStart: string | null): string | null {
    const kept = readNepali(nepaliStart);
    if (!kept) return null;
    if (kept.date === 'last') return 'It is on the last day of the month, however many days that has.';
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
    const isElsewhere = kept.date !== 'last' && on !== null && on.month !== kept.month;
    const length = nepaliMonthLength(kept.year, kept.month);
    return { name: nepaliDayName(kept, { withYear: true }), note: isElsewhere && length ? `${NEPALI_MONTH_NAMES[kept.month]} has ${length} days in ${inDevanagari(kept.year)}, so it is on ${nepaliDayName(on)}.` : null };
}
