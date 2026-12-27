import { addDays, daysBetween, isDay, weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { fromNepaliDay, nepaliCalendar, nepaliMonthLength, toNepaliDay, type KeptNepali } from './nepali';
import type { KeepsTo } from './nepali-keeps';
import { nepaliMonthsOn } from './nepali-repeat';
import { ruleOf, type Repeat } from './repeat';

// Reads an event written in plain words: "Dentist Friday at 3 for Eli" is titled "Dentist", on Friday from 3 to 4 PM, for
// Eli. What it reads is taken out of the words, one kind of thing at a time, and what is left over is the title. A
// thing is only read where it could hardly be anything else, since a word wrongly taken out of a title is worse than a
// date someone has to pick. Everything is worked out here, on the device.

export interface TypedContext {
    today: Day;
    /** How far into today it is. */
    minute: number;
    /** The day the event is being added to, for words that name none. Left out, it is today. */
    day?: Day;
    people?: ReadonlyArray<{ id: string; name: string }>;
    /** Whoever is adding it, who is "me". */
    me?: string | null;
    /** The tags there are, so that `#after-school` finds "After school". */
    tags?: readonly string[];
    /** Words that someone has said are only part of the title, as `TypedPart.text` gave them. */
    leaveOut?: readonly string[];
}

export type TypedKind = 'date' | 'time' | 'repeat' | 'people' | 'tag';
/** Something that was read, and the words it was read from. */
export interface TypedPart {
    kind: TypedKind;
    text: string;
}

/** `endDate` is the last day it is on, and the times are `HH:mm`. An all-day event has the times it would have. */
export interface TypedDates {
    isAllDay: boolean;
    startDate: Day;
    endDate: Day;
    startTime: string;
    endTime: string;
    /** The first day was written as a Nepali date, or as the last of a Nepali month. */
    keeps?: Exclude<KeepsTo, 'gregorian'>;
}

export interface TypedEvent {
    title: string;
    /** `null` when the words say nothing of when it is. */
    dates: TypedDates | null;
    /** How it repeats, as an event's `rrule`. */
    rrule: string | null;
    memberIds: string[];
    tags: string[];
    parts: TypedPart[];
}

// The words.

const WEEKDAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const WEEKDAY_NAMES = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)';
const AND = '(?:\\s*,\\s*and\\s+|\\s*[,&/+]\\s*|\\s+and\\s+)';
const TO = '(?:\\s*[-–—]\\s*|\\s+(?:to|through|thru|until|till?)\\s+)';
const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sep(?:t(?:ember)?)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
// "Push" and "Pus" are ways to write Poush too, but they are also English.
const NEPALI_MONTHS = [
    'bai?sh?akh|vaisakh|वैशाख|बैशाख', 'jestha|jyestha|jeth|जेठ|जेष्ठ', 'as[ah]*dh?a?|ash?ar|असार|आषाढ', 'sh?rawan|sawan|saun|साउन|श्रावण', 'bhadra|bhadau|भदौ|भाद्र', 'as(?:h?w|o)in|as(?:h?o|o)j|असोज|आश्विन',
    'kart?tik|kartik|कात्तिक|कार्तिक', 'man?gsh?ir|मंसिर|मङ्सिर', 'poush|paush|पुष|पुस|पौष', 'magh|माघ', '(?:f|ph)[ah]*l?gun|फागुन|फाल्गुन', 'chait(?:ra)?|चैत|चैत्र',
];
const MONTH = `(?:${[...MONTHS, ...NEPALI_MONTHS].join('|')})\\.?`;
const NUMBERED = '\\d{1,2}(?:st|nd|rd|th)?';
const YEAR = '(?:\\s*,)?\\s+\\d{4}';
const FULL = '\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}(?:\\s*(?:bs|ad))?';
const MONTH_FIRST = `${MONTH}\\s+${NUMBERED}(?![:\\d])(?:${YEAR})?`;
const DAY_FIRST = `${NUMBERED}\\s+(?:of\\s+)?${MONTH}(?:${YEAR})?`;
const LAST_DAY = `last\\s+day\\s+(?:of|in)\\s+${MONTH}(?:${YEAR})?`;
/** Not the half of anything. */
const SLASHED = '(?:\\d{1,2}/\\d{1,2}/\\d{2,4}|\\d{1,2}/\\d{1,2}(?!\\s*(?:/|day|hour|off|price|inch|mile|cup)))';
const RELATIVE = `(?:(?:the\\s+)?day\\s+after\\s+tomorrow|today|tomorrow|tmrw?|yesterday|(?:this|next|coming)\\s+${WEEKDAY}|${WEEKDAY})`;
/** Any one day, the longer ways of writing it first. */
const DATE = `(?:(?:${WEEKDAY}\\s*,?\\s+)?(?:${FULL}|${MONTH_FIRST}|${DAY_FIRST}|${SLASHED})|${RELATIVE})`;

const CLOCK = '(?:\\d{1,2}(?:[:.]\\d{2})?\\s*[ap]\\.?m\\.?|\\d{1,2}:\\d{2}|noon|midday|midnight)';
/** "4p", which may also be a room. */
const SHORT_CLOCK = '\\d{1,2}(?::\\d{2})?[ap]';
const HOUR = '\\d{1,2}(?:\\s*o[’\']?clock)?';
const TIME = `(?:${CLOCK}|${SHORT_CLOCK}|${HOUR})`;
const PART_OF_DAY = '(?:morning|afternoon|evening|night)';

