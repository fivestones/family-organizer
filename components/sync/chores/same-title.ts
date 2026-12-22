import type { SharedScheduleSettings } from '@family-organizer/shared-core';
import { choreStart, dayKey, dayToDate, formatDay, lastOccurrence, nextOccurrence, repeats, termsOn, timingSummary, type Chore, type Day, type Scheduled } from '@/lib/data';

// Jobs with the same title, told apart. A family adds "Cook tea" once for each person who covers it, and a list of
// titles alone then shows the same line four times.

const titleOf = (chore: Pick<Chore, 'title'>) => chore.title.trim().toLowerCase();

/** "Mar 22", with its year when that is not this year. */
const shortDay = (day: Day, today: Day) => formatDay(day, { month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });

/** The days a chore runs over: "Mar 22 to Apr 11", "from Mar 22" when nothing ends it, or its one day. */
export function daysOf(chore: Scheduled, today: Day): string {
    const start = choreStart(chore);
    const first = nextOccurrence(chore, dayToDate(start), true);
    const from = first ? dayKey(first) : start;
    const last = lastOccurrence(chore);
    if (!last) return repeats(chore) && first ? `from ${shortDay(from, today)}` : shortDay(from, today);
    const to = dayKey(last);
    return to === from ? shortDay(from, today) : `${shortDay(from, today)} to ${shortDay(to, today)}`;
}

/**
 * A line for each chore that shares its title with another, by the chore's id: its people today and its first and last days,
 * and its time of day where those are the same too. A chore whose title is its own is left out.
 */
export function sameTitleLines(chores: readonly Chore[], names: ReadonlyMap<string, string>, today: Day, schedule?: SharedScheduleSettings | null): Map<string, string> {
    const byTitle = new Map<string, Chore[]>();
    for (const chore of chores) byTitle.set(titleOf(chore), [...(byTitle.get(titleOf(chore)) ?? []), chore]);
    const lines = new Map<string, string>();
    for (const alike of Array.from(byTitle.values())) {
        if (alike.length < 2) continue;
        const said = alike.map((chore) => {
            const people = termsOn(chore, today).assigneeIds.map((id) => names.get(id)).filter(Boolean).join(', ') || 'Nobody assigned';
            return `${people} · ${daysOf(chore, today)}`;
        });
        alike.forEach((chore, index) => {
            const line = said[index]!;
            const repeated = said.filter((other) => other === line).length > 1;
            lines.set(chore.id, repeated ? `${line} · ${timingSummary(chore, schedule)}` : line);
        });
    }
    return lines;
}
