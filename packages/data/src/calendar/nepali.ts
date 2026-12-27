import { dateConfigMap } from 'nepali-date-converter';
import { addDays, daysBetween } from '../chores/family-day';
import type { Day } from '../chores/types';

// Bikram Samvat days. How long each month is cannot be worked out: Nepal's calendar committee settles a year shortly
// before it begins, and a table made earlier than that is a guess, often out by a day in some months. Everything on
// PowerSync asks here, so that one table can be put right for all of it.

/** A day in Bikram Samvat. `month` counts from 0 and `date` from 1. */
export interface NepaliDay {
    year: number;
    month: number;
    date: number;
}

const FIRST_YEAR = 2000;
/** Baisakh 1, 2000. */
const FIRST_DAY: Day = '1943-04-14';
const YEARS = Object.keys(dateConfigMap)
    .map(Number)
    .filter((year) => year >= FIRST_YEAR)
    .sort((left, right) => left - right)
    .map((year) => Object.values(dateConfigMap[year]!));

/** How many days after the first each month begins, with the day after the last at the end. */
const BEGINS = YEARS.flat().reduce<number[]>((begins, length) => [...begins, begins.at(-1)! + length], [0]);
const LAST_DAY = addDays(FIRST_DAY, BEGINS.at(-1)! - 1);

/** The first and the last year there is a table for. */
export const NEPALI_YEARS = [FIRST_YEAR, FIRST_YEAR + YEARS.length - 1] as const;

/** A day in Bikram Samvat, or `null` for one outside the years there is a table for. */
export function toNepaliDay(day: Day): NepaliDay | null {
    if (day < FIRST_DAY || day > LAST_DAY) return null;
    const passed = daysBetween(FIRST_DAY, day);
    let [low, high] = [0, BEGINS.length - 1];
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (BEGINS[middle]! <= passed) low = middle;
        else high = middle;
    }
    return { year: FIRST_YEAR + Math.floor(low / 12), month: low % 12, date: passed - BEGINS[low]! + 1 };
}

/** How many days a month has, or `null` for one there is no table for. */
export const nepaliMonthLength = (year: number, month: number): number | null => YEARS[year - FIRST_YEAR]?.[month] ?? null;

/** The day a Bikram Samvat date is on, or `null` for one that is not in the table. */
export function fromNepaliDay({ year, month, date }: NepaliDay): Day | null {
    const length = nepaliMonthLength(year, month);
    if (length === null || date < 1 || date > length) return null;
    return addDays(FIRST_DAY, BEGINS[(year - FIRST_YEAR) * 12 + month]! + date - 1);
}