const PLACE = '(?:first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)';
const SMALL = '(?:\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const UNIT = '(?:day|week|month|year)';
const NTH = '\\d{1,2}(?:st|nd|rd|th)';

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
function numberOf(word: string): number {
    const written = word.trim().toLowerCase();
    if (/^an?$/.test(written)) return 1;
    return /^\d/.test(written) ? parseInt(written, 10) : NUMBER_WORDS.indexOf(written);
}
const placeOf = (word: string): number => {
    const place = ['', 'first', 'second', 'third', 'fourth'].indexOf(word.toLowerCase());
    const written = place > 0 ? place : /^[1-4]/.test(word) ? Number(word[0]) : -1;
    // Not every month has a fifth of a weekday, and what is meant is its last.
    return written;
};
const weekdayFrom = (word: string): number => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(word.trim().slice(0, 3).toLowerCase());
const twoDigits = (value: number) => String(value).padStart(2, '0');
const clockOf = (minute: number) => `${twoDigits(Math.floor(minute / 60) % 24)}:${twoDigits(minute % 60)}`;

// Taking things out of the words.

/** In place of what has been read. */
const READ = '\u0001';
/** In place of what someone has said is not to be. */
const KEPT = '\u0002';
const LETTERS = "A-Za-z0-9\\u00C0-\\u024F\\u0900-\\u097F'’";
const BEFORE = `(^|[^${LETTERS}#@/:.-])`;
const AFTER = `(?![${LETTERS}])`;
/** What follows a word that is only a date if nothing goes on from it: "party sat", but not "sat scores". */
const NOTHING_MORE = `(?=\\s*(?:$|[,.;)${READ}#@-]|\\d|(?:at|from|for|with|in|noon|midnight|every)\\b))`;

type Groups = Record<string, string | undefined>;

const patterns = new Map<string, RegExp>();
/** Compiled once, since someone's words are read again with every letter. */
function searchFor(pattern: string): RegExp {
    let search = patterns.get(pattern);
    if (!search) patterns.set(pattern, (search = new RegExp(pattern, 'gi')));
    search.lastIndex = 0;
    return search;
}

/** Devanagari digits are read as the others are. */
const plainDigits = (text: string) => text.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));

class Words {
    /** The words, with what has been read blanked out. */
    left: string;
    readonly parts: Array<TypedPart & { at: number }> = [];

    constructor(
        readonly written: string,
        leaveOut: readonly string[]
    ) {
        this.left = plainDigits(written);
        for (const words of leaveOut) {
            const at = words ? written.toLowerCase().indexOf(words.toLowerCase()) : -1;
            if (at >= 0) this.blank(at, words.length, KEPT);
        }
    }

    private blank(at: number, length: number, by: string) {
        this.left = this.left.slice(0, at) + by.repeat(length) + this.left.slice(at + length);
    }

    /** Takes out the first match that `read` makes something of, and gives that. `(?<lead>…)` is left where it is. */
    take<Found>(kind: TypedKind, pattern: string, read: (groups: Groups, matched: string) => Found | null): Found | null {
        const search = searchFor(`${BEFORE}(?<all>${pattern})${AFTER}`);
        for (let match = search.exec(this.left); match; match = search.exec(this.left)) {
            const groups = match.groups as Groups;
            const lead = groups.lead?.length ?? 0;
            const at = match.index + match[1]!.length + lead;
            const matched = groups.all!.slice(lead);
            const found = read(groups, matched);
            if (found !== null) {
                this.parts.push({ kind, text: this.written.slice(at, at + matched.length).trim(), at });
                this.blank(at, matched.length, READ);
                return found;
            }
            search.lastIndex = match.index + 1;
        }
        return null;
    }

    has(pattern: string): boolean {
        return searchFor(`${BEFORE}(?:${pattern})${AFTER}`).test(this.left);
    }

    /** What nothing was read from, tidied. */
    title(): string {
        const rest = Array.from(this.left, (letter, index) => (letter === READ ? READ : this.written[index])).join('');
        const tidy = rest
            .replace(new RegExp(`\\s*${READ}+\\s*`, 'g'), READ)
            .replace(new RegExp(`(?:[\\s,;–—-]*${READ}[\\s,;–—-]*)+`, 'g'), ' ')
            .replace(/\s+([,.;:!?])/g, '$1')
            .replace(/\s+/g, ' ')
            .replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, '');
        return /^[a-z](?![A-Z])/.test(tidy) ? tidy.charAt(0).toUpperCase() + tidy.slice(1) : tidy;
    }
}

// Days.

const inMonth = (year: number, month: number, date: number): Day | null => {
    const day = `${year}-${twoDigits(month)}-${twoDigits(date)}`;
    return isDay(day) ? day : null;
};

/** The first day from one on with this month and date, in the calendar whose month it is. */
function nextOf({ month, date, isNepali }: { month: number; date: number; isNepali: boolean }, year: number | null, from: Day): Day | null {
    const inYear = (value: number) => (isNepali ? fromNepaliDay({ year: value, month, date }) : inMonth(value, month + 1, date));
    if (year !== null) return inYear(year);
    const first = isNepali ? toNepaliDay(from)?.year : Number(from.slice(0, 4));
    if (first === undefined) return null;
    // February 29 may be some years off.
    for (let next = first; next <= first + 8; next += 1) {
        const day = inYear(next);
        if (day !== null && day >= from) return day;
    }
    return null;
}

const monthFrom = (word: string): { month: number; isNepali: boolean } | null => {
    const written = word.replace(/\.$/, '');
    const among = (names: string[]) => names.findIndex((name) => new RegExp(`^(?:${name})$`, 'i').test(written));
    const month = among(MONTHS);
    if (month >= 0) return { month, isNepali: false };
    const nepali = among(NEPALI_MONTHS);
    return nepali >= 0 ? { month: nepali, isNepali: true } : null;
};

