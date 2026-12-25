import { getThreadDisplayName, getThreadPreviewText } from '../../../lib/message-thread-display';
import {
  addDays,
  assigneesOn,
  daySpanName,
  dayToDate,
  hasFeedbackContent,
  hasVisibleTaskSeriesContent,
  isRemovedElsewhere,
  isTaskDone,
  mainFirst,
  momentName,
  tasksForDate,
  topLevelUpdates,
  updateTime,
  wallClock,
} from '../lib/data';
import { standingOf } from './checkoff';

// What the Today tab lists for one person, worked out from what this device holds.

const byTitle = (left, right) => (left.chore.title || '').localeCompare(right.chore.title || '');

/** Their chores on a day, by title: those not done, then those done. */
export function choreRows(chores, completions, day, memberId) {
  const date = dayToDate(day);
  const rows = chores.filter((chore) => assigneesOn(chore, date).includes(memberId)).map((chore) => standingOf(chore, completions, memberId)).sort(byTitle);
  return { open: rows.filter((row) => !row.completion), done: rows.filter((row) => row.completion) };
}

/** A parent has said something about a task, and nothing has been handed in since. */
function hasNewFeedback(task) {
  const feedback = task.updates.filter((update) => !update.isDraft && update.replyToId && hasFeedbackContent(update));
  if (feedback.length === 0) return false;
  const latest = Math.max(...feedback.map(updateTime));
  return !topLevelUpdates(task).some((update) => updateTime(update) > latest);
}

/**
 * Their task series on a day. `cards` are the ones with something to show. `feedback` counts tasks with something new
 * said about them, in any series due that day, so that a finished series can still say so; `feedbackSeriesId` is the
 * first of those.
 */
export function taskCards(chores, allSeries, day, memberId) {
  const date = dayToDate(day);
  const found = { cards: [], feedback: 0, feedbackSeriesId: null };
  for (const chore of [...chores].sort((left, right) => byTitle({ chore: left }, { chore: right }))) {
    if (!assigneesOn(chore, date).includes(memberId)) continue;
    const theirs = allSeries.filter(({ series }) => series.choreId === chore.id && (!series.familyMemberId || series.familyMemberId === memberId));
    for (const { series, tasks } of theirs.sort((left, right) => left.series.name.localeCompare(right.series.name))) {
      const answered = tasks.filter(hasNewFeedback).length;
      found.feedback += answered;
      if (answered) found.feedbackSeriesId ??= series.id;

      const scheduled = tasksForDate(tasks, chore, date, series.startDate, series.pullForwardCount);
      if (!hasVisibleTaskSeriesContent(scheduled, tasks)) continue;
      const tasksById = new Map(tasks.map((task) => [task.id, task]));
      const headed = new Set();
      const rows = scheduled.flatMap((task) => {
        const parent = tasksById.get(task.parentId);
        if (!parent) return [{ task }];
        if (headed.has(parent.id)) return [{ task, isSubtask: true }];
        headed.add(parent.id);
        return [{ task: parent, isHeading: true }, { task, isSubtask: true }];
      });
      found.cards.push({ id: series.id, name: series.name || 'Untitled series', rows, left: scheduled.filter((task) => !isTaskDone(task)).length });
    }
  }
  return found;
}

/** What is coming up on the calendar for them or for everyone, from a day to the end of the month after it: the first six. */
export function upcomingEvents(items, day, memberId, today) {
  const dayStart = new Date(`${day}T00:00:00`);
  const [year, month] = day.split('-').map(Number);
  const until = new Date(Date.UTC(year, month + 1, 1)).toISOString().slice(0, 10);
  return items
    .filter((item) => !isRemovedElsewhere(item) && (item.pertainsTo.length === 0 || item.pertainsTo.some((person) => person.id === memberId)))
    .map((item) => {
      const isFamilyWide = item.pertainsTo.length === 0;
      if (item.isAllDay) {
        // The day it ends on is the day after its last.
        const last = [item.startDate, addDays(item.endDate, -1)].sort()[1];
        return {
          id: item.id,
          title: item.title,
          isFamilyWide,
          firstDay: item.startDate,
          startsAt: new Date(`${item.startDate}T00:00:00`),
          isOver: last < day,
          timeLabel: `${daySpanName(item.startDate, last, 'short', { today })} · All day`,
        };
      }
      const startsAt = new Date(item.startDate);
      return { id: item.id, title: item.title, isFamilyWide, firstDay: wallClock(startsAt).day, startsAt, isOver: new Date(item.endDate) < dayStart, timeLabel: momentName(startsAt, 'short', { today }) };
    })
    .filter((event) => !event.isOver && event.firstDay < until)
    .sort((left, right) => left.startsAt - right.startsAt)
    .slice(0, 6);
}

/** The threads with something they have not read, newest first. */
export function unreadThreads(threads, family, memberId) {
  const names = new Map(family.map((person) => [person.id, person.name]));
  return threads
    .filter((thread) => {
      const place = thread.members.find((entry) => entry.familyMemberId === memberId);
      return place && !place.isArchived && thread.latestMessageAt && thread.latestMessageAt > (place.lastReadAt || '');
    })
    .sort((left, right) => right.latestMessageAt.localeCompare(left.latestMessageAt))
    .map((thread) => ({
      id: thread.id,
      name: thread.threadType === 'family' ? 'Family' : thread.threadType === 'parents_only' ? 'Parents' : getThreadDisplayName(thread, names, memberId),
      preview: getThreadPreviewText(thread),
    }));
}

/** What several envelopes hold in all, by currency, the family's main one first, and none that come to nothing. */
export function totalHeld(envelopes, mainCurrency) {
  const totals = {};
  for (const { balances } of envelopes) for (const [code, amount] of Object.entries(balances)) totals[code] = (totals[code] || 0) + amount;
  return mainFirst(Object.fromEntries(Object.entries(totals).filter(([, amount]) => amount !== 0)), mainCurrency);
}
