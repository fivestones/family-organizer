import { addDays, daysBetween, isDay, weekdayOf } from '../chores/family-day';
import type { Day } from '../chores/types';
import { fromNepaliDay, nepaliCalendar, nepaliMonthLength, toNepaliDay, type KeptNepali } from './nepali';
import { nepaliMonthsOn, wayOf, type NepaliWay } from './nepali-repeat';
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
    /** The first day was written as a Nepali date, or as the last or a weekday of a Nepali month. */
    keeps?: NepaliWay;
}

export interface TypedEvent {
    title: string;
    /** `null` when the words say nothing of when it is. */
    dates: TypedDates | null;
    /** How it repeats, as an event's `rrule`. */
    rrule: string | null;
    /** The days it says to leave out of that. */
    except: Day[];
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
/** What a date is called in Nepali: "Magh 5 gate". */
const GATE = '(?:\\s+(?:gatey?|गते))?';
const MONTH_FIRST = `${MONTH}\\s+${NUMBERED}(?![:\\d])${GATE}(?:${YEAR})?`;
const DAY_FIRST = `${NUMBERED}${GATE}\\s+(?:of\\s+)?${MONTH}(?:${YEAR})?`;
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
/** The calendar of Nepal, by its names. "Nepali" alone may be a class, a friend or a dinner. */
const NEPALI = '(?:nepali|nepalese|nepal|bs|b\\.s\\.?|bikram\\s+sam[bv]at|vikram\\s+sam[bv]at)';
/** After "BS", which may also be a degree. */
const GOES_ON = '(?=\\s*(?:$|[^\\sA-Za-z]|(?:on|at|from|for|with|in|every|each|until|till|starting|noon|midnight)\\b))';
const ON_NEPALI = `(?:(?:(?:on|in|by|per|using|following|according\\s+to)\\s+)?(?:the\\s+)?${NEPALI}\\s+(?:calendar|dates?|patro)|(?:(?:on|in|by)\\s+)?(?:bs|b\\.s\\.?|(?:bikram|vikram)\\s+sam[bv]at)${GOES_ON})`;
const AS_NEPALI = `(?:\\s*[,(]?\\s*${ON_NEPALI}\\)?)?`;
/** A month in general, of either calendar. */
const ANY_MONTH = `(?:${NEPALI}\\s+)?months?`;
const SMALL = '(?:\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const UNIT = '(?:day|week|month|year)';
const NTH = '\\d{1,2}(?:st|nd|rd|th)';

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
function numberOf(word: string): number {
    const written = word.trim().toLowerCase();
    if (/^an?$/.test(written)) return 1;
    return /^\d/.test(written) ? parseInt(written, 10) : NUMBER_WORDS.indexOf(written);
}
/** Not every month has a fifth of a weekday, and what is meant is its last. */
const placeOf = (word: string): number => {
    const place = ['', 'first', 'second', 'third', 'fourth'].indexOf(word.toLowerCase());
    return place > 0 ? place : /^[1-4]/.test(word) ? Number(word[0]) : -1;
};
const inNepali = (text: string) => searchFor(`${BEFORE}${NEPALI}${AFTER}`).test(text);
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

    /**
     * Reads what is left of the words from their start, which is where a sentence says whose it is. `(?<said>…)` is what
     * is read, and only it is taken out, unless it `stays` in the title.
     */
    begin<Found>(kind: TypedKind, pattern: string, read: (groups: Groups) => Found | null, { stays = false } = {}): Found | null {
        const match = searchFor(`^(?<skipped>[\\s${READ},;:–—-]*)(?:${pattern})`).exec(this.left);
        const said = match?.groups?.said;
        const found = match && said ? read(match.groups as Groups) : null;
        if (!match || !said || found === null) return null;
        const at = match.groups!.skipped!.length;
        this.parts.push({ kind, text: this.written.slice(at, at + said.length).trim(), at });
        if (!stays) this.blank(at, said.length, READ);
        return found;
    }

    has(pattern: string): boolean {
        return searchFor(`${BEFORE}(?:${pattern})${AFTER}`).test(this.left);
    }

