// @vitest-environment jsdom

import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { LOGIN_IDLE_MS, SHARED } from '@family-organizer/data/session/login-rule';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { CheckingOffStrip } from '@/components/sync/auth/CheckingOffStrip';
import { LogInFirst } from '@/components/sync/auth/LogInFirst';
import { UserMenu } from '@/components/sync/auth/UserMenu';
import { ParentOnly } from '@/components/sync/ParentOnly';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { openSession, openSharedSession } from '@/test/utils/signed-in';

// Who is checking off chores, on a kitchen tablet nobody is logged in on, over a real local database: part of the
// Brennan family, with a baby who is left off the login screen.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [MAIREAD, PATRICK, NAOMI, MARY_KATE, MARY_ROSE, BABY] = [1, 2, 3, 4, 5, 6].map(uuid);
const ORDER = ['Mairead', 'Patrick', 'Naomi', 'Mary Kate', 'Mary Rose'];
const naomi: Principal = { type: 'kid', familyMemberId: NAOMI };
const mairead: Principal = { type: 'parent', familyMemberId: MAIREAD };

let device: TestDevice;
async function openAs(principal: Principal) {
    device = await openScreenDevice(principal);
    const people: Array<[string, string, string, Record<string, unknown>]> = [
        [MAIREAD, 'Mairead', 'parent', { has_pin: 1 }],
        [PATRICK, 'Patrick', 'child', {}],
        [NAOMI, 'Naomi', 'child', { has_pin: 1 }],
        [MARY_KATE, 'Mary Kate', 'child', {}],
        [MARY_ROSE, 'Mary Rose', 'child', {}],
        [BABY, 'Orla', 'child', { show_on_login: 0 }],
    ];
    await device.receive('family_members', people.map(([id, name, role, more], index) => ({ id, name, role, sort_order: index, show_on_login: 1, has_pin: 0, ...more })));
    return device;
}
beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false, releasePointerCapture: () => undefined });
});
afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await device.close();
});

const strip = () => screen.findByTestId('checking-off');
/** The strip, once the family has been read and the names are on it. */
const stripWithNames = async () => {
    const row = await strip();
    await waitFor(() => expect(chips(row)).toHaveLength(ORDER.length));
    return row;
};
const chips = (within_: HTMLElement) => within(within_).queryAllByRole('button').filter((button) => button.hasAttribute('data-member-id'));
const pressed = (within_: HTMLElement) => chips(within_).filter((chip) => chip.getAttribute('aria-pressed') === 'true').map((chip) => chip.getAttribute('data-member-id'));

/** A chore of Patrick's, which says who checked it off. */
function Chore({ ownerId = PATRICK }: { ownerId?: string }) {
    const { askWho } = useCheckingOff();
    const [by, setBy] = useState<string[]>([]);
    return (
        <li>
            <button onClick={async () => { const who = await askWho({ title: 'Feed the dog', ownerId }); setBy((before) => [...before, who?.name ?? 'nobody']); }}>Feed the dog</button>
            <output>{by.join(', ')}</output>
        </li>
    );
}
const tapChore = () => fireEvent.click(screen.getByRole('button', { name: 'Feed the dog' }));
const checkedOffBy = () => screen.getByRole('status').textContent;

