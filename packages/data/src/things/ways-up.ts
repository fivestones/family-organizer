import { eventOnDate } from '../calendar/occurrences';
import { isRemovedElsewhere, type CalendarItem } from '../calendar/types';
import { addressOf, allOf, readAddress, TIME_OF, type Address, type ThingPage, type TimeKind } from './address';

// What each thing is in, from the thing itself up to everything of its kind (docs/discuss-anything.md, "What can be pointed
// at"). This is the only place that knows. A filter's steps, what a message about a thing counts under, and what is said
// under a thing's name all come from here.

/** An event without whom it is for, which takes more reading than its name and its dates do. */
export type EventRow = Omit<CalendarItem, 'pertainsTo' | 'tags'>;

/** The rows a thing and what it is in are worked out from. */
export interface ThingRows {
    series: ReadonlyMap<string, { name: string }>;
    tasks: ReadonlyMap<string, { title: string; seriesId: string; parentId: string | null; state: string }>;
    files: ReadonlyMap<string, { name: string; taskId: string }>;
    chores: ReadonlyMap<string, { title: string }>;
    /** With those that stand for one date of a repeating event. */
    events: ReadonlyMap<string, EventRow>;
    /** What stands under a chore's name, by address, where that was asked for (standing.ts). */
    standing?: ReadonlyMap<string, string>;
}

export interface Step {
    address: Address;
    /** What it is called on its line: "Every time" from one time of it. */
    name: string;
    /** What it is called by itself. */
    called: string;
}

/** One line of a filter: a way from a thing up to everything of its kind. */
export interface Way {
    name: string;
    /** From the nearest to the furthest, without the thing itself. */
    steps: Step[];
}

export const PAGE_NAMES: Record<ThingPage, string> = { tasks: 'All task series', chores: 'All chores', calendar: 'The calendar', money: 'All money' };

/** What the line that ends in a page is called. */
export const LINE_NAMES: Record<ThingPage, string> = { tasks: 'Task series', chores: 'Chores', calendar: 'Calendar', money: 'Money' };

/** What the step from one time of something to the thing itself is called. */
const EVERY_TIME = 'Every time';

/** What each address was found to be among these events. A rule that has run for years takes a while to go through. */
const found = new WeakMap<ThingRows['events'], Map<Address, EventRow | null>>();

/** The event an address names, as it is on that date for one date of it. `null` for one that is not there, or not on then. */
export function eventAt(address: Address, { events }: Pick<ThingRows, 'events'>): EventRow | null {
    const known = found.get(events) ?? new Map<Address, EventRow | null>();
    found.set(events, known);
    const before = known.get(address);
    if (before !== undefined) return before;
    const { kind, id, day } = readAddress(address)!;
    const event = events.get(id);
    const now = !event || isRemovedElsewhere(event) ? null : kind === 'event_on' ? eventOnDate(event, day!, Array.from(events.values())) : event;
    known.set(address, now);
    return now;
}

/** What a thing is called, or `null` for one that is not there. */
export function nameOf(address: Address, rows: ThingRows): string | null {
    const { kind, id } = readAddress(address)!;
    switch (kind) {
        case 'chore':
        case 'chore_on':
            return named(rows.chores.get(id)?.title, 'Untitled chore', rows.chores.has(id));
        case 'event':
        case 'event_on': {
            const event = eventAt(address, rows);
            return named(event?.title, 'Untitled event', event !== null);
        }
        case 'task_file':
            return named(rows.files.get(id)?.name, 'File', rows.files.has(id));
        case 'task':
            return named(rows.tasks.get(id)?.title, 'Untitled task', rows.tasks.has(id));
        case 'series':
            return named(rows.series.get(id)?.name, 'Untitled series', rows.series.has(id));
        case 'all':
            return PAGE_NAMES[id as ThingPage];
    }
}

const named = (name: string | undefined, otherwise: string, isThere: boolean) => (isThere ? name?.trim() || otherwise : null);

/** What a thing that is there is in, the nearest first. */
function above(address: Address, rows: ThingRows): Address[] {
    const { kind, id } = readAddress(address)!;
    if (kind === 'task_file') {
        const file = rows.files.get(id);
        return file ? [addressOf('task', file.taskId), ...above(addressOf('task', file.taskId), rows)] : [];
    }
    if (kind === 'task') {
        const headings: string[] = [];
        for (let heading = rows.tasks.get(id)?.parentId; heading && !headings.includes(heading); heading = rows.tasks.get(heading)?.parentId) headings.push(heading);
        const task = rows.tasks.get(id);
        return task ? [...headings.map((each) => addressOf('task', each)), addressOf('series', task.seriesId), allOf('tasks')] : [];
    }
    if (kind === 'chore_on' || kind === 'event_on') return [addressOf(TIME_OF[kind], id), ...above(addressOf(TIME_OF[kind], id), rows)];
    if (kind === 'chore') return [allOf('chores')];
    if (kind === 'event') return [allOf('calendar')];
    return kind === 'series' ? [allOf('tasks')] : [];
}

/** Everything a thing is in, the nearest first. One that has been deleted goes by what it was in. */
export const withinOf = (address: Address, rows: ThingRows, wasWithin: readonly Address[] = []): readonly Address[] =>
    nameOf(address, rows) === null ? wasWithin : above(address, rows);

/** The lines from a thing up, each ending in everything of its kind. */
export function waysUp(address: Address, rows: ThingRows, wasWithin: readonly Address[] = []): Way[] {
    const whole = TIME_OF[readAddress(address)!.kind as TimeKind];
    const steps = withinOf(address, rows, wasWithin).flatMap((each): Step[] => {
        const called = nameOf(each, rows);
        return called === null ? [] : [{ address: each, name: readAddress(each)!.kind === whole ? EVERY_TIME : called, called }];
    });
    const last = steps.at(-1);
    return last ? [{ name: LINE_NAMES[readAddress(last.address)!.id as ThingPage] ?? last.name, steps }] : [];
}
