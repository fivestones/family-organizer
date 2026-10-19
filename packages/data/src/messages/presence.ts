import { useCallback, useEffect, useRef, useState } from 'react';
import { currentDevice } from '../powersync/current';
import { askServer } from '../powersync/server';

// Who else has a thread open, and who is writing in it. The server keeps it in memory: while a thread is on
// screen the device says so every second, and at once when it starts or stops writing, and hears back who else is
// there. Each device learns of the others only when it asks, so it asks often enough to catch a few words typed.
// Offline, nobody else is.

export interface ThreadPeer {
    familyMemberId: string;
    name: string;
    avatarUrl: string;
    composing: boolean;
}

/** Shorter than how long writing counts as writing, so a burst of typing is never missed between two asks. */
const HEARTBEAT_MS = 1_000;
/** How long writing counts as writing after the last key. */
const COMPOSING_TIMEOUT_MS = 1_500;

export interface ThreadPresence {
    /** Everyone else with the thread open. */
    peers: ThreadPeer[];
    /** Everyone else writing in it now. */
    typing: ThreadPeer[];
    /** Says the person is writing; it lapses by itself a moment after the last call. */
    setComposing: (composing: boolean) => void;
}

/** Live. Presence in a thread while it is open. Nothing while no thread is given. */
export function useThreadPresence(threadId: string | null, avatarUrl = ''): ThreadPresence {
    const [peers, setPeers] = useState<ThreadPeer[]>([]);
    const composing = useRef(false);
    const lapse = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latest = useRef({ threadId, avatarUrl });
    latest.current = { threadId, avatarUrl };

    // One ask at a time: on a slow connection they would otherwise pile up. What changes meanwhile is sent as soon
    // as the one in flight is answered.
    const inFlight = useRef(false);
    const again = useRef(false);

    const beat = useCallback(async () => {
        if (inFlight.current) {
            again.current = true;
            return;
        }
        const { threadId: current, avatarUrl: avatar } = latest.current;
        if (!current) return;
        inFlight.current = true;
        try {
            const answer = await askServer<{ peers?: ThreadPeer[] }>(currentDevice(), `/api/messages/threads/${encodeURIComponent(current)}/presence`, {
                method: 'POST',
                body: { composing: composing.current, avatarUrl: avatar },
            });
            if (latest.current.threadId === current) setPeers(Array.isArray(answer?.peers) ? answer.peers : []);
        } catch {
            // Offline, or the thread has gone: nobody else is shown.
            if (latest.current.threadId === current) setPeers([]);
        } finally {
            inFlight.current = false;
        }
        if (again.current) {
            again.current = false;
            void beat();
        }
    }, []);

    useEffect(() => {
        setPeers([]);
        if (!threadId) return undefined;
        void beat();
        const interval = setInterval(() => void beat(), HEARTBEAT_MS);
        return () => {
            clearInterval(interval);
            askServer(currentDevice(), `/api/messages/threads/${encodeURIComponent(threadId)}/presence`, { method: 'DELETE' }).catch(() => undefined);
        };
    }, [threadId, beat]);

    const setComposing = useCallback(
        (next: boolean) => {
            if (lapse.current) clearTimeout(lapse.current);
            if (next) {
                lapse.current = setTimeout(() => {
                    composing.current = false;
                    void beat();
                }, COMPOSING_TIMEOUT_MS);
            }
            if (composing.current === next) return;
            composing.current = next;
            void beat();
        },
        [beat]
    );

    useEffect(() => () => {
        if (lapse.current) clearTimeout(lapse.current);
    }, []);

    return { peers, typing: peers.filter((peer) => peer.composing), setComposing };
}
