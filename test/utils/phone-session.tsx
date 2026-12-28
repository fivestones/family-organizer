import React from 'react';
import { vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { CheckingOffProvider } from '../../mobile/src/powersync/CheckingOff';
import { SessionProvider } from '../../mobile/src/powersync/session';
import { DiscussedCounts } from '../../mobile/src/powersync/things/Discuss';
import type { TestDevice } from './device';

/** The phone's session manager as a screen sees it: who is logged in, and with nobody logged in who is picked. */
export function phoneSession(device: TestDevice, principal: Principal) {
    let snapshot = { device: device.device, marker: null as string | null, waiting: [], stranded: [], restsOn: null, ends: null };
    const heard = new Set<() => void>();
    return {
        getSnapshot: () => snapshot,
        subscribe: (hear: () => void) => {
            heard.add(hear);
            return () => void heard.delete(hear);
        },
        pick(memberId: string | null) {
            if (principal.familyMemberId) return;
            device.pick(memberId);
            snapshot = { ...snapshot, marker: memberId };
            heard.forEach((hear) => hear());
        },
        prepare: vi.fn(),
        signIn: vi.fn(async () => undefined),
        signOut: vi.fn(async () => undefined),
    };
}

/** What PowerSyncHome puts around a screen. */
export function Phone({ manager, frozen = false, children }: { manager: ReturnType<typeof phoneSession>; frozen?: boolean; children: React.ReactNode }) {
    const snapshot = React.useSyncExternalStore(manager.subscribe, manager.getSnapshot);
    return (
        <SessionProvider manager={manager} snapshot={snapshot} frozen={frozen}>
            <CheckingOffProvider>
                <DiscussedCounts>{children}</DiscussedCounts>
            </CheckingOffProvider>
        </SessionProvider>
    );
}