/** The last day of a month that is named, the next there is unless its year is given: "last day of Asar". */
function lastDayFrom(text: string, today: Day): Day | null {
    const [, name, year] = /(?:of|in)\s+(\D+?)(?:\s*,?\s+(\d{4}))?$/i.exec(text.trim()) ?? [];
    const month = name ? monthFrom(name) : null;
    if (!month) return null;
    const first = month.isNepali ? toNepaliDay(today)?.year : Number(today.slice(0, 4));
    if (first === undefined) return null;
    const inYear = (value: number) => {
        if (month.isNepali) return nepaliCalendar().keeping({ year: value, month: month.month, date: 'last' });
        const begins = inMonth(value, month.month + 1, 1);
        return begins && addDays(later(begins, 1, 'month')!, -1);
    };
    const day = inYear(year ? Number(year) : first);
    return !year && day && day < today ? inYear(first + 1) : day;
}

/** Whether a date is written in Bikram Samvat, by its month or by its year. */
function isNepaliDate(text: string, today: Day): boolean {
    const year = /(\d{4})[-/]\d{1,2}[-/]\d{1,2}(?:\s*(bs|ad))?/i.exec(text);
    if (year) return year[2] ? year[2].toLowerCase() === 'bs' : Number(year[1]) > Number(today.slice(0, 4)) + 45;
    const month = text.match(/[A-Za-z\u0900-\u097F]+/g)?.map(monthFrom).find((found) => found !== null);
    return month?.isNepali ?? false;
}

/** The day that words matched by `DATE` name. `from` is the first it can be when they give no year. */
function dayFrom(words: string, today: Day, from: Day = today): Day | null {
    // A weekday beside a date says nothing that the date does not.
    const text = words.trim().replace(new RegExp(`^${WEEKDAY}\\s*,?\\s+(?=[\\d\\u0900-\\u097F]|${MONTH}\\s)`, 'i'), '');
    const thisYear = Number(today.slice(0, 4));

    const full = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*(bs|ad)?$/i.exec(text);
    if (full) {
        const [year, month, date] = [Number(full[1]), Number(full[2]), Number(full[3])];
        // Bikram Samvat is some 57 years ahead.
        const isNepali = full[4] ? full[4].toLowerCase() === 'bs' : year > thisYear + 45;
        return isNepali ? fromNepaliDay({ year, month: month - 1, date }) : inMonth(year, month, date);
    }
    const slashed = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(text);
    if (slashed) {
        const [first, second] = [Number(slashed[1]), Number(slashed[2])];
        const [month, date] = first > 12 ? [second, first] : [first, second];
        const year = slashed[3] ? Number(slashed[3]) + (slashed[3].length === 2 ? 2000 : 0) : null;
        return month >= 1 && month <= 12 ? nextOf({ month: month - 1, date, isNepali: false }, year, from) : null;
    }
    const named = /^(\D+?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s+(\d{4}))?$/i.exec(text);
    const turned = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(\D+?)(?:\s*,?\s+(\d{4}))?$/i.exec(text);
    const [name, date, year] = named ? [named[1], named[2], named[3]] : turned ? [turned[2], turned[1], turned[3]] : [];
    if (name && date) {
        const month = monthFrom(name);
        return month && nextOf({ ...month, date: Number(date) }, year ? Number(year) : null, from);
    }

    if (/after\s+tomorrow/i.test(text)) return addDays(today, 2);
    if (/^today$/i.test(text)) return today;
    if (/^tom|^tm/i.test(text)) return addDays(today, 1);
    if (/^yesterday$/i.test(text)) return addDays(today, -1);
    const relative = /^(?:(this|next|coming)\s+)?(\w+)$/i.exec(text);
    const weekday = relative ? weekdayFrom(relative[2]!) : -1;
    if (!relative || weekday < 0) return null;
    const which = relative[1]?.toLowerCase();
    // "Next Friday" is the one in the week after this one, which began on Sunday.
    if (which === 'next') return addDays(today, 7 - weekdayOf(today) + weekday);
    const since = from > today ? from : today;
    const ahead = (weekday - weekdayOf(since) + 7) % 7;
    // Nobody calls today by its name, unless it is what something else runs to.
    return addDays(since, ahead === 0 && which !== 'this' && since === today ? 7 : ahead);
}

interface Span {
    first: Day;
    last: Day;
}

/** From one day to another, both as they were written. The one with a year says which the other's is. */
function spanFrom(start: string, end: string, today: Day): Span | null {
    const first = dayFrom(start, today);
    if (!first) return null;
    const last = dayFrom(end, today, first);
    if (!last) return null;
    if (last < first) return null;
    if (/\d{4}/.test(end) && !/\d{4}/.test(start) && daysBetween(first, last) > 366) {
        const near = dayFrom(start, today, addDays(last, -366));
        if (near && near <= last) return { first: near, last };
    }
    return { first, last };
}

