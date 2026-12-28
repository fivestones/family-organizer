'use client';

import { useCallback, useEffect, useState } from 'react';
import { keptDraft, readDraft, type Draft } from '@/lib/data';

/** A half-written message is its writer's. On a shared device it waits for them, and the next child does not see it. */
const keyOf = (place: string, writerId: string) => `family-organizer.message-draft:${writerId}:${place}`;

const load = (key: string): Draft => {
    try {
        return readDraft(window.localStorage.getItem(key));
    } catch {
        return readDraft(null);
    }
};
const keep = (key: string, draft: Draft) => {
    try {
        const kept = keptDraft(draft);
        if (kept) window.localStorage.setItem(key, kept);
        else window.localStorage.removeItem(key);
    } catch {
        // A browser that keeps nothing still lets a message be written.
    }
};

/** What someone has half written in a conversation, or on a thing, as this browser keeps it. */
export function useDraft(place: string, writerId: string): [Draft, (change: (draft: Draft) => Draft) => void] {
    const key = keyOf(place, writerId);
    const [draft, setDraft] = useState(() => load(key));
    useEffect(() => keep(key, draft), [draft, key]);
    return [draft, useCallback((change) => setDraft(change), [])];
}
