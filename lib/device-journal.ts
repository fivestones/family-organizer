'use client';

import { Journal, JOURNAL_PREFIX, type JournalStore } from '@family-organizer/data/session/journal';

// This browser's journal of changes InstantDB has not confirmed. It is read by the app on either backend, so nothing
// here may depend on InstantDB (lib/db.ts is what writes to it).

const storage = (): Storage | null => {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        return null;
    }
};

const store: JournalStore = {
    entries: () => {
        const kept = storage();
        if (!kept) return [];
        const keys = Array.from({ length: kept.length }, (_, index) => kept.key(index)).filter((key): key is string => key !== null && key.startsWith(JOURNAL_PREFIX));
        return keys.map((key): [string, string] => [key, kept.getItem(key) ?? '']);
    },
    set: (key, value) => storage()?.setItem(key, value),
    remove: (key) => storage()?.removeItem(key),
};

export const deviceJournal = new Journal(store);

if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key === null || event.key.startsWith(JOURNAL_PREFIX)) deviceJournal.announce();
    });
}

let person: string | null = null;
/** Who a change made from now on is written down as made by. */
export const setJournalPerson = (familyMemberId: string | null): void => {
    person = familyMemberId;
};
export const journalPerson = (): string | null => person;
