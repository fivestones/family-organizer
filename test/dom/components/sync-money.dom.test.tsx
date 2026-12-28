// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinanceRequest } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';

// The Money page of the app on PowerSync, over a real local database. What the server does is stood in for: it takes
// the request, and the test delivers the rows it would have written.

const DANA = '00000000-0000-4000-8000-000000000001';
const ELI = '00000000-0000-4000-8000-000000000002';
const SPEND = '00000000-0000-4000-8000-000000000011';
const SAVE = '00000000-0000-4000-8000-000000000012';
const CLOTHES = '00000000-0000-4000-8000-000000000013';

/** Whoever is logged in. */
const who = vi.hoisted(() => ({ isParent: true }));
vi.mock('@/components/sync/session', () => ({ useIsParent: () => who.isParent, useCurrentMember: () => (who.isParent ? { id: DANA, name: 'Dana', role: 'parent' } : { id: ELI, name: 'Eli', role: 'child' }) }));
// The payday card reads the whole chore board, and has tests of its own.
vi.mock('@/components/sync/money/PaydaySettings', () => ({ PaydaySettings: () => null }));

import MemberAllowanceDetail from '@/components/sync/money/MemberAllowanceDetail';
import TransactionHistoryView from '@/components/sync/money/TransactionHistoryView';
import { WithdrawalsNotice } from '@/components/sync/money/Withdrawals';
import CurrencySettings from '@/components/sync/settings/CurrencySettings';

let device: TestDevice;
let asked: FinanceRequest[];
let answerId = 0;

beforeEach(async () => {
    // What a browser has and jsdom does not, for Radix's lists and cmdk's.
    Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false, setPointerCapture: () => undefined, releasePointerCapture: () => undefined });
    globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
    who.isParent = true;
    asked = [];
    device = await openScreenDevice(
        { type: 'parent', familyMemberId: DANA },
        {
            server: async (path, init) => {
                if (path !== '/api/finance/mutations') return { status: 503, body: { error: 'No rates here' } };
                const request = init.body as FinanceRequest;
                if (request.operation === 'reconcile') return { status: 200, body: { result: { fixedEnvelopeIds: [], unverifiableEnvelopeIds: [] } } };
                asked.push(request);
                return { status: 200, body: { result: `row-${++answerId}` } };
            },
        }
    );
    await device.receive('family_members', [
        { id: DANA, name: 'Dana', role: 'parent', sort_order: 0 },
        { id: ELI, name: 'Eli', role: 'child', sort_order: 1, default_envelope_id: SPEND },
    ]);
    await device.receive('allowance_envelopes', [
        { id: SPEND, family_member_id: ELI, name: 'Spend' },
        { id: SAVE, family_member_id: ELI, name: 'Save' },
        { id: CLOTHES, family_member_id: ELI, name: 'Clothes' },
    ]);
});
afterEach(async () => {
    cleanup();
    await device.close();
    vi.restoreAllMocks();
});

const balance = (envelope: string, currency: string, amount: number) => device.receive('envelope_balances', [{ id: `${envelope}|${currency}`, envelope_id: envelope, currency, amount }]);
const entry = (id: string, envelope: string, currency: string, amount: number) => device.receive('allowance_transactions', [{ id, envelope_id: envelope, transaction_type: 'deposit', currency, amount, created_at: '2026-10-01T00:00:00.000Z' }]);
/** What a device set to a place would say of itself. */
const setTo = (locale: string) => {
    const real = Intl.NumberFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.NumberFormat) {
        return { ...real.call(this), locale };
    });
};

async function openPage() {
    render(<MemberAllowanceDetail memberId={ELI} allFamilyMembers={[{ id: DANA, name: 'Dana' }, { id: ELI, name: 'Eli' }]} unitDefinitions={[]} />);
    // A second is not enough for the whole page when every other test runs beside this one.
    await screen.findByRole('button', { name: 'Transfer funds from Spend envelope' }, { timeout: 8_000 });
    return userEvent.setup();
}
type User = Awaited<ReturnType<typeof openPage>>;
const pick = async (user: User, label: string, option: RegExp | string) => {
    await user.click(screen.getByLabelText(label));
    await user.click(await screen.findByRole('option', { name: option }));
};
const reason = (dialog: HTMLElement) => within(dialog).getByTestId('why-not').textContent;