describe('the names above the day’s chores', () => {
    it('are everyone on the login screen, in the family’s order, and stay put when one is picked', async () => {
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><CheckingOffStrip /></SignedIn>);
        const row = await strip();
        expect(row.textContent).toContain('Who’s checking off chores?');
        const names = () => chips(row).map((chip) => chip.textContent!.replace(/^./, ''));
        expect(names()).toEqual(ORDER);

        fireEvent.click(within(row).getByRole('button', { name: /Naomi/ }));
        expect(row.textContent).toContain('Naomi is checking off chores');
        expect(names()).toEqual(ORDER);
        expect(pressed(row)).toEqual([NAOMI]);

        fireEvent.click(within(row).getByRole('button', { name: /Mary Rose/ }));
        expect(row.textContent).toContain('Mary Rose is checking off chores');
        expect(pressed(row)).toEqual([MARY_ROSE]);
        fireEvent.click(within(row).getByRole('button', { name: 'Done' }));
        expect(row.textContent).toContain('Who’s checking off chores?');
        expect(manager.pick.mock.calls).toEqual([[NAOMI], [MARY_ROSE], [null]]);
        expect(manager.signIn).not.toHaveBeenCalled();
    });

    it('stay for someone who logged in without being remembered, and hand over from them', async () => {
        const { manager, SignedIn } = openSession(await openAs(naomi), naomi, { restsOn: SHARED, idleMs: LOGIN_IDLE_MS });
        render(<SignedIn><CheckingOffStrip><button>My chores</button></CheckingOffStrip></SignedIn>);
        const row = await stripWithNames();
        expect(row.textContent).toContain('Naomi is logged in');
        expect(within(row).getByRole('button', { name: 'My chores' })).toBeTruthy();
        expect(pressed(row)).toEqual([NAOMI]);
        fireEvent.click(within(row).getByRole('button', { name: /Naomi/ }));
        expect(manager.handOver).not.toHaveBeenCalled();
        fireEvent.click(within(row).getByRole('button', { name: /Patrick/ }));
        expect(manager.handOver.mock.calls).toEqual([[PATRICK]]);
        fireEvent.click(within(row).getByRole('button', { name: 'Log out' }));
        expect(manager.signOut).toHaveBeenCalledOnce();
    });

    it('are not shown on someone’s own device, nor to a parent who stepped in on a child’s', async () => {
        const own = openSession(await openAs(naomi), naomi);
        render(<own.SignedIn><CheckingOffStrip /></own.SignedIn>);
        expect((await strip()).textContent).toBe('Logged in as Naomi');
        cleanup();
        await device.close();

        const stepped = openSession(await openAs(mairead), mairead, { restsOn: naomi, idleMs: LOGIN_IDLE_MS });
        render(<stepped.SignedIn><CheckingOffStrip /></stepped.SignedIn>);
        const row = await strip();
        expect(row.textContent).toBe('Mairead is logged inLog out');
    });

    it('are not there before there is a family', async () => {
        device = await openScreenDevice(SHARED);
        const { SignedIn } = openSharedSession(device);
        render(<SignedIn><CheckingOffStrip /><p>the day</p></SignedIn>);
        await screen.findByText('the day');
        expect(screen.queryByTestId('checking-off')).toBeNull();
    });
});

describe('a chore tapped with nobody picked', () => {
    it('asks who, with its own person outlined, and goes on with the one picked, who stays picked', async () => {
        const { SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><CheckingOffStrip /><Chore /></SignedIn>);
        await strip();
        tapChore();
        const asking = await screen.findByTestId('ask-who');
        expect(asking.textContent).toContain('Who’s checking this off?');
        expect(asking.textContent).toContain('Feed the dog is Patrick’s chore.');
        expect(chips(asking).map((chip) => chip.dataset.memberId)).toEqual([MAIREAD, PATRICK, NAOMI, MARY_KATE, MARY_ROSE]);
        expect(chips(asking).filter((chip) => chip.dataset.owner).map((chip) => chip.dataset.memberId)).toEqual([PATRICK]);
        expect(checkedOffBy()).toBe('');

        fireEvent.click(within(asking).getByRole('button', { name: /Naomi/ }));
        await waitFor(() => expect(checkedOffBy()).toBe('Naomi'));
        await waitFor(() => expect(screen.queryByTestId('ask-who')).toBeNull());
        expect(pressed(await strip())).toEqual([NAOMI]);
        // The next one asks nothing.
        tapChore();
        await waitFor(() => expect(checkedOffBy()).toBe('Naomi, Naomi'));
        expect(screen.queryByTestId('ask-who')).toBeNull();
    });

    it('checks nothing off when the names are closed, by Escape or by tapping it again', async () => {
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><CheckingOffStrip /><Chore /></SignedIn>);
        await strip();
        tapChore();
        fireEvent.keyDown(await screen.findByTestId('ask-who'), { key: 'Escape' });
        await waitFor(() => expect(checkedOffBy()).toBe('nobody'));
        tapChore();
        await screen.findByTestId('ask-who');
        tapChore();
        await waitFor(() => expect(checkedOffBy()).toBe('nobody, nobody, nobody'));
        await waitFor(() => expect(screen.queryByTestId('ask-who')).toBeNull());
        expect(manager.pick).not.toHaveBeenCalled();
    });

    it('is whoever is logged in, without asking', async () => {
        const { SignedIn } = openSession(await openAs(naomi), naomi);
        render(<SignedIn><CheckingOffStrip /><Chore /></SignedIn>);
        await strip();
        tapChore();
        await waitFor(() => expect(checkedOffBy()).toBe('Naomi'));
    });
});

