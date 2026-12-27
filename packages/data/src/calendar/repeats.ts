import { RRule, Weekday } from 'rrule';
import { formatDay } from '../chores/family-day';
import { clockAt, dayOf, zoneOf } from './clock';
import { NEPALI_MONTH_NAMES, nepaliDayName, placeName, readNepali } from './nepali';
import { nepaliRepeatOf } from './nepali-repeat';
import { readDates, readRule } from './occurrences';
import { happensOften } from './repeat';
import type { CalendarItem } from './types';

const PLACES: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', [-1]: 'last', [-2]: 'second to last' };
/** What a rule means by any of several weekdays. */
const ANY_OF: Record<string, string> = { '0,1,2,3,4': 'weekday', '5,6': 'weekend day', '0,1,2,3,4,5,6': 'day' };

const ordinal = (date: number) => `${date}${(date > 3 && date < 21) || !(date % 10 in ORDINALS) ? 'th' : ORDINALS[date % 10]}`;
const ORDINALS: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };

/** From Monday, as the library counts them. */
const weekdayName = (weekday: number) => formatDay(`2027-03-0${weekday + 1}`, { weekday: 'long' }, 'en-US');
const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
const timeName = (minute: number) => {
    const [hour, past] = [Math.floor(minute / 60) % 24, minute % 60];
    return `${hour % 12 || 12}${past ? `:${String(past).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** The days of the week it is on, by those it is not on where that is shorter: " on Monday and Friday", ", but not on Saturday". */
function daysInWords(weekdays: number[]): string {
    if (weekdays.length === 0 || weekdays.length === 7) return '';
    const any = ANY_OF[weekdays.join(',')];
    if (any === 'weekday') return ' on weekdays';
    const others = [0, 1, 2, 3, 4, 5, 6].filter((weekday) => !weekdays.includes(weekday));
    return others.length < 3 ? `, but not on ${listed(others.map(weekdayName))}` : ` on ${listed(weekdays.map(weekdayName))}`;
}

/** Several times a day: "Every 2 hours from 8 AM to 8 PM", or "Every day at 8 AM and 8 PM". */
function oftenInWords({ freq, interval, byhour, byminute }: RRule['options'], weekdays: number[]): string | null {
    if (freq === RRule.HOURLY) return `every ${interval === 1 ? 'hour' : `${interval} hours`}${daysInWords(weekdays)}`;
    if (freq !== RRule.DAILY && freq !== RRule.WEEKLY) return null;
    const times = [byhour ?? []].flat().map((hour) => hour * 60 + ([byminute ?? []].flat()[0] ?? 0)).sort((left, right) => left - right);
    const step = times[1]! - times[0]!;
    const isEven = times.length > 2 && step <= 240 && times.every((time, index) => index === 0 || time - times[index - 1]! === step);
    const day = freq === RRule.WEEKLY ? (interval === 1 ? 'every week' : `every ${interval} weeks`) : interval === 1 ? 'every day' : `every ${interval} days`;
    const days = freq === RRule.WEEKLY && interval === 1 && weekdays.length > 4 ? `every day${daysInWords(weekdays)}`.replace('every day on weekdays', 'every weekday') : `${day}${daysInWords(weekdays)}`;
    const [every, but = ''] = days.split(/(?=, but not on)/);
    if (!isEven) return `${every} at ${listed(times.map(timeName))}${but}`;
    return `every ${step === 60 ? 'hour' : `${step / 60} hours`} from ${timeName(times[0]!)} to ${timeName(times.at(-1)!)}${every === 'every day' ? but : `, ${days}`}`;
}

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
        const which = typeof nepali.date === 'number' ? null : nepali.date === 'last' ? 'last day' : placeName(nepali.date);
        words =
            keeps.months % 12 === 0
                ? `${every} on ${which ? `the ${which} of ${NEPALI_MONTH_NAMES[nepali.month]}` : nepaliDayName(nepali)}`
                : `${every.replace('month', 'Nepali month')} on the ${which ?? ordinal(nepali.date as number)}`;
    } else if (!item.isAllDay && happensOften(item.rrule)) {
        const often = oftenInWords(rule.options, weekdays);
        if (!often) return null;
        words = often;
    } else if ((pattern.freq === RRule.DAILY && weekdays.length > 0 && (pattern.interval ?? 1) > 1) || (weekdays.length === 6 && [RRule.DAILY, RRule.WEEKLY].includes(pattern.freq ?? -1))) {
        const isEvery = (pattern.interval ?? 1) === 1;
        words = `every ${isEvery ? 'day' : `${pattern.interval} ${pattern.freq === RRule.DAILY ? 'days' : 'weeks'}`}${daysInWords(weekdays)}`;
    } else if (place && weekdays.length > 0) {
        // The library has no words for "the first of these days in the month".
        const which = weekdays.length === 1 ? weekdayName(weekdays[0] ?? 0) : ANY_OF[weekdays.join(',')];
        if (!which || !PLACES[place]) return null;
        words = `${new RRule({ freq: pattern.freq, interval: pattern.interval ?? 1 }).toText()} on the ${PLACES[place]} ${which}`;
    } else {
        words = new RRule(pattern).toText().replace(/ \(~ approximate\)$/, '');
    }
    const last = !until ? null : keeps ? readDates(item, start, zone)?.between(start, until).at(-1) : rule.before(until, true);
    const end = last ? `, until ${formatDay(dayOf(last), { month: 'long', day: 'numeric', year: 'numeric' }, 'en-US')}` : count ? `, ${count} ${count === 1 ? 'time' : 'times'}` : '';
    return words.charAt(0).toUpperCase() + words.slice(1) + end;
}
