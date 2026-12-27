'use client';

import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { useSelectedLayoutSegments } from 'next/navigation';
import { Toaster } from './Toaster';

type App = ComponentType<{ children: ReactNode }>;

// The PowerSync client runs SQLite in the browser and has nothing to do on the server, so the frame, and every page
// inside it, is loaded there only. It is asked for as soon as this file is read.
//
// Not with `next/dynamic`, which is a Suspense boundary: React shows what comes out of one no sooner than 300 ms after
// the page began (FALLBACK_THROTTLE_MS), and here it has been ready for most of that.
const load = () => import('./PowerSyncApp').then((module): App => module.default);
let loading = typeof window === 'undefined' ? null : load();
// Said by the frame, below. This only keeps the browser from calling it unhandled before the frame is there.
loading?.catch(() => undefined);

export function PowerSyncFrame({ children }: { children: ReactNode }) {
    // The activation page is for a device not yet let in, which has no session to start the app with.
    const isActivating = useSelectedLayoutSegments()?.[0] === 'activate';
    const [App, setApp] = useState<App | null>(null);
    const [failure, setFailure] = useState<unknown>(null);

    useEffect(() => {
        if (isActivating) return undefined;
        let isHere = true;
        (loading ??= load()).then(
            (loaded) => isHere && setApp(() => loaded),
            (error) => {
                // Asked for afresh the next time, which is after the network is back or a new version is out.
                loading = null;
                if (isHere) setFailure(error);
            }
        );
        return () => {
            isHere = false;
        };
    }, [isActivating]);

    if (isActivating) {
        return (
            <div className="h-full bg-background text-foreground">
                {children}
                <Toaster />
            </div>
        );
    }
    // The error page has what to do about it.
    if (failure) throw failure;
    return App ? <App>{children}</App> : null;
}
