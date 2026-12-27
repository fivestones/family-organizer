'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, MinusCircle, Users } from 'lucide-react';
import { useCurrentMember, useIsParent } from '@/components/sync/session';
import { Button } from '@/components/ui/button';
import { RestrictedButton } from '@/components/ui/RestrictedButton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/components/ui/use-toast';
import { validateRestriction } from '@/lib/auth-utils';
import {
    ensureFirstEnvelope,
    mainFirst,
    refreshExchangeRates,
    requestFinance,
    setDefaultEnvelope,
    updateFamilyMember,
    useAwaitedEnvelopes,
    useCurrencies,
    useEnvelopes,
    useExchangeRates,
    useFamilyMember,
    useWithdrawals,
    type Envelope,
    type ReconcileResult,
    type UnitDefinition,
} from '@/lib/data';
import { claimRateRefresh, combineBalances, totalBalances as sumBalances } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { waitingFor } from '@/lib/withdrawals';
import AddEditEnvelopeForm from './AddEditEnvelopeForm';
import CombinedBalanceDisplay from './CombinedBalanceDisplay';
import DeleteEnvelopeDialog from './DeleteEnvelopeDialog';
import DepositForm from './DepositForm';
import EnvelopeItem from './EnvelopeItem';
import { PaydaySettings } from './PaydaySettings';
import TransactionHistoryView from './TransactionHistoryView';
import TransferFundsForm from './TransferFundsForm';
import TransferToPersonForm from './TransferToPersonForm';
import WithdrawForm from './WithdrawForm';
import { WithdrawalList } from './Withdrawals';

interface MemberAllowanceDetailProps {
    memberId: string;
    allFamilyMembers: Array<{ id: string; name: string }>;
    unitDefinitions: UnitDefinition[];
}