    /** What nothing was read from, tidied. */
    title(): string {
        const rest = Array.from(this.left, (letter, index) => (letter === READ ? READ : this.written[index])).join('');
        const tidy = rest
            // "Bake for" is left of "bake for Friday".
            .replace(new RegExp(`(\\S\\s+)(?:for|until|till|starting|beginning|from)\\s*(?=${READ})`, 'gi'), '$1')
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

/** Which day of a month: its date, its last, or one of a weekday in it. */
type InMonth = KeptNepali['date'];

/** That day of a month of either calendar, or `null` for one it does not have. `month` counts from 0. */
function dayIn({ year, month, isNepali }: { year: number; month: number; isNepali: boolean }, which: InMonth): Day | null {
    if (isNepali) return which !== 'last' && typeof which === 'number' ? fromNepaliDay({ year, month, date: which }) : nepaliCalendar().keeping({ year, month, date: which });
    const first = inMonth(year, month + 1, 1);
    if (!first) return null;
    const last = addDays(later(first, 1, 'month')!, -1);
    if (typeof which === 'number') return inMonth(year, month + 1, which);
    if (which === 'last') return last;
    const from = which.place > 0 ? addDays(first, (which.weekday - weekdayOf(first) + 7) % 7) : addDays(last, -((weekdayOf(last) - which.weekday + 7) % 7));
    return which.place > 0 ? addDays(from, (which.place - 1) * 7) : from;
}
/** The first day from one on that is one of those, in any month or in the one that is given. */
function nextIn(from: Day, isNepali: boolean, which: readonly InMonth[], month?: number): Day | null {
    const nepali = isNepali ? toNepaliDay(from) : null;
    const begins = nepali ? nepali.year * 12 + nepali.month : Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1;
    // The 32nd may be some months off, and February 29 some years.
    for (let by = 0; by <= (month === undefined ? 12 : 100); by += 1) {
        const at = begins + by;
        if (month !== undefined && at % 12 !== month) continue;
        const days = which.map((one) => dayIn({ year: Math.floor(at / 12), month: at % 12, isNepali }, one)).filter((day): day is Day => day !== null && day >= from);
        if (days.length > 0) return days.sort()[0]!;
    }
    return null;
}

/** Any day of a month, by its date or its weekday: "last day", "first Saturday", "1st and 15th". `more` is what has to follow a date. */
const which = (more = '') => `(?:(?<last>last\\s+day)|(?<places>${PLACE}(?:${AND}(?:the\\s+)?${PLACE})*)\\s+(?<weekday>${WEEKDAY}|weekday)|(?<first>first\\s+day)|(?<nths>${NTH}(?:${AND}(?:the\\s+)?${NTH})*)${more})`;
/** The same before "of the month", where "the first" is enough. */
const whichOf = which().replace('first\\s+day', 'first(?:\\s+day)?');

/** The days that words matched by `which` name. */
function daysNamed({ last, first, nths, places, weekday }: Groups): { which: InMonth[]; repeat: Pick<Repeat, 'monthDays' | 'places' | 'weekdays'> } | null {
    if (last) return { which: ['last'], repeat: { monthDays: [-1] } };
    if (first) return { which: [1], repeat: { monthDays: [1] } };
    if (nths) {
        const dates = (nths.match(/\d+/g) ?? []).map(Number);
        return dates.every((date) => date >= 1 && date <= 32) ? { which: dates, repeat: { monthDays: dates } } : null;
    }
    const chosen = Array.from(new Set((places!.match(new RegExp(PLACE, 'gi')) ?? []).map(placeOf)));
    if (/^weekday$/i.test(weekday!)) return { which: [], repeat: { places: chosen, weekdays: [1, 2, 3, 4, 5] } };
    const on = weekdayFrom(weekday!);
    return { which: chosen.map((place) => ({ weekday: on, place })), repeat: { places: chosen, weekdays: [on] } };
}

/** Whether a date is written in Bikram Samvat, by its month or by its year. */
function isNepaliDate(text: string, today: Day): boolean {
    const year = /(\d{4})[-/]\d{1,2}[-/]\d{1,2}(?:\s*(bs|ad))?/i.exec(text);
    if (year) return year[2] ? year[2].toLowerCase() === 'bs' : Number(year[1]) > Number(today.slice(0, 4)) + 45;
    const month = text.match(/[A-Za-z\u0900-\u097F]+/g)?.map(monthFrom).find((found) => found !== null);
    return month?.isNepali ?? false;
}

/** The day that words matched by `DATE` name. `from` is the first it can be when they give no year. */
function dayFrom(words: string, today: Day, from: Day = today, isNepali = false): Day | null {
    // A weekday beside a date says nothing that the date does not.
    const text = words.trim().replace(new RegExp(`^${WEEKDAY}\\s*,?\\s+(?=[\\d\\u0900-\\u097F]|${MONTH}\\s)`, 'i'), '').replace(/\s+(?:gatey?|गते)(?=\s|$)/i, '');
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
        return month >= 1 && month <= 12 ? nextOf({ month: month - 1, date, isNepali }, year, from) : null;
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

function readDays(words: Words, today: Day, day: Day, isNepali: boolean): Span | null {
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
        // The first Saturday of March, the last day of next month, next month on the 5th
        words.take('date', `${on}(?:the\\s+)?${whichOf}\\s+(?:of|in)\\s+(?<month>${MONTH})(?:\\s*,?\\s+(?<year>\\d{4}))?`, ({ month: name, year, ...said }) => {
            const [month, named] = [monthFrom(name!), said.places ? daysNamed(said) : null];
            if (!month || named?.which.length !== 1) return null;
            return one(year ? dayIn({ ...month, year: Number(year) }, named.which[0]!) : nextIn(today, month.isNepali, named.which, month.month));
        }) ??
        words.take('date', `${on}(?:the\\s+)?${whichOf}\\s+(?:of|in)\\s+(?<when>this|next|the\\s+(?:coming|next))\\s+${ANY_MONTH}`, ({ when, ...said }, matched) => one(inNearMonth(said, matched, when!, today, isNepali))) ??
        words.take('date', `(?<when>this|next)\\s+${ANY_MONTH}(?:\\s+on)?(?:\\s+the)?\\s+${which()}`, ({ when, ...said }, matched) => one(inNearMonth(said, matched, when!, today, isNepali))) ??
        words.take('date', `(?:(?:on\\s+)?(?<day>${WEEKDAY})\\s+(?:of\\s+)?next\\s+week|next\\s+week\\s+(?:on\\s+)?(?<other>${WEEKDAY}))`, ({ day: found, other }) => one(dayFrom(`next ${found ?? other}`, today))) ??
        words.take('date', `(?<count>${SMALL})\\s+weeks?\\s+from\\s+(?<day>${RELATIVE})`, ({ count, day: found }) => {
            const start = dayFrom(found!, today);
            return one(start && addDays(start, numberOf(count!) * 7));
        }) ??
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
        words.take('date', `${on}(?:the\\s+)?(?<day>(?:${WEEKDAY}\\s*,?\\s+)?(?:${DAY_FIRST}|${SLASHED}))`, ({ day: found }) => one(dayFrom(found!, today, today, isNepali))) ??
        words.take('date', `in\\s+(?<count>${SMALL})\\s+(?<unit>${UNIT})s?`, ({ count, unit }) => one(later(today, numberOf(count!), unit!))) ??
        words.take('date', `(?<count>${SMALL})\\s+(?<unit>${UNIT})s?\\s+from\\s+(?:now|today)`, ({ count, unit }) => one(later(today, numberOf(count!), unit!))) ??
        (isNepali ? words.take('date', `${on}(?:the\\s+)?(?<date>${NTH})`, ({ date }) => one(nextIn(today, true, [parseInt(date!, 10)]))) : null) ??
        words.take('date', `${on}the\\s+(?<places>${PLACE})\\s+(?<weekday>${WEEKDAY})${NOTHING_MORE}`, (said) => one(nextIn(today, isNepali, daysNamed(said)!.which))) ??
        words.take('date', `(?:on\\s+the\\s+(?<on>${NTH})|the\\s+(?<at>${NTH})${NOTHING_MORE})`, ({ on: said, at }) => one(nextIn(today, isNepali, [parseInt((said ?? at)!, 10)]))) ??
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

/** The day of this month or the next that words name. One of this month may have passed. */
function inNearMonth(said: Groups, matched: string, when: string, today: Day, isNepali: boolean): Day | null {
    const named = daysNamed(said);
    const nepali = isNepali || inNepali(matched) ? toNepaliDay(today) : null;
    if (named?.which.length !== 1) return null;
    const month = (nepali ? nepali.year * 12 + nepali.month : Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1) + (/this/i.test(when) ? 0 : 1);
    return dayIn({ year: Math.floor(month / 12), month: month % 12, isNepali: nepali !== null }, named.which[0]!);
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
    /** All of them, for one that is at several: "at 8am and 8pm". */
    all?: number[];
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
        words.take<Times>('time', `(?:at\\s+)?(?<each>${CLOCK}(?:${AND}(?:at\\s+)?${CLOCK})+)`, ({ each }) => {
            const all = (each!.match(new RegExp(CLOCK, 'gi')) ?? []).map((clock) => clockFrom(clock)).filter((clock): clock is Clock => clock !== null).map((clock) => settled(clock, null)).sort((left, right) => left - right);
            // A rule has all of its times as far past the hour.
            return all.length > 1 && all.every((time) => time % 60 === all[0]! % 60) ? { start: all[0]!, end: null, all } : null;
        }) ??
        words.take('time', between, read) ??
        words.take('time', either, read) ??
        words.take('time', `at\\s+(?<first>${TIME})${TO}(?<last>${TIME})`, read) ??
        // Bare numbers are times only right beside the day: "lunch Tuesday 12-1", and not "grades 4-5".
        words.take('time', `(?<first>\\d{1,2})${TO}(?<last>\\d{1,2})(?=\\s*(?:$|[,;${READ}]))`, ({ first, last }) => (hasDate && small(first!) && small(last!) && !words.has(`${COUNTED}\\s+${first}`) ? timesFrom(first!, last!, usual) : null)) ??
        words.take('time', `(?:(?:starting|beginning)\\s+)?(?:at|from|@)\\s*(?:(?:about|around)\\s+)?(?<time>${TIME})`, ({ time }) => alone(time!, usual)) ??
        words.take('time', `(?:about|around|starting|beginning)\\s+(?<time>${CLOCK})`, ({ time }) => alone(time!, usual)) ??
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

/** How words say it repeats. */
interface Found {
    repeat: Repeat;
    /** It is every so many Nepali months or years. */
    isNepali?: boolean;
    /** Which day of them it is on, and in which month, when it says so. The rule says neither. */
    kept?: InMonth;
    month?: number;
}

/** `isNepali` is whether they say elsewhere that it goes by that calendar. */
function readRepeat(words: Words, isNepali: boolean): Found | null {
    const list = `${WEEKDAY}s?(?:${AND}${WEEKDAY}s?)*`;
    const range = `${WEEKDAY}s?${TO}${WEEKDAY}s?`;
    const names = `${WEEKDAY_NAMES}s(?:${AND}${WEEKDAY_NAMES}s)*`;
    const each = '(?:every|each)';
    const often = `(?<often>(?:other|second|third|${SMALL})\\s+)?`;
    const monthly = `(?:monthly|once\\s+(?:a|per)\\s+${ANY_MONTH}|${each}\\s+${often}${ANY_MONTH})${AS_NEPALI}(?:\\s*,)?`;
    const ofMonth = `(?:of|in)\\s+(?:the|an?|every|each)\\s+${ANY_MONTH}`;
    const weekly = (weekdays?: number[], interval = 1): Found => ({ repeat: { freq: 'WEEKLY', interval, ...(weekdays && { weekdays }) } });

    /** On such a day of its month, every so many months, or every year in the one that is named. */
    const onDay = (groups: Groups, matched: string): Found | null => {
        const named = daysNamed(groups);
        const month = groups.month ? monthFrom(groups.month) : null;
        if (!named || (groups.month && !month)) return null;
        const [freq, interval] = month ? (['YEARLY', 1] as const) : (['MONTHLY', intervalOf(groups.often)] as const);
        if (month?.isNepali || (!month && (isNepali || inNepali(matched)))) return named.which.length === 1 ? { repeat: { freq, interval }, isNepali: true, kept: named.which[0], month: month?.month } : null;
        return (named.repeat.monthDays ?? []).some((date) => date > 31) ? null : { repeat: { freq, interval, ...named.repeat, ...(month && { month: month.month + 1 }) } };
    };
    const everyUnit = (unit: string, word: string | undefined, matched: string): Found => {
        const freq = FREQUENCIES[unit.toLowerCase().slice(0, 3)]!;
        return { repeat: { freq, interval: intervalOf(word) }, isNepali: (freq === 'MONTHLY' || freq === 'YEARLY') && (isNepali || inNepali(matched)) };
    };
    // "Every year" may be said apart from its day.
    const everyYear = `(?:once\\s+(?:a|per)\\s+year|${each}\\s+year|yearly|annually)${AS_NEPALI}`;
    const inItsMonth = words.has(everyYear) ? words.take('repeat', `(?:on\\s+)?(?:the\\s+)?${whichOf}\\s+(?:of|in)\\s+(?<month>${MONTH})`, (groups, matched) => (groups.places ? onDay(groups, matched) : null)) : null;
    if (inItsMonth) {
        words.take('repeat', everyYear, () => true);
        return inItsMonth;
    }
    return (
        words.take('repeat', `(?:on\\s+)?(?:the\\s+)?${whichOf}\\s+(?:of|in)\\s+${each}\\s+(?<month>${MONTH})`, onDay) ??
        words.take('repeat', `${each}\\s+${whichOf}\\s+(?:of|in)\\s+(?<month>${MONTH})`, (groups, matched) => (groups.places ? onDay(groups, matched) : null)) ??
        words.take('repeat', `(?:on\\s+)?(?:the\\s+)?${whichOf}\\s+(?:(?:of|in)\\s+)?${each}\\s+${often}${ANY_MONTH}${AS_NEPALI}`, onDay) ??
        words.take('repeat', `${monthly}(?:\\s+on(?:\\s+the)?|\\s+the)\\s+${which()}(?:\\s+${ofMonth})?${AS_NEPALI}`, onDay) ??
        words.take('repeat', `${monthly}\\s+${which(NOTHING_MORE)}${AS_NEPALI}`, onDay) ??
        words.take('repeat', `(?:${each}\\s+|(?:on\\s+)?(?:the\\s+)?)${whichOf}\\s+${ofMonth}${AS_NEPALI}`, onDay) ??
        words.take('repeat', `${each}\\s+(?<places>(?:first|1st|2nd|3rd|4th|fourth|last)(?:${AND}${PLACE})*)\\s+(?<weekday>${WEEKDAY})${AS_NEPALI}`, onDay) ??
        words.take('repeat', `${each}\\s+(?<nths>${NTH})${AS_NEPALI}(?!\\s+(?:${MONTH}|${WEEKDAY}|${UNIT})\\b)`, onDay) ??
        // Which month and date it is on is left for the date.
        words.take('repeat', `${each}(?=\\s+(?:${MONTH_FIRST}|${DAY_FIRST}|${LAST_DAY}))`, () => ({ repeat: { freq: 'YEARLY', interval: 1 } })) ??
        words.take('repeat', `(?:weekly|once\\s+(?:a|per)\\s+week|${each}\\s+${often}weeks?)\\s+on\\s+(?<days>${range}|${list}|weekdays|weekends)`, ({ often: word, days }) => weekly(anyDays(days!), intervalOf(word))) ??
        words.take('repeat', `(?:biweekly|bi-weekly|(?:${each}\\s+)?fortnight(?:ly)?)(?:\\s+on\\s+(?<days>${list}))?`, ({ days }) => weekly(days ? weekdaysFrom(days) : undefined, 2)) ??
        words.take('repeat', `${each}\\s+(?<often>(?:other|second|third)\\s+)?(?<days>${range}|${list}|weekdays?|weekends?)`, ({ often: word, days }) => weekly(anyDays(days!), intervalOf(word))) ??
        words.take('repeat', `(?:${each}\\s+${often}|once\\s+(?:a|per)\\s+)(?:${NEPALI}\\s+(?=month|year))?(?<unit>${UNIT})s?${AS_NEPALI}`, ({ often: word, unit }, matched) => everyUnit(unit!, word, matched)) ??
        words.take('repeat', `${each}(?=\\s+${PART_OF_DAY})`, () => ({ repeat: { freq: 'DAILY', interval: 1 } })) ??
        words.take('repeat', 'quarterly', () => ({ repeat: { freq: 'MONTHLY', interval: 3 } })) ??
        words.take('repeat', `(?<word>everyday|daily|weekly|monthly|yearly|annually)${AS_NEPALI}`, ({ word }, matched) => everyUnit(DAILY_WORDS[word!.toLowerCase()]!, undefined, matched)) ??
        words.take('repeat', `(?:on\\s+)?(?<days>${names}|weekdays|weekends)`, ({ days }) => weekly(anyDays(days!))) ??
        words.take('repeat', `(?:on\\s+)?(?<days>${range}|${list})(?=[\\s,]+(?:but|except|excluding)\\s)`, ({ days }) => weekly(anyDays(days!))) ??
        // More than one day of the week is every week, unless one follows the other, which is an event over both.
        words.take('repeat', `(?:on\\s+)?(?<days>${WEEKDAY}(?:${AND}${WEEKDAY})+)`, ({ days }) => {
            const weekdays = weekdaysFrom(days!);
            return weekdays.length < 2 || isPair(weekdays) ? null : weekly(weekdays);
        })
    );
}

/** Several times a day: every so many hours, or so many times on each. */
interface Often {
    /** How many hours apart. */
    hours: number | null;
    /** How many times. */
    times: number | null;
}
function readOften(words: Words): Often | null {
    const every = words.take('repeat', `(?:(?:every|each)\\s+(?<often>(?:other|second|third|${SMALL})\\s+)?(?:hours?|hrs?)|hourly|once\\s+an\\s+hour)`, ({ often }) => (intervalOf(often) >= 1 && intervalOf(often) < 24 ? intervalOf(often) : null));
    if (every !== null) return { hours: every, times: null };
    const times = words.take('repeat', `(?<count>twice|two\\s+times|three\\s+times|four\\s+times|[234](?:\\s+times|x))\\s+(?:a|per|every|each)\\s+day`, ({ count }) => (/^twice/i.test(count!) ? 2 : numberOf(count!.split(/\s|x/)[0]!)));
    return times === null ? null : { hours: null, times };
}

/** What it says to leave out of how it repeats: "but not on Saturday", "except January 5". */
function readExceptions(words: Words, today: Day): { weekdays: number[]; days: Day[] } {
    const but = '(?:(?:but\\s+)?(?:not|never|no)|(?:but|except|excluding|skip(?:ping)?|without|other\\s+than)(?:\\s+for)?)\\s+(?:on\\s+)?(?:every\\s+|the\\s+)?';
    const date = `(?:(?:${WEEKDAY}\\s*,?\\s+)?(?:${FULL}|${MONTH_FIRST}|${DAY_FIRST}|${SLASHED}))`;
    const found: { weekdays: number[]; days: Day[] } = { weekdays: [], days: [] };
    for (;;) {
        const days = words.take('repeat', `${but}(?<dates>${date}(?:${AND}${date})*)`, ({ dates }) => (dates!.match(new RegExp(date, 'gi')) ?? []).flatMap((one) => dayFrom(one, today) ?? []));
        const weekdays = days === null ? words.take('repeat', `${but}(?<days>${WEEKDAY}s?${TO}${WEEKDAY}s?|${WEEKDAY}s?(?:(?:${AND}|\\s+or\\s+)${WEEKDAY}s?)*|weekdays?|weekends?)`, ({ days: named }) => anyDays(named!)) : null;
        if (days === null && weekdays === null) return found;
        found.days.push(...(days ?? []));
        found.weekdays.push(...(weekdays ?? []));
    }
}
/** How something repeats without those days of the week. As it was, when that would leave none. */
function without(repeat: Repeat, weekdays: number[]): Repeat {
    const left = (repeat.freq === 'WEEKLY' && repeat.weekdays ? repeat.weekdays : [0, 1, 2, 3, 4, 5, 6]).filter((weekday) => !weekdays.includes(weekday));
    if (weekdays.length === 0 || left.length === 0 || repeat.places || (repeat.freq === 'WEEKLY' && !repeat.weekdays)) return repeat;
    return { ...repeat, freq: repeat.freq === 'DAILY' && repeat.interval === 1 ? 'WEEKLY' : repeat.freq, weekdays: left };
}

const isPair = (weekdays: number[]) => weekdays.length === 2 && [1, 6].includes(weekdays[1]! - weekdays[0]!);
const FREQUENCIES: Record<string, Repeat['freq']> = { day: 'DAILY', wee: 'WEEKLY', mon: 'MONTHLY', yea: 'YEARLY' };
const DAILY_WORDS: Record<string, string> = { everyday: 'day', daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' };
const anyDays = (days: string) => (/^weekdays?$/i.test(days) ? [1, 2, 3, 4, 5] : /^weekends?$/i.test(days) ? [0, 6] : weekdaysFrom(days));

/** When it stops, if it says so: a last day, a number of times, or how long it goes on for. */
type Stop = { until: string; isWholeMonth?: boolean } | { count: number } | { goesOn: number; unit: string } | { last: Day };
function readStop(words: Words): Stop | null {
    return (
        words.take<Stop>('repeat', `(?:until|till?|through|thru|ending(?:\\s+on)?)\\s+(?:the\\s+)?(?<day>${DATE})`, ({ day }) => ({ until: day! })) ??
        words.take<Stop>('repeat', `(?:until|till?|through|thru)\\s+(?:the\\s+end\\s+of\\s+)?(?<month>${MONTH})(?:\\s+(?<year>\\d{4}))?`, ({ month, year }) => ({ until: `${month} 1${year ? ` ${year}` : ''}`, isWholeMonth: true })) ??
        words.take<Stop>('repeat', `(?:for\\s+)?(?<count>\\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+times`, ({ count }) => (numberOf(count!) > 0 ? { count: numberOf(count!) } : null)) ??
        words.take<Stop>('repeat', `for\\s+(?:the\\s+next\\s+)?(?<count>${SMALL})\\s+(?<unit>${UNIT})s?`, ({ count, unit }) => (numberOf(count!) > 0 ? { goesOn: numberOf(count!), unit: unit! } : null))
    );
}

/** The first day from one on that something repeating so is on. */
function firstOn({ weekdays, places, monthDays, month }: Repeat, from: Day): Day {
    const isAnyOf = places && weekdays && weekdays.length > 1;
    const dates: InMonth[] | null = monthDays ? monthDays.map((date) => (date < 0 ? 'last' : date)) : places && weekdays && !isAnyOf ? places.map((place) => ({ weekday: weekdays[0]!, place })) : null;
    let day = from;
    for (let tried = 0; tried < 60; tried += 1) {
        const found: Day | null = dates ? nextIn(day, false, dates, month === undefined ? undefined : month - 1) : day;
        if (found === null) return from;
        if (!weekdays?.length || (weekdays.includes(weekdayOf(found)) && (!isAnyOf || isPlaced(found, weekdays, places)))) return found;
        day = addDays(found, 1);
    }
    return from;
}
/** Whether a day is one of those among the days of its month that are any of the weekdays: its first weekday. */
function isPlaced(day: Day, weekdays: number[], places: number[]): boolean {
    const isOne = (other: Day) => other.slice(0, 7) === day.slice(0, 7) && weekdays.includes(weekdayOf(other));
    const count = (by: number) => Array.from({ length: 31 }, (_, index) => addDays(day, index * by)).filter(isOne).length;
    return places.some((place) => (place > 0 ? count(-1) === place : count(1) === -place));
}

// People and tags.

const inPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/** How everyone may be called, and who that is. */
function calledBy({ people = [], me }: TypedContext): Map<string, string> {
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
    return new Map(Array.from(byName).filter((entry): entry is [string, string] => entry[1] !== null));
}
const anyOf = (names: Iterable<string>) => `(?:${Array.from(names).sort((left, right) => right.length - left.length).map(inPattern).join('|')})`;

/** Whom the words say outright that it is for: "for Eli and Fay", "@eli". */
function readPeople(words: Words, byName: Map<string, string>): string[] {
    if (byName.size === 0) return [];
    const name = `${anyOf(byName.keys())}(?!['’])`;
    const chosen: string[] = [];
    for (;;) {
        const found =
            words.take('people', `(?:for\\s+)?@${name}`, (_, matched) => idsIn(matched, byName)) ??
            words.take('people', `for\\s+${name}(?:${AND}${name})*`, (_, matched) => idsIn(matched, byName));
        if (!found) return Array.from(new Set(chosen));
        chosen.push(...found);
    }
}
function idsIn(list: string, byName: Map<string, string>): string[] {
    return (list.match(new RegExp(`(?:^|[^${LETTERS}])${anyOf(byName.keys())}(?![A-Za-z0-9\\u00C0-\\u024F\\u0900-\\u097F])`, 'gi')) ?? []).map((found) => byName.get(found.toLowerCase().replace(new RegExp(`^[^${LETTERS}]+`), '').replace(/\s+/g, ' ').trim())!).filter(Boolean);
}

/**
 * Whom a sentence is about, once what else it says has been read: "Eli has a game" is Eli's game. A name that only
 * begins a title, as in "Eli dentist" and "Eli's recital", stays in it. A birthday is everybody's.
 */
function readSubject(words: Words, byName: Map<string, string>): string[] {
    const others = new Map(Array.from(byName).filter(([name]) => name !== 'me'));
    const me = byName.get('me');
    const has = `\\s+(?:(?:has|have|needs?)\\s+to|(?:is|are|am)\\s+going\\s+to|(?:(?:has|have)(?:\\s+got)?|got|gets?|needs?)(?:\\s+(?:an?|the|his|her|their|my|some))?)(?=\\s+[${LETTERS}])`;
    const mine = me ? words.begin('people', `(?<said>I(?:['’](?:ve|m))?(?:${has}|\\s+(?:got(?:\\s+an?)?|going\\s+to)(?=\\s+[${LETTERS}])))`, () => [me]) : null;
    if (mine) return mine;
    if (others.size === 0) return [];
    const name = anyOf(others.keys());
    // "Dana and I have a date"
    const names = `(?<names>${name}(?:${AND}${name})*(?<mine>${me ? '\\s+and\\s+I' : '\\b\\B'})?)`;
    const ids = ({ names: said, mine: withMe }: Groups) => {
        const found = Array.from(new Set([...idsIn(said!, others), ...(withMe ? [me!] : [])]));
        return found.length > 0 ? found : null;
    };
    return (
        words.begin('people', `(?<said>${names}(?:\\s+both)?${has})`, ids) ??
        words.begin('people', `(?<said>${names}\\s*:)(?=\\s*[${LETTERS}])`, ids) ??
        words.take('people', `(?<lead>${READ}[\\s,;–—-]*)${names}(?=[\\s,.!${READ}]*$)`, ids) ??
        words.begin('people', `(?<said>${names})['’]s?\\s+(?!(?:\\d+(?:st|nd|rd|th)\\s+)?(?:birthday|b-?day|anniversary|wedding|graduation|party))(?=[${LETTERS}])`, ids, { stays: true }) ??
        words.begin('people', `(?<said>${names})(?=\\s+[${LETTERS}])`, ids, { stays: true }) ??
        []
    );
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
/** That of something that is on several times a day. */
const SHORT_LENGTH = 30;

export function readTyped(written: string, context: TypedContext): TypedEvent {
    const { today, minute, tags: known = [], leaveOut = [] } = context;
    const day = context.day ?? today;
    const words = new Words(written, leaveOut);

    const tags = readTags(words, known);
    const byName = calledBy(context);
    const named = readPeople(words, byName);
    // "On the Nepali calendar" says something of every date in them, and "BS" after one with its year only of that.
    const saysNepali = words.has(ON_NEPALI) && !words.has('\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}\\s*bs');
    const often = readOften(words);
    const found = readRepeat(words, saysNepali);
    const isNepali = saysNepali || found?.isNepali === true;
    const except = (found && found.kept === undefined) || often ? readExceptions(words, today) : { weekdays: [], days: [] };
    let repeat = found && without(found.repeat, except.weekdays);
    let stop = repeat || often ? readStop(words) : null;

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
    days ??= readDays(words, today, day, isNepali);
    const isTonight = days === null && words.take('date', 'tonight', () => true) !== null;
    if (isTonight) days = { first: today, last: today };
    const isAllDay = words.take('time', 'all[\\s-]day(?:\\s+long)?', () => true) !== null;
    /** "Until 8pm", for one that is on every so many hours. */
    const through = often?.hours ? words.take('time', `(?:until|till?|through|thru)\\s+(?<time>${TIME})`, ({ time }) => alone(time!, null)?.start ?? null) : null;
    if (!isAllDay) times ??= readTimes(words, days !== null || repeat !== null || often !== null);
    if (isTonight && times === null) times = { start: PART_HOURS.night! * 60, end: null };
    else if (isTonight && times && times.start >= 420 && times.start < 720) times = { start: times.start + 720, end: times.end && times.end + 720 };
    const length = (times && times.end === null) || often ? readLength(words) : null;
    const goesOn = !repeat && !often && !times && days ? words.take('date', `for\\s+(?<count>${SMALL})\\s+(?<unit>day|night|week)s?`, ({ count, unit }) => numberOf(count!) * (/^week/i.test(unit!) ? 7 : 1) - (/^night/i.test(unit!) ? 0 : 1)) : null;
    if (saysNepali && (days || repeat)) words.take('date', `\\(?${ON_NEPALI}`, () => true);
    const memberIds = named.length > 0 ? named : readSubject(words, byName);

    const parts = words.parts.sort((left, right) => left.at - right.at).map(({ kind, text }) => ({ kind, text }));
    const said = { title: words.title(), memberIds, tags, parts };
    if (!days && !times && !repeat && !often && !isAllDay) return { ...said, dates: null, rrule: null, except: [] };

    // From one day to another every day is on each of them, and not over all of them each time.
    if (days && days.last > days.first && !stop && (often || repeat?.freq === 'DAILY' || (repeat?.freq === 'WEEKLY' && daysBetween(days.first, days.last) > 6))) {
        stop = { last: days.last };
        days = { first: days.first, last: days.first };
    }
    // With no day named it is the one it is being added to, or tomorrow when that is today and the time has passed.
    const isPast = times !== null && day === today && times.start <= minute;
    const from = days?.first ?? (isPast ? addDays(day, 1) : day);
    const startsOn = (repeating: Repeat | null) => (found?.kept === undefined ? null : nextIn(from, true, [found.kept], found.month)) ?? (repeating ? firstOn(repeating, from) : from);

    let start = times?.start ?? 600;
    let end = times?.end ?? start + (length ?? USUAL_LENGTH);
    let ahead: number | null = null;
    if (often || times?.all) {
        const several = severalTimes({ often, times, through, length, repeat, now: !days && day === today ? minute : null });
        if (several) {
            ({ start, end } = several);
            // Without a word on which days, it is that one only.
            if (!repeat && !often?.times && !stop) stop = { last: startsOn(several.repeat) };
            else ahead = several.repeat.times?.find((time) => day === today && !days && time > minute) ?? null;
            repeat = without(several.repeat, except.weekdays);
        }
    }
    let startDate = startsOn(repeat);
    // What is on all through today goes on from its next time.
    if (repeat && ahead !== null && firstOn(repeat, today) === today) {
        startDate = today;
        [start, end] = [ahead, ahead + end - start];
    }
    const last = days ? addDays(startDate, daysBetween(days.first, days.last) + (goesOn ?? 0)) : startDate;
    const hasTimes = times !== null || often !== null;
    const inWords = words.parts.find(({ kind, text }) => kind === 'date' && (isNepaliDate(plainDigits(text), today) || inNepali(text)));
    const isLastDay = /last\s+day\s+(?:of|in)/i.test(inWords?.text ?? '');
    const keeps = found?.kept !== undefined ? wayOf({ year: 0, month: 0, date: found.kept }) : isLastDay ? 'nepaliLast' : isNepali || inWords ? 'nepali' : null;
    const dates: TypedDates = {
        isAllDay: !hasTimes,
        startDate,
        endDate: hasTimes ? addDays(last, Math.floor(end / 1440)) : last,
        startTime: clockOf(start),
        endTime: clockOf(end % 1440),
        ...(keeps && { keeps }),
    };
    return { ...said, dates, rrule: repeat && ruleOf({ ...repeat, ...stopOf(stop, startDate, today) }, startDate), except: except.days.filter((out) => out >= startDate) };
}

/**
 * When something is on that is on several times a day: every so many hours between two times or round the clock, twice
 * a day, or at each of the times that are named. `now` is how far into its day it is, for one that begins today.
 */
function severalTimes({ often, times, through, length, repeat, now }: { often: Often | null; times: Times | null; through: number | null; length: number | null; repeat: Repeat | null; now: number | null }): { repeat: Repeat; start: number; end: number } | null {
    const base: Repeat = repeat ?? { freq: 'DAILY', interval: 1 };
    if (base.freq !== 'DAILY' && base.freq !== 'WEEKLY') return null;
    const inOrder = (all: number[]) => Array.from(new Set(all.map((time) => time % 1440))).sort((left, right) => left - right);
    if (!often?.hours) {
        const start = times?.start ?? 480;
        const count = often?.times ?? 1;
        // Twice is morning and evening, and three times is after noon too.
        const all = times?.all ?? Array.from({ length: count }, (_, index) => start + (index * 720) / (count - 1));
        return { repeat: { ...base, times: inOrder(all) }, start, end: start + (length ?? SHORT_LENGTH) };
    }
    const step = often.hours * 60;
    const start = times?.start ?? (now === null ? 480 : Math.min(23 * 60, (Math.floor(now / 60) + 1) * 60));
    // "For six hours" is how long it goes on, when it is longer than from one to the next.
    const until = times?.end ?? (through === null ? (length !== null && length >= step ? start + length : null) : through > start ? through : through + 720);
    const end = start + (length !== null && length < step ? length : Math.min(SHORT_LENGTH, step));
    if (until === null && base.freq === 'DAILY' && base.interval === 1) return { repeat: { freq: 'HOURLY', interval: often.hours }, start, end };
    const count = Math.min(Math.floor(1439 / step), Math.floor(((until ?? 1439) - start) / step)) + 1;
    return { repeat: { ...base, times: inOrder(Array.from({ length: Math.max(1, count) }, (_, index) => start + index * step)) }, start, end };
}

/** The first of the month a day is in, in the calendar that a month's name is from. */
function firstOfMonth(month: string, day: Day): Day {
    const nepali = monthFrom(month.split(/\s/)[0]!)?.isNepali ? toNepaliDay(day) : null;
    return addDays(day, 1 - (nepali?.date ?? Number(day.slice(8))));
}

function stopOf(stop: Stop | null, start: Day, today: Day): Pick<Repeat, 'until' | 'count'> {
    if (!stop) return {};
    if ('count' in stop) return { count: stop.count };
    if ('last' in stop) return { until: stop.last };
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
