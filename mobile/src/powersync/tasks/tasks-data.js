import {
  areTodayTasksFinished,
  assigneesOn,
  canPullForward,
  childProgressPercent,
  choreStart,
  countCompletedTaskDayBlocks,
  countTaskDayBlocks,
  dayToDate,
  hasFeedbackContent,
  isActionableTask,
  isTaskDone,
  latestResponseThread,
  latestUpdate,
  liveProjectedEndDate,
  nextPullableDate,
  plannedEndDate,
  scheduleDrift,
  taskStatusLabel,
  tasksForDate,
} from '../../lib/data';

// What the task pages show, worked out from what this device holds.

const isFinished = ({ tasks }) => {
  const doable = tasks.filter((task) => isActionableTask(task, tasks));
  return doable.length > 0 && doable.every(isTaskDone);
};

/**
 * A series on a day, against its chore's calendar: the tasks it shows, how far along it is, how far ahead or behind, and
 * the day its next sitting could be brought forward from. A series with no chore has no days, and shows no tasks.
 */
export function seriesOnDay({ series, tasks }, chore, day, today) {
  const { startDate, pullForwardCount } = series;
  const schedule = chore ? { chore, seriesStartDate: startDate, today } : null;
  const doable = tasks.filter((task) => isActionableTask(task, tasks));
  const totalBlocks = countTaskDayBlocks(tasks);
  const completedBlocks = countCompletedTaskDayBlocks(tasks);
  const scheduled = chore ? tasksForDate(tasks, chore, dayToDate(day), { today, seriesStartDate: startDate, pullForwardCount }) : [];
  const plannedEnd = series.plannedEndDate || (schedule && plannedEndDate(schedule, totalBlocks));
  const liveEnd = schedule && liveProjectedEndDate(schedule, totalBlocks, completedBlocks, pullForwardCount);
  const nextPullDate = schedule && canPullForward(series.workAheadAllowed, tasks, pullForwardCount) ? nextPullableDate(schedule, tasks, pullForwardCount) : null;
  return {
    series,
    tasks,
    chore: chore || null,
    totalTasks: doable.length,
    completedTasks: doable.filter(isTaskDone).length,
    totalBlocks,
    completedBlocks,
    scheduled,
    plannedEnd,
    liveEnd,
    drift: schedule ? scheduleDrift(plannedEnd, liveEnd, schedule) : { status: 'on_target', days: 0, label: 'On target' },
    nextPullDate,
    // The day's own tasks come first: only when they are out of the way is there anything to bring forward.
    canPullNow: Boolean(nextPullDate) && areTodayTasksFinished(scheduled),
  };
}

export const driftTone = (drift) => (drift.status === 'behind' ? 'warning' : drift.status === 'ahead' ? 'accent' : 'success');

const STATUS_ORDER = { active_now: 0, future: 1, finished: 2 };
const shareDone = ({ completedTasks, totalTasks }) => completedTasks / Math.max(totalTasks, 1);

/**
 * One person's series on a day: those going on, then those to come, then those finished, the furthest along first. A
 * series nobody has been given is theirs on the days its chore is, as it is on the Today tab.
 */
export function memberSeries(allSeries, chores, memberId, day, today) {
  const choresById = new Map(chores.map((chore) => [chore.id, chore]));
  const finishedIds = new Set(allSeries.filter(isFinished).map(({ series }) => series.id));
  const date = dayToDate(day);
  return allSeries
    .filter(({ series }) => {
      if (series.familyMemberId) return series.familyMemberId === memberId;
      const chore = choresById.get(series.choreId);
      return Boolean(chore) && assigneesOn(chore, date).includes(memberId);
    })
    .map((entry) => {
      const { series } = entry;
      const chore = choresById.get(series.choreId);
      const starts = series.startDate || (chore && choreStart(chore));
      const waits = Boolean(series.dependsOnSeriesId) && !finishedIds.has(series.dependsOnSeriesId);
      const status = finishedIds.has(series.id) ? 'finished' : waits || (starts && starts > day) ? 'future' : 'active_now';
      return { ...seriesOnDay(entry, chore, day, today), status };
    })
    .sort((left, right) => STATUS_ORDER[left.status] - STATUS_ORDER[right.status] || shareDone(right) - shareDone(left));
}

/** The tasks showing with every heading above them, in the series' order. A heading says how far along it is. */
export function tasksWithHeadings(showing, tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const showingIds = new Set(showing.map((task) => task.id));
  const listed = new Set(showingIds);
  for (const task of showing) {
    for (let parent = byId.get(task.parentId); parent && !listed.has(parent.id); parent = byId.get(parent.parentId)) listed.add(parent.id);
  }
  return tasks
    .filter((task) => listed.has(task.id))
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map((task) => {
      const isHeading = !showingIds.has(task.id);
      return { task, isHeading, percent: isHeading ? childProgressPercent(task.id, tasks) : null };
    });
}

/** Rich text as plain words, for a line that sums it up. */
export function plainText(html) {
  return String(html || '')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n\s*/g, '\n')
    .trim();
}

export const hasResponse = (value) => Boolean(value && (plainText(value.richTextContent) || value.fileUrl));

/** The last thing handed in for a task and the last thing said about it, each in a line. `null` with nothing handed in. */
export function responseSummary(task) {
  const thread = latestResponseThread(task);
  if (!thread) return null;
  const { submission } = thread;
  const feedback = thread.feedbackReplies.at(-1);
  const answered = submission.responseValues.find(hasResponse);
  return {
    response: submission.note || (answered && (plainText(answered.richTextContent) || answered.fileName || 'Attached file')) || null,
    feedback: feedback?.note || (feedback?.gradeDisplayValue ? `Grade: ${feedback.gradeDisplayValue}` : null),
  };
}

/** What to say under a task's name: the note it was last moved on with, or else what it was set up with. */
export function taskLine(task) {
  const latest = latestUpdate(task);
  const isFeedback = latest?.replyToId && hasFeedbackContent(latest);
  return (!isFeedback && latest?.note) || task.notes || null;
}

/** The links in a task's words, and its files. */
export function taskLinks(task) {
  const links = [];
  const seen = new Set();
  for (const text of [task.title, task.notes]) {
    // Of any kind, since a link may open another app.
    for (const url of String(text || '').match(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"')]+/gi) || []) {
      if (seen.has(url)) continue;
      seen.add(url);
      links.push({ key: url, label: links.length === 0 ? 'Open link' : `Open link ${links.length + 1}`, url });
    }
  }
  for (const file of task.attachments) if (file.url) links.push({ key: file.id, label: file.name || 'Attachment', file });
  return links;
}

/** What a move between states is called: "In progress → Done", or nothing if it stayed where it was. */
export function moveLabel(from, to) {
  if (!to || from === to) return '';
  return from ? `${taskStatusLabel(from)} → ${taskStatusLabel(to)}` : taskStatusLabel(to);
}
