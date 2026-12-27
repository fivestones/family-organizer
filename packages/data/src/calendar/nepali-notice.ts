import { dayName, momentDayName } from '../chores/family-day';
import type { Day } from '../chores/types';
import type { FamilyMember } from '../family/types';
import { inDevanagari, NEPALI_MONTH_NAMES, nepaliDayName, nepaliMonthTitle, readNepali, toNepaliDay } from './nepali';
import type { NepaliCorrection } from './nepali-years';
import type { CalendarItem } from './types';

// What a corrected Nepali calendar changed, in words, for a parent on the phone or the web.

export interface MovedDate {
    key: string;
    /** The date the event keeps to: "असार १, २०८४". */
    nepali: string;
    was: string;
    /** The same as `was` for one that only has another Nepali date. */
    now: string;
    day: Day;
    /** For one that is now in another Nepali month: which date it was on, which it is on now, and why. */
    otherMonth: { was: string; now: string; why: string } | null;
}

export interface CorrectionInWords {
    id: string;
    /** "2084 and 2085" */
    years: string;
    /** Whose calendar it now goes by, and whether that can still change. */
    because: string;
    canChange: string | null;
    /** "असार २०८४" and the days it begins on: now, and as it was. */
    months: Array<{ key: string; name: string; now: string; was: string }>;
    /** Events that keep to a Nepali date, each with every date of it that moved. Those now in another month come first. */
    moved: Array<{ itemId: string; title: string; dates: MovedDate[] }>;
    /** Events that stayed on their day, which has another Nepali date now. */
    stayed: Array<{ key: string; itemId: string; title: string; on: string; day: Day; was: string; now: string }>;
    /** "Sunday, December 27", and who confirmed it. */
    foundOn: string;
    confirmedBy: string | null;
    isConfirmed: boolean;
    /** The parents who have left it to the others to confirm. */
    leftBy: string[];
}

