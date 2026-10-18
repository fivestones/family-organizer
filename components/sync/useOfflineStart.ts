'use client';

import { useEffect, useState } from 'react';
import { NAV_ENTRIES } from '@/components/MainNav';

/** Every page the navigation leads to, and the one the chore page leads to besides, so any can be opened offline. */
const APP_PAGES = [...NAV_ENTRIES.flatMap((entry) => (entry.kind === 'link' ? [entry.href] : entry.pages.map((page) => page.href))), '/chores/all'];

/**
 * Makes the app able to start with no network. Once the service worker is in charge of the page, it is asked to
 * keep the app's pages, the scripts and styles loaded so far, and the PowerSync worker's files. Returns true when
 * that has been done. A page's own scripts are kept as it is first visited, so a page visited once online opens
 * offline afterwards.
 */
export function useOfflineStart(): boolean {
    const [kept, setKept] = useState(false);

    useEffect(() => {
        if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return undefined;
        let stopped = false;

        const keep = async () => {
            const worker = navigator.serviceWorker.controller;
            if (!worker || stopped) return;
            const loaded = performance
                .getEntriesByType('resource')
                .map((entry) => new URL(entry.name, window.location.origin))
                .filter((url) => url.origin === window.location.origin && url.pathname.startsWith('/_next/static/'))
                .map((url) => url.pathname);
            const databaseFiles: string[] = await fetch('/@powersync/files.json', { cache: 'no-store' }).then(
                (response) => (response.ok ? response.json() : []),
                () => []
            );
            if (stopped) return;
            worker.postMessage({ type: 'keep', urls: Array.from(new Set([window.location.pathname, ...APP_PAGES, ...loaded, ...databaseFiles])) });
        };
        const heard = (event: MessageEvent) => {
            if (event.data?.type === 'kept' && !stopped) setKept(true);
        };

        navigator.serviceWorker.addEventListener('message', heard);
        // The worker takes charge of the page a moment after it is first installed.
        navigator.serviceWorker.addEventListener('controllerchange', keep);
        void navigator.serviceWorker.ready.then(keep);
        return () => {
            stopped = true;
            navigator.serviceWorker.removeEventListener('message', heard);
            navigator.serviceWorker.removeEventListener('controllerchange', keep);
        };
    }, []);

    return kept;
}
