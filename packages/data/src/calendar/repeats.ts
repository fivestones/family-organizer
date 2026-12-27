import { RRule, Weekday } from 'rrule';
import { formatDay } from '../chores/family-day';
import { clockAt, dayOf, zoneOf } from './clock';
import { NEPALI_MONTH_NAMES, nepaliDayName, readNepali } from './nepali';
import { nepaliRepeatOf } from './nepali-repeat';
import { readDates, readRule } from './occurrences';
import type { CalendarItem } from './types';

const PLACES: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', [-1]: 'last', [-2]: 'second to last' };
/** What a rule means by any of several weekdays. */
const ANY_OF: Record<string, string> = { '0,1,2,3,4': 'weekday', '5,6': 'weekend day', '0,1,2,3,4,5,6': 'day' };

const ordinal = (date: number) => `${date}${(date > 3 && date < 21) || !(date % 10 in ORDINALS) ? 'th' : ORDINALS[date % 10]}`;
const ORDINALS: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };

/**
 * How an event repeats, in words: "Every week on Saturday, until June 26, 2027", or "Every year on असार १" for one that
 * keeps to that date. `null` when it does not repeat, or its rule cannot be read.
 */
export function repeatsInWords(item: Pick<CalendarItem, 'id' | 'rrule' | 'startDate' | 'endDate' | 'isAllDay' | 'timeZone'> & Partial<Pick<CalendarItem, 'nepaliStart'>>): string | null {
    if (!item.rrule) return null;
    const zone = item.isAllDay ? null : zoneOf(item);
    const start = item.isAllDay ? new Date(`${item.startDate}T00:00:00Z`) : clockAt(new Date(item.startDate), zone);
    const rule = readRule(item, start, zone);
    if (!rule) return null;

    const { until, count, dtstart: _start, bysetpos, ...pattern } = rule.origOptions;
    const place = [bysetpos].flat()[0];
    const weekdays = [pattern.byweekday ?? []].flat().map((weekday) => (weekday instanceof Weekday ? weekday.weekday : Number(weekday))).sort();
    const nepali = readNepali(item.nepaliStart);
    const keeps = nepali && nepaliRepeatOf(item.rrule);
    let words: string;
    if (keeps) {
        const every = new RRule({ freq: pattern.freq, interval: pattern.interval ?? 1 }).toText();
        const isLast = nepali.date === 'last';
        words =
            keeps.months % 12 === 0
                ? `${every} on ${isLast ? `the last day of ${NEPALI_MONTH_NAMES[nepali.month]}` : nepaliDayName(nepali)}`
                : `${every.replace('month', 'Nepali month')} on the ${nepali.date === 'last' ? 'last day' : ordinal(nepali.date)}`;
    } else if (place && weekdays.length > 0) {
        // The library has no words for "the first of these days in the month".
        const which = weekdays.length === 1 ? formatDay(`2027-03-0${(weekdays[0] ?? 0) + 1}`, { weekday: 'long' }, 'en-US') : ANY_OF[weekdays.join(',')];
        if (!which || !PLACES[place]) return null;
        words = `${new RRule({ freq: pattern.freq, interval: pattern.interval ?? 1 }).toText()} on the ${PLACES[place]} ${which}`;
    } else {
        words = new RRule(pattern).toText().replace(/ \(~ approximate\)$/, '');
    }
    const last = !until ? null : keeps ? readDates(item, start, zone)?.between(start, until).at(-1) : rule.before(until, true);
    const end = last ? `, until ${formatDay(dayOf(last), { month: 'long', day: 'numeric', year: 'numeric' }, 'en-US')}` : count ? `, ${count} ${count === 1 ? 'time' : 'times'}` : '';
    return words.charAt(0).toUpperCase() + words.slice(1) + end;
}
