'use client';

import { useEffect, useRef } from 'react';
import type { Ending } from '@family-organizer/data/session/manager';

// Ends a login, or a pick of who is checking off chores, once the screen has been left alone for as long as it lasts.
// When the screen was last touched is kept where every tab of the browser can read it, so a tab in the background
// doesn't end what someone is in the middle of in another.

const TOUCHED_KEY = 'family-organizer.last-touched';
const EVENTS = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'wheel'] as const;
/** Touches come in bursts. One a second is written down. */
const WRITE_EVERY_MS = 1000;

/** Where a browser keeps nothing, this page's own touches are all there is. */
let touchedHere = 0;

function lastTouched(now: number): number {
    let elsewhere = 0;
    try {
        elsewhere = Number(window.localStorage.getItem(TOUCHED_KEY)) || 0;
    } catch {
        // As above.
    }
    // A touch from later than now was made before the clock went back, and says nothing about how long it has been.
    return Math.max(0, ...[touchedHere, elsewhere].filter((at) => at <= now));
}

function touch(now: number) {
    touchedHere = now;
    try {
        window.localStorage.setItem(TOUCHED_KEY, String(now));
    } catch {
        // As above.
    }
}

/**
 * Calls `end` when what `ends` describes is over. `held` keeps it open however long the screen is left alone, for
 * someone who is in the middle of a countdown.
 *
 * A device that sleeps keeps no time, so the clock is read again when the page comes back and before a touch counts.
 * The touch that finds a login over goes no further: it was meant for a screen that is no longer theirs.
 */
export function useIdle(ends: Ending | null, { held, blocksTouch, end }: { held: () => boolean; blocksTouch: boolean; end: () => void }) {
    const latest = useRef({ held, end });
    latest.current = { held, end };
    const idleMs = ends?.idleMs ?? null;
    const since = ends?.since ?? 0;

    useEffect(() => {
        if (idleMs === null) return undefined;
        let timer: number | undefined;
        let over = false;
        const left = () => Math.min(idleMs, Math.max(since, lastTouched(Date.now())) + idleMs - Date.now());
        const check = (): boolean => {
            window.clearTimeout(timer);
            if (over) return true;
            const remaining = left();
            if (remaining > 0 || latest.current.held()) {
                timer = window.setTimeout(check, remaining > 0 ? remaining : 5000);
                return false;
            }
            over = true;
            latest.current.end();
            return true;
        };
        const touched = (event: Event) => {
            const now = Date.now();
            if (!over && now >= touchedHere && now - touchedHere < WRITE_EVERY_MS) return;
            if (!check()) touch(now);
            else if (blocksTouch) event.stopPropagation();
        };
        const swallow = (event: Event) => {
            if (!over || !blocksTouch) return;
            event.preventDefault();
            event.stopPropagation();
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') check();
        };
        check();
        for (const name of EVENTS) window.addEventListener(name, touched, { capture: true, passive: true });
        window.addEventListener('click', swallow, true);
        window.addEventListener('pageshow', check);
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearTimeout(timer);
            for (const name of EVENTS) window.removeEventListener(name, touched, { capture: true });
            window.removeEventListener('click', swallow, true);
            window.removeEventListener('pageshow', check);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [idleMs, since, blocksTouch]);
}
