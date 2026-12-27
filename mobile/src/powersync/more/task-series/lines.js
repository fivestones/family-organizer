// A series as the editor holds it: its tasks and day breaks as a flat list of lines, each as far in as it is under
// another. What moves takes what is under it along. None of these change the list they are given.

/** Where what is under the line at `index` ends. A day break ends it too, though what follows may still be under the same heading. */
function endOf(lines, index) {
  let end = index + 1;
  if (lines[index].isDayBreak) return end;
  while (end < lines.length && !lines[end].isDayBreak && lines[end].indentationLevel > lines[index].indentationLevel) end += 1;
  return end;
}

/** The furthest in that a line at `index` may be: one further than the line above it. */
const furthestIn = (lines, index) => (index > 0 ? lines[index - 1].indentationLevel + 1 : 0);

const shifted = (block, by) => (by === 0 ? block : block.map((line) => ({ ...line, indentationLevel: line.indentationLevel + by })));

function place(lines, block, at) {
  const [first] = block;
  const level = first.isDayBreak ? (at > 0 ? lines[at - 1].indentationLevel : 0) : Math.min(first.indentationLevel, furthestIn(lines, at));
  return [...lines.slice(0, at), ...shifted(block, level - first.indentationLevel), ...lines.slice(at)];
}

/** Past one task and all that is under it, past a day break, or in or out of a heading. */
export function moveUp(lines, id) {
  const start = lines.findIndex((line) => line.id === id);
  if (start <= 0) return lines;
  const { indentationLevel: level, isDayBreak } = lines[start];
  const end = endOf(lines, start);
  let at = start - 1;
  while (!isDayBreak && at > 0 && !lines[at].isDayBreak && lines[at].indentationLevel > level) at -= 1;
  // The first of its sitting, below tasks that are further in, comes to the sitting's top.
  if (lines[at].isDayBreak && at < start - 1) at += 1;
  return place([...lines.slice(0, start), ...lines.slice(end)], lines.slice(start, end), at);
}

export function moveDown(lines, id) {
  const start = lines.findIndex((line) => line.id === id);
  if (start < 0) return lines;
  const end = endOf(lines, start);
  if (end >= lines.length) return lines;
  const next = lines[end];
  const passesAll = !lines[start].isDayBreak && !next.isDayBreak && next.indentationLevel >= lines[start].indentationLevel;
  const past = (passesAll ? endOf(lines, end) : end + 1) - end;
  return place([...lines.slice(0, start), ...lines.slice(end)], lines.slice(start, end), start + past);
}

/** `by` is 1 to put a task under the one above it, and -1 to bring it out again. */
export function indent(lines, id, by) {
  const start = lines.findIndex((line) => line.id === id);
  if (start < 0 || lines[start].isDayBreak) return lines;
  const level = lines[start].indentationLevel + by;
  if (level < 0 || level > furthestIn(lines, start)) return lines;
  const end = endOf(lines, start);
  return [...lines.slice(0, start), ...shifted(lines.slice(start, end), by), ...lines.slice(end)];
}

/** Puts `added` after a task and what is under it, as far in as that task is. */
export function addBelow(lines, id, added) {
  const index = lines.findIndex((line) => line.id === id);
  if (index < 0) return [...lines, ...added];
  const end = endOf(lines, index);
  return [...lines.slice(0, end), ...added.map((line) => ({ ...line, indentationLevel: lines[index].indentationLevel })), ...lines.slice(end)];
}

/** What was under it stays, and comes no further in than the line now above it allows. */
export function remove(lines, id) {
  const index = lines.findIndex((line) => line.id === id);
  if (index < 0) return lines;
  const end = endOf(lines, index);
  const rest = [...lines.slice(0, index), ...lines.slice(index + 1)];
  if (end === index + 1) return rest;
  return [...rest.slice(0, index), ...shifted(rest.slice(index, end - 1), -1), ...rest.slice(end - 1)];
}