describe('the person button', () => {
    const openMenu = async () => userEvent.setup().click(await screen.findByTestId('person-button'));

    it('has the names with nobody logged in, then logging in as whoever is picked', async () => {
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><UserMenu /></SignedIn>);
        await openMenu();
        const menu = await screen.findByRole('menu');
        expect(menu.textContent).toContain('Shared screenNobody is logged in');
        expect(within(menu).queryByText('Done checking off')).toBeNull();
        expect(within(menu).getAllByRole('menuitemradio').map((item) => item.dataset.memberId)).toEqual([MAIREAD, PATRICK, NAOMI, MARY_KATE, MARY_ROSE]);
        await userEvent.setup().click(within(menu).getByRole('menuitemradio', { name: /Naomi/ }));
        expect(manager.pick).toHaveBeenCalledWith(NAOMI);
        const button = screen.getByTestId('person-button');
        expect([button.dataset.markerName, button.dataset.memberName]).toEqual(['Naomi', '']);

        await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
        await openMenu();
        const again = await screen.findByRole('menu');
        expect(within(again).getByRole('menuitemradio', { name: /Naomi/ }).getAttribute('aria-checked')).toBe('true');
        expect(within(again).getByText('Done checking off')).toBeTruthy();
        await userEvent.setup().click(within(again).getByText('Log in as Naomi'));
        expect((await screen.findByRole('dialog')).textContent).toContain('Log in as Naomi');
    });

    it('says when a login ends by itself, for a child as for a parent, and not on their own device', async () => {
        const passing = openSession(await openAs(naomi), naomi, { restsOn: SHARED, idleMs: LOGIN_IDLE_MS });
        render(<passing.SignedIn><UserMenu /></passing.SignedIn>);
        await openMenu();
        expect((await screen.findByRole('menu')).textContent).toContain('Auto-expires after 15 min idle');
        cleanup();
        await device.close();
        const own = openSession(await openAs(naomi), naomi);
        render(<own.SignedIn><UserMenu /></own.SignedIn>);
        await openMenu();
        expect((await screen.findByRole('menu')).textContent).not.toContain('Auto-expires');
    });
});

