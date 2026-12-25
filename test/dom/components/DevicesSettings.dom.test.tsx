// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_BUILD, type DeviceList, type ListedDevice } from '@family-organizer/data/session/check-in';
import { conditionOf, DevicesSettings } from '@/components/devices/DevicesSettings';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const device = (id: string, more: Partial<ListedDevice> = {}): ListedDevice => ({
    id, kind: 'browser', name: null, describedAs: 'Safari on an iPad', isThisOne: false, activatedAt: minutesAgo(9_000), lastSeenAt: minutesAgo(5), reportedAt: minutesAgo(5),
    build: CLIENT_BUILD, backend: 'instant', familyMemberId: null, unsentCount: 0, oldestUnsentAt: null, ...more,
});

let answers: Array<{ status?: number; body: unknown }>;
const request = vi.fn(async (..._args: [string, RequestInit]) => {
    const { status = 200, body } = answers.length > 1 ? answers.shift()! : answers[0]!;
    return { ok: status < 400, status, json: async () => body } as Response;
});
beforeEach(() => vi.stubGlobal('fetch', request));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

const listOf = (devices: ListedDevice[], sharedAccessUntil: string | null = null): DeviceList => ({ devices, sharedAccessUntil });
const show = (...said: Array<{ status?: number; body: unknown }>) => {
    answers = said;
    render(<DevicesSettings headers={() => ({ 'x-session-token': 'a-parent' })} nameOf={(id) => (id === 'eli' ? 'Eli' : undefined)} />);
};
const rows = () => screen.findAllByTestId('device');

describe('the household’s devices', () => {
    it('says of each what it is, when it was seen, who is on it, and what it needs', async () => {
        show({ body: listOf([
            device('a', { familyMemberId: 'eli', unsentCount: 3, oldestUnsentAt: minutesAgo(3 * 1440) }),
            device('b', { name: 'Desk', describedAs: 'Firefox on a Mac', isThisOne: true }),
            device('c', { kind: 'phone', describedAs: 'iPhone', reportedAt: null, build: null }),
        ]) });
        const [mine, ipad, phone] = await rows();
        expect(mine).toHaveTextContent('DeskThis deviceUp to dateFirefox on a Mac · In use now');
        expect(ipad).toHaveTextContent('Safari on an iPad3 changes not sent');
        expect(ipad).toHaveTextContent('Seen 5 minutes ago · Eli logged in');
        expect(ipad).toHaveTextContent('The oldest is from 3 days ago.');
        expect(phone).toHaveTextContent('Needs an update');
        expect(screen.getByText(/2 need a look/)).toBeInTheDocument();
        // The one in hand cannot be removed from itself.
        expect(within(mine!).queryByRole('button', { name: /Remove/ })).toBeNull();
        expect(request.mock.calls[0]![1].headers).toEqual({ 'x-session-token': 'a-parent' });
    });

    it('is asked before one is removed, and told what would be lost', async () => {
        show({ body: listOf([device('a', { name: 'Hall iPad', unsentCount: 1 })]) }, { body: listOf([]) });
        fireEvent.click(await screen.findByRole('button', { name: 'Remove Hall iPad' }));
        expect(request).toHaveBeenCalledTimes(1);
        const dialog = await screen.findByRole('alertdialog');
        expect(dialog).toHaveTextContent('The 1 change it has not sent will be lost.');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
        await waitFor(() => expect(screen.queryAllByTestId('device')).toEqual([]));
        expect(request.mock.calls[1]).toEqual(['/api/devices/a', expect.objectContaining({ method: 'DELETE' })]);
        expect(toast).toHaveBeenCalledWith({ title: 'Hall iPad was removed' });
    });

    it('is named, and keeps what was typed when that does not work', async () => {
        show({ body: listOf([device('a')]) }, { status: 500, body: {} }, { body: listOf([device('a', { name: 'Hall iPad' })]) });
        fireEvent.click(await screen.findByRole('button', { name: 'Rename Safari on an iPad' }));
        const field = screen.getByRole('textbox', { name: 'Name for Safari on an iPad' });
        fireEvent.change(field, { target: { value: 'Hall iPad' } });
        fireEvent.submit(field.closest('form')!);
        await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
        expect(field).toHaveValue('Hall iPad');
        fireEvent.submit(field.closest('form')!);
        expect(await screen.findByText('Hall iPad')).toBeInTheDocument();
        expect(JSON.parse(String(request.mock.calls[2]![1].body))).toEqual({ name: 'Hall iPad' });
    });

    it('sets apart what has not been seen in a month', async () => {
        show({ body: listOf([device('a'), device('b', { name: 'Old laptop', lastSeenAt: minutesAgo(40 * 1440) })]) });
        await rows();
        expect(screen.queryByText('Old laptop')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Not seen in a month (1)' }));
        expect(screen.getByText('Old laptop')).toBeInTheDocument();
    });

    it('can stop letting in what is not on the list, once asked twice', async () => {
        show({ body: listOf([device('a', { isThisOne: true })], '2027-03-26T12:00:00.000Z') }, { body: listOf([device('a', { isThisOne: true })]) });
        expect(await screen.findByTestId('shared-access')).toHaveTextContent('That ends on Friday, March 26');
        fireEvent.click(screen.getByRole('button', { name: 'End it now' }));
        fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Only these devices' }));
        await waitFor(() => expect(screen.queryByTestId('shared-access')).toBeNull());
        expect(request.mock.calls[1]).toEqual(['/api/devices/shared-access', expect.objectContaining({ method: 'DELETE' })]);
    });

    it('is not shown where the server keeps no list, and says so when it could not be loaded', async () => {
        show({ status: 503, body: { code: 'postgres_not_configured' } });
        await waitFor(() => expect(screen.queryByTestId('devices-settings')).toBeNull());
        show({ status: 500, body: {} });
        expect(await screen.findByText('The list of devices could not be loaded.')).toBeInTheDocument();
    });

    it('puts what is not sent before a missing update', () => {
        expect(conditionOf(device('a', { build: null, reportedAt: null, unsentCount: 2 }), Date.now()).label).toBe('2 changes not sent');
        expect(conditionOf(device('a', { build: CLIENT_BUILD - 1 }), Date.now()).label).toBe('Needs an update');
    });
});
