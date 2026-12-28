// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import FamilyMembersList from '@/components/sync/family/FamilyMembersList';
import { Toaster } from '@/components/sync/Toaster';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { openSession } from '@/test/utils/signed-in';

// The family in Settings, over a real local database. What the server answers is stood in for.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, SAM] = [1, 2, 3].map(uuid);
const dana: Principal = { type: 'parent', familyMemberId: DANA };

let device: TestDevice;
beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, hasPointerCapture: () => false, releasePointerCapture: () => undefined });
    device = await openScreenDevice(dana);
    await device.receive('family_members', [
        { id: DANA, name: 'Dana', role: 'parent', sort_order: 0, show_on_login: 1, has_pin: 1 },
        { id: ELI, name: 'Eli', role: 'child', sort_order: 1, show_on_login: 1, has_pin: 0 },
    ]);
});
afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await device.close();
});

async function edit(name: string) {
    const { SignedIn } = openSession(device, dana);
    render(<SignedIn><FamilyMembersList alwaysEditMode /><Toaster /></SignedIn>);
    const user = userEvent.setup();
    await user.click((await screen.findAllByText(name))[0]!);
    await screen.findByRole('heading', { name: `Edit ${name}` });
    return user;
}

describe('the family in Settings', () => {
    it('keeps the only parent a parent, and says why', async () => {
        await edit('Dana');
        expect(screen.getByRole('radio', { name: 'Child' })).toBeDisabled();
        expect(screen.getByText(/A family needs a parent/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Delete Member' })).toBeNull();

        await device.receive('family_members', [{ id: SAM, name: 'Sam', role: 'parent', sort_order: 2, show_on_login: 1, has_pin: 0 }]);
        await waitFor(() => expect(screen.getByRole('radio', { name: 'Child' })).toBeEnabled());
        expect(screen.getByRole('button', { name: 'Delete Member' })).toBeInTheDocument();
    });

    it('saves nothing with a PIN that is too short', async () => {
        const user = await edit('Eli');
        await user.type(screen.getByLabelText('New PIN'), '12');
        await user.click(screen.getByRole('button', { name: 'Save Member' }));
        expect(await screen.findByText('A PIN has 4 to 6 digits.')).toBeInTheDocument();
        expect(await device.takeUploads()).toEqual([]);
        expect(screen.getByLabelText('New PIN')).toHaveValue('12');
    });

    it('offers to log someone out of every device, and a parent themself out of the others', async () => {
        await edit('Eli');
        expect(screen.getByRole('button', { name: 'Log Out Everywhere' })).toBeEnabled();
        cleanup();
        await edit('Dana');
        expect(screen.getByRole('button', { name: 'Log Out Everywhere Else' })).toBeEnabled();
    });
});