const listed = (words: readonly (string | number)[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : String(words[0] ?? ''));
const nepaliName = (written: string, withYear: boolean) => {
    const nepali = readNepali(written);
    return nepali ? nepaliDayName(nepali, { withYear }) : written;
};

/** What was on the 32nd of a month that has 31 is on the 1st of the next, and back again once it has one. */
function otherMonth({ months }: NepaliCorrection, keeps: string, was: string, now: string): MovedDate['otherMonth'] {
    const [kept, before, after] = [keeps, was, now].map(readNepali);
    if (!kept || !before || !after || before.month === after.month) return null;
    const month = `${NEPALI_MONTH_NAMES[kept.month]} ${inDevanagari(kept.year)}`;
    const length = months.find((changed) => changed.year === kept.year && changed.month === kept.month)?.now.length;
    const [name, isBack] = [nepaliDayName(after), after.month === kept.month];
    const why = isBack ? `${month} has ${length ? `${length} days` : 'that day'} after all, so this is back on ${name}.` : `${month} has ${length ? `only ${length} days` : 'no such day'}, so this is now on ${name}.`;
    return { was: nepaliDayName(before), now: name, why };
}

/** `items` is every event there is, for their names. One that has been deleted since goes unmentioned. */
export function correctionInWords(correction: NepaliCorrection, items: readonly Pick<CalendarItem, 'id' | 'title'>[], today: Day): CorrectionInWords {
    const titles = new Map(items.map((item) => [item.id, item.title]));
    const years = Array.from(new Set(correction.months.map(({ year }) => year)));
    const on = (day: Day) => dayName(day, 'short', { today });
    // A month of another length is said by where the next one begins.
    const begun = correction.months.filter(({ was, now }) => was.first !== now.first);

    const moved = new Map<string, CorrectionInWords['moved'][number]>();
    for (const { itemId, keeps, nepaliWas, nepaliNow, was, now } of correction.moved) {
        const title = titles.get(itemId);
        if (title === undefined) continue;
        if (!moved.has(itemId)) moved.set(itemId, { itemId, title, dates: [] });
        moved.get(itemId)!.dates.push({ key: `${was}:${now}`, nepali: nepaliName(keeps, true), was: on(was), now: on(now), day: now, otherMonth: otherMonth(correction, keeps, nepaliWas, nepaliNow) });
    }
    const isInOtherMonth = ({ dates }: CorrectionInWords['moved'][number]) => dates.some((date) => date.otherMonth !== null);
    const estimated = years.filter((year) => year > (toNepaliDay(today)?.year ?? year) && !correction.settled.includes(year));
    return {
        id: correction.id,
        years: listed(years),
        because:
            correction.settled.length === years.length
                ? `Nepal’s calendar committee has published its calendar for ${listed(years)}, which differs from the one the app had. The app now goes by the committee’s.`
                : `Two published Nepali calendars agree on other dates for ${listed(years)} than the app had, so the app now goes by theirs.`,
        canChange: estimated.length > 0 ? `${listed(estimated)} ${estimated.length > 1 ? 'are' : 'is'} still an estimate until Nepal settles its calendar, usually around February. If it changes again, you will be told.` : null,
        months: begun.map(({ year, month, was, now }) => ({ key: `${year}-${month}`, name: nepaliMonthTitle({ year, month }), now: on(now.first), was: on(was.first) })),
        moved: Array.from(moved.values()).sort((left, right) => Number(isInOtherMonth(right)) - Number(isInOtherMonth(left))),
        stayed: correction.stayed.flatMap(({ itemId, day, was, now }) => {
            const title = titles.get(itemId);
            return title === undefined ? [] : [{ key: `${itemId}:${day}`, itemId, title, on: on(day), day, was: nepaliName(was, false), now: nepaliName(now, false) }];
        }),
        foundOn: momentDayName(correction.foundAt, 'full', { today }),
        confirmedBy: correction.confirmedBy,
        isConfirmed: correction.confirmedAt !== null,
        leftBy: correction.leftBy,
    };
}

/** The notice, for those nobody has confirmed: "Nepali dates for 2084 were corrected. 3 events moved, 1 of them to another month." */
export function correctionNotice(corrections: readonly CorrectionInWords[]): string {
    const years = Array.from(new Set(corrections.flatMap(({ years }) => years.split(/, | and /)))).sort();
    const moved = corrections.flatMap((correction) => correction.moved);
    const count = new Set(moved.map(({ itemId }) => itemId)).size;
    const elsewhere = new Set(moved.filter(({ dates }) => dates.some(({ otherMonth }) => otherMonth !== null)).map(({ itemId }) => itemId)).size;
    const events = count === 0 ? 'No events moved' : count === 1 ? '1 event moved' : `${count} events moved`;
    const months = elsewhere === 0 ? '' : elsewhere === count ? ' to another month' : `, ${elsewhere} of them to another month`;
    return `Nepali dates for ${listed(years)} were corrected. ${events}${months}.`;
}

type Parent = Pick<FamilyMember, 'id' | 'name' | 'role'>;
type Unconfirmed = Pick<CorrectionInWords, 'isConfirmed' | 'leftBy'>;

/** The other parents who have not left it to someone else themselves, so that it is still with one of them. */
const stillWith = ({ leftBy }: Unconfirmed, me: string, family: readonly Parent[]) => family.filter(({ id, role }) => role === 'parent' && id !== me && !leftBy.includes(id));

/**
 * What a parent is shown the notice of: whatever nobody has confirmed, less what they have left to another parent. Once
 * every parent has left it to the others it is with nobody, and is shown to them all again.
 */
export function correctionsToShow<Correction extends Unconfirmed>(corrections: readonly Correction[], me: string, family: readonly Parent[]): Correction[] {
    return corrections.filter((correction) => !correction.isConfirmed && !(correction.leftBy.includes(me) && stillWith(correction, me, family).length > 0));
}

export interface LeavingIt {
    /** Whom it can be left to, "Dana" or "the other parents". `null` with nobody to leave it to, or once it has been. */
    to: string | null;
    /** Whom it was left to by this parent, in the same words. */
    leftTo: string | null;
    /** "Dana has seen this and left it to you." */
    leftToYou: string | null;
}

/** Whether a parent can leave what is unconfirmed to another, and what has been left already. */
export function leavingIt(corrections: readonly Unconfirmed[], me: string, family: readonly Parent[]): LeavingIt {
    const open = corrections.filter(({ isConfirmed }) => !isConfirmed);
    const others = family.filter((member) => open.some((correction) => stillWith(correction, me, family).includes(member)));
    const words = others.length === 0 ? null : others.length === 1 ? others[0]!.name : 'the other parents';
    const isLeft = open.length > 0 && open.every(({ leftBy }) => leftBy.includes(me));
    const leavers = family.filter(({ id, role }) => role === 'parent' && id !== me && open.some(({ leftBy }) => leftBy.includes(id))).map(({ name }) => name);
    return {
        to: isLeft ? null : words,
        leftTo: isLeft ? words : null,
        leftToYou: leavers.length > 0 ? `${listed(leavers)} ${leavers.length > 1 ? 'have' : 'has'} seen this and left it to ${others.length > 0 ? 'the other parents' : 'you'}.` : null,
    };
}
