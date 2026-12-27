import { dateConfigMap } from 'nepali-date-converter';
import { addDays, daysBetween } from '../chores/family-day';
import type { Day } from '../chores/types';

// Bikram Samvat days. How long each month is cannot be worked out: Nepal's calendar committee settles a year shortly
// before it begins, and a table made earlier than that is a guess, often out by a day in some months. The app comes with
// such a table, and the server reads the calendars that are published and corrects it (lib/server/nepali-calendar.ts).
// Everything on PowerSync asks here, so that one table is right for all of it.

/** A day in Bikram Samvat. `month` counts from 0 and `date` from 1. */
export interface NepaliDay {
    year: number;
    month: number;
    date: number;
}

/** A date an event keeps to: a day of its month, or the last, however many it has. */
export interface KeptNepali {
    year: number;
    month: number;
    date: number | 'last';
}

/** How long the months of a year are, from Baisakh to Chait. */
export interface NepaliYear {
    year: number;
    lengths: readonly number[];
}

const FIRST_YEAR = 2000;
/** Baisakh 1, 2000. */
const FIRST_DAY: Day = '1943-04-14';
/** What the app comes with. */
const EXPECTED: ReadonlyArray<readonly number[]> = Object.keys(dateConfigMap)
    .map(Number)
    .filter((year) => year >= FIRST_YEAR)
    .sort((left, right) => left - right)
    .map((year) => Object.values(dateConfigMap[year]!));

/** The first and the last year there is a table for. */
export const NEPALI_YEARS = [FIRST_YEAR, FIRST_YEAR + EXPECTED.length - 1] as const;

export interface NepaliCalendar {
    /** A day in Bikram Samvat, or `null` for one outside the years there is a table for. */
    toNepali(day: Day): NepaliDay | null;
    /** The day a Bikram Samvat date is on, or `null` for one that is not in the table. */
    fromNepali(nepali: NepaliDay): Day | null;
    /** The same, with a date its month is too short for on the month's last day: the 32nd of one with 31. */
    nearest(nepali: NepaliDay): Day | null;
    /** The day an event that keeps to a date is on. The 32nd of a month with 31 is the 1st of the next. */
    keeping(kept: KeptNepali): Day | null;
    /** How many days a month has, or `null` for one there is no table for. */
    monthLength(year: number, month: number): number | null;
}

/** The calendar with these years as they are given, and the rest as the app expects them to be. */
export function nepaliCalendarWith(published: readonly NepaliYear[]): NepaliCalendar {
    const years = [...EXPECTED];
    for (const { year, lengths } of published) if (years[year - FIRST_YEAR] && lengths.length === 12) years[year - FIRST_YEAR] = lengths;
    /** How many days after the first each month begins, with the day after the last at the end. */
    const begins = [0];
    for (const length of years.flat()) begins.push(begins.at(-1)! + length);
    const lastDay = addDays(FIRST_DAY, begins.at(-1)! - 1);

    const monthLength = (year: number, month: number) => years[year - FIRST_YEAR]?.[month] ?? null;
    const fromNepali = ({ year, month, date }: NepaliDay) => {
        const length = monthLength(year, month);
        if (length === null || date < 1 || date > length) return null;
        return addDays(FIRST_DAY, begins[(year - FIRST_YEAR) * 12 + month]! + date - 1);
    };
    const nearest = (nepali: NepaliDay) => fromNepali({ ...nepali, date: Math.min(nepali.date, monthLength(nepali.year, nepali.month) ?? 0) });
    return {
        toNepali(day) {
            if (day < FIRST_DAY || day > lastDay) return null;
            const passed = daysBetween(FIRST_DAY, day);
            let [low, high] = [0, begins.length - 1];
            while (high - low > 1) {
                const middle = (low + high) >> 1;
                if (begins[middle]! <= passed) low = middle;
                else high = middle;
            }
            return { year: FIRST_YEAR + Math.floor(low / 12), month: low % 12, date: passed - begins[low]! + 1 };
        },
        fromNepali,
        nearest,
        keeping({ year, month, date }) {
            const length = monthLength(year, month);
            if (length === null) return null;
            if (date === 'last') return nearest({ year, month, date: length });
            return date <= length ? fromNepali({ year, month, date }) : fromNepali({ year: month === 11 ? year + 1 : year, month: (month + 1) % 12, date: 1 });
        },
        monthLength,
    };
}

// The calendar this device goes by: the app's own table until the published years have reached it.

let current = nepaliCalendarWith([]);
let written = '';
let version = 0;
const listeners = new Set<() => void>();

/** Corrects the calendar by the years that have been published. Whoever shows a date is told when that changes any. */
export function setNepaliYears(published: readonly NepaliYear[]): void {
    const next = JSON.stringify([...published].sort((left, right) => left.year - right.year).map(({ year, lengths }) => [year, lengths]));
    if (next === written || (written === '' && next === '[]')) return;
    written = next;
    current = nepaliCalendarWith(published);
    version += 1;
    for (const listener of Array.from(listeners)) listener();
}

export const nepaliCalendar = (): NepaliCalendar => current;
/** A number that is another one once the calendar has been corrected. */
export const nepaliVersion = (): number => version;
export function onNepaliCorrected(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** A day in Bikram Samvat, or `null` for one outside the years there is a table for. */
export const toNepaliDay = (day: Day): NepaliDay | null => current.toNepali(day);
/** How many days a month has, or `null` for one there is no table for. */
export const nepaliMonthLength = (year: number, month: number): number | null => current.monthLength(year, month);
/** The day a Bikram Samvat date is on, or `null` for one that is not in the table. */
export const fromNepaliDay = (nepali: NepaliDay): Day | null => current.fromNepali(nepali);

// As it is written.

const twoDigits = (value: number) => String(value).padStart(2, '0');
/** A Nepali date as an event keeps it: `2084-03-01` for Asar 1, and `2084-03-last` for the last day of Asar. */
export const writeNepali = ({ year, month, date }: KeptNepali): string => `${year}-${twoDigits(month + 1)}-${date === 'last' ? date : twoDigits(date)}`;
export function readNepali(text: string | null | undefined): KeptNepali | null {
    const [, year, month, date] = /^(\d{4})-(\d{2})-(\d{2}|last)$/.exec(text ?? '') ?? [];
    const read: KeptNepali = { year: Number(year), month: Number(month) - 1, date: date === 'last' ? date : Number(date) };
    return year && read.month >= 0 && read.month < 12 && (read.date === 'last' || (read.date >= 1 && read.date <= 32)) ? read : null;
}

/** The months as everybody calls them. */
export const NEPALI_MONTH_NAMES = ['वैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कात्तिक', 'मंसिर', 'पुष', 'माघ', 'फागुन', 'चैत'] as const;
export const inDevanagari = (value: string | number): string => String(value).replace(/\d/g, (digit) => '०१२३४५६७८९'[Number(digit)]!);
/** "असार १", or with its year "असार १, २०८४". "Last day of असार" for an event that keeps to that. */
export function nepaliDayName({ year, month, date }: KeptNepali, { withYear = false } = {}): string {
    if (date === 'last') return `Last day of ${NEPALI_MONTH_NAMES[month]}${withYear ? ` ${inDevanagari(year)}` : ''}`;
    return `${NEPALI_MONTH_NAMES[month]} ${inDevanagari(date)}${withYear ? `, ${inDevanagari(year)}` : ''}`;
}
/** "असार २०८४" */
export const nepaliMonthTitle = ({ year, month }: Pick<NepaliDay, 'year' | 'month'>): string => `${NEPALI_MONTH_NAMES[month]} ${inDevanagari(year)}`;
