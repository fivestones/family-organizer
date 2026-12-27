// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/powersync/session-token', () => ({ sessionHeaders: () => ({}) }));

import AppleCalendarSyncSettings from '@/components/sync/settings/AppleCalendarSyncSettings';

// What a parent is told when Apple refuses the password, or one calendar of several cannot be read.

const NOON = '2026-03-10T12:00:00.000Z';
const LATER = '2026-03-10T12:05:00.000Z';
let status: any;
let ran: any;

beforeEach(() => {
    status = {
        configured: true,
        serverNow: NOON,
        account: { id: 'account', username: 'dana@example.com', lastAttemptedSyncAt: NOON, lastSuccessfulSyncAt: NOON },
        calendars: [{ id: 'a', remoteCalendarId: 'home', displayName: 'Home', isEnabled: true }],
        lastRun: { status: 'success', finishedAt: NOON, trigger: 'cron' },
        polling: { lastSuccessfulPollAt: NOON, nextPollAt: LATER, nextPollInMs: 300_000, pollIntervalMs: 300_000, pollReason: 'recent_changes' },
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('/run') ? ran : status), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    vi.spyOn(Date, 'now').mockReturnValue(new Date(NOON).getTime());
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('the Apple calendar settings', () => {
    it('say that the password needs updating when Apple does not accept it, once', async () => {
        const message = 'Apple did not accept the app-specific password. Make a new one in your Apple account and enter it here.';
        Object.assign(status.account, { lastErrorAt: NOON, lastErrorCode: '401', lastErrorMessage: message });
        status.lastRun = { status: 'failed', finishedAt: NOON, trigger: 'cron', errorMessage: message };
        render(<AppleCalendarSyncSettings />);

        expect(await screen.findByText('Apple password needs updating')).toBeInTheDocument();
        expect(screen.getAllByText(message)).toHaveLength(1);
    });

    it('name a calendar that could not be read, and do not call the run a success', async () => {
        const message = '"Club" could not be imported: it is no longer in the Apple account.';
        ran = { skipped: false, status: 'partial', errorCode: '404', errorMessage: message, finishedAt: LATER, eventsCreated: 2, eventsUpdated: 0, eventsMarkedDeleted: 0 };
        const user = userEvent.setup();
        render(<AppleCalendarSyncSettings />);
        await screen.findByText('Healthy');

        await user.click(screen.getByRole('button', { name: 'Sync Now' }));
        await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: `2 created, 0 updated, 0 removed. ${message}`, variant: 'destructive' })));
        expect(await screen.findByText('Needs attention')).toBeInTheDocument();
        expect(screen.getAllByText(message)).toHaveLength(1);
        expect(screen.getByText('Finished, but not for every calendar')).toBeInTheDocument();
    });

    it('save which calendars to import as each is checked, and go back to what was saved if that fails', async () => {
        status.calendars.push({ id: 'b', remoteCalendarId: 'work', displayName: 'Work', isEnabled: false });
        const saved: unknown[] = [];
        let refuses = false;
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (!url.endsWith('/settings')) return new Response(JSON.stringify(status), { status: 200 });
            if (refuses) return new Response(JSON.stringify({ error: 'No' }), { status: 500 });
            const { selectedCalendarIds } = JSON.parse(String(init!.body));
            saved.push(selectedCalendarIds);
            status = { ...status, calendars: status.calendars.map((calendar: any) => ({ ...calendar, isEnabled: selectedCalendarIds.includes(calendar.remoteCalendarId) })) };
            return new Response('{}', { status: 200 });
        }));
        const user = userEvent.setup();
        render(<AppleCalendarSyncSettings />);
        const work = () => screen.getByRole('checkbox', { name: 'Work' });
        await screen.findByRole('checkbox', { name: 'Work' });

        await user.click(work());
        await waitFor(() => expect(saved).toEqual([['home', 'work']]));
        expect(await screen.findByText('Saved')).toBeInTheDocument();
        expect(work()).toBeChecked();

        refuses = true;
        await user.click(work());
        await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not save calendars' })));
        expect(work()).toBeChecked();
        expect(screen.getByText('Saved')).toBeInTheDocument();
    });
});
