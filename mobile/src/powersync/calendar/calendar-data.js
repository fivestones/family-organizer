import NepaliDate from 'nepali-date-converter';
import { calendarItemMatchesTextQuery } from '../../../../lib/calendar-search';
import { addDays, daysBetween, daySpanName, deviceTimeZone, isRemovedElsewhere, momentName, monthName, occurrencesOf, replacedDates, wallClock, weekdayOf } from '../../lib/data';

// What the calendar shows, worked out from every event this device holds. A day is a `YYYY-MM-DD` key, as everywhere on
// PowerSync, and an event is on the days it has on this device's clock.

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NEPALI_MONTHS = ['वैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कात्तिक', 'मंसिर', 'पुष', 'माघ', 'फागुन', 'चैत'];
const inDevanagari = (value) => String(value).replace(/\d/g, (digit) => '०१२३४५६७८९'[Number(digit)]);

/** The start of a day on this device's clock. */
export const startOf = (day) => new Date(`${day}T00:00:00`);
export const monthOf = (day) => day.slice(0, 7);
export const weekStart = (day) => addDays(day, -weekdayOf(day));
export const daysFrom = (day, count) => Array.from({ length: count }, (_, index) => addDays(day, index));

// Baisakh 1, 2000 to Chaitra 30, 2090. The converter has the lengths of these years' months and no others: past them it
// says that it does not know, and before them it is wrong without saying so.
const [NEPALI_FROM, NEPALI_TO] = ['1943-04-14', '2034-04-13'];
const nepaliDays = new Map();
/** A day in Bikram Samvat, or `null` for one outside the years it is known for. */
export function nepaliDay(day) {
  if (day < NEPALI_FROM || day > NEPALI_TO) return null;
  if (!nepaliDays.has(day)) {
    const date = new NepaliDate(startOf(day));
    const month = NEPALI_MONTHS[date.getMonth()];
    nepaliDays.set(day, { date: date.getDate(), day: inDevanagari(date.getDate()), month, monthAndYear: `${month} ${inDevanagari(date.getYear())}` });
  }
  return nepaliDays.get(day);
}

/** The names of the months a day is in: `[gregorian, nepali]`, `null` for a calendar that is not shown. */
export function monthTitles(day, { showGregorian, showBs }) {
  const nepali = showBs ? nepaliDay(day)?.monthAndYear ?? null : null;
  return [showGregorian || !nepali ? monthName(day, 'full') : null, nepali];
}

const mostOf = (days, monthIn) => {
  const counts = new Map();
  for (const day of days) if (monthIn(day)) counts.set(monthIn(day), (counts.get(monthIn(day)) || 0) + 1);
  return Array.from(counts).reduce((most, found) => (most && most[1] >= found[1] ? most : found), null)?.[0] ?? null;
};
const nepaliMonth = (day) => nepaliDay(day)?.monthAndYear;
/**
 * The month being looked at in each calendar, from the first day in sight to the last: whichever has the most days
 * there. The two are found each by itself, since neither calendar is the other's.
 */
export function monthsInSight(first, last) {
  const days = daysFrom(first, daysBetween(first, last) + 1);
  return { gregorian: mostOf(days, monthOf), nepali: mostOf(days, nepaliMonth) };
}
/** Whether two days are in the same month in both calendars. */
export const isSameMonth = (left, right) => monthOf(left) === monthOf(right) && nepaliMonth(left) === nepaliMonth(right);

/** Whether the filters leave an event in: nobody and no tag left out is on it, and it has the words searched for. */
export function isLeftIn(item, { excludedMemberIds, excludedTagIds, textQuery }) {
  return (
    !item.pertainsTo.some((member) => excludedMemberIds.includes(member.id)) &&
    !item.tags.some((tag) => excludedTagIds.includes(tag.id)) &&
    calendarItemMatchesTextQuery(item, textQuery)
  );
}

/** When an event starts and ends, all-day ones at midnight on this device's clock. */
export const startsAt = (event) => (event.isAllDay ? startOf(event.startDate) : new Date(event.startDate));
export const endsAt = (event) => (event.isAllDay ? startOf(event.endDate > event.startDate ? event.endDate : addDays(event.startDate, 1)) : new Date(event.endDate));

