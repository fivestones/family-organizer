import { dayName, momentDayName } from '../chores/family-day';
import type { Day } from '../chores/types';
import { nepaliDayName, nepaliMonthTitle, readNepali, toNepaliDay } from './nepali';
import type { NepaliCorrection } from './nepali-years';
import type { CalendarItem } from './types';

// What a corrected Nepali calendar changed, in words, for a parent on the phone or the web.

export interface CorrectionInWords {
    id: string;
    /** "2084 and 2085" */
    years: string;
    /** Some of it is about a year that has not begun, whose calendar can still change. */
    isEstimate: boolean;
    /** "असार २०८४" and the days it begins on: now, and as it was. */
    months: Array<{ key: string; name: string; now: string; was: string }>;
    /** Events that keep to a Nepali date, each with every date of it that moved. */
    moved: Array<{ itemId: string; title: string; dates: Array<{ key: string; nepali: string; was: string; now: string; day: Day }> }>;
    /** Events that stayed on their day, which has another Nepali date now. */
    stayed: Array<{ key: string; itemId: string; title: string; on: string; day: Day; was: string; now: string }>;
    /** "Sunday, December 27", and who confirmed it. */
    foundOn: string;
    confirmedBy: string | null;
    isConfirmed: boolean;
}

const listed = (words: readonly (string | number)[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : String(words[0] ?? ''));
const nepaliName = (written: string, withYear: boolean) => {
    const nepali = readNepali(written);
    return nepali ? nepaliDayName(nepali, { withYear }) : written;
};

/** `items` is every event there is, for their names. One that has been deleted since goes unmentioned. */
export function correctionInWords(correction: NepaliCorrection, items: readonly Pick<CalendarItem, 'id' | 'title'>[], today: Day): CorrectionInWords {
    const titles = new Map(items.map((item) => [item.id, item.title]));
    const years = Array.from(new Set(correction.months.map(({ year }) => year)));
    const on = (day: Day) => dayName(day, 'short', { today });
    // A month of another length is said by where the next one begins.
    const begun = correction.months.filter(({ was, now }) => was.first !== now.first);

    const moved = new Map<string, CorrectionInWords['moved'][number]>();
    for (const { itemId, nepali, was, now } of correction.moved) {
        const title = titles.get(itemId);
        if (title === undefined) continue;
        if (!moved.has(itemId)) moved.set(itemId, { itemId, title, dates: [] });
        moved.get(itemId)!.dates.push({ key: `${was}:${now}`, nepali: nepaliName(nepali, true), was: on(was), now: on(now), day: now });
    }
    return {
        id: correction.id,
        years: listed(years),
        isEstimate: years.some((year) => year > (toNepaliDay(today)?.year ?? year)),
        months: begun.map(({ year, month, was, now }) => ({ key: `${year}-${month}`, name: nepaliMonthTitle({ year, month }), now: on(now.first), was: on(was.first) })),
        moved: Array.from(moved.values()),
        stayed: correction.stayed.flatMap(({ itemId, day, was, now }) => {
            const title = titles.get(itemId);
            return title === undefined ? [] : [{ key: `${itemId}:${day}`, itemId, title, on: on(day), day, was: nepaliName(was, false), now: nepaliName(now, false) }];
        }),
        foundOn: momentDayName(correction.foundAt, 'full', { today }),
        confirmedBy: correction.confirmedBy,
        isConfirmed: correction.confirmedAt !== null,
    };
}

/** The notice, for those nobody has confirmed: "Nepali dates for 2084 were corrected. 3 events moved." */
export function correctionNotice(corrections: readonly CorrectionInWords[]): string {
    const years = Array.from(new Set(corrections.flatMap(({ years }) => years.split(/, | and /)))).sort();
    const count = new Set(corrections.flatMap(({ moved }) => moved.map(({ itemId }) => itemId))).size;
    return `Nepali dates for ${listed(years)} were corrected. ${count === 0 ? 'No events moved.' : count === 1 ? '1 event moved.' : `${count} events moved.`}`;
}
