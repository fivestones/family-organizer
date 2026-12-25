'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, KeyRound, PauseCircle, RefreshCw } from 'lucide-react';
import type { InstallationWatch } from '@family-organizer/data/session/watch';
import { Button } from '@/components/ui/button';
import { mayRestartFor, onServerSaysOtherwise, restartApp } from '@/lib/check-in-client';
import { cn } from '@/lib/utils';

// What the app does about what the server says of itself: a bar while changes are paused, a fresh start when the app has
// moved or there is a version it must have, and a page in the way when this device is no longer let in. The frame of the
// app on either backend shows it.

const CHECK_EVERY_MS = 60_000;
/** Somebody in the middle of typing is not interrupted, unless they left it at that this long ago. */
const STILL_TYPING_MS = 5 * 60_000;

function isInTheMiddle(lastTouched: number): boolean {
    if (Date.now() - lastTouched > STILL_TYPING_MS) return false;
    const active = document.activeElement;
    const typing = active instanceof HTMLElement && (active.matches('input, textarea, select') || active.isContentEditable);
    return typing || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

/** Checks in as the page starts, when it comes back to the front, and every minute while it is on screen. */
function useCheckIns(check: () => Promise<void>): void {
    useEffect(() => {
        const ifSeen = () => {
            if (document.visibilityState === 'visible') void check();
        };
        void check();
        const timer = window.setInterval(ifSeen, CHECK_EVERY_MS);
        const stopListening = onServerSaysOtherwise(() => void check());
        document.addEventListener('visibilitychange', ifSeen);
        window.addEventListener('online', ifSeen);
        return () => {
            window.clearInterval(timer);
            stopListening();
            document.removeEventListener('visibilitychange', ifSeen);
            window.removeEventListener('online', ifSeen);
        };
    }, [check]);
}

export function AppNotice({ watch, onRemoved }: { watch: InstallationWatch; onRemoved?: () => void }) {
    const { verdict, reason } = useSyncExternalStore(watch.subscribe, watch.getState, watch.getState);
    const [restarting, setRestarting] = useState(false);
    const lastTouched = useRef(0);
    useCheckIns(watch.check);

    useEffect(() => {
        const touched = () => {
            lastTouched.current = Date.now();
        };
        window.addEventListener('pointerdown', touched, true);
        window.addEventListener('keydown', touched, true);
        return () => {
            window.removeEventListener('pointerdown', touched, true);
            window.removeEventListener('keydown', touched, true);
        };
    }, []);

    const restart = useCallback(() => {
        setRestarting(true);
        void restartApp();
    }, []);

    const mustRestart = verdict === 'restart' || verdict === 'update';
    useEffect(() => {
        if (!mustRestart) return undefined;
        const attempt = () => {
            if (!isInTheMiddle(lastTouched.current) && mayRestartFor(`${verdict}:${reason}`)) restart();
        };
        attempt();
        const timer = window.setInterval(attempt, 5_000);
        return () => window.clearInterval(timer);
    }, [mustRestart, verdict, reason, restart]);

    const removed = useRef(onRemoved);
    removed.current = onRemoved;
    useEffect(() => {
        if (verdict === 'removed') removed.current?.();
    }, [verdict]);

    if (verdict === 'carry-on') return null;

    if (verdict === 'removed' || verdict === 'shut-out') {
        // Put beside the app and not in it: a window that is open there, such as the one that asks who is here, makes
        // everything else on the page deaf to a press.
        return createPortal(
            <div role="alertdialog" aria-modal="true" aria-labelledby="shut-out-title" aria-describedby="shut-out-text" className="pointer-events-auto fixed inset-0 z-[200] flex items-center justify-center bg-background p-6" data-testid="shut-out">
                <div className="flex max-w-sm flex-col items-center gap-4 text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <KeyRound className="h-7 w-7" aria-hidden />
                    </span>
                    <h1 id="shut-out-title" className="text-xl font-semibold">
                        {verdict === 'removed' ? 'This device was removed' : 'This device has to be let in again'}
                    </h1>
                    <p id="shut-out-text" className="text-sm text-muted-foreground">
                        {verdict === 'removed' ? 'A parent took it off the family’s list of devices.' : 'The server no longer knows it.'} To use Family Organizer here, enter the activation key.
                    </p>
                    <Button asChild>
                        <a href="/activate" autoFocus>
                            Enter the key
                            <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                        </a>
                    </Button>
                </div>
            </div>,
            document.body
        );
    }

    const paused = verdict === 'frozen';
    const Icon = paused ? PauseCircle : RefreshCw;
    return (
        <div
            role="status"
            data-testid="app-notice"
            data-verdict={verdict}
            className={cn(
                'flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm',
                paused ? 'border-amber-200 bg-amber-50 text-amber-950' : 'border-sky-200 bg-sky-50 text-sky-950'
            )}
        >
            <Icon className={cn('h-4 w-4 shrink-0', restarting && 'animate-spin')} aria-hidden />
            <p>
                {paused
                    ? 'Changes are paused while Family Organizer is being moved. You can look at everything, and it will be back shortly.'
                    : verdict === 'restart'
                      ? 'Family Organizer has moved. Reload this page to go on.'
                      : 'There is a new version of Family Organizer. Reload this page to get it.'}
            </p>
            {paused ? null : (
                <Button size="sm" variant="outline" className="h-7 border-sky-300 bg-white text-sky-950 hover:bg-sky-100" disabled={restarting} onClick={restart}>
                    {restarting ? 'Reloading…' : 'Reload'}
                </Button>
            )}
        </div>
    );
}
