'use client';

import { useCallback, useEffect, useState } from 'react';

/** A choice this device remembers, on or off, whoever is signed in. Off until it has been read, and where nothing can be kept. */
export function useDeviceFlag(key: string): [boolean, (on: boolean) => void] {
    const [on, setOn] = useState(false);
    useEffect(() => {
        try {
            setOn(window.localStorage.getItem(key) === 'on');
        } catch {
            // Storage is closed to this page; the choice lasts as long as the page does.
        }
    }, [key]);
    const choose = useCallback(
        (next: boolean) => {
            setOn(next);
            try {
                window.localStorage.setItem(key, next ? 'on' : 'off');
            } catch {
                // As above.
            }
        },
        [key]
    );
    return [on, choose];
}
