import type { SharedScheduleSettings } from '@family-organizer/shared-core';
import {
    choreStart,
    dayKey,
    dayName,
    daySpanName,
    dayToDate,
    lastOccurrence,
    nextOccurrence,
    repeats,
    termsOn,
    timingSummary,
    type Chore,
    type Day,
    type Scheduled,
} from '@/lib/data';

// Jobs with the same title, told apart. A family adds "Cook tea" once for each person who covers it, and a list of
// titles alone then shows the same line four times.

const titleOf = (chore: Pick<Chore, 'title'>) => chore.title.trim().toLowerCase();

/** The days a chore runs over: "Mon, Mar 22 to Sun, Apr 11", "from Mon, Mar 22" when nothing ends it, or its one day. */
export function daysOf(chore: Scheduled, today: Day): string {
    const start = choreStart(chore);
    const first = nextOccurrence(chore, dayToDate(start), true);
    const from = first ? dayKey(first) : start;
    const last = lastOccurrence(chore);
    if (!last) return repeats(chore) && first ? `from ${dayName(from, 'short', { today })}` : dayName(from, 'short', { today });
    return daySpanName(from, dayKey(last), 'short', { today });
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