describe('the deposit form', () => {
    it.each([
        ['en-GB', 'GBP (British Pound)'],
        ['en-AU', 'AUD (Australian Dollar)'],
        ['en-US', 'USD (US Dollar)'],
    ])('starts from the currency of a new household on a device set to %s', async (locale, label) => {
        setTo(locale);
        await openPage();
        await waitFor(() => expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent(label));
    });

    it('starts from the currency an imported household uses most, or the one a parent chose', async () => {
        await entry('a', SAVE, 'NPR', 100);
        await entry('b', SAVE, 'NPR', 100);
        await entry('c', SAVE, 'USD', 5);
        await openPage();
        await waitFor(() => expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent('NPR'));

        await act(() => device.receive('settings', [{ id: 'mainCurrency', value: '"USD"' }]));
        await waitFor(() => expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent('USD'));
    });

    it('puts clothes money straight into Clothes, and goes back to the default envelope for the next', async () => {
        await entry('a', SPEND, 'GBP', 1);
        const user = await openPage();
        await waitFor(() => expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent('GBP'));
        expect(screen.getByLabelText('Into')).toHaveTextContent('Spend (default)');

        await user.type(screen.getByLabelText('Amount'), '25');
        await pick(user, 'Into', 'Clothes');
        await user.click(screen.getByRole('button', { name: 'Deposit Funds' }));
        await waitFor(() => expect(asked).toEqual([{ requestId: expect.any(String), operation: 'deposit', envelopeId: CLOTHES, amount: 25, currency: 'GBP', description: 'Deposit to Eli' }]));
        await waitFor(() => expect(screen.getByLabelText('Into')).toHaveTextContent('Spend (default)'));
        expect(screen.getByLabelText('Amount')).toHaveValue(null);
    });

    it('takes a currency by its code or its name, though nobody has defined it', async () => {
        const user = await openPage();
        await user.click(screen.getByLabelText('Currency/Unit'));
        await user.type(await screen.findByPlaceholderText('Type or select...'), 'euro');
        await user.click(await screen.findByRole('option', { name: 'EUR (Euro)' }));
        expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent('EUR (Euro)');
        await user.type(screen.getByLabelText('Amount'), '10');
        await user.click(screen.getByRole('button', { name: 'Deposit Funds' }));
        await waitFor(() => expect(asked).toMatchObject([{ currency: 'EUR', amount: 10, envelopeId: SPEND }]));
    });
});