/** One person's money: their payday, what they hold in all, and their envelopes, with everything that moves money between them. */
export default function MemberAllowanceDetail({ memberId, allFamilyMembers, unitDefinitions }: MemberAllowanceDetailProps) {
    const { toast } = useToast();
    const currentUser = useCurrentMember();
    const isParent = useIsParent();

    const hasInitializedEnvelope = useRef(false);
    const reconciliationSignatures = useRef(new Set<string>());
    /** When each currency pair was last sent for a background rate refresh. */
    const rateRefreshAttempts = useRef(new Map<string, number>());

    // --- Which form is open, and on what ---
    const [isAdding, setIsAdding] = useState(false);
    // The envelope as it was when the form opened: what arrives by sync meanwhile must not undo what is being typed.
    const [editing, setEditing] = useState<Envelope | null>(null);
    const [transferFromId, setTransferFromId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [isWithdrawing, setIsWithdrawing] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [showingTransactions, setShowingTransactions] = useState(false);
    // The currency the total was last asked for in, before the member's own record has caught up with it.
    const [chosenDisplay, setChosenDisplay] = useState<string | null>(null);

    // --- Data ---
    // The member, their envelopes and the exchange rates last fetched, each from this device's own database.
    const memberRead = useFamilyMember(memberId);
    const envelopesRead = useEnvelopes(memberId);
    const currenciesRead = useCurrencies();
    const { data: rates } = useExchangeRates();
    const awaited = useAwaitedEnvelopes();
    const waiting = waitingFor(useWithdrawals().data, memberId);
    const member = memberRead.data ?? undefined;
    const envelopes: Envelope[] = envelopesRead.data;
    const currencies = currenciesRead.data;
    const isLoadingData = memberRead.isLoading || envelopesRead.isLoading || currenciesRead.isLoading;
    const errorData = memberRead.error || envelopesRead.error || currenciesRead.error;

    const isLastEnvelope = envelopes.length === 1;
    const envelopeOf = (id: string | null) => (id ? (envelopes.find((envelope) => envelope.id === id) ?? null) : null);

    // The server checks each of the member's balances against its ledger when a parent opens the page, and says
    // so if it had to put one right. With both written together that should never be needed.
    useEffect(() => {
        if (isLoadingData || envelopes.length === 0 || !isParent) return;
        if (reconciliationSignatures.current.has(memberId)) return;
        reconciliationSignatures.current.add(memberId);
        let cancelled = false;
        requestFinance<ReconcileResult>({ operation: 'reconcile', familyMemberId: memberId })
            .then(({ fixedEnvelopeIds }) => {
                if (cancelled || fixedEnvelopeIds.length === 0) return;
                toast({
                    title: 'Balance Reconciled',
                    description: `${fixedEnvelopeIds.length} envelope${fixedEnvelopeIds.length === 1 ? '' : 's'} repaired from the transaction ledger.`,
                });
            })
            .catch(() => {
                // No connection, or not now: it is checked again the next time the page is opened.
                reconciliationSignatures.current.delete(memberId);
            });
        return () => {
            cancelled = true;
        };
    }, [envelopes.length, isLoadingData, isParent, memberId, toast]);

    // --- What they hold ---
    const balances = useMemo(() => mainFirst(sumBalances(envelopes), currencies.main), [envelopes, currencies.main]);
    const lastDisplay = chosenDisplay ?? member?.lastDisplayCurrency?.toUpperCase();
    const displayCurrency = lastDisplay && currencies.money.includes(lastDisplay) ? lastDisplay : currencies.main;
    // Worked out from the rates this device holds, so the figure is complete at once.
    const combined = useMemo(() => combineBalances({ totalBalances: balances, displayCurrency, unitDefinitions, rates }), [balances, displayCurrency, unitDefinitions, rates]);

    // Where a rate is missing or old the server is asked for newer ones, in the background. They arrive by sync, and
    // the figure works itself out again. With no connection it stands on the rates the device has.
    useEffect(() => {
        if (isLoadingData || claimRateRefresh(combined.pairsNeedingRefresh, rateRefreshAttempts.current).length === 0) return;
        refreshExchangeRates().catch(() => undefined);
    }, [combined, isLoadingData]);

    // A member with no envelope is given one by the server; one with envelopes and no default has the first made
    // their default, which this device may do itself.
    useEffect(() => {
        if (isLoadingData || !member || hasInitializedEnvelope.current) return;
        hasInitializedEnvelope.current = true;
        if (envelopes.length === 0) {
            ensureFirstEnvelope(memberId)
                .then(() => toast({ title: "Created 'Savings' envelope." }))
                .catch((err) => {
                    console.error('Failed to create initial Savings envelope:', err);
                    toast({ title: 'Error', description: err.message || 'Could not create envelope.', variant: 'destructive' });
                    hasInitializedEnvelope.current = false; // Allow retry if failed
                });
        } else if (!envelopes.some((envelope) => envelope.isDefault)) {
            setDefaultEnvelope(memberId, envelopes[0]!.id)
                .then(() => toast({ title: 'Default Set', description: `Set '${envelopes[0]!.name}' as default.` }))
                .catch((err) => {
                    console.error('Failed to set default envelope automatically:', err);
                    hasInitializedEnvelope.current = false;
                });
        }
    }, [isLoadingData, member, envelopes, memberId, toast]);

    const handleDisplayCurrencyChange = useCallback(
        (code: string) => {
            if (code === displayCurrency) return;
            setChosenDisplay(code);
            updateFamilyMember(memberId, { lastDisplayCurrency: code }).catch(() => toast({ title: 'Warning', description: 'Could not save currency preference.', variant: 'default' }));
        },
        [displayCurrency, memberId, toast]
    );

    // --- Moving money ---
    // The forms check what they can before asking, and the server decides. Each says how it went here.
    const amountText = (amount: number, currency: string) => formatBalances({ [currency]: amount }, unitDefinitions);
    const failed = (title: string, err: unknown) => {
        console.error(`${title}:`, err);
        toast({ title, description: err instanceof Error ? err.message : 'Try again in a moment.', variant: 'destructive' });
    };

    const handleDeposit = async (into: Envelope, amount: number, currency: string, description: string): Promise<boolean> => {
        try {
            await requestFinance({ operation: 'deposit', envelopeId: into.id, amount, currency, description: description || `Deposit to ${member?.name}` });
            toast({ title: 'Success', description: `Deposited ${amountText(amount, currency)} into ${into.name}.` });
            return true;
        } catch (err) {
            failed('Deposit Failed', err);
            return false;
        }
    };

    const handleTransfer = async (amount: number, currency: string, destinationEnvelopeId: string) => {
        if (!transferFromId) return;
        try {
            await requestFinance({ operation: 'transfer', sourceEnvelopeId: transferFromId, destinationEnvelopeId, amount, currency });
            toast({ title: 'Success', description: 'Funds transferred.' });
            setTransferFromId(null);
        } catch (err) {
            failed('Transfer Failed', err);
        }
    };

    const handleDelete = async (transferToEnvelopeId: string, newDefaultEnvelopeId: string | null) => {
        const envelope = envelopeOf(deletingId);
        if (!envelope) return;
        try {
            await requestFinance({ operation: 'archive', envelopeId: envelope.id, transferToEnvelopeId, newDefaultEnvelopeId });
            toast({ title: 'Success', description: `Envelope '${envelope.name}' deleted.` });
            setDeletingId(null);
        } catch (err) {
            failed('Delete Failed', err);
        }
    };

    const handleWithdraw = async (envelopeId: string, amount: number, currency: string, description?: string) => {
        try {
            await requestFinance({ operation: 'withdraw', envelopeId, amount, currency, description });
            toast(isParent ? { title: 'Success', description: 'Withdrawal successful.' } : { title: 'Asked', description: `${amountText(amount, currency)} is set aside until a parent agrees.` });
            setIsWithdrawing(false);
        } catch (err) {
            failed('Withdrawal Failed', err);
        }
    };

    const handleTransferToPerson = async (sourceEnvelopeId: string, destination: Envelope, amount: number, currency: string, description?: string) => {
        try {
            await requestFinance({ operation: 'transfer-person', sourceEnvelopeId, destinationEnvelopeId: destination.id, amount, currency, description });
            toast({ title: 'Success', description: 'Funds transferred successfully.' });
            setIsSending(false);
        } catch (err) {
            failed('Transfer Failed', err);
        }
    };

    const denied = (description: string) => toast({ title: 'Action Denied', description, variant: 'destructive' });
    const handleWithdrawClick = () => (envelopes.length === 0 ? denied('You need at least one envelope to withdraw funds.') : setIsWithdrawing(true));
    const handleSendClick = () => {
        if (!allFamilyMembers.some((other) => other.id !== memberId)) denied('No other family members available to transfer to.');
        else if (envelopes.length === 0) denied('You need at least one envelope with funds to initiate a transfer.');
        else setIsSending(true);
    };

    // --- Render Logic ---
    if (isLoadingData && !member) return <div className="p-4">Loading member details...</div>;
    if (errorData) return <div className="p-4 text-red-600">Error loading details: {errorData.message}</div>;
    if (!member) return <div className="p-4 text-muted-foreground">Member details not found.</div>;

    if (showingTransactions) {
        return (
            <div className="h-full">
                <TransactionHistoryView mode="member" familyMemberId={memberId} unitDefinitions={unitDefinitions} onClose={() => setShowingTransactions(false)} />
            </div>
        );
    }

    const canInteract = isParent || currentUser?.id === memberId;
    const restrictionMsg = `You need to be logged in as ${member.name} or a parent to use this function.`;
    const ifAllowed = (open: (envelopeId: string) => void) => (envelopeId: string) => {
        if (validateRestriction(currentUser, memberId, member.name)) open(envelopeId);
    };

    return (
        <div className="flex h-full flex-col space-y-6 rounded-lg border bg-card p-4 text-card-foreground">
            <div className="flex items-center justify-between border-b pb-4">
                <h2 className="text-xl font-bold">{member.name}’s allowance</h2>
                <Button variant="outline" size="sm" onClick={() => setShowingTransactions(true)}>
                    <History className="mr-2 h-4 w-4" />
                    View History
                </Button>
            </div>
            <ScrollArea className="-mr-4 flex-grow pr-4">
                <div className="space-y-6 pb-4">
                    {isParent && <PaydaySettings member={member} />}

                    {isParent && (
                        <DepositForm envelopes={envelopes} unitDefinitions={unitDefinitions} mainCurrency={currencies.main} currencyChoices={currencies.choices} onSubmit={handleDeposit} />
                    )}

                    <section className="rounded-md border bg-muted/50 p-4">
                        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                            <div className="min-w-0 flex-grow">
                                <CombinedBalanceDisplay
                                    balances={balances}
                                    displayCurrency={displayCurrency}
                                    combined={combined}
                                    currencies={currencies.money}
                                    unitDefinitions={unitDefinitions}
                                    onCurrencyChange={handleDisplayCurrencyChange}
                                />
                            </div>
                            <div className="flex shrink-0 flex-col gap-2 pt-1 sm:flex-row">
                                <RestrictedButton isRestricted={!canInteract} restrictionMessage={restrictionMsg} variant="outline" onClick={handleWithdrawClick}>
                                    <MinusCircle className="mr-2 h-4 w-4" /> Withdraw
                                </RestrictedButton>
                                <RestrictedButton isRestricted={!canInteract} restrictionMessage={restrictionMsg} variant="outline" onClick={handleSendClick}>
                                    <Users className="mr-2 h-4 w-4" /> Transfer to Person
                                </RestrictedButton>
                            </div>
                        </div>
                    </section>

                    {waiting.length > 0 ? (
                        <section aria-labelledby="waiting-withdrawals" className="rounded-md border border-emerald-200 bg-emerald-50/60 p-4">
                            <h3 id="waiting-withdrawals" className="text-lg font-semibold">
                                Waiting for a Parent
                            </h3>
                            <p className="mb-3 text-sm text-muted-foreground">Set aside, and no longer counted in the envelope.</p>
                            <WithdrawalList withdrawals={waiting} />
                        </section>
                    ) : null}

                    <section>
                        <div className="mb-3 flex items-center justify-between">
                            <h3 className="text-lg font-semibold">Envelopes</h3>
                            <RestrictedButton isRestricted={!canInteract} restrictionMessage={restrictionMsg} onClick={() => setIsAdding(true)} size="sm">
                                + Add Envelope
                            </RestrictedButton>
                        </div>
                        {envelopes.length === 0 && <p className="italic text-muted-foreground">{isLoadingData ? 'Loading envelopes...' : 'No envelopes created yet.'}</p>}
                        <div>
                            {envelopes.map((envelope) => (
                                <EnvelopeItem
                                    key={envelope.id}
                                    envelope={envelope}
                                    isLastEnvelope={isLastEnvelope}
                                    unitDefinitions={unitDefinitions}
                                    mainCurrency={currencies.main}
                                    rates={rates}
                                    onEdit={ifAllowed((id) => setEditing(envelopeOf(id)))}
                                    onTransfer={ifAllowed(setTransferFromId)}
                                    onDelete={ifAllowed(setDeletingId)}
                                />
                            ))}
                        </div>
                    </section>
                </div>
            </ScrollArea>

            <AddEditEnvelopeForm
                isOpen={isAdding || editing !== null}
                onClose={() => {
                    setIsAdding(false);
                    setEditing(null);
                }}
                initialData={editing}
                memberId={memberId}
                allMemberEnvelopes={envelopes}
                unitDefinitions={unitDefinitions}
                mainCurrency={currencies.main}
                moneyChoices={currencies.money}
            />
            <TransferFundsForm
                source={envelopeOf(transferFromId)}
                onClose={() => setTransferFromId(null)}
                onSubmit={handleTransfer}
                allEnvelopes={envelopes}
                unitDefinitions={unitDefinitions}
                mainCurrency={currencies.main}
                awaited={awaited}
            />
            <DeleteEnvelopeDialog envelope={envelopeOf(deletingId)} onClose={() => setDeletingId(null)} onConfirm={handleDelete} allEnvelopes={envelopes} />
            <WithdrawForm
                isOpen={isWithdrawing}
                onClose={() => setIsWithdrawing(false)}
                onSubmit={handleWithdraw}
                memberEnvelopes={envelopes}
                unitDefinitions={unitDefinitions}
                mainCurrency={currencies.main}
                awaited={awaited}
                needsParent={!isParent}
            />
            <TransferToPersonForm
                isOpen={isSending}
                onClose={() => setIsSending(false)}
                onSubmit={handleTransferToPerson}
                sourceMemberId={memberId}
                allFamilyMembers={allFamilyMembers}
                sourceMemberEnvelopes={envelopes}
                unitDefinitions={unitDefinitions}
                mainCurrency={currencies.main}
                awaited={awaited}
            />
        </div>
    );
}