describe('something that needs a login', () => {
    function Discuss({ then }: { then?: () => void }) {
        const { askToLogIn } = useCheckingOff();
        return <button onClick={() => askToLogIn({ why: 'discuss this', then })}>Discuss this</button>;
    }
    const remember = () => screen.getByRole('checkbox', { name: 'Remember me on this device' });

    it('asks whoever is picked, by name, for their PIN, and goes on once they are in', async () => {
        const then = vi.fn();
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><CheckingOffStrip /><Discuss then={then} /></SignedIn>);
        fireEvent.click(within(await strip()).getByRole('button', { name: /Naomi/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Discuss this' }));
        const dialog = await screen.findByRole('dialog', { name: 'Naomi, log in to discuss this' });
        expect(dialog.textContent).toContain('Leave this off on a device you share.');
        expect(remember().getAttribute('aria-checked')).toBe('false');
        expect(within(dialog).getByTestId<HTMLButtonElement>('pin-submit').disabled).toBe(true);
        fireEvent.change(within(dialog).getByTestId('pin-input'), { target: { value: '1357' } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Continue as Naomi' }));
        await waitFor(() => expect(then).toHaveBeenCalledOnce());
        expect(manager.signIn.mock.calls).toEqual([[{ familyMemberId: NAOMI, pin: '1357', remember: false }]]);
    });

    it('takes one tap from someone with no PIN, who may be someone else, and remembers them if asked', async () => {
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        render(<SignedIn><CheckingOffStrip /><Discuss /></SignedIn>);
        fireEvent.click(within(await strip()).getByRole('button', { name: /Naomi/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Discuss this' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Not Naomi?' }));
        const dialog = screen.getByRole('dialog', { name: 'Who are you?' });
        // The baby isn't offered here either.
        expect(within(dialog).getAllByTestId('person-option').map((option) => option.dataset.memberId)).toEqual([MAIREAD, PATRICK, NAOMI, MARY_KATE, MARY_ROSE]);
        fireEvent.click(within(dialog).getAllByTestId('person-option')[1]);
        expect(within(dialog).queryByTestId('pin-input')).toBeNull();
        fireEvent.click(remember());
        fireEvent.click(within(dialog).getByTestId('pin-submit'));
        await waitFor(() => expect(manager.signIn.mock.calls).toEqual([[{ familyMemberId: PATRICK, pin: null, remember: true }]]));
    });

    it('goes on with nothing after a wrong PIN, and asks for it again', async () => {
        const then = vi.fn();
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        manager.signIn.mockRejectedValueOnce(new Error('No'));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(<SignedIn><CheckingOffStrip /><Discuss then={then} /></SignedIn>);
        fireEvent.click(within(await strip()).getByRole('button', { name: /Naomi/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Discuss this' }));
        fireEvent.change(await screen.findByTestId('pin-input'), { target: { value: '0000' } });
        fireEvent.click(screen.getByTestId('pin-submit'));
        await waitFor(() => expect(manager.signIn).toHaveBeenCalledOnce());
        await waitFor(() => expect((screen.getByTestId('pin-input') as HTMLInputElement).value).toBe(''));
        expect(screen.getByRole('dialog', { name: /^Naomi, log in/ })).toBeInTheDocument();
        expect(then).not.toHaveBeenCalled();
    });

    it('leaves the box checked for the person whose device it is', async () => {
        const { SignedIn } = openSession(await openAs(mairead), mairead, { restsOn: naomi, idleMs: LOGIN_IDLE_MS });
        render(<SignedIn><UserMenu /></SignedIn>);
        await userEvent.setup().click(await screen.findByTestId('person-button'));
        await userEvent.setup().click(await screen.findByTestId('switch-user'));
        const dialog = await screen.findByRole('dialog', { name: 'Who are you?' });
        fireEvent.click(within(dialog).getAllByTestId('person-option')[2]);
        expect(remember().getAttribute('aria-checked')).toBe('true');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
        fireEvent.click(within(dialog).getAllByTestId('person-option')[1]);
        expect(remember().getAttribute('aria-checked')).toBe('false');
    });

    it('is a page of someone’s own, or a parent’s, which asks as it opens', async () => {
        const { manager, SignedIn } = openSharedSession(await openAs(SHARED));
        manager.pick(NAOMI);
        render(<SignedIn><LogInFirst title="Messages" why="see your messages"><p>the inbox</p></LogInFirst></SignedIn>);
        await screen.findByRole('dialog', { name: 'Naomi, log in to see your messages' });
        expect(screen.queryByText('the inbox')).toBeNull();
        expect(screen.getByTestId('log-in-first').textContent).toContain('Log in to see your messages.');
        cleanup();

        // Naomi could not see a parent's page, so it doesn't ask for her. A parent who is picked, it does.
        render(<SignedIn><ParentOnly><p>the allowances</p></ParentOnly></SignedIn>);
        await screen.findByRole('dialog', { name: 'Who are you?' });
        cleanup();
        manager.pick(MAIREAD);
        render(<SignedIn><ParentOnly><p>the allowances</p></ParentOnly></SignedIn>);
        await screen.findByRole('dialog', { name: 'Mairead, log in to open this page' });
        expect(screen.queryByText('the allowances')).toBeNull();
    });
});