describe('taking money out', () => {
    it('asks for no currency when there is only one, and lets the whole of it go', async () => {
        await entry('a', SPEND, 'AUD', 13.63);
        await balance(SPEND, 'AUD', 6.06 + 7.57);
        const user = await openPage();
        await user.click(screen.getByRole('button', { name: 'Withdraw' }));
        const dialog = await screen.findByRole('dialog');
        // Nor for an envelope: the others are empty.
        expect(within(dialog).getByLabelText('From Envelope')).toHaveTextContent('Spend');
        expect(within(dialog).queryByLabelText('Currency/Unit')).toBeNull();
        expect(reason(dialog)).toBe('Enter an amount');
        expect(within(dialog).getByRole('button', { name: 'Confirm Withdraw' })).toBeDisabled();

        await user.type(within(dialog).getByLabelText('Amount'), '13.64');
        expect(reason(dialog)).toMatch(/^Spend has .*13\.63$/);
        await user.clear(within(dialog).getByLabelText('Amount'));
        await user.type(within(dialog).getByLabelText('Amount'), '13.63');
        expect(reason(dialog)).toBe('');
        await user.click(within(dialog).getByRole('button', { name: 'Confirm Withdraw' }));
        await waitFor(() => expect(asked).toMatchObject([{ operation: 'withdraw', envelopeId: SPEND, amount: 13.63, currency: 'AUD' }]));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('moves pounds out of an envelope with euros in it without being asked, and asks when the main currency is not there', async () => {
        for (const id of ['a', 'b']) await entry(id, SPEND, 'GBP', 5);
        await balance(SPEND, 'GBP', 9.47);
        await balance(SPEND, 'EUR', 10);
        await balance(CLOTHES, 'EUR', 3);
        await balance(CLOTHES, 'USD', 3);
        const user = await openPage();
        await user.click(screen.getByRole('button', { name: 'Transfer funds from Spend envelope' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByLabelText('Currency/Unit')).toHaveTextContent('GBP');
        await user.type(within(dialog).getByLabelText('Amount'), '4');
        expect(reason(dialog)).toBe('Choose where it goes');
        await pick(user, 'To', /Save/);
        await user.click(within(dialog).getByRole('button', { name: 'Confirm Transfer' }));
        await waitFor(() => expect(asked).toEqual([{ requestId: expect.any(String), operation: 'transfer', sourceEnvelopeId: SPEND, destinationEnvelopeId: SAVE, amount: 4, currency: 'GBP' }]));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        await user.click(screen.getByRole('button', { name: 'Transfer funds from Clothes envelope' }));
        const second = await screen.findByRole('dialog');
        expect(reason(second)).toBe('Choose a currency');
        expect(within(second).getByRole('button', { name: 'Confirm Transfer' })).toBeDisabled();
    });

    it('says it is waiting for a deposit this device just made, until it arrives, and never for one it did not', async () => {
        await entry('a', SPEND, 'GBP', 1);
        const user = await openPage();
        await waitFor(() => expect(screen.getByLabelText('Currency/Unit')).toHaveTextContent('GBP'));
        await user.type(screen.getByLabelText('Amount'), '25');
        await pick(user, 'Into', 'Clothes');
        await user.click(screen.getByRole('button', { name: 'Deposit Funds' }));
        await waitFor(() => expect(asked).toHaveLength(1));

        await user.click(screen.getByRole('button', { name: 'Transfer funds from Clothes envelope' }));
        const dialog = await screen.findByRole('dialog');
        await waitFor(() => expect(reason(dialog)).toBe('Waiting for the new balance'));

        // Someone else's deposit elsewhere does not end the wait.
        await act(() => entry('someone-else', SAVE, 'GBP', 2));
        expect(reason(dialog)).toBe('Waiting for the new balance');
        await act(async () => {
            await balance(CLOTHES, 'GBP', 25);
            await entry(`row-${answerId}`, CLOTHES, 'GBP', 25);
        });
        await waitFor(() => expect(reason(dialog)).toBe('Enter an amount'));
        expect(within(dialog).getByText(/25\.00 available/)).toBeInTheDocument();

        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: 'Transfer funds from Save envelope' }));
        expect(reason(await screen.findByRole('dialog'))).toBe('Save is empty');
    });
});

describe('what someone holds', () => {
    it('is one figure only when all of it converts, with the main currency listed first', async () => {
        for (const id of ['a', 'b']) await entry(id, SPEND, 'GBP', 5);
        await balance(SPEND, 'EUR', 10);
        await balance(SPEND, 'GBP', 9.47);
        await openPage();
        const card = screen.getByTestId('combined-balance');
        await waitFor(() => expect(within(card).getByTestId('balances')).toHaveTextContent('£9.47, €10.00'));
        expect(card).toHaveTextContent('No exchange rate for EUR yet');
        expect(card).not.toHaveTextContent('Combined');
        expect(within(card).getByRole('heading')).toHaveTextContent(/^Balance$/);

        await act(() => device.receive('exchange_rates', [{ id: 'USD|GBP', base_currency: 'USD', target_currency: 'GBP', rate: 0.8, fetched_at: '2026-10-01T00:00:00Z' }, { id: 'USD|EUR', base_currency: 'USD', target_currency: 'EUR', rate: 0.8, fetched_at: '2026-10-01T00:00:00Z' }]));
        await waitFor(() => expect(within(card).getByTestId('combined-total')).toHaveTextContent(/^£19\.47$/));
        expect(within(card).getByRole('heading')).toHaveTextContent('Total Balance');
        expect(card).not.toHaveTextContent('No exchange rate');
    });
});

describe('the history', () => {
    it('shows no amount, and offers no currency, for the row an envelope opens with', async () => {
        await entry('a', SPEND, 'GBP', 5);
        await device.receive('allowance_transactions', [{ id: 'opening', envelope_id: SPEND, transaction_type: 'init', currency: 'USD', amount: 0, description: 'Initialized Envelope', created_at: '2026-09-01T00:00:00.000Z' }]);
        render(<TransactionHistoryView mode="member" familyMemberId={ELI} unitDefinitions={[]} onClose={() => undefined} />);
        const rows = await screen.findAllByRole('listitem');
        expect(rows).toHaveLength(2);
        expect(rows[0]).toHaveTextContent('+£5.00');
        expect(rows[1]).toHaveTextContent(/initialized/i);
        expect(rows[1]).not.toHaveTextContent(/USD|0\.00/);
    });

    it('says what there was after each, in all the envelopes together or in the one that is chosen', async () => {
        const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 12, minute)).toISOString();
        const across = { source_envelope_id: SPEND, destination_envelope_id: SAVE, currency: 'USD', created_at: at(2) };
        await device.receive('allowance_transactions', [
            { id: 'put', envelope_id: SPEND, transaction_type: 'deposit', currency: 'USD', amount: 20, created_at: at(1) },
            { id: 'out', envelope_id: SPEND, transaction_type: 'transfer-out', amount: -5, ...across },
            { id: 'in', envelope_id: SAVE, transaction_type: 'transfer-in', amount: 5, ...across },
            { id: 'took', envelope_id: SPEND, transaction_type: 'withdrawal', currency: 'USD', amount: -3, created_at: at(3) },
        ]);
        await balance(SPEND, 'USD', 12);
        await balance(SAVE, 'USD', 5);
        render(<TransactionHistoryView mode="member" familyMemberId={ELI} unitDefinitions={[]} onClose={() => undefined} />);
        const after = () => screen.getAllByTestId(/^balance-after-/).map((line) => line.textContent);
        await waitFor(() => expect(after()).toEqual(['Total $17.00', 'Total $20.00', 'Total $20.00']));

        const user = userEvent.setup();
        await pick(user, 'Envelope', 'Spend');
        await waitFor(() => expect(after()).toEqual(['Balance $12.00', 'Balance $15.00', 'Balance $20.00']));
        await pick(user, 'Envelope', 'Save');
        await waitFor(() => expect(after()).toEqual(['Balance $5.00']));
        await pick(user, 'Envelope', 'All Envelopes');
        await waitFor(() => expect(after()).toHaveLength(3));
    });
});

