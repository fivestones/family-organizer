import { useSyncExternalStore, type ReactNode } from 'react';
import { vi } from 'vitest';
import type { SessionManager, SessionSnapshot } from '@family-organizer/data/session/manager';
import { SHARED, type loginRule } from '@family-organizer/data/session/login-rule';
import type { Principal } from '@family-organizer/data';
import { CheckingOffProvider } from '@/components/sync/auth/CheckingOff';
import { SessionProvider } from '@/components/sync/session';
import type { TestDevice } from './device';

// Who is logged in, for component tests of the app on PowerSync. The real manager needs a server and a database for
// each person; this stands in for it over one device, with picking working as it really does and the rest recorded.

type Rule = Partial<ReturnType<typeof loginRule>>;

export function openSession(device: TestDevice, principal: Principal, { restsOn = principal, idleMs = null }: Rule = {}) {
    let snapshot: SessionSnapshot = {
        device: device.device,
        steppedIn: restsOn?.familyMemberId !== principal.familyMemberId,
        restsOn,
        marker: null,
        ends: idleMs === null ? null : { idleMs, since: Date.now() },
        waiting: [],
        stranded: [],
    };
    const listeners = new Set<() => void>();
    const manager = {
        getSnapshot: () => snapshot,
        subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
        pick: vi.fn((marker: string | null) => {
            device.pick(marker);
            snapshot = { ...snapshot, marker };
            listeners.forEach((listener) => listener());
        }),
        prepare: vi.fn(),
        signIn: vi.fn(async (_: { familyMemberId?: string | null; pin?: string | null; remember?: boolean }) => undefined),
        signOut: vi.fn(async () => undefined),
        handOver: vi.fn(async (_: string) => undefined),
    };
    function SignedIn({ children }: { children: ReactNode }) {
        const now = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
        return (
            <SessionProvider manager={manager as unknown as SessionManager} snapshot={now}>
                <CheckingOffProvider>{children}</CheckingOffProvider>
            </SessionProvider>
        );
    }
    return { manager, SignedIn };
}

/** A device nobody is logged in on. */
export const openSharedSession = (device: TestDevice) => openSession(device, SHARED);
