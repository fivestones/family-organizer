'use client';

import { useEffect, useState } from 'react';
import { messageServerTime } from '@/lib/data';
import { createMessageServerTimeAnchor, getMessageServerNowMs, type MessageServerTimeAnchor } from '@/lib/message-server-time';

const CLOCK_MS = 15_000;
const ASK_THE_TIME_MS = 5 * 60_000;

/** The server's clock, to the nearest few seconds. It says how long ago a message was, and whether it may still be changed. */
export function useServerNow(): number {
    const [anchor, setAnchor] = useState<MessageServerTimeAnchor | null>(null);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        let isHere = true;
        const ask = () =>
            void messageServerTime()
                .then(({ serverNow }) => isHere && setAnchor(createMessageServerTimeAnchor(serverNow)))
                .catch((error) => console.error('Unable to ask the server the time', error));
        ask();
        const timer = window.setInterval(ask, ASK_THE_TIME_MS);
        return () => {
            isHere = false;
            window.clearInterval(timer);
        };
    }, []);
    useEffect(() => {
        const tick = () => setNow(getMessageServerNowMs(anchor));
        tick();
        const timer = window.setInterval(tick, CLOCK_MS);
        return () => window.clearInterval(timer);
    }, [anchor]);
    return now;
}

/** Whether the window is at least this wide. */
export function useIsWide(width: number): boolean {
    const [isWide, setWide] = useState(() => window.matchMedia(`(min-width: ${width}px)`).matches);
    useEffect(() => {
        const room = window.matchMedia(`(min-width: ${width}px)`);
        const look = () => setWide(room.matches);
        look();
        room.addEventListener('change', look);
        return () => room.removeEventListener('change', look);
    }, [width]);
    return isWide;
}
