// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INSTALLATION_HEADER, type ServerSays } from '@family-organizer/data/session/check-in';
import { areWritesPaused, setWritesPaused } from '@family-organizer/data/session/freeze';
import { InstallationWatch } from '@family-organizer/data/session/watch';
import { AppNotice } from '@/components/devices/AppNotice';
import { LeftoverChanges } from '@/components/devices/LeftoverChanges';
import { deviceJournal } from '@/lib/device-journal';

const { restartApp } = vi.hoisted(() => ({ restartApp: vi.fn(async () => undefined) }));
vi.mock('@/lib/check-in-client', async (original) => ({ ...(await original<typeof import('@/lib/check-in-client')>()), restartApp }));

// The app listens to every answer from its server, from the first page on. This is the network under that.
const header = { value: 'instant/1/0/open' };
const network = vi.fn(async () => ({ headers: new Headers({ [INSTALLATION_HEADER]: header.value }) }) as Response);
window.fetch = network as typeof fetch;

type Says = Partial<Extract<ServerSays, { installationId: string }>>;
const says = (more: Says = {}) => ({ backend: 'instant', installationId: 'x', dataGeneration: 1, writesFrozen: false, minClientBuild: 0, powersyncUrl: '/powersync', ...more });

let answer: { status: number; body: unknown } | null;
const send = vi.fn(async (_report: unknown) => {
    if (!answer) throw new TypeError('Failed to fetch');
    const { status, body } = answer;
    return { status, json: async () => body };
});
const newWatch = () => new InstallationWatch({ running: { build: 3, backend: 'instant', dataGeneration: null }, report: async () => ({ familyMemberId: 'eli', unsentCount: 2, oldestUnsentAt: null }), send });
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const aMinute = () => act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') });
    answer = { status: 200, body: says() };
    window.sessionStorage.clear();
    window.localStorage.clear();
});
afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    setWritesPaused(false);
});

describe('what the app does about what the server says', () => {
    it('says nothing while all is well, and tells the server how it is every minute', async () => {
        render(<AppNotice watch={newWatch()} />);
        await settle();
        expect(document.body).toHaveTextContent(/^$/);
        expect(send).toHaveBeenLastCalledWith({ build: 3, backend: 'instant', familyMemberId: 'eli', unsentCount: 2, oldestUnsentAt: null });
        await aMinute();
        expect(send).toHaveBeenCalledTimes(2);
    });

    it('stops changes while they are paused, says so, and lets them go on by itself', async () => {
        render(<AppNotice watch={newWatch()} />);
        answer = { status: 200, body: says({ writesFrozen: true }) };
        await aMinute();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('Changes are paused while Family Organizer is being moved.');
        expect(areWritesPaused()).toBe(true);
        // Losing the server does not end the pause.
        answer = null;
        await aMinute();
        expect(areWritesPaused()).toBe(true);
        answer = { status: 200, body: says() };
        await aMinute();
        expect(screen.queryByTestId('app-notice')).toBeNull();
        expect(areWritesPaused()).toBe(false);
        expect(restartApp).not.toHaveBeenCalled();
    });

    it('starts afresh once when the family has moved, and changes nothing where it was', async () => {
        answer = { status: 200, body: says({ backend: 'powersync', dataGeneration: 2 }) };
        const { unmount } = render(<AppNotice watch={newWatch()} />);
        await settle();
        expect(restartApp).toHaveBeenCalledTimes(1);
        expect(areWritesPaused()).toBe(true);
        unmount();

        // The page came back the same: it is not reloaded over and over, and a person can do it.
        render(<AppNotice watch={newWatch()} />);
        await aMinute();
        expect(restartApp).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
        expect(restartApp).toHaveBeenCalledTimes(2);
    });

    it('stops changes in a page that is too old as well', async () => {
        answer = { status: 200, body: says({ minClientBuild: 4, writesFrozen: true }) };
        render(<AppNotice watch={newWatch()} />);
        await settle();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('There is a new version of Family Organizer.');
        expect(areWritesPaused()).toBe(true);
    });

    it('does not reload under someone who is typing, until they stop', async () => {
        answer = { status: 200, body: says({ minClientBuild: 4 }) };
        render(<><AppNotice watch={newWatch()} /><input aria-label="Title" /></>);
        const field = screen.getByLabelText('Title');
        field.focus();
        fireEvent.keyDown(field, { key: 'D' });
        await settle();
        expect(screen.getByTestId('app-notice')).toHaveTextContent('There is a new version of Family Organizer.');
        await aMinute();
        expect(restartApp).not.toHaveBeenCalled();
        field.blur();
        await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
        expect(restartApp).toHaveBeenCalledTimes(1);
    });

    it('puts a page in the way on a device that is no longer let in', async () => {
        answer = { status: 401, body: { code: 'device_removed' } };
        const removed = vi.fn();
        render(<AppNotice watch={newWatch()} onRemoved={removed} />);
        await settle();
        expect(screen.getByRole('alertdialog')).toHaveTextContent('This device was removed');
        expect(screen.getByRole('link', { name: 'Enter the key' })).toHaveAttribute('href', '/activate');
        expect(removed).toHaveBeenCalledTimes(1);
        // Let in again, as with the key in another tab.
        answer = { status: 200, body: says() };
        await aMinute();
        expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    it('carries on with a server that has no such route', async () => {
        answer = { status: 404, body: {} };
        render(<AppNotice watch={newWatch()} />);
        await settle();
        expect(document.body).toHaveTextContent(/^$/);
    });

    it('asks at once when any answer from the server says something new', async () => {
        render(<AppNotice watch={newWatch()} />);
        await settle();
        await window.fetch('/api/one');
        await window.fetch('/api/two');
        expect(send).toHaveBeenCalledTimes(1);
        header.value = 'instant/1/0/frozen';
        await window.fetch('/api/three');
        await settle();
        expect(send).toHaveBeenCalledTimes(2);
        expect(network).toHaveBeenCalledTimes(3);
    });
});

describe('changes that never reached the family', () => {
    it('are shown so they can be made again, and forgotten only once they have been seen', () => {
        const line = (id: string, state: 'kept' | 'refused') => deviceJournal.write({ id, at: '2026-12-25T15:12:00.000Z', by: 'eli', what: `Completed “${id}”`, state });
        line('Dishes', 'refused');
        line('Laundry', 'kept');
        const nameOf = () => 'Eli';
        // On InstantDB the other is still on its way.
        const { unmount } = render(<LeftoverChanges onInstant nameOf={nameOf} />);
        expect(screen.getByTestId('leftover-changes')).toHaveTextContent('A change made on this device may not have been saved.');
        unmount();

        render(<LeftoverChanges onInstant={false} nameOf={nameOf} />);
        expect(screen.getByTestId('leftover-changes')).toHaveTextContent('2 changes made on this device');
        expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Show' }));
        expect(screen.getByText('Completed “Dishes”').parentElement).toHaveTextContent(/Eli · Friday, December 25/);
        fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
        expect(screen.queryByTestId('leftover-changes')).toBeNull();
        expect(deviceJournal.lines()).toEqual([]);
    });
});