function readDays(words: Words, today: Day, day: Day): Span | null {
    const one = (found: Day | null): Span | null => (found ? { first: found, last: found } : null);
    const on = '(?:(?:on|starting(?:\\s+on)?|beginning)\\s+)?';
    const week = words.take('date', `(?:the\\s+)?week\\s+of\\s+(?:the\\s+)?(?<day>${DATE})`, ({ day: found }) => {
        const within = dayFrom(found!, today);
        const sunday = within && addDays(within, -weekdayOf(within));
        return sunday ? { first: sunday, last: addDays(sunday, 6) } : null;
    });
    const weekend = week ?? words.take('date', `${on}(?<which>this|next)\\s+weekend`, ({ which }) => {
        const saturday = addDays(today, 6 - weekdayOf(today) + (which!.toLowerCase() === 'next' ? 7 : 0));
        return { first: saturday, last: addDays(saturday, 1) };
    });
    return (
        weekend ??
        words.take('date', `${on}(?:the\\s+)?(?<day>${LAST_DAY})`, ({ day: found }) => one(lastDayFrom(found!, today))) ??
        // March 19-21, 19-21 March
        words.take('date', `${on}(?:from\\s+)?(?<month>${MONTH})\\s+(?<first>${NUMBERED})${TO}(?<last>${NUMBERED})(?![:\\d]|\\s*[ap]m)(?<year>${YEAR})?`, ({ month, first, last, year = '' }) => spanFrom(`${month} ${first}${year}`, `${month} ${last}${year}`, today)) ??
        words.take('date', `${on}(?:from\\s+)?(?<first>${NUMBERED})${TO}(?<last>${NUMBERED})\\s+(?:of\\s+)?(?<month>${MONTH})(?<year>${YEAR})?`, ({ month, first, last, year = '' }) => spanFrom(`${month} ${first}${year}`, `${month} ${last}${year}`, today)) ??
        words.take('date', `${on}(?:from\\s+)?(?<first>${DATE})${TO}(?<last>${DATE})`, ({ first, last }) => spanFrom(first!, last!, today)) ??
        words.take('date', `${on}(?<first>${WEEKDAY})${AND}(?<last>${WEEKDAY})`, ({ first, last }) => spanFrom(first!, last!, today)) ??
        words.take('date', `(?:until|till?|through|thru)\\s+(?<last>${DATE})`, ({ last }) => {
            const until = dayFrom(last!, today, day);
            return until && until >= day ? { first: day, last: until } : null;
        }) ??
        words.take('date', `${on}(?:(?:the|this|next|coming)\\s+)?(?<day>(?:${WEEKDAY}\\s*,?\\s+)?(?:${FULL}|${MONTH_FIRST}))`, ({ day: found }) => one(dayFrom(found!, today))) ??
        words.take('date', `${on}(?:the\\s+)?(?<day>(?:${WEEKDAY}\\s*,?\\s+)?(?:${DAY_FIRST}|${SLASHED}))`, ({ day: found }) => one(dayFrom(found!, today))) ??
        words.take('date', `in\\s+(?<count>${SMALL})\\s+(?<unit>${UNIT})s?`, ({ count, unit }) => one(later(today, numberOf(count!), unit!))) ??
        words.take('date', `(?<count>${SMALL})\\s+(?<unit>${UNIT})s?\\s+from\\s+(?:now|today)`, ({ count, unit }) => one(later(today, numberOf(count!), unit!))) ??
        words.take('date', `(?:on\\s+the\\s+(?<on>${NTH})|the\\s+(?<at>${NTH})${NOTHING_MORE})`, ({ on: said, at }) => one(nextDate(today, parseInt((said ?? at)!, 10)))) ??
        words.take('date', `${on}(?:the\\s+)?(?:day\\s+after\\s+tomorrow|today|tomorrow|tmrw?)`, (_, matched) => one(dayFrom(matched.replace(/^(?:on|starting(?:\s+on)?|beginning)\s+/i, ''), today))) ??
        words.take('date', `(?:on|this|next|coming|starting(?:\\s+on)?)\\s+${WEEKDAY}`, (_, matched) => one(dayFrom(matched.replace(/^(?:on|starting(?:\s+on)?)\s+/i, ''), today))) ??
        words.take('date', `(?:(?:monday|tuesday|wednesday|thursday|friday)|${WEEKDAY}${NOTHING_MORE})`, (_, matched) => one(dayFrom(matched, today)))
    );
}

/** So many days, weeks, months or years after a day: the last of the month where that one has no such date. */
function later(day: Day, count: number, unit: string): Day | null {
    if (/^day/i.test(unit)) return addDays(day, count);
    if (/^week/i.test(unit)) return addDays(day, count * 7);
    const months = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + count * (/^year/i.test(unit) ? 12 : 1);
    for (let date = Number(day.slice(8)); date > 27; date -= 1) {
        const found = inMonth(Math.floor(months / 12), (months % 12) + 1, date);
        if (found) return found;
    }
    return inMonth(Math.floor(months / 12), (months % 12) + 1, Number(day.slice(8)));
}

/** The next day of a month with this date. */
function nextDate(from: Day, date: number): Day | null {
    if (date < 1 || date > 31) return null;
    let day = from;
    while (Number(day.slice(8)) !== date) day = addDays(day, 1);
    return day;
}

// Times.

interface Clock {
    hour: number;
    minute: number;
    /** `null` when nothing says which half of the day it is in. */
    half: 'am' | 'pm' | null;
}

