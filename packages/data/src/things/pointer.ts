import type { ClientDatabase } from '../powersync/schema';
import { fromJson } from '../powersync/sql';
import { addressOf, allOf, isAddress, PAGES, type Address, type Pointer, type ThingPage } from './address';
import { PAGE_NAMES } from './ways-up';

// Pointers from what a page has at hand. What a thing is in is worked out from the family's data where it matters.

export const pointerToTask = ({ id, title }: { id: string; title: string }): Pointer => ({ address: addressOf('task', id), name: title || 'Untitled task', within: [] });
export const pointerToSeries = ({ id, name }: { id: string; name: string | null }): Pointer => ({ address: addressOf('series', id), name: name || 'Untitled series', within: [] });
/** A whole page, to talk about anything on it. */
export const pointerToPage = (page: ThingPage): Pointer => ({ address: allOf(page), name: PAGE_NAMES[page], within: [] });
export const PAGE_POINTERS: readonly Pointer[] = PAGES.map(pointerToPage);

/** What a message is about, or `null` for one that is about nothing in the app. */
export function toPointer({ about, about_name, about_within }: Pick<ClientDatabase['messages'], 'about' | 'about_name' | 'about_within'>): Pointer | null {
    if (!about) return null;
    const within = fromJson(about_within);
    return { address: about as Address, name: about_name || 'Something in the app', within: Array.isArray(within) ? within.filter(isAddress) : [] };
}
