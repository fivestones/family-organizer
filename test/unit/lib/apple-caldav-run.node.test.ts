import { beforeEach, describe, expect, it, vi } from 'vitest';

// The app on InstantDB: a run of the calendar import when one calendar, or the password, is refused. What the app
// on Postgres does is in test/integration/server/calendar-sync.node.test.ts; the two are to agree.

const mocks = vi.hoisted(() => ({ calendars: [] as any[], fails: {} as Record<string, unknown>, asked: [] as string[], runs: [] as any[], accounts: [] as any[], saved: [] as any[] }));

vi.mock('@/lib/apple-caldav/crypto', () => ({ decryptCalendarCredential: () => 'password', encryptCalendarCredential: () => 'secret' }));
vi.mock('@/lib/apple-caldav/client', () => ({
    discoverAppleCalendars: async () => ({ principalUrl: '', calendarHomeUrl: 'https://caldav.example/', calendars: [] }),
    fetchCalendarCollectionMetadata: async () => null,
    fetchCalendarEvents: async ({ calendarUrl }: { calendarUrl: string }) => {
        mocks.asked.push(calendarUrl);
        if (mocks.fails[calendarUrl]) throw mocks.fails[calendarUrl];
        return { mode: 'full', events: [], deletedHrefs: [], nextSyncToken: 't2' };
    },
}));
vi.mock('@/lib/apple-caldav/repository', () => ({
    getCalendarSyncAccount: async () => ({ id: 'account', status: 'active', username: 'dana@example.com', passwordCiphertext: 'x', appleCalendarHomeUrl: 'https://caldav.example/', lastSuccessfulSyncAt: '2026-01-01T00:00:00.000Z' }),
    listCalendarSyncAccounts: async () => [],
    listCalendarSyncCalendars: async () => mocks.calendars,
    listRecentSyncRuns: async () => [],
    acquireCalendarSyncLock: async () => ({ acquired: true, lockId: 'lock' }),
    releaseCalendarSyncLock: async () => undefined,
    createSyncRun: async () => 'run',
    updateSyncRun: async (_id: string, patch: any) => void mocks.runs.push(patch),
    upsertCalendarSyncAccount: async (account: any) => void mocks.accounts.push(account),
    replaceCalendarSyncCalendars: async (_id: string, calendars: any[]) => void mocks.saved.push(calendars),
    upsertImportedCalendarItems: async () => ({ eventsCreated: 1, eventsUpdated: 0, eventsUnchanged: 0, eventsCancelled: 0, eventsMarkedDeleted: 0 }),
    markImportedCalendarItemsDeletedByRemoteUrls: async () => ({ eventsMarkedDeleted: 0 }),
}));

import { runAppleCalendarSync } from '@/lib/apple-caldav/sync';

const calendar = (name: string) => ({ remoteCalendarId: name.toLowerCase(), displayName: name, remoteUrl: `https://caldav.example/${name.toLowerCase()}/`, isEnabled: true, lastSeenAt: new Date().toISOString(), lastSuccessfulSyncAt: '' });
const answered = (status: number) => Object.assign(new Error(`CalDAV request failed (${status})`), { status });

beforeEach(() => {
    Object.assign(mocks, { calendars: ['Club', 'Home', 'Work'].map(calendar), fails: {}, asked: [], runs: [], accounts: [], saved: [] });
});

describe('a calendar the live app cannot read', () => {
    it('is named, with its code, and the others are brought in', async () => {
        mocks.fails = { 'https://caldav.example/club/': answered(404) };
        const message = '"Club" could not be imported: it is no longer in the Apple account.';
        expect(await runAppleCalendarSync({ accountId: 'account', trigger: 'manual' })).toMatchObject({ status: 'partial', eventsCreated: 2, errorCode: '404', errorMessage: message });
        expect(mocks.runs.at(-1)).toMatchObject({ status: 'partial', errorCode: '404', errorMessage: message });
        // The account keeps the time of the last run that read them all.
        expect(mocks.accounts.at(-1)).toMatchObject({ lastErrorCode: '404', lastErrorMessage: message, lastSuccessfulSyncAt: '2026-01-01T00:00:00.000Z' });
        expect(mocks.saved.at(-1).map((row: any) => [row.remoteCalendarId, Boolean(row.lastSuccessfulSyncAt)])).toEqual([['club', false], ['home', true], ['work', true]]);
    });

    it('stops the run when the password is refused, and says so', async () => {
        mocks.fails = { 'https://caldav.example/club/': answered(401) };
        await expect(runAppleCalendarSync({ accountId: 'account', trigger: 'manual' })).rejects.toThrow('Apple did not accept the app-specific password');
        expect(mocks.asked).toHaveLength(1);
        expect(mocks.runs.at(-1)).toMatchObject({ status: 'failed', errorCode: '401' });
        expect(mocks.accounts.at(-1)).toMatchObject({ lastErrorCode: '401' });
    });

    it('leaves nothing behind once every one of them has been read', async () => {
        expect(await runAppleCalendarSync({ accountId: 'account', trigger: 'manual' })).toMatchObject({ status: 'success', errorMessage: '' });
        expect(mocks.runs.at(-1)).not.toHaveProperty('errorMessage');
        expect(mocks.accounts.at(-1)).toMatchObject({ lastErrorCode: '', lastErrorMessage: '', lastErrorAt: '' });
    });
});
