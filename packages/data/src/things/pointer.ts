import { dateOf } from '../calendar/occurrences';
import type { CalendarItem } from '../calendar/types';
import type { Chore, Day } from '../chores/types';
import { repeats } from '../chores/versions';
import type { ClientDatabase } from '../powersync/schema';
import { fromJson } from '../powersync/sql';
import { addressOf, addressOn, allOf, isAddress, PAGES, type Address, type Pointer, type ThingPage } from './address';
import { PAGE_NAMES } from './ways-up';

// Pointers from what a page has at hand. What a thing is in is worked out from the family's data where it matters.

export const pointerToTask = ({ id, title }: { id: string; title: string }): Pointer => ({ address: addressOf('task', id), name: title || 'Untitled task', within: [] });
export const pointerToSeries = ({ id, name }: { id: string; name: string | null }): Pointer => ({ address: addressOf('series', id), name: name || 'Untitled series', within: [] });
/** A chore on a day. One that is only ever due once is the chore itself, and so is one that is not looked at on any day. */
export function pointerToChore(chore: Pick<Chore, 'id' | 'title' | 'versions'>, day?: Day | null): Pointer {
    const name = chore.title || 'Untitled chore';
    const whole = addressOf('chore', chore.id);
    return day && repeats(chore) ? { address: addressOn('chore_on', chore.id, day), name, within: [whole, allOf('chores')] } : { address: whole, name, within: [allOf('chores')] };
}
/** An event as the calendar shows it: for a repeating one, that date of it. `series` is the repeating event, for a date that has an event of its own. */
export function pointerToEvent(event: Pick<CalendarItem, 'id' | 'title' | 'startDate' | 'endDate' | 'isAllDay' | 'timeZone' | 'rrule' | 'recurringEventId' | 'recurrenceId'>, series?: Pick<CalendarItem, 'id' | 'startDate' | 'endDate' | 'isAllDay' | 'timeZone'> | null): Pointer {
    const name = event.title || 'Untitled event';
    const day = dateOf(event, series);
    if (!day) return { address: addressOf('event', event.id), name, within: [allOf('calendar')] };
    const id = event.rrule ? event.id : event.recurringEventId!;
    return { address: addressOn('event_on', id, day), name, within: [addressOf('event', id), allOf('calendar')] };
}
/** A whole page, to talk about anything on it. */
export const pointerToPage = (page: ThingPage): Pointer => ({ address: allOf(page), name: PAGE_NAMES[page], within: [] });
export const PAGE_POINTERS: readonly Pointer[] = PAGES.map(pointerToPage);

/** What a message is about, or `null` for one that is about nothing in the app. */
export function toPointer({ about, about_name, about_within }: Pick<ClientDatabase['messages'], 'about' | 'about_name' | 'about_within'>): Pointer | null {
    if (!about) return null;
    const within = fromJson(about_within);
    return { address: about as Address, name: about_name || 'Something in the app', within: Array.isArray(within) ? within.filter(isAddress) : [] };
}
