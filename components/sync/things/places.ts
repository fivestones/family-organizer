import { pointerToEvent, readAddress, type Address, type CalendarItem, type Thing, type ThingPage } from '@/lib/data';

// Where each thing is on the website, and how to find it there.

const PAGES: Record<ThingPage, string> = { tasks: '/tasks', chores: '/chores', calendar: '/calendar', money: '/familyMemberDetail' };

/** The page a thing is on, which scrolls to it and flashes it, or `null` for one that is on none. */
export function pageOf(thing: Thing): string | null {
    if (!thing.opens || !thing.kind) return null;
    const at = (path: string, address: Address) => `${path}?at=${encodeURIComponent(address)}`;
    if (thing.kind === 'all') return PAGES[thing.id as ThingPage];
    if (thing.kind === 'chore' || thing.kind === 'chore_on') return at(PAGES.chores, thing.address);
    if (thing.kind === 'event' || thing.kind === 'event_on') return at(PAGES.calendar, thing.address);
    if (thing.kind === 'series') return at(`/task-series/${thing.id}`, thing.address);
    const series = thing.within.map(readAddress).find((each) => each?.kind === 'series');
    // A file has no place of its own on the page. Its task has.
    const task = thing.kind === 'task' ? thing.address : thing.within[0];
    return series && task ? at(`/task-series/${series.id}`, task) : null;
}

/** Marks what a page draws a thing in: `<li {...placeOf(addressOf('task', task.id))}>`. */
export const placeOf = (address: Address) => ({ 'data-thing': address });
/** The same for what the calendar draws, with the repeating event a date was changed from. A chore laid over it has its place on its own page. */
export const placeOfEvent = (item: { id: string; calendarItemKind?: string; __masterEvent?: unknown }) =>
    item.calendarItemKind === 'chore' ? {} : placeOf(pointerToEvent(item as unknown as CalendarItem, item.__masterEvent as CalendarItem | undefined).address);

/** Where a page draws a thing now, or `null`. The bulk editor's rows are its own, and say only which task they are. */
export function findPlace(address: string): HTMLElement | null {
    const read = readAddress(address);
    if (!read) return null;
    // A page has a chore or an event on its days. Whichever of them it shows will do for the thing itself.
    const oneTime = read.kind === 'chore' || read.kind === 'event' ? `, [data-thing^="${CSS.escape(`${read.kind}_on:${read.id}.`)}"]` : '';
    const marked = Array.from(document.querySelectorAll<HTMLElement>(`[data-thing="${CSS.escape(address)}"]${oneTime}`));
    const rows = read.kind === 'task' ? Array.from(document.querySelectorAll<HTMLElement>(`[data-task-id="${CSS.escape(read.id)}"]`)) : [];
    return [...marked, ...rows].find((element) => element.getClientRects().length > 0) ?? null;
}
