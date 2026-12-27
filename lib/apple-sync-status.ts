import { momentName } from '@family-organizer/data';

// How the import from Apple Calendar is doing, in words. The web's settings and the phone's say the same.

export interface AppleSyncCalendar {
    id?: string;
    remoteCalendarId: string;
    displayName: string;
    isEnabled?: boolean;
}

/** What `/api/calendar-sync/apple/status` answers. */
export interface AppleSyncStatus {
    configured: boolean;
    serverNow?: string;
    account: null | {
        id: string;
        status?: string;
        username?: string;
        accountLabel?: string;
        lastAttemptedSyncAt?: string;
        lastSuccessfulSyncAt?: string;
        lastErrorAt?: string;
        /** What Apple's server answered with, as `401` for a password it did not accept. */
        lastErrorCode?: string;
        lastErrorMessage?: string;
    };
    calendars: AppleSyncCalendar[];
    lastRun: null | {
        status?: string;
        errorMessage?: string;
        startedAt?: string;
        finishedAt?: string;
        trigger?: string;
    };
    polling: null | {
        due?: boolean;
        lastSuccessfulPollAt?: string;
        nextPollAt?: string;
        nextPollInMs?: number;
        pollIntervalMs?: number;
        pollReason?: string;
        quietStreak?: number;
        failureStreak?: number;
    };
}

function isPollingHeartbeatOverdue(polling: AppleSyncStatus['polling'], nowMs = Date.now()) {
    if (!polling?.lastSuccessfulPollAt) return false;
    const lastPollMs = new Date(polling.lastSuccessfulPollAt).getTime();
    if (Number.isNaN(lastPollMs)) return false;

    const nextPollMs = new Date(polling.nextPollAt || '').getTime();
    if (!Number.isNaN(nextPollMs)) {
        return nowMs > nextPollMs + 60_000;
    }

    const intervalMs = Math.max(15_000, Number(polling.pollIntervalMs) || 0);
    return nowMs - lastPollMs > intervalMs + 60_000;
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** How long ago, or how long until. The phone's JavaScript has no `Intl.RelativeTimeFormat`. */
function inWords(diffMs: number): string {
    const away = Math.abs(diffMs);
    const [size, unit] = away < 60_000 ? [1000, 'second'] : away < 3_600_000 ? [60_000, 'minute'] : away < 86_400_000 ? [3_600_000, 'hour'] : [86_400_000, 'day'];
    const count = Math.round(away / (size as number));
    if (count === 0) return 'now';
    return diffMs < 0 ? `${plural(count, unit as string)} ago` : `in ${plural(count, unit as string)}`;
}

export function formatDateWithRelative(value: string | undefined | null, nowMs = Date.now()) {
    if (!value) return 'Never';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return `${momentName(date, 'short')} (${inWords(date.getTime() - nowMs)})`;
}

export function formatDurationMs(value: number | undefined | null) {
    if (!value || value <= 0) return 'Right away';
    if (value < 60_000) return `${Math.round(value / 1000)}s`;
    if (value < 3_600_000) return `${Math.round(value / 60_000)}m`;
    if (value < 86_400_000) return `${Math.round(value / 3_600_000)}h`;
    return `${Math.round(value / 86_400_000)}d`;
}

export function pollReasonLabel(value: string | undefined) {
    switch (value) {
        case 'recent_changes':
            return 'Active polling after recent changes';
        case 'idle_backoff':
            return 'Light backoff while calendars stay quiet';
        case 'idle_backoff_deep':
            return 'Deep backoff while calendars stay quiet';
        case 'error_backoff':
            return 'Retry backoff after recent errors';
        case 'first_run':
            return 'Waiting for the first poll';
        case 'manual':
            return 'Manual sync requested';
        case 'repair':
            return 'Repair scan requested';
        default:
            return 'Standard polling cadence';
    }
}

export function runTriggerLabel(value: string | undefined) {
    switch (value) {
        case 'manual':
            return 'Manual sync';
        case 'repair':
            return 'Sync and rewrite';
        case 'cron':
            return 'Background sync';
        default:
            return 'Sync run';
    }
}

export type SyncTone = 'quiet' | 'waiting' | 'busy' | 'bad' | 'good';

/** How the import is doing, in a few words and a sentence. `isWorking` is this device asking something of it now. */
export function summaryOf(status: AppleSyncStatus | null, { isWorking, nowMs }: { isWorking: boolean; nowMs?: number }): { tone: SyncTone; label: string; body: string } {
    if (!status?.configured) return { tone: 'quiet', label: 'Not connected', body: 'Connect Apple Calendar to start importing events.' };
    if (isWorking) return { tone: 'waiting', label: 'Working', body: 'Refreshing status or running a sync now.' };
    if (status.lastRun?.status === 'running') return { tone: 'busy', label: 'Sync in progress', body: 'The server is currently processing Apple calendar changes.' };
    if (status.account?.lastErrorCode === '401') {
        return { tone: 'bad', label: 'Apple password needs updating', body: status.account.lastErrorMessage || 'Apple did not accept the app-specific password.' };
    }
    if (status.lastRun?.status === 'failed' || status.account?.lastErrorMessage) {
        return { tone: 'bad', label: 'Needs attention', body: status.account?.lastErrorMessage || status.lastRun?.errorMessage || 'The most recent sync failed.' };
    }
    if (isPollingHeartbeatOverdue(status.polling, nowMs)) {
        return { tone: 'waiting', label: 'Polling overdue', body: 'The background poller has not checked in on schedule. Near-real-time sync only works while the worker or cron is running.' };
    }
    if (status.polling?.pollReason === 'error_backoff') {
        return { tone: 'waiting', label: 'Retry backoff', body: 'Polling is active, but the server is spacing checks out after recent errors.' };
    }
    return {
        tone: 'good',
        label: 'Healthy',
        body: status.polling?.pollReason?.startsWith('idle_backoff')
            ? 'Polling is healthy and backing off because Apple calendars have been quiet.'
            : 'Polling is healthy and ready to pick up new Apple changes quickly.',
    };
}
