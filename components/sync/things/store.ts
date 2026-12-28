import { useSyncExternalStore } from 'react';
import type { Pointer } from '@/lib/data';

// What the whole app knows about things that are pointed at: the one that is open over the page, and the way back to where
// someone came from. Both are apart from React, since the page may be drawn afresh between setting and showing them.

function store<Value>(first: Value) {
    let value = first;
    const listeners = new Set<() => void>();
    const get = () => value;
    const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    };
    return {
        get,
        set: (next: Value) => {
            value = next;
            Array.from(listeners).forEach((listener) => listener());
        },
        use: () => useSyncExternalStore(subscribe, get, () => first),
    };
}

export interface OpenThing {
    pointer: Pointer;
    /** Whether it was opened to read and write messages about it, and not to look at it. */
    toDiscuss: boolean;
    /** The page it is open over. */
    on: string;
}

const openThing = store<OpenThing | null>(null);

/** Opens a thing over this page, or over another as soon as that is open. */
export const showThing = (pointer: Pointer, { toDiscuss = false, on = window.location.pathname }: { toDiscuss?: boolean; on?: string } = {}) => openThing.set({ pointer, toDiscuss, on });
export const hideThing = () => openThing.set(null);
export const useOpenThing = openThing.use;

export interface WayBack {
    /** Whose it is. Someone else on the same device has not come from anywhere. */
    memberId: string;
    /** Where it leads, and what that is called: "Eli". */
    href: string;
    name: string;
    /** The page it shows on. */
    on: string;
    /** What was being talked about over the page it leads to. */
    reopens?: Pointer;
}

const KEY = 'family-organizer.way-back';

function kept(): WayBack | null {
    try {
        const found = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as WayBack | null;
        return found?.href?.startsWith('/') ? found : null;
    } catch {
        return null;
    }
}

const wayBack = store<WayBack | null>(typeof window === 'undefined' ? null : kept());

/** Keeps the way back in this tab, so that a page that is loaded again still has it. */
export function setWayBack(next: WayBack | null): void {
    if (wayBack.get() === next) return;
    wayBack.set(next);
    try {
        if (next) window.sessionStorage.setItem(KEY, JSON.stringify(next));
        else window.sessionStorage.removeItem(KEY);
    } catch {
        // The way back then lasts until the page is loaded again.
    }
}
export const useWayBack = wayBack.use;