describe('a withdrawal that a kid makes', () => {
    const waiting = async () => {
        await device.receive('allowance_transactions', [{ id: 'kite', envelope_id: SPEND, transaction_type: 'withdrawal', currency: 'USD', amount: -5, description: 'A kite', created_by: ELI, created_at: '2026-10-01T00:00:00.000Z' }]);
        await device.receive('withdrawal_approvals', [{ id: 'kite', outcome: null }]);
    };

    it('says that a parent has to agree, and waits where the kid can take it back', async () => {
        who.isParent = false;
        await balance(SPEND, 'USD', 12);
        const user = await openPage();
        await user.click(screen.getByRole('button', { name: 'Withdraw' }));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('A parent has to agree to this.');
        await user.type(within(dialog).getByLabelText('Amount'), '5');
        await user.click(within(dialog).getByRole('button', { name: 'Ask to Withdraw' }));
        await waitFor(() => expect(asked).toMatchObject([{ operation: 'withdraw', envelopeId: SPEND, amount: 5, currency: 'USD' }]));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        await act(waiting);
        const card = await screen.findByRole('region', { name: 'Waiting for a Parent' });
        expect(card).toHaveTextContent('$5.00A kiteFrom Spend');
        expect(within(card).queryByRole('button', { name: /Agree|Decline/ })).toBeNull();
        await user.click(await within(card).findByRole('button', { name: 'Take Back: $5.00 for Eli' }));
        await waitFor(() => expect(asked[1]).toMatchObject({ operation: 'withdraw-decide', withdrawalId: 'kite', outcome: 'canceled' }));
    });

    it('is said to a parent on every page, who agrees or says why not', async () => {
        render(<WithdrawalsNotice />);
        expect(screen.queryByTestId('withdrawals-notice')).toBeNull();
        await act(waiting);
        expect(await screen.findByTestId('withdrawals-notice')).toHaveTextContent('Eli wants to withdraw $5.00.');

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Review' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).queryByRole('button', { name: /Take Back/ })).toBeNull();
        await user.click(await within(dialog).findByRole('button', { name: 'Decline: $5.00 for Eli' }));
        expect(asked).toEqual([]);
        await user.type(within(dialog).getByLabelText('Why (optional)'), 'Not today{Enter}');
        await waitFor(() => expect(asked).toMatchObject([{ operation: 'withdraw-decide', withdrawalId: 'kite', outcome: 'declined', note: 'Not today' }]));

        await act(() => device.receive('withdrawal_approvals', [{ id: 'kite', outcome: 'declined', decided_by: DANA, note: 'Not today', decided_at: '2026-10-01T01:00:00.000Z' }]));
        await waitFor(() => expect(screen.queryByTestId('withdrawals-notice')).toBeNull());
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('is not said to a kid', async () => {
        who.isParent = false;
        await waiting();
        render(<WithdrawalsNotice />);
        await act(async () => new Promise((done) => setTimeout(done, 50)));
        expect(screen.queryByTestId('withdrawals-notice')).toBeNull();
    });
});

describe('the main currency in Settings', () => {
    it('is a suggestion until a parent chooses, from every currency there is', async () => {
        setTo('en-GB');
        render(<CurrencySettings />);
        const user = userEvent.setup();
        expect(await screen.findByLabelText('Main currency')).toHaveTextContent('GBP (British Pound)');
        expect(screen.getByText(/Suggested for now/)).toBeInTheDocument();

        await user.click(screen.getByLabelText('Main currency'));
        await user.type(await screen.findByPlaceholderText('Type or select...'), 'austral');
        expect(screen.queryByText('Define New Unit...')).toBeNull();
        await user.click(await screen.findByRole('option', { name: 'AUD (Australian Dollar)' }));
        await waitFor(() => expect(screen.getByLabelText('Main currency')).toHaveTextContent('AUD (Australian Dollar)'));
        expect(screen.queryByText(/Suggested for now/)).toBeNull();
        expect((await device.takeUploads()).length).toBe(1);
    });
});
