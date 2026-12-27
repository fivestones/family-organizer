// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinanceRequest, Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert } from '@/test/utils/react-native';
import { Finance } from '../../../mobile/src/powersync/finance/Finance';
import { WithdrawalsNotice } from '../../../mobile/src/powersync/finance/Withdrawals';

// The phone's Finance tab, over a real local database. What the server does is stood in for: it takes the request, and
// the test delivers the rows it would have written. React Native is stood in for too, so this is what the tab says and
// does, and not how it looks.

/** The page's address, which holds whose money is shown. */
const address = vi.hoisted(() => {
    const heard = new Set<() => void>();
    return {
        params: {} as Record<string, unknown>,
        go(params: Record<string, unknown>) {
            address.params = { ...address.params, ...params };
            heard.forEach((hear) => hear());
        },
        hear(listener: () => void) {
            heard.add(listener);
            return () => void heard.delete(listener);
        },
    };
});
vi.mock('expo-router', async () => {
    const { useSyncExternalStore } = await import('react');
    return { router: { setParams: address.go }, useLocalSearchParams: () => useSyncExternalStore(address.hear, () => address.params) };
});
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-gesture-handler', () => import('@/test/utils/phone-gestures'));
vi.mock('react-native-reanimated', async () => {
    const { View } = await import('@/test/utils/react-native');
    return { default: { View }, useSharedValue: (value: unknown) => ({ value }), useAnimatedStyle: () => ({}), withTiming: (value: unknown) => value };
});
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaProvider: ({ children }: any) => children, SafeAreaView: (await import('@/test/utils/react-native')).View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [SPEND, SAVE, CLOTHES, FUN] = [uuid(11), uuid(12), uuid(13), uuid(14)];
const TODAY = '2027-03-10';
const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const nobody = { type: 'kid', familyMemberId: null } as Principal;

let device: TestDevice;
let asked: FinanceRequest[];
/** What the server says no with. */
let refuses: string | null;

const holds = (envelope: string, currency: string, amount: number) => device.receive('envelope_balances', [{ id: `${envelope}|${currency}`, envelope_id: envelope, currency, amount }]);
let entries = 0;
const entry = (envelope_id: string, transaction_type: string, amount: number, more: Record<string, unknown> = {}) => {
    entries += 1;
    const id = uuid(100 + entries);
    // Each a minute after the last.
    return device.receive('allowance_transactions', [{ id, envelope_id, transaction_type, amount, currency: 'USD', description: '', created_at: new Date(Date.UTC(2027, 2, 1, 12, entries)).toISOString(), ...more }]).then(() => id);
};

