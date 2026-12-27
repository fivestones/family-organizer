import { addDays, canKeepNepali, commonRepeatOf, commonRule, daysBetween, plainRule, readTyped, seriesOf, toNepaliDay, wallClock, writeNepali } from '../../lib/data';
import { startOf } from './calendar-data';

// What an event's form holds. `when` is its dates and times, the last one the last day it is on. `repeat` is its rule, and
// the day that rule was made for. `keeps` is the calendar whose date it keeps to, should the two come to differ.

const twoDigits = (value) => String(value).padStart(2, '0');
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeOf = (minute) => `${twoDigits(Math.floor(minute / 60))}:${twoDigits(minute % 60)}`;

/** What the form for an event opens with, or for a new one on `day`. `tags` are records, and `calendars` those that are shown. */
export function formFor(event, day, items, tags, calendars) {
  const when = { isAllDay: true, startDate: day, endDate: day, startTime: '10:00', endTime: '11:00' };
  if (!event) return { title: '', description: '', when, repeat: { rrule: null, on: day }, keeps: calendars.includes('gregorian') ? 'gregorian' : 'nepali', memberIds: [], tags: [], tagDraft: '' };
  const [start, end] = [event.startDate, event.endDate].map((moment) => wallClock(new Date(moment)));
  const dates = event.isAllDay
    ? { startDate: event.startDate, endDate: event.endDate > event.startDate ? addDays(event.endDate, -1) : event.startDate }
    : { isAllDay: false, startDate: start.day, endDate: end.day, startTime: timeOf(start.minute), endTime: timeOf(end.minute) };
  return {
    title: event.title,
    description: event.description || '',
    when: { ...when, ...dates },
    repeat: { rrule: seriesOf(event, items)?.rrule ?? null, on: dates.startDate },
    keeps: event.nepaliStart ? 'nepali' : 'gregorian',
    memberIds: event.pertainsTo.map((member) => member.id),
    tags,
    tagDraft: '',
  };
}

/** When it is with one end of it changed. A later start takes its end along, so that it is as long as it was. */
export function changedWhen(when, changed) {
  const next = { ...when, ...changed };
  if (changed.startDate) next.endDate = addDays(when.endDate, daysBetween(when.startDate, changed.startDate));
  if (changed.startTime) {
    const end = minutesOf(when.endTime) + minutesOf(changed.startTime) - minutesOf(when.startTime);
    next.endTime = timeOf(((end % 1440) + 1440) % 1440);
    next.endDate = addDays(next.endDate, Math.floor(end / 1440));
  }
  return next;
}

const momentOf = (day, time) => {
  const moment = startOf(day);
  moment.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  return moment;
};
/** The dates an event keeps, or `null` when it would end before it starts. */
export function datesOf({ isAllDay, startDate, endDate, startTime, endTime }) {
  if (isAllDay) return endDate < startDate ? null : { isAllDay, startDate, endDate: addDays(endDate, 1) };
  const [start, end] = [momentOf(startDate, startTime), momentOf(endDate, endTime)];
  return end <= start ? null : { isAllDay, startDate: start.toISOString(), endDate: end.toISOString() };
}

/** The rule for an event that is on `day` now: "every week" is on that day's weekday, whichever it was chosen on. */
export function ruleOn({ rrule, on }, day) {
  if (!rrule || on === day) return rrule;
  const common = commonRepeatOf(rrule, on);
  return common ? [commonRule(common, day), ...rrule.split(';').filter((part) => /^(?:UNTIL|COUNT)=/i.test(part))].join(';') : rrule;
}

/**
 * How an event on `day` keeps to its Nepali date: its rule, less what only names its Gregorian one, and that date.
 * `held` is the one it has if it is still on that day, which may be the 32nd of a month with 31. `null` for one that
 * cannot, such as every week.
 */
export function inNepali(rrule, day, held) {
  const rule = rrule && plainRule(rrule, day);
  const nepali = toNepaliDay(day);
  if (!nepali || !canKeepNepali(rule)) return null;
  return { rrule: rule, start: held ?? writeNepali(nepali) };
}

/** What someone's words give a form, by its fields. Those they say nothing of are left out. */
export function heardIn(words, context) {
  if (!words.trim()) return { parts: [] };
  const { title, dates, rrule, memberIds, tags, parts } = readTyped(words, context);
  const { isNepali, ...when } = dates ?? {};
  return {
    parts,
    title,
    ...(dates && { when }),
    ...(isNepali && { keeps: 'nepali' }),
    ...(rrule && { repeat: { rrule, on: dates.startDate } }),
    ...(memberIds.length > 0 && { memberIds }),
    ...(tags.length > 0 && { tags }),
  };
}