function clockFrom(words: string): Clock | null {
    const text = words.trim().toLowerCase().replace(/\s*o[’']?clock$/, '');
    if (text === 'noon' || text === 'midday') return { hour: 12, minute: 0, half: 'pm' };
    if (text === 'midnight') return { hour: 0, minute: 0, half: 'am' };
    const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?/.exec(text);
    if (!match) return null;
    const [hour, minute] = [Number(match[1]), Number(match[2] ?? 0)];
    if (hour > 23 || minute > 59 || (match[3] && (hour > 12 || hour === 0))) return null;
    if (match[3]) return { hour: (hour % 12) + (match[3] === 'p' ? 12 : 0), minute, half: match[3] === 'p' ? 'pm' : 'am' };
    // 14:00, 0:30 and 09:00 are on the 24-hour clock.
    if (hour > 12 || hour === 0 || (/^0\d/.test(text) && match[2])) return { hour, minute, half: hour >= 12 ? 'pm' : 'am' };
    return { hour, minute, half: null };
}

const minutesOf = ({ hour, minute }: Clock) => hour * 60 + minute;
/** A time in the half of the day that is usual for it: from 7 to 11 is the morning, unless it is an evening's. */
function settled(clock: Clock, part: string | null): number {
    if (clock.half) return minutesOf(clock);
    const hour = clock.hour % 12;
    if (part === 'morning') return hour * 60 + clock.minute;
    if (part === 'night' && (hour === 0 || hour < 5)) return hour * 60 + clock.minute;
    const isLate = part !== null || hour < 7;
    return (hour + (isLate ? 12 : 0)) * 60 + clock.minute;
}

interface Times {
    start: number;
    /** After `start`, past midnight when it is on the next day. */
    end: number | null;
}

/** From one time to another, where either may say for both which half of the day they are in. */
function timesFrom(start: string, end: string, part: string | null): Times | null {
    const [from, to] = [clockFrom(start), clockFrom(end)];
    if (!from || !to) return null;
    const after = (first: number, clock: Clock) => {
        const last = minutesOf(clock);
        if (clock.half) return last > first ? last : last + 1440;
        const next = [0, 720, 1440, 2160].map((halves) => (last % 720) + halves).find((minute) => minute > first);
        return next ?? null;
    };
    if (from.half || !to.half) {
        const first = settled(from, part);
        return { start: first, end: after(first, to) };
    }
    // "9-5pm" began in the morning, and "2-4pm" in the afternoon.
    const last = minutesOf(to);
    const [early, late] = [(from.hour % 12) * 60 + from.minute, ((from.hour % 12) + 12) * 60 + from.minute];
    const first = late < last || (last <= early && last < 720) ? late : early;
    return { start: first, end: last > first ? last : last + 1440 };
}

/** What a pair of numbers after it is of, and not a time. */
const COUNTED = '(?:grades?|ages?|years?|ch(?:apters?)?|pages?|units?|lessons?|levels?|rooms?|weeks?|class(?:es)?|numbers?|items?|games?|parts?)';
const PART_HOURS: Record<string, number> = { morning: 9, afternoon: 14, evening: 18, night: 19 };
/** What is usually on in the evening, and in the morning. */
const EVENING = 'dinner|supper|evening|night|bedtime|sleepover|movie|party|concert';
const MORNING = 'breakfast|morning|sunrise';

function readTimes(words: Words, hasDate: boolean): Times | null {
    let part: string | null = null;
    // Beside a date or how it repeats, or said outright: "Friday night", "in the evening", "tonight".
    part ??= words.take('time', `(?:in\\s+the\\s+)(?<part>${PART_OF_DAY})`, ({ part: said }) => said!.toLowerCase());
    if (hasDate) part ??= words.take('time', `(?<lead>${READ}[\\s,]*)(?<part>${PART_OF_DAY})`, ({ part: said }) => said!.toLowerCase());
    const usual = part ?? (words.has(EVENING) ? 'evening' : words.has(MORNING) ? 'morning' : null);

    const between = `(?:from|between)\\s+(?<first>${TIME})(?:${TO}|\\s+and\\s+)(?<last>${TIME})`;
    const either = `(?:at\\s+)?(?:(?<first>${CLOCK}|${SHORT_CLOCK})${TO}(?:at\\s+)?(?<last>${TIME})|(?<bare>${HOUR})${TO}(?<clock>${CLOCK}|${SHORT_CLOCK}))`;
    const read = ({ first, last, bare, clock }: Groups) => timesFrom((first ?? bare)!, (last ?? clock)!, usual);
    const small = (word: string) => Number(word) >= 1 && Number(word) <= 12;
    const found =
        words.take('time', between, read) ??
        words.take('time', either, read) ??
        words.take('time', `at\\s+(?<first>${TIME})${TO}(?<last>${TIME})`, read) ??
        // Bare numbers are times only right beside the day: "lunch Tuesday 12-1", and not "grades 4-5".
        words.take('time', `(?<first>\\d{1,2})${TO}(?<last>\\d{1,2})(?=\\s*(?:$|[,;${READ}]))`, ({ first, last }) => (hasDate && small(first!) && small(last!) && !words.has(`${COUNTED}\\s+${first}`) ? timesFrom(first!, last!, usual) : null)) ??
        words.take('time', `(?:at|from|@)\\s*(?<time>${TIME})`, ({ time }) => alone(time!, usual)) ??
        words.take('time', `(?:by\\s+)?(?<time>${CLOCK})`, ({ time }) => alone(time!, usual)) ??
        words.take('time', `(?<lead>${READ}[\\s,]*)(?<time>${SHORT_CLOCK}|\\d{1,2}(?=\\s*(?:$|${READ})))`, ({ time }) => (hasDate && Number.parseInt(time!, 10) <= 12 ? alone(time!, usual) : null));
    if (found) return found;
    if (part) return { start: PART_HOURS[part]! * 60, end: null };
    return null;
}
function alone(time: string, usual: string | null): Times | null {
    const clock = clockFrom(time);
    return clock && { start: settled(clock, usual), end: null };
}

/** How long it says it is, in minutes. */
function readLength(words: Words): number | null {
    const hours = 'h(?:(?:ou)?rs?)?';
    const minutes = 'm(?:in(?:ute)?s?)?';
    return (
        words.take('time', '(?:for\\s+)?half\\s+an\\s+hour', () => 30) ??
        words.take('time', `for\\s+(?<count>${SMALL})\\s*hours?\\s+and\\s+a\\s+half|for\\s+(?<more>${SMALL})\\s+and\\s+a\\s+half\\s+hours?`, ({ count, more }) => numberOf((count ?? more)!) * 60 + 30) ??
        words.take('time', `for\\s+(?<h>\\d{1,2})\\s*${hours}\\s*(?:and\\s+)?(?<m>\\d{1,2})\\s*${minutes}`, ({ h, m }) => Number(h) * 60 + Number(m)) ??
        words.take('time', `for\\s+(?<count>\\d{1,2}\\.\\d+|${SMALL})\\s*${hours}`, ({ count }) => Math.round((count!.includes('.') ? Number(count) : numberOf(count!)) * 60) || null) ??
        words.take('time', `for\\s+(?<count>${SMALL})\\s*${minutes}`, ({ count }) => numberOf(count!) || null)
    );
}

// How it repeats.

function weekdaysFrom(list: string): number[] {
    const range = new RegExp(`^(${WEEKDAY})s?${TO}(${WEEKDAY})s?$`, 'i').exec(list.trim());
    if (range) {
        const [first, last] = [weekdayFrom(range[1]!), weekdayFrom(range[2]!)];
        return Array.from({ length: ((last - first + 7) % 7) + 1 }, (_, index) => (first + index) % 7).sort();
    }
    return Array.from(new Set((list.match(new RegExp(WEEKDAY, 'gi')) ?? []).map(weekdayFrom))).sort();
}
const intervalOf = (word: string | undefined) => (!word ? 1 : /^(?:other|second)$/i.test(word.trim()) ? 2 : /^third$/i.test(word.trim()) ? 3 : numberOf(word));

/** Every so many Nepali months, on a date of theirs or on their last day: "last day of every Nepali month". */
function readNepaliMonths(words: Words): { repeat: Repeat; date: KeptNepali['date'] } | null {
    const months = `(?:every|each)\\s+(?<often>(?:other|second|third|${SMALL})\\s+)?(?:nepali|bs)\\s+months?`;
    const on = `(?:the\\s+)?(?:(?<last>last\\s+day)|(?<nth>${NTH}))`;
    const read = ({ often, last, nth }: Groups) => {
        const date: KeptNepali['date'] = last ? 'last' : parseInt(nth!, 10);
        return date === 'last' || (date >= 1 && date <= 32) ? { repeat: { freq: 'MONTHLY' as const, interval: intervalOf(often) }, date } : null;
    };
    return words.take('repeat', `(?:on\\s+)?${on}\\s+(?:of|in)\\s+${months}`, read) ?? words.take('repeat', `${months}(?:\\s+on)?\\s+${on}`, read);
}
/** The first day from one on that has a date of its Nepali month. */
function nextInNepali(from: Day, date: KeptNepali['date']): Day | null {
    const nepali = toNepaliDay(from);
    // The 32nd may be some months off.
    for (let by = 0; nepali && by <= 12; by += 1) {
        const kept = nepaliMonthsOn({ ...nepali, date }, by);
        const day = kept.date === 'last' ? nepaliCalendar().keeping(kept) : fromNepaliDay({ ...kept, date: kept.date });
        if (day && day >= from) return day;
    }
    return null;
}

function readRepeat(words: Words): Repeat | null {
    const list = `${WEEKDAY}s?(?:${AND}${WEEKDAY}s?)*`;
    const range = `${WEEKDAY}s?${TO}${WEEKDAY}s?`;
    const names = `${WEEKDAY_NAMES}s(?:${AND}${WEEKDAY_NAMES}s)*`;
    const each = '(?:every|each)';
    const nth = `(?<nth>${NTH})`;
    const often = `(?<often>(?:other|second|third|${SMALL})\\s+)?`;
    const monthly = `(?:monthly|${each}\\s+${often}months?)`;
    const byPlace = ({ often: word, place, weekday }: Groups): Repeat => ({ freq: 'MONTHLY', interval: intervalOf(word), weekdays: [weekdayFrom(weekday!)], place: placeOf(place!) });
    const byDate = ({ often: word, nth: date }: Groups): Repeat | null => (parseInt(date!, 10) <= 31 ? { freq: 'MONTHLY', interval: intervalOf(word), monthDay: parseInt(date!, 10) } : null);
    const place = `(?<place>${PLACE})\\s+(?<weekday>${WEEKDAY})`;
    return (
        words.take('repeat', `(?:on\\s+)?(?:the\\s+)?${place}\\s+(?:of|in)\\s+${each}\\s+${often}months?`, byPlace) ??
        words.take('repeat', `${monthly}(?:\\s+on)?(?:\\s+the)?\\s+${place}`, byPlace) ??
        words.take('repeat', `${each}\\s+(?<place>first|1st|2nd|3rd|4th|fourth|last)\\s+(?<weekday>${WEEKDAY})(?:\\s+(?:of|in)\\s+(?:the|each|every)\\s+month)?`, byPlace) ??
        words.take('repeat', `(?:on\\s+)?(?:the\\s+)?last\\s+day\\s+(?:of|in)\\s+${each}\\s+${often}months?`, ({ often: word }) => ({ freq: 'MONTHLY', interval: intervalOf(word), monthDay: -1 })) ??
        words.take('repeat', `(?:on\\s+)?(?:the\\s+)?${nth}\\s+(?:of|in)\\s+${each}\\s+${often}months?`, byDate) ??
        words.take('repeat', `${monthly}\\s+on\\s+(?:the\\s+)?${nth}`, byDate) ??
        words.take('repeat', `${each}\\s+${nth}(?:\\s+of\\s+(?:the|each|every)\\s+month)?(?!\\s+(?:${MONTH}|${WEEKDAY}|${UNIT})\\b)`, byDate) ??
        // Which month and date it is on is left for the date.
        words.take('repeat', `${each}(?=\\s+(?:${MONTH_FIRST}|${DAY_FIRST}|${LAST_DAY}))`, () => ({ freq: 'YEARLY', interval: 1 })) ??
        words.take('repeat', `(?:weekly|${each}\\s+${often}weeks?)\\s+on\\s+(?<days>${range}|${list}|weekdays|weekends)`, ({ often: word, days }) => ({ freq: 'WEEKLY', interval: intervalOf(word), weekdays: anyDays(days!) })) ??
        words.take('repeat', `(?:biweekly|bi-weekly)(?:\\s+on\\s+(?<days>${list}))?`, ({ days }) => ({ freq: 'WEEKLY', interval: 2, ...(days && { weekdays: weekdaysFrom(days) }) })) ??
        words.take('repeat', `${each}\\s+(?<often>(?:other|second|third)\\s+)?(?<days>${range}|${list}|weekdays?|weekends?)`, ({ often: word, days }) => ({ freq: 'WEEKLY', interval: intervalOf(word), weekdays: anyDays(days!) })) ??
        words.take('repeat', `${each}\\s+${often}(?<unit>${UNIT})s?`, ({ often: word, unit }) => ({ freq: FREQUENCIES[unit!.toLowerCase()]!, interval: intervalOf(word) })) ??
        words.take('repeat', `${each}(?=\\s+${PART_OF_DAY})`, () => ({ freq: 'DAILY', interval: 1 })) ??
        words.take('repeat', 'everyday|daily|weekly|monthly|yearly|annually', (_, matched) => ({ freq: matched.toLowerCase() === 'everyday' ? 'DAILY' : matched.toLowerCase() === 'annually' ? 'YEARLY' : (matched.toUpperCase() as Repeat['freq']), interval: 1 })) ??
        words.take('repeat', `(?:on\\s+)?(?<days>${names}|weekdays|weekends)`, ({ days }) => ({ freq: 'WEEKLY', interval: 1, weekdays: anyDays(days!) })) ??
        // More than one day of the week is every week, unless one follows the other, which is an event over both.
        words.take('repeat', `(?:on\\s+)?(?<days>${WEEKDAY}(?:${AND}${WEEKDAY})+)`, ({ days }) => {
            const weekdays = weekdaysFrom(days!);
            return weekdays.length < 2 || isPair(weekdays) ? null : { freq: 'WEEKLY', interval: 1, weekdays };
        })
    );
}
const isPair = (weekdays: number[]) => weekdays.length === 2 && [1, 6].includes(weekdays[1]! - weekdays[0]!);
const FREQUENCIES: Record<string, Repeat['freq']> = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' };
const anyDays = (days: string) => (/^weekdays?$/i.test(days) ? [1, 2, 3, 4, 5] : /^weekends?$/i.test(days) ? [0, 6] : weekdaysFrom(days));

/** When it stops, if it says so: a last day, a number of times, or how long it goes on for. */
type Stop = { until: string; isWholeMonth?: boolean } | { count: number } | { goesOn: number; unit: string };
function readStop(words: Words): Stop | null {
    return (
        words.take<Stop>('repeat', `(?:until|till?|through|thru|ending(?:\\s+on)?)\\s+(?:the\\s+)?(?<day>${DATE})`, ({ day }) => ({ until: day! })) ??
        words.take<Stop>('repeat', `(?:until|till?|through|thru)\\s+(?:the\\s+end\\s+of\\s+)?(?<month>${MONTH})(?:\\s+(?<year>\\d{4}))?`, ({ month, year }) => ({ until: `${month} 1${year ? ` ${year}` : ''}`, isWholeMonth: true })) ??
        words.take<Stop>('repeat', `(?:for\\s+)?(?<count>\\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+times`, ({ count }) => (numberOf(count!) > 0 ? { count: numberOf(count!) } : null)) ??
        words.take<Stop>('repeat', `for\\s+(?:the\\s+next\\s+)?(?<count>${SMALL})\\s+(?<unit>${UNIT})s?`, ({ count, unit }) => (numberOf(count!) > 0 ? { goesOn: numberOf(count!), unit: unit! } : null))
    );
}

/** Whether a day is one that something repeating so is on. */
function isOn({ freq, weekdays, place, monthDay }: Repeat, day: Day): boolean {
    if (place !== undefined) {
        const isLast = addDays(day, 7).slice(0, 7) !== day.slice(0, 7);
        return Boolean(weekdays?.includes(weekdayOf(day))) && (place === -1 ? isLast : Math.ceil(Number(day.slice(8)) / 7) === place);
    }
    if (monthDay !== undefined) return monthDay === -1 ? day.slice(0, 7) !== addDays(day, 1).slice(0, 7) : Number(day.slice(8)) === monthDay;
    return freq !== 'WEEKLY' || !weekdays || weekdays.includes(weekdayOf(day));
}
function firstOn(repeat: Repeat, from: Day): Day {
    let day = from;
    for (let tried = 0; tried < 400 && !isOn(repeat, day); tried += 1) day = addDays(day, 1);
    return isOn(repeat, day) ? day : from;
}

// People and tags.

const inPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

function readPeople(words: Words, { people = [], me }: TypedContext): string[] {
    const byName = new Map<string, string | null>();
    const called = (name: string, id: string) => byName.set(name, byName.has(name) && byName.get(name) !== id ? null : id);
    for (const { id, name } of people) {
        const whole = name.trim().toLowerCase().replace(/\s+/g, ' ');
        if (whole) called(whole, id);
        const first = whole.split(' ')[0]!;
        if (first && first !== whole) called(first, id);
    }
    if (me) byName.set('me', me);
    // A first name that two of them have is nobody's.
    const names = Array.from(byName.keys()).filter((name) => byName.get(name)).sort((left, right) => right.length - left.length);
    if (names.length === 0) return [];
    const name = `(?:${names.map(inPattern).join('|')})(?!['’])`;
    const idsIn = (list: string) => (list.match(new RegExp(name, 'gi')) ?? []).map((found) => byName.get(found.toLowerCase().replace(/\s+/g, ' '))!).filter(Boolean);
    const chosen: string[] = [];
    for (;;) {
        const found =
            words.take('people', `(?:for\\s+)?@${name}`, (_, matched) => idsIn(matched)) ??
            words.take('people', `for\\s+${name}(?:${AND}${name})*`, (_, matched) => idsIn(matched));
        if (!found) return Array.from(new Set(chosen));
        chosen.push(...found);
    }
}

const plain = (name: string) => name.toLowerCase().replace(/[-_\s]+/g, ' ').trim();
function readTags(words: Words, known: readonly string[]): string[] {
    const chosen: string[] = [];
    for (;;) {
        const found = words.take('tag', '#(?<name>[A-Za-z0-9\\u00C0-\\u024F\\u0900-\\u097F][A-Za-z0-9\\u00C0-\\u024F\\u0900-\\u097F_-]*)', ({ name }) => known.find((tag) => plain(tag) === plain(name!)) ?? name!.replace(/_/g, ' '));
        if (!found) return Array.from(new Set(chosen));
        chosen.push(found);
    }
}

// All of it.

const USUAL_LENGTH = 60;

export function readTyped(written: string, context: TypedContext): TypedEvent {
    const { today, minute, tags: known = [], leaveOut = [] } = context;
    const day = context.day ?? today;
    const words = new Words(written, leaveOut);

    const tags = readTags(words, known);
    const memberIds = readPeople(words, context);
    const nepaliMonths = readNepaliMonths(words);
    const repeat = nepaliMonths?.repeat ?? readRepeat(words);
    const stop = repeat && readStop(words);

    // An event over days that begins and ends at a time: "Friday 5pm to Sunday 3pm".
    let times: Times | null = null;
    let days = words.take('date', `(?:on\\s+|from\\s+)?(?<first>${DATE})[\\s,]+(?:at\\s+)?(?<from>${CLOCK})${TO}(?<last>${DATE})(?:[\\s,]+(?:at\\s+)?(?<to>${CLOCK}))?`, ({ first, from, last, to }) => {
        const span = spanFrom(first!, last!, today);
        const start = alone(from!, null);
        const end = to ? alone(to, null)?.start : start && start.start + USUAL_LENGTH;
        if (!span || !start || end === undefined || end === null || span.first === span.last) return null;
        times = { start: start.start, end: daysBetween(span.first, span.last) * 1440 + end };
        return { first: span.first, last: span.first };
    });
    const soon = words.take('time', `in\\s+(?:(?<count>${SMALL})\\s*(?<unit>hours?|hrs?|minutes?|mins?)|(?<half>half\\s+an\\s+hour))`, ({ count, unit, half }) => minute + (half ? 30 : numberOf(count!) * (/^h/i.test(unit!) ? 60 : 1)));
    if (soon !== null) {
        days = { first: addDays(today, Math.floor(soon / 1440)), last: addDays(today, Math.floor(soon / 1440)) };
        times = { start: soon % 1440, end: null };
    }
    days ??= readDays(words, today, day);
    const isTonight = days === null && words.take('date', 'tonight', () => true) !== null;
    if (isTonight) days = { first: today, last: today };
    times ??= readTimes(words, days !== null || repeat !== null);
    if (isTonight && times === null) times = { start: PART_HOURS.night! * 60, end: null };
    else if (isTonight && times && times.start >= 420 && times.start < 720) times = { start: times.start + 720, end: times.end && times.end + 720 };
    const length = times && times.end === null ? readLength(words) : null;
    const goesOn = !repeat && !times && days ? words.take('date', `for\\s+(?<count>${SMALL})\\s+(?<unit>day|night|week)s?`, ({ count, unit }) => numberOf(count!) * (/^week/i.test(unit!) ? 7 : 1) - (/^night/i.test(unit!) ? 0 : 1)) : null;

    const parts = words.parts.sort((left, right) => left.at - right.at).map(({ kind, text }) => ({ kind, text }));
    const said = { title: words.title(), memberIds, tags, parts };
    if (!days && !times && !repeat) return { ...said, dates: null, rrule: null };

    // With no day named it is the one it is being added to, or tomorrow when that is today and the time has passed.
    const isPast = times !== null && day === today && times.start <= minute;
    const from = days?.first ?? (isPast ? addDays(day, 1) : day);
    const startDate = (nepaliMonths && nextInNepali(from, nepaliMonths.date)) ?? (repeat ? firstOn(repeat, from) : from);
    const last = days ? addDays(startDate, daysBetween(days.first, days.last) + (goesOn ?? 0)) : startDate;
    const start = times?.start ?? 600;
    const end = times?.end ?? start + (length ?? USUAL_LENGTH);
    const inNepali = words.parts.find(({ kind, text }) => kind === 'date' && isNepaliDate(plainDigits(text), today));
    const isLastDay = nepaliMonths ? nepaliMonths.date === 'last' : /last\s+day/i.test(inNepali?.text ?? '');
    const keeps = nepaliMonths || inNepali ? (isLastDay ? 'nepaliLast' : 'nepali') : null;
    const dates: TypedDates = {
        isAllDay: times === null,
        startDate,
        endDate: times === null ? last : addDays(last, Math.floor(end / 1440)),
        startTime: clockOf(start),
        endTime: clockOf(end % 1440),
        ...(keeps && { keeps }),
    };
    return { ...said, dates, rrule: repeat && ruleOf({ ...repeat, ...stopOf(stop, startDate, today) }, startDate) };
}

/** The first of the month a day is in, in the calendar that a month's name is from. */
function firstOfMonth(month: string, day: Day): Day {
    const nepali = monthFrom(month.split(/\s/)[0]!)?.isNepali ? toNepaliDay(day) : null;
    return addDays(day, 1 - (nepali?.date ?? Number(day.slice(8))));
}

function stopOf(stop: Stop | null, start: Day, today: Day): Pick<Repeat, 'until' | 'count'> {
    if (!stop) return {};
    if ('count' in stop) return { count: stop.count };
    // Six weeks from a Tuesday are six Tuesdays, and not the seventh.
    if ('goesOn' in stop) {
        const after = later(start, stop.goesOn, stop.unit);
        return after ? { until: addDays(after, -1) } : {};
    }
    const until = dayFrom(stop.until, today, stop.isWholeMonth ? firstOfMonth(stop.until, start) : start);
    if (!until || !stop.isWholeMonth) return until ? { until } : {};
    const isNepali = monthFrom(stop.until.split(/\s/)[0]!)?.isNepali;
    const nepali = isNepali ? toNepaliDay(until) : null;
    if (nepali) return { until: addDays(until, (nepaliMonthLength(nepali.year, nepali.month) ?? 1) - 1) };
    return { until: addDays(later(until, 1, 'month')!, -1) };
}
