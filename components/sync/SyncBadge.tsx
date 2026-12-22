'use client';

import { useEffect, useMemo, useState } from 'react';
import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { useSyncState } from '@family-organizer/data/powersync/status';
import { getSyncBadgePresentation } from '@/lib/sync-status';

/**
 * The old app's sync badge, over this device's sync: Synced once it has caught up with nothing left to send,
 * Syncing while it catches up or sends, Reconnecting while the network is there but the sync service is not, and
 * Offline. How many changes are waiting is in its tooltip. On a phone it is the icon alone, with the state in its name.
 */
export function SyncBadge({ db }: { db: AbstractPowerSyncDatabase }) {
    const { connected, hasSynced, pendingChanges } = useSyncState(db);
    const [online, setOnline] = useState(true);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const syncOnline = () => setOnline(window.navigator.onLine);
        syncOnline();
        window.addEventListener('online', syncOnline);
        window.addEventListener('offline', syncOnline);
        return () => {
            window.removeEventListener('online', syncOnline);
            window.removeEventListener('offline', syncOnline);
        };
    }, []);

    // The old badge read Instant's connection status; these are the same states.
    const status = !connected ? 'closed' : hasSynced && pendingChanges === 0 ? 'authenticated' : 'connecting';
    const presentation = useMemo(() => getSyncBadgePresentation({ online, instantStatus: status }), [online, status]);
    const Icon = presentation.icon === 'cloud-off' ? CloudOff : presentation.icon === 'refresh' ? RefreshCw : Cloud;
    const waiting = pendingChanges === 1 ? '1 change waiting' : `${pendingChanges} changes waiting`;

    return (
        <div
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border p-1.5 text-xs font-medium sm:px-2.5 sm:py-1 ${presentation.className}`}
            aria-label={presentation.label}
            title={`Network: ${online ? 'online' : 'offline'} · Sync: ${connected ? 'connected' : 'not connected'} · ${waiting}`}
            aria-live="polite"
            role="status"
            data-testid="sync-badge"
            data-connected={connected}
            data-synced={hasSynced}
            data-pending={pendingChanges}
        >
            <Icon className={`h-3.5 w-3.5 ${presentation.spinning ? 'animate-spin' : ''}`} />
            <span className="sr-only sm:not-sr-only">{presentation.label}</span>
        </div>
    );
}