async function open(principal: Principal, { memberId, prepare, frozen }: { memberId?: string; prepare?: () => Promise<unknown>; frozen?: boolean } = {}) {
    address.params = memberId ? { memberId } : {};
    device = await openScreenDevice(principal, {
        now: `${TODAY}T12:00:00`,
        server: async (path, init) => {
            if (path !== '/api/finance/mutations') return { status: 503, body: { error: 'No rates here' } };
            asked.push(init.body as FinanceRequest);
            return refuses ? { status: 400, body: { error: refuses } } : { status: 200, body: { result: 'row-1' } };
        },
    });
    await device.receive('settings', [{ id: 'mainCurrency', value: '"USD"' }, { id: 'householdTimeZone', value: JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone) }]);
    await device.receive('family_members', [
        { id: DANA, name: 'Dana', role: 'parent', sort_order: 0 },
        { id: ELI, name: 'Eli', role: 'child', sort_order: 1, default_envelope_id: SPEND },
        { id: FAY, name: 'Fay', role: 'child', sort_order: 2, default_envelope_id: FUN },
    ]);
    await device.receive('allowance_envelopes', [
        { id: SPEND, family_member_id: ELI, name: 'Spend', description: 'For the shop' },
        { id: SAVE, family_member_id: ELI, name: 'Save', goal_amount: 40, goal_currency: 'USD' },
        { id: CLOTHES, family_member_id: ELI, name: 'Clothes' },
        { id: FUN, family_member_id: FAY, name: 'Fun' },
    ]);
    await holds(SPEND, 'USD', 12);
    await holds(SAVE, 'USD', 10);
    await holds(FUN, 'USD', 3);
    await prepare?.();
    const manager = phoneSession(device, principal);
    render(<Phone manager={manager} frozen={frozen}><Finance /></Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
}

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const write = (testId: string, value: string) => act(async () => void fireEvent.change(screen.getByTestId(testId), { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());
const start = async (kind: string) => {
    await press(screen.getByTestId(`finance-open-${kind}`));
    return screen.findByTestId('finance-sheet');
};
const submit = () => press(screen.getByTestId('finance-submit-action'));
const reason = () => screen.getByTestId('finance-why-not').textContent;
const isReady = () => screen.getByTestId('finance-submit-action').getAttribute('aria-disabled') !== 'true';
const gone = () => waitFor(() => expect(screen.queryByTestId('finance-sheet')).toBeNull());
const overview = () => within(screen.getByTestId('finance-overview'));
const lines = () => screen.queryAllByTestId(/^finance-entry-/).map((line) => line.textContent);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    asked = [];
    refuses = null;
    entries = 0;
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

describe('what the Finance tab shows', () => {
    it('adds up the whole family, and one person when their name is tapped', async () => {
        await open(dana);
        expect(overview().getByText('Family totals')).toBeInTheDocument();
        expect(overview().getByText('3 members • 4 envelopes • viewing as Dana')).toBeInTheDocument();
        expect(overview().getByText('$25.00')).toBeInTheDocument();
        await press(screen.getByTestId(`finance-member-filter-${ELI}`));
        expect(overview().getByText('Eli')).toBeInTheDocument();
        expect(overview().getByText('$22.00')).toBeInTheDocument();
        expect(screen.queryByTestId(`finance-envelope-${FUN}`)).toBeNull();
        await press(screen.getByTestId('finance-member-filter-all'));
        expect(screen.getByTestId(`finance-envelope-${FUN}`)).toBeInTheDocument();
    });

    it('opens on whoever another tab asked for', async () => {
        await open(dana, { memberId: FAY });
        expect(overview().getByText('Fay')).toBeInTheDocument();
        expect(overview().getByText('$3.00')).toBeInTheDocument();
    });

    it('gives one figure for several currencies, and says so where a rate is missing', async () => {
        const fetched_at = `${TODAY}T11:00:00.000Z`;
        await open(dana, { memberId: ELI, prepare: () => holds(SPEND, 'NPR', 1400) });
        expect(overview().getByText('No total in USD: there is no exchange rate for NPR yet')).toBeInTheDocument();
        await act(() => device.receive('exchange_rates', [{ id: 'USD|NPR', base_currency: 'USD', target_currency: 'NPR', rate: 140, fetched_at }]));
        await waitFor(() => expect(overview().getByText('About $32.00 in all')).toBeInTheDocument());
    });

    it('says what each is paid and when, by the family’s payday or their own', async () => {
        const version = { version: 1, effective_from: '2027-01-01', created_at: '2027-01-01T00:00:00.000Z' };
        await open(dana, {
            prepare: async () => {
                await device.receive('allowance_paydays', [{ id: uuid(61), rrule: 'FREQ=WEEKLY;BYDAY=MO', start_date: '2027-01-04', payout_delay_days: 1, ...version }]);
                await device.receive('allowance_terms', [
                    { id: uuid(62), family_member_id: ELI, amount: 5, unit: 'USD', ...version },
                    { id: uuid(63), family_member_id: FAY, amount: 3, unit: 'USD', rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', start_date: '2027-04-01', payout_delay_days: 0, ...version },
                ]);
            },
        });
        expect(screen.getByTestId(`finance-allowance-${ELI}`)).toHaveTextContent(/\$5\.00.*Monday to Sunday, paid the next day.*Envelope total: \$22\.00/);
        expect(screen.getByTestId(`finance-allowance-${FAY}`)).toHaveTextContent(/\$3\.00.*paid on the last day • starts .*April 1|\$3\.00.*paid on the last day • starts .*Apr 1/);
        expect(screen.getByTestId(`finance-allowance-${DANA}`)).toHaveTextContent('No allowance amount set');
    });

    it('shows how far an envelope is towards its goal', async () => {
        await open(dana, { memberId: ELI });
        expect(screen.getByTestId(`finance-envelope-${SAVE}`)).toHaveTextContent('Goal: $40.00 • 25%');
        expect(screen.getByTestId(`finance-envelope-${SPEND}`)).toHaveTextContent('For the shopDefault');
    });
});

describe('the transactions', () => {
    const move = async (from: string, to: string, kind: string, amount: number, description: string) => {
        const both = { source_envelope_id: from, destination_envelope_id: to, description };
        await entry(from, `transfer-out${kind}`, -amount, both);
        await entry(to, `transfer-in${kind}`, amount, both);
    };

    it('say each thing once, in words, the latest first', async () => {
        await open(dana, {
            prepare: async () => {
                await entry(SPEND, 'init', 0, { description: 'Envelope Created' });
                await entry(SPEND, 'deposit', 20, { description: 'Birthday' });
                await entry(SPEND, 'withdrawal', -3, { description: 'Withdrawal from Spend' });
                await move(SPEND, SAVE, '', 2, 'Transfer from Spend to Save');
                await move(SPEND, FUN, '-person', 1, 'For the movie');
            },
        });
        const words = () => lines().map((line) => line!.replace(/\w{3}, \w{3} \d+, [\d:]+\s[AP]M • /, ' | '));
        expect(words()).toEqual([
            'Transfer$1.00 | Eli’s Spend to Fay’s FunFor the movie',
            'Transfer$2.00 | Eli’s Spend to Eli’s Save',
            'Withdrawal−$3.00 | from Eli’s Spend',
            'Deposit+$20.00 | into Eli’s SpendBirthday',
            'New envelope | Eli’s Spend',
        ]);
        await press(screen.getByTestId(`finance-member-filter-${ELI}`));
        expect(words()).toEqual([
            'Sent−$1.00 | to Fay, from SpendTotal $22.00For the movie',
            'Transfer$2.00 | Spend to SaveTotal $23.00',
            'Withdrawal−$3.00 | from SpendTotal $23.00',
            'Deposit+$20.00 | into SpendTotal $26.00Birthday',
            'New envelope | Spend',
        ]);
        // One envelope's, each with what that one held after it.
        await press(screen.getByTestId(`finance-envelope-filter-${SPEND}`));
        expect(words()).toEqual([
            'Sent−$1.00 | to Fay, from SpendBalance $12.00For the movie',
            'Transfer−$2.00 | to SaveBalance $13.00',
            'Withdrawal−$3.00 | from SpendBalance $15.00',
            'Deposit+$20.00 | into SpendBalance $18.00Birthday',
            'New envelope | Spend',
        ]);
        await press(screen.getByTestId(`finance-member-filter-${FAY}`));
        expect(words()).toEqual(['Received+$1.00 | from Eli, into FunTotal $3.00For the movie']);
    });

    it('are twenty at a time, and can be of one currency', async () => {
        await open(dana, {
            prepare: async () => {
                for (let n = 0; n < 23; n += 1) await entry(SPEND, 'deposit', 1);
                await entry(SPEND, 'deposit', 500, { currency: 'NPR' });
            },
        });
        expect(lines()).toHaveLength(20);
        await press(screen.getByTestId('finance-older'));
        expect(lines()).toHaveLength(24);
        expect(screen.queryByTestId('finance-older')).toBeNull();
        await press(screen.getByTestId('finance-filter-NPR'));
        expect(lines()).toHaveLength(1);
    });
});

describe('moving money, for a parent', () => {
    it('deposits into the default envelope unless told otherwise, and waits for the new balance', async () => {
        await open(dana, { memberId: ELI });
        await start('deposit');
        expect(reason()).toBe('Enter an amount');
        expect(isReady()).toBe(false);
        await write('finance-money-amount-input', '2,505');
        expect(reason()).toBe('USD is counted to 2 decimal places');
        await write('finance-money-amount-input', '2,50');
        expect(isReady()).toBe(true);
        await submit();
        await gone();
        expect(asked).toEqual([{ requestId: expect.any(String), operation: 'deposit', envelopeId: SPEND, amount: 2.5, currency: 'USD', description: 'Deposit to Spend' }]);
        expect(screen.getByTestId(`finance-envelope-${SPEND}`)).toHaveTextContent('Waiting for the new balance');
        await act(async () => {
            await holds(SPEND, 'USD', 14.5);
            await device.receive('allowance_transactions', [{ id: 'row-1', envelope_id: SPEND, transaction_type: 'deposit', amount: 2.5, currency: 'USD', created_at: `${TODAY}T12:00:00.000Z` }]);
        });
        await waitFor(() => expect(screen.getByTestId(`finance-envelope-${SPEND}`)).toHaveTextContent('$14.50'));
    });

    it('takes a currency nobody has used yet by its code', async () => {
        await open(dana, { memberId: ELI });
        await start('deposit');
        await write('finance-money-amount-input', '10');
        await press(screen.getByTestId('finance-currency-other'));
        expect(reason()).toBe('Choose a currency');
        await write('finance-money-currency-input', 'eur');
        await submit();
        await gone();
        expect(asked).toMatchObject([{ operation: 'deposit', currency: 'EUR', amount: 10 }]);
    });

    it('withdraws no more than there is, and asks which currency only when there are several', async () => {
        await open(dana, { memberId: ELI });
        await start('withdraw');
        expect(screen.queryByTestId('finance-currency-USD')).toBeNull();
        await write('finance-money-amount-input', '13');
        expect(reason()).toBe('Spend has $12.00');
        await press(screen.getByTestId(`finance-source-envelope-${CLOTHES}`));
        expect(reason()).toBe('Clothes is empty');
        await act(() => holds(SPEND, 'NPR', 500));
        await press(screen.getByTestId(`finance-source-envelope-${SPEND}`));
        await press(await screen.findByTestId('finance-currency-NPR'));
        await submit();
        await gone();
        expect(asked).toMatchObject([{ operation: 'withdraw', envelopeId: SPEND, amount: 13, currency: 'NPR', description: 'Withdrawal from Spend' }]);
    });

    it('stays open with what the server said no to', async () => {
        await open(dana, { memberId: ELI });
        await start('withdraw');
        await write('finance-money-amount-input', '5');
        refuses = 'Insufficient USD funds in Spend.';
        await submit();
        await waitFor(() => expect(reason()).toBe('Insufficient USD funds in Spend.'));
        refuses = null;
        await submit();
        await gone();
        expect(asked).toHaveLength(2);
    });

    it('transfers to another of their envelopes or to someone else’s, and guesses neither', async () => {
        await open(dana, { memberId: ELI });
        await start('transfer');
        await write('finance-money-amount-input', '4');
        expect(reason()).toBe('Choose where it goes');
        await press(screen.getByTestId(`finance-destination-envelope-${SAVE}`));
        expect(screen.queryByTestId('finance-money-description-input')).toBeNull();
        await submit();
        await gone();
        expect(asked.at(-1)).toEqual({ requestId: expect.any(String), operation: 'transfer', sourceEnvelopeId: SPEND, destinationEnvelopeId: SAVE, amount: 4, currency: 'USD' });

        await start('transfer');
        await press(screen.getByTestId(`finance-destination-envelope-${FUN}`));
        await write('finance-money-amount-input', '1');
        await write('finance-money-description-input', 'For the movie');
        await submit();
        await gone();
        expect(asked.at(-1)).toMatchObject({ operation: 'transfer-person', sourceEnvelopeId: SPEND, destinationEnvelopeId: FUN, description: 'For the movie' });
    });

    it('adds an envelope, and the first is always the default', async () => {
        await open(dana, { memberId: ELI });
        await start('add-envelope');
        expect(reason()).toBe('Give it a name');
        await write('finance-envelope-name-input', ' Trip ');
        await write('finance-envelope-goal-input', '0');
        expect(reason()).toBe('The goal: enter an amount above zero');
        await write('finance-envelope-goal-input', '80');
        await submit();
        await gone();
        expect(asked.at(-1)).toMatchObject({ operation: 'create-envelope', familyMemberId: ELI, name: 'Trip', isDefault: false, goalAmount: 80, goalCurrency: 'USD' });

        await press(screen.getByTestId(`finance-member-filter-${DANA}`));
        await press(screen.getByTestId('finance-open-deposit'));
        expect(Alert.alert).toHaveBeenLastCalledWith('No envelopes yet', 'Add an envelope for Dana first.');
        await start('add-envelope');
        expect(screen.getByLabelText('Set as default envelope')).toBeChecked();
        await submit();
        await gone();
        expect(asked.at(-1)).toMatchObject({ operation: 'create-envelope', familyMemberId: DANA, name: 'Savings', isDefault: true });
    });

    it('changes an envelope’s name, goal and place as the default, on this phone at once', async () => {
        await open(dana, { memberId: ELI });
        await press(screen.getByTestId(`finance-envelope-${SAVE}`));
        await write('finance-envelope-name-input', 'Bike');
        await write('finance-envelope-goal-input', '');
        await press(screen.getByLabelText('Set as default envelope'));
        await submit();
        await gone();
        await waitFor(() => expect(screen.getByTestId(`finance-envelope-${SAVE}`)).toHaveTextContent('BikeDefault$10.00'));
        expect(screen.getByTestId(`finance-envelope-${SAVE}`)).not.toHaveTextContent('Goal');
        expect(screen.getByTestId(`finance-envelope-${SPEND}`)).not.toHaveTextContent('Default');
        expect(asked).toEqual([]);
    });

    it('deletes an envelope once it knows where its money goes and what the default is', async () => {
        await open(dana, { memberId: ELI });
        await start('delete-envelope');
        expect(reason()).toBe('Choose the envelope to delete');
        await press(screen.getByTestId(`finance-source-envelope-${SPEND}`));
        expect(reason()).toBe('Choose where its money goes');
        await press(screen.getByTestId(`finance-destination-envelope-${SAVE}`));
        expect(reason()).toBe('Choose a new default');
        await press(screen.getByTestId(`finance-new-default-${CLOTHES}`));
        await submit();
        await gone();
        expect(asked).toEqual([{ requestId: expect.any(String), operation: 'archive', envelopeId: SPEND, transferToEnvelopeId: SAVE, newDefaultEnvelopeId: CLOTHES }]);

        await press(screen.getByTestId(`finance-member-filter-${FAY}`));
        await start('delete-envelope');
        expect(reason()).toBe('The only envelope cannot be deleted');
    });

    it('needs to know whose money it is, or takes it to be their own', async () => {
        await open(dana);
        await start('add-envelope');
        expect(within(screen.getByTestId('finance-sheet')).getByText('Dana • 0 envelopes', { exact: false })).toBeInTheDocument();
        expect(overview().getByText('Dana')).toBeInTheDocument();
    });

    it('moves nothing while changes are paused', async () => {
        await open(dana, { memberId: ELI, frozen: true });
        expect(screen.getByText('Changes are paused on the family server.')).toBeInTheDocument();
        await press(screen.getByTestId('finance-open-deposit'));
        await press(screen.getByTestId(`finance-envelope-${SAVE}`));
        expect(screen.queryByTestId('finance-sheet')).toBeNull();
    });
});

describe('a withdrawal that a kid makes', () => {
    const waiting = async (more: Record<string, unknown> = {}) => {
        const id = await entry(SPEND, 'withdrawal', -5, { description: 'A kite', created_by: ELI });
        await device.receive('withdrawal_approvals', [{ id, outcome: null, ...more }]);
        return id;
    };

    it('is theirs to ask for, and says that a parent has to agree', async () => {
        await open(eli, { memberId: ELI });
        const sheet = await start('withdraw');
        expect(sheet).toHaveTextContent('A parent has to agree to this.');
        await write('finance-money-amount-input', '5');
        expect(screen.getByTestId('finance-submit-action')).toHaveTextContent('Ask');
        await submit();
        expect(asked).toEqual([expect.objectContaining({ operation: 'withdraw', envelopeId: SPEND, amount: 5, currency: 'USD' })]);
    });

    it('is shown to them as waiting, and can be taken back', async () => {
        let id = '';
        await open(eli, { memberId: ELI, prepare: async () => void (id = await waiting()) });
        const card = await screen.findByTestId(`withdrawal-${id}`);
        await waitFor(() => expect(screen.getByTestId(`finance-entry-${id}`)).toHaveTextContent('Waiting for a parent to agree'));
        expect(card).toHaveTextContent('A kite$5.00From Spend');
        expect(within(card).queryByText('Agree')).toBeNull();
        await press(within(card).getByLabelText('Take back: $5.00 for Eli'));
        expect(asked).toEqual([expect.objectContaining({ operation: 'withdraw-decide', withdrawalId: id, outcome: 'canceled' })]);
    });

    it('is a parent\'s to agree to, or to decline with a word of why', async () => {
        let id = '';
        await open(dana, { prepare: async () => void (id = await waiting()) });
        await screen.findByTestId(`withdrawal-${id}`);
        const card = () => within(screen.getByTestId(`withdrawal-${id}`));
        expect(card().queryByText('Take back')).toBeNull();
        await press(card().getByLabelText('Decline: $5.00 for Eli'));
        expect(asked).toEqual([]);
        await act(async () => void fireEvent.change(card().getByLabelText('Why (optional)'), { target: { value: ' Not today ' } }));
        await press(card().getByLabelText('Decline: $5.00 for Eli'));
        expect(asked).toEqual([expect.objectContaining({ operation: 'withdraw-decide', withdrawalId: id, outcome: 'declined', note: 'Not today' })]);

        await act(() => device.receive('withdrawal_approvals', [{ id, outcome: 'declined', decided_by: DANA, note: 'Not today', decided_at: '2027-03-10T12:00:00.000Z' }]));
        await waitFor(() => expect(screen.queryByTestId(`withdrawal-${id}`)).toBeNull());
        expect(screen.getByTestId(`finance-entry-${id}`)).toHaveTextContent('Declined by Dana: Not today');
    });

    it('is said over whichever page a parent has open, and to nobody else', async () => {
        await open(dana);
        const shown = render(<Phone manager={phoneSession(device, dana)}><WithdrawalsNotice><i /></WithdrawalsNotice></Phone>);
        expect(shown.queryByTestId('withdrawals-notice')).toBeNull();
        let id = '';
        await act(async () => void (id = await waiting()));
        expect(await shown.findByTestId('withdrawals-notice')).toHaveTextContent('Eli wants to withdraw $5.00.');
        await press(shown.getByText('Review'));
        await press(within(await shown.findByTestId('withdrawals')).getByLabelText('Agree: $5.00 for Eli'));
        expect(asked).toEqual([expect.objectContaining({ operation: 'withdraw-decide', withdrawalId: id, outcome: 'agreed' })]);
        shown.unmount();

        const kid = render(<Phone manager={phoneSession(device, eli)}><WithdrawalsNotice><i /></WithdrawalsNotice></Phone>);
        await act(async () => {});
        expect(kid.queryByTestId('withdrawals-notice')).toBeNull();
    });
});

describe('who may', () => {
    it('lets a kid move their own money, whoever they are looking at', async () => {
        await open(eli, { memberId: FAY });
        expect(overview().getByText('Kid Self-Serve Mode')).toBeInTheDocument();
        await start('transfer');
        expect(overview().getByText('Eli')).toBeInTheDocument();
        expect(within(screen.getByTestId('finance-sheet')).getByTestId(`finance-source-envelope-${SPEND}`)).toBeInTheDocument();
        await press(screen.getByTestId('finance-cancel-action'));
        await gone();
        await press(screen.getByTestId(`finance-envelope-${SAVE}`));
        await press(screen.getByTestId('finance-cancel-action'));
        await press(screen.getByTestId(`finance-member-filter-${FAY}`));
        await press(screen.getByTestId(`finance-envelope-${FUN}`));
        expect(screen.queryByTestId('finance-sheet')).toBeNull();
    });

    it('asks a kid for a parent before a deposit, and keeps their place', async () => {
        await open(eli, { memberId: ELI });
        await press(screen.getByTestId('finance-open-deposit'));
        expect(Alert.alert.mock.calls.at(-1)!.slice(0, 2)).toEqual(['Log in as a parent', 'Deposit is for a parent to do.']);
        expect(screen.queryByTestId('finance-sheet')).toBeNull();
        await answer('Log in');
        expect(await screen.findByTestId(`sync-member-${DANA}`)).toBeInTheDocument();
        expect(address.params).toEqual({ memberId: ELI });
    });

    it('lets anyone look, and asks who they are before they add anything', async () => {
        await open(nobody);
        expect(overview().getByText('$25.00')).toBeInTheDocument();
        await press(screen.getByTestId('finance-open-add-envelope'));
        expect(Alert.alert.mock.calls.at(-1)![0]).toBe('Choose a member');
        await press(screen.getByTestId(`finance-member-filter-${ELI}`));
        await press(screen.getByTestId('finance-open-add-envelope'));
        expect(Alert.alert.mock.calls.at(-1)![0]).toBe('Log in as Eli or a parent');
    });
});
