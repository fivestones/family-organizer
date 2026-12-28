import { addressOf, allOf, readAddress, type Address, type ThingPage } from './address';

// What each thing is in, from the thing itself up to everything of its kind (docs/discuss-anything.md, "What can be pointed
// at"). This is the only place that knows. A filter's steps, what a message about a thing counts under, and what is said
// under a thing's name all come from here.

/** The rows a thing and what it is in are worked out from. */
export interface ThingRows {
    series: ReadonlyMap<string, { name: string }>;
    tasks: ReadonlyMap<string, { title: string; seriesId: string; parentId: string | null; state: string }>;
    files: ReadonlyMap<string, { name: string; taskId: string }>;
}

export interface Step {
    address: Address;
    name: string;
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

/** What a thing is called, or `null` for one that is not there. */
export function nameOf(address: Address, rows: ThingRows): string | null {
    const { kind, id } = readAddress(address)!;
    switch (kind) {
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

/** What a thing is in, the nearest first. */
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
    return kind === 'series' && rows.series.has(id) ? [allOf('tasks')] : [];
}

/** Everything a thing is in, the nearest first. One that has been deleted goes by what it was in. */
export const withinOf = (address: Address, rows: ThingRows, wasWithin: readonly Address[] = []): readonly Address[] =>
    nameOf(address, rows) === null ? wasWithin : above(address, rows);

/** The lines from a thing up, each ending in everything of its kind. */
export function waysUp(address: Address, rows: ThingRows, wasWithin: readonly Address[] = []): Way[] {
    const steps = withinOf(address, rows, wasWithin).flatMap((each): Step[] => {
        const name = nameOf(each, rows);
        return name === null ? [] : [{ address: each, name }];
    });
    const last = steps.at(-1);
    return last ? [{ name: LINE_NAMES[readAddress(last.address)!.id as ThingPage] ?? last.name, steps }] : [];
}
