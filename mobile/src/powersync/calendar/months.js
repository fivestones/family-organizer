import { NEPALI_YEARS, addDays, fromNepaliDay, monthName, nepaliMonthLength, toNepaliDay } from '../../lib/data';
import { inDevanagari, nepaliMonthName } from './calendar-data';

// The months of either calendar, for choosing a day in one of them. A month is `{ year, month }`, counted from 0.

const twoDigits = (value) => String(value).padStart(2, '0');
const firstOf = ({ year, month }) => `${year}-${twoDigits(month + 1)}-01`;

const gregorian = {
  id: 'gregorian',
  label: 'Gregorian',
  years: [1900, 2200],
  of: (day) => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) - 1 }),
  first: firstOf,
  last: ({ year, month }) => addDays(firstOf({ year: month === 11 ? year + 1 : year, month: (month + 1) % 12 }), -1),
  name: (month) => monthName(firstOf(month), 'full'),
  shortName: (month) => monthName(`2027-${twoDigits(month + 1)}-01`, 'short'),
  yearName: String,
  date: (day) => String(Number(day.slice(8))),
};
const nepali = {
  id: 'nepali',
  label: 'Bikram Samvat',
  years: NEPALI_YEARS,
  of: (day) => toNepaliDay(day),
  first: ({ year, month }) => fromNepaliDay({ year, month, date: 1 }),
  last: ({ year, month }) => fromNepaliDay({ year, month, date: nepaliMonthLength(year, month) }),
  name: ({ year, month }) => `${nepaliMonthName(month)} ${inDevanagari(year)}`,
  shortName: nepaliMonthName,
  yearName: inDevanagari,
  date: (day) => inDevanagari(toNepaliDay(day)?.date ?? ''),
};
export const CALENDARS = { gregorian, nepali };

/** So many months on from one, kept to the years a calendar has. */
export function monthsOn(calendar, { year, month }, by) {
  const [first, last] = calendar.years;
  const at = Math.max(first * 12, Math.min(last * 12 + 11, year * 12 + month + by));
  return { year: Math.floor(at / 12), month: at % 12 };
}

/** The month a day is in, or the nearest a calendar has to it. */
export function monthFor(calendar, day) {
  const [first, last] = calendar.years;
  return calendar.of(day) ?? (day < calendar.first({ year: first, month: 0 }) ? { year: first, month: 0 } : { year: last, month: 11 });
}

/** A year as it was typed, in either kind of digits, or `null`. */
export function readYear(calendar, written) {
  const year = Number(written.replace(/[०-९]/g, (digit) => '०१२३४५६७८९'.indexOf(digit)));
  return Number.isInteger(year) && year >= calendar.years[0] && year <= calendar.years[1] ? year : null;
}
