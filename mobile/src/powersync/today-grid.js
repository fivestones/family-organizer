// How the Today tab divides a wide screen between its four cards: chores over messages on the left, tasks over the
// calendar on the right. The sums are the old tab's: chores and tasks are shown first, the other two get at least two
// rows each, and the columns lean toward whichever side has the longer titles.

export const GAP = 10;
const HEADER = 42;
const EMPTY = 44;
const LABEL = 30;
const ROW = { chore: 50, declined: 62, series: 38, heading: 38, task: 68, thread: 56, event: 56 };

/** About how tall each card would be with everything in it showing, and the least the lower two may have. */
export function cardHeights({ open, done, declined, cards, threads, events }) {
  const list = (count, row) => HEADER + (count === 0 ? EMPTY : count * row);
  return {
    chores: list(open + done, ROW.chore) + (done > 0 ? LABEL : 0) + declined * ROW.declined,
    tasks: cards.length === 0 ? HEADER + EMPTY : cards.reduce((sum, { rows }) => rows.reduce((tall, row) => tall + (row.isHeading ? ROW.heading : ROW.task), sum + ROW.series), HEADER),
    threads: list(threads, ROW.thread),
    events: list(events, ROW.event),
    leastThreads: list(Math.min(2, threads), ROW.thread),
    leastEvents: list(Math.min(2, events), ROW.event),
  };
}

const rowsIn = (height, row) => Math.floor(Math.max(0, height - HEADER) / row);

/** The heights of the four cards in a space `height` tall. */
export function planHeights(height, need) {
  // With the upper cards level with each other, and the lower ones too.
  const lower = Math.max(height - Math.max(need.chores, need.tasks) - GAP, need.leastThreads, need.leastEvents);
  const upper = height - lower - GAP;
  // Or with each column divided to suit itself.
  let threads = Math.max(need.leastThreads, height - need.chores - GAP);
  let events = Math.max(need.leastEvents, height - need.tasks - GAP);

  // Whichever shows more, a row of a chore or a task counting for three, and level when they are even.
  const score = (chores, tasks, left, right) => 3 * (rowsIn(chores, ROW.chore) + rowsIn(tasks, ROW.task)) + rowsIn(left, ROW.thread) + rowsIn(right, ROW.event);
  if (score(height - threads - GAP, height - events - GAP, threads, events) <= score(upper, upper, lower, lower)) {
    return { chores: upper, tasks: upper, threads: lower, events: lower };
  }
  const shorter = Math.min(threads, events);
  if (need.threads <= shorter && need.events <= shorter) threads = events = shorter;
  return { chores: height - threads - GAP, tasks: height - events - GAP, threads, events };
}

const longest = (titles) => titles.reduce((most, title) => Math.max(most, (title || '').length), 0);

/** How much of the width the left of two cards gets, from the titles in each. */
export function splitWidth(width, leftTitles, rightTitles) {
  const share = (titles) => (longest(titles) * 8 + 80) / width;
  const [left, right] = [share(leftTitles), share(rightTitles)];
  if (left + right <= 1) return Math.max(left, Math.min(1 - right, 0.5));
  if (left > 0.5 && right > 0.5) return 0.5;
  return Math.max(0.3, Math.min(0.7, left > 0.5 ? 1 - right : left));
}
