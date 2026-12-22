'use client';

import { useEffect, useState } from 'react';

/**
 * Live. The time now, in milliseconds, to the last `everyMs`. It is read from the clock each time the screen draws, so
 * a page that has slept is right from its first frame, and the screen redraws as each `everyMs` passes and when the
 * page comes back to the front.
 */
export function useNow(everyMs: number): number {
    const [, redraw] = useState(0);
    useEffect(() => {
        const check = () => redraw((count) => count + 1);
        const timer = window.setInterval(check, everyMs);
        const onVisible = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('pageshow', check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('pageshow', check);
        };
    }, [everyMs]);
    return Math.floor(Date.now() / everyMs) * everyMs;
}