const inOrder = (left, right) =>
  Number(right.isAllDay) - Number(left.isAllDay) || startsAt(left) - startsAt(right) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id);

/** The first and last day an event is on. One that ends at midnight is not on the day that begins there. */
export function daysOf(event) {
  if (event.isAllDay) return [event.startDate, event.endDate > event.startDate ? addDays(event.endDate, -1) : event.startDate];
  const start = new Date(event.startDate);
  return [wallClock(start).day, wallClock(new Date(Math.max(start.getTime(), new Date(event.endDate).getTime() - 1))).day];
}

const NOTHING = [];

/**
 * What is on each day, a repeating event on every one of its dates: a function from a day to its events, all-day ones
 * first. `items` is every event there is. A month is worked out when one of its days is first asked for, so that
 * opening the calendar does not wait for years of a daily event.
 */
export function calendarDays(items) {
  const replaced = replacedDates(items);
  const once = new Map();
  const repeating = [];
  const place = (into, event, first, last) => {
    const [starts, ends] = daysOf(event);
    for (let day = starts < first ? first : starts; day <= ends && day <= last; day = addDays(day, 1)) {
      if (into.has(day)) into.get(day).push(event);
      else into.set(day, [event]);
    }
  };
  for (const item of items) {
    if (isRemovedElsewhere(item)) continue;
    // An event that goes on for years is also left until its days are asked for.
    if (item.rrule || endsAt(item) - startsAt(item) > 62 * 86_400_000) repeating.push(item);
    else place(once, { ...item, occurrenceKey: item.id }, '0000-01-01', '9999-12-31');
  }

  const months = new Map();
  return (day) => {
    const month = monthOf(day);
    if (!months.has(month)) {
      const first = `${month}-01`;
      const next = `${monthOf(addDays(first, 31))}-01`;
      const last = addDays(next, -1);
      const found = new Map();
      for (const item of repeating) for (const event of occurrencesOf(item, replaced, startOf(first), new Date(startOf(next).getTime() - 1))) place(found, event, first, last);
      for (const date of daysFrom(first, Number(last.slice(8)))) {
        const events = [...(found.get(date) || NOTHING), ...(once.get(date) || NOTHING)];
        if (events.length > 0) found.set(date, events.sort(inOrder));
      }
      months.set(month, found);
    }
    return months.get(month).get(day) || NOTHING;
  };
}

export const clockTime = (moment) => new Date(moment).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** When an event is, beside the day it is shown on: "All day", "4:00 PM - 5:00 PM", or both ends of a longer one. */
export function eventTime(event, today) {
  const [first, last] = daysOf(event);
  if (event.isAllDay) return first === last ? 'All day' : `All day · ${daySpanName(first, last, 'short', { today })}`;
  const [start, end] = [startsAt(event), endsAt(event)];
  if (first === last) return `${clockTime(start)} - ${clockTime(end)}`;
  return `${momentName(start, 'short', { today })} to ${momentName(end, 'short', { today })}`;
}

/** When an event starts, short enough for a label on it: "Mon, Mar 1", with the time of one that has a time. */
export function whenIs(event, today) {
  const [first, last] = daysOf(event);
  return event.isAllDay ? daySpanName(first, last, 'short', { today }) : momentName(startsAt(event), 'short', { today });
}

/** An event moved by some days and, for a timed one, minutes. The days are the clock's, so it keeps its time of day. */
export function movedDates(event, days, minutes = 0) {
  if (event.isAllDay) return { startDate: addDays(event.startDate, days), endDate: addDays(event.endDate, days) };
  const start = startsAt(event);
  const length = endsAt(event) - start;
  start.setDate(start.getDate() + days);
  start.setMinutes(start.getMinutes() + minutes);
  return { startDate: start.toISOString(), endDate: new Date(start.getTime() + length).toISOString() };
}

export const isImported = (event) => event.sourceReadOnly || event.sourceType === 'apple-caldav';

/** The device's zone, for an event made on it. */
export const localTimeZone = () => deviceTimeZone() ?? 'UTC';
