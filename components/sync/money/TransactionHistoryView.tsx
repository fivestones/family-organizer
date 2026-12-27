// components/allowance/TransactionHistoryView.tsx
import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Filter } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { balancesAfter, momentName, useEnvelopeNames, useEnvelopes, useFamilyMembers, useLedger, useWithdrawals, type UnitDefinition } from '@/lib/data';
import { heldIn, totalBalances } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { outcomeInWords } from '@/lib/withdrawals';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge'; // For transaction type

// Define expected Transaction structure based on schema and query
// Needs refinement based on actual query results
interface Transaction {
    id: string;
    amount: number;
    createdAt: string; // ISO String date
    createdBy?: string | null;
    createdByFamilyMemberId?: string | null;
    currency: string;
    transactionType: string;
    description?: string | null;
    // **** UPDATED: These are has-one relationships, so they return objects, not arrays ****
    envelope?: { id: string; name: string; familyMember?: { id: string; name: string } };
    sourceEnvelope?: { id: string; name: string; familyMember?: { id: string; name: string } };
    destinationEnvelope?: { id: string; name: string; familyMember?: { id: string; name: string } };
}


interface TransactionHistoryViewProps {
    mode: 'all' | 'member';
    familyMemberId?: string | null; // Required if mode is 'member'
    unitDefinitions: UnitDefinition[];
    onClose: () => void; // Callback to close/go back
}

const getTransactionActorLabel = (tx: Transaction, familyMemberNamesById: Map<string, string>): string | null => {
    if (tx.createdByFamilyMemberId) {
        const name = familyMemberNamesById.get(tx.createdByFamilyMemberId);
        if (name) return name;
        return 'Unknown family member';
    }

    if (tx.createdBy) {
        return 'Unknown (legacy or shared principal)';
    }

    return null;
};

// **** UPDATED Helper to interpret transaction details ****
const getTransactionDetails = (tx: Transaction, isIntraMemberTransfer: boolean): string => {
    // Safely access the relationships (removed [0] as these are single objects)
    const envelope = tx.envelope; // Envelope directly affected
    const srcEnv = tx.sourceEnvelope;
    const destEnv = tx.destinationEnvelope;
    const srcMember = srcEnv?.familyMember;
    const destMember = destEnv?.familyMember;

    // Get names with fallbacks
    const envName = envelope?.name || '? Envelope';
    const srcEnvName = srcEnv?.name || '? Source Env';
    const destEnvName = destEnv?.name || '? Dest Env';
    const srcMemberName = srcMember?.name || 'Other Member';
    const destMemberName = destMember?.name || 'Other Member';

    // Handle the combined type specifically
    if (isIntraMemberTransfer) {
        // Use source/dest from the 'transfer-in' record
        return `Transfer from ${srcEnvName} to ${destEnvName}`;
    }

    // Original logic for other types
    switch (tx.transactionType) {
        case 'deposit':
            // Check if source info is available (e.g., if it was a transfer-in deposit)
            if (srcMember && srcEnv) {
                return `Deposit from ${srcMemberName} ${srcEnvName}`;
            }
            return `Deposit to ${envName}`; // Basic deposit
        case 'withdrawal':
            // Check if destination info is available (e.g. transfer-out withdrawal)
            if (destMember && destEnv) {
                return `Withdrawal to ${destMemberName} (${destEnvName})`;
            }
            return `Withdrawal from ${envName}`; // Basic withdrawal
        case 'withdrawal-returned':
            return `Withdrawal put back into ${envName}`;
        case 'transfer-in': // Intra-member transfer IN
            // This type might not be used if using transfer-in-person for all receipts?
            // Assuming it means received from same member's other envelope
            return `Transfer from ${srcEnvName} to ${destEnvName || envName}`;
        case 'transfer-out': // Intra-member transfer OUT
            // Assuming it means sent to same member's other envelope
            return `Transfer from ${srcEnvName || envName} to ${destEnvName}`;
        case 'transfer-in-person': // Received from another person
            // Envelope receiving the funds is tx.envelope or tx.destinationEnvelope
            // Source is tx.sourceEnvelope (which has the source member)
            return `Transfer from ${srcMemberName} to ${destEnvName}`; // Shows who sent it and from which of their envelopes
        case 'transfer-out-person': // Sent to another person
            // Envelope losing the funds is tx.envelope or tx.sourceEnvelope
            // Destination is tx.destinationEnvelope (which has the dest member)
            return `Transfer to ${destMemberName}`; // Shows who received it and in which of their envelopes
        default:
            // Fallback using description or type
            const fallbackDetail = tx.description || tx.transactionType || 'Unknown Transaction';
            console.warn('Unhandled transaction type or missing details for:', tx.transactionType, tx);
            return fallbackDetail;
    }
};

// getTransactionStyle - check for intra-member transfer-in case
const getTransactionStyle = (tx: Transaction, isIntraMemberTransfer: boolean): { sign: string; colorClass: string } => {
    if (isIntraMemberTransfer) {
        return { sign: '', colorClass: 'text-foreground' }; // Neutral style
    }
    // Original logic
    if (tx.amount > 0) return { sign: '+', colorClass: 'text-green-600' };
    if (tx.amount < 0) return { sign: '', colorClass: 'text-red-600' };
    return { sign: '', colorClass: 'text-muted-foreground' };
};

// getDisplayTransactionType - check for intra-member transfer-in case
const getDisplayTransactionType = (tx: Transaction, isIntraMemberTransfer: boolean): string => {
    if (isIntraMemberTransfer) {
        return 'Transfer';
    }
    // Original logic
    switch (tx.transactionType) {
        case 'deposit':
            return 'Deposit';
        case 'withdrawal':
            return 'Withdrawal';
        case 'withdrawal-returned':
            return 'Put back';
        case 'transfer-in':
        case 'transfer-out':
            return 'Transfer';
        case 'transfer-in-person':
            return 'Received';
        case 'transfer-out-person':
            return 'Sent';
        // transfer-out (intra-member) is filtered
        // transfer-in (intra-member) handled above
        default:
            return tx.transactionType;
    }
};

const TransactionHistoryView: React.FC<TransactionHistoryViewProps> = ({ mode, familyMemberId, unitDefinitions, onClose }) => {
    const [filterCurrency, setFilterCurrency] = useState<string | null>(null); // null means 'all'
    const [filterEnvelopeId, setFilterEnvelopeId] = useState<string | null>(null);

    // --- Data ---
    // The ledger is read flat from this device's database; an entry is given the names of its envelopes and
    // their owners here, which is all this view shows of them. Archived envelopes are named too.
    const { data: familyMembers } = useFamilyMembers();
    const envelopeNames = useEnvelopeNames();
    const memberEnvelopeIds = useMemo(
        () => (mode === 'member' ? envelopeNames.data.filter((envelope) => envelope.familyMemberId === familyMemberId).map((envelope) => envelope.id) : undefined),
        [mode, familyMemberId, envelopeNames.data]
    );
    const ledger = useLedger({ envelopeIds: memberEnvelopeIds }, { enabled: mode === 'all' || (mode === 'member' && !!familyMemberId) });
    const isLoading = ledger.isLoading || envelopeNames.isLoading;
    const error = ledger.error || envelopeNames.error;
    const familyMemberNamesById = useMemo(
        () => new Map(familyMembers.map((member) => [member.id, member.name || 'Unknown'])),
        [familyMembers]
    );
    const inUse = useEnvelopes(mode === 'member' ? familyMemberId : undefined);
    const withdrawals = useWithdrawals();
    const withdrawalsById = useMemo(() => new Map(withdrawals.data.map((withdrawal) => [withdrawal.id, withdrawal])), [withdrawals.data]);
    // Those someone can look at alone: one member's, with those that were deleted last.
    const envelopeChoices = useMemo(
        () => (mode === 'member' ? envelopeNames.data.filter(({ id }) => memberEnvelopeIds?.includes(id)).sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.name.localeCompare(b.name)) : []),
        [envelopeNames.data, memberEnvelopeIds, mode]
    );
    /** What was held after each: in the envelope that is chosen, or in all of them. */
    const balances = useMemo(() => {
        const inSight = new Set(filterEnvelopeId ? [filterEnvelopeId] : (memberEnvelopeIds ?? envelopeNames.data.map(({ id }) => id)));
        return balancesAfter(ledger.data, inSight, totalBalances(inUse.data.filter(({ id }) => inSight.has(id))));
    }, [envelopeNames.data, filterEnvelopeId, inUse.data, ledger.data, memberEnvelopeIds]);
    const data: Transaction[] = useMemo(() => {
        const envelopesById = new Map(envelopeNames.data.map((envelope) => [envelope.id, envelope]));
        const named = (envelopeId: string | null) => {
            const envelope = envelopeId ? envelopesById.get(envelopeId) : undefined;
            if (!envelope) return undefined;
            const ownerName = envelope.familyMemberId ? familyMemberNamesById.get(envelope.familyMemberId) : undefined;
            return { id: envelope.id, name: envelope.name, familyMember: envelope.familyMemberId && ownerName ? { id: envelope.familyMemberId, name: ownerName } : undefined };
        };
        return ledger.data.map((entry) => ({
            id: entry.id,
            amount: entry.amount,
            createdAt: entry.createdAt,
            createdByFamilyMemberId: entry.createdBy,
            currency: entry.currency,
            transactionType: entry.type,
            description: entry.description,
            envelope: named(entry.envelopeId),
            sourceEnvelope: named(entry.sourceEnvelopeId),
            destinationEnvelope: named(entry.destinationEnvelopeId),
        }));
    }, [ledger.data, envelopeNames.data, familyMemberNamesById]);

    // --- Data Processing & Filtering ---
    const processedTransactions: Transaction[] = useMemo(() => {
        if (isLoading || error || !data) return [];

        const rawTxs: Transaction[] = [...data];

        let finalTxs = rawTxs;

        // Of one envelope alone, everything in or out of it is shown, and each as that.
        if (filterEnvelopeId) finalTxs = rawTxs.filter((tx) => tx.envelope?.id === filterEnvelopeId);
        // Only filter if in member view mode
        else if (mode === 'member' && familyMemberId) {
            finalTxs = rawTxs.filter((tx) => {
                // Check if it's an intra-member transfer-out
                const srcEnv = tx.sourceEnvelope;
                const destEnv = tx.destinationEnvelope;
                const isIntraMemberTransferOut =
                    tx.transactionType === 'transfer-out' && srcEnv?.familyMember?.id === familyMemberId && destEnv?.familyMember?.id === familyMemberId;

                // Exclude (return false) if it IS an intra-member transfer-out
                return !isIntraMemberTransferOut;
            });
        }

        // Sort the results
        finalTxs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return finalTxs;
    }, [data, isLoading, error, filterEnvelopeId, mode, familyMemberId]);

    // Get unique currencies for the filter dropdown
    const availableCurrencies = useMemo(() => {
        // The row an envelope opens with is in no currency in particular.
        const currencies = new Set(processedTransactions.filter((tx) => tx.transactionType !== 'init').map((tx) => tx.currency));
        return Array.from(currencies).sort();
    }, [processedTransactions]);

    // Apply currency filter
    const filteredTransactions = useMemo(() => {
        if (!filterCurrency) return processedTransactions; // No filter applied
        return processedTransactions.filter((tx) => tx.currency === filterCurrency);
    }, [processedTransactions, filterCurrency]);

    // Sort transactions by date (descending) - API might handle this via query ($orderBy)
    const sortedTransactions = useMemo(() => {
        return [...filteredTransactions].sort((a, b) => {
            try {
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            } catch {
                return 0; // Fallback sort
            }
        });
    }, [filteredTransactions]);

    // --- Render Logic ---
    if (isLoading) return <div className="p-4">Loading transactions...</div>;
    if (error) return <div className="p-4 text-red-600">Error loading transactions: {error.message}</div>;

    return (
        <Card className="h-full flex flex-col">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b pb-2">
                <div className="flex items-center space-x-2">
                    <Button variant="ghost" size="icon" onClick={onClose} aria-label="Go Back">
                        <ArrowLeft className="h-5 w-5" />
                    </Button>
                    <CardTitle className="text-lg font-semibold">{mode === 'member' ? 'Member Transactions' : 'All Transactions'}</CardTitle>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <Filter className="h-4 w-4 text-muted-foreground" aria-hidden />
                    {envelopeChoices.length > 1 ? (
                        <Select value={filterEnvelopeId ?? 'all'} onValueChange={(value) => setFilterEnvelopeId(value === 'all' ? null : value)}>
                            <SelectTrigger className="w-[160px]" aria-label="Envelope">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Envelopes</SelectItem>
                                {envelopeChoices.map(({ id, name, isArchived }) => (
                                    <SelectItem key={id} value={id}>
                                        {name}
                                        {isArchived ? ' (deleted)' : ''}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    ) : null}
                    <Select value={filterCurrency || 'all'} onValueChange={(value) => setFilterCurrency(value === 'all' ? null : value)}>
                        <SelectTrigger className="w-[140px]" aria-label="Currency">
                            <SelectValue placeholder="Filter Currency" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Currencies</SelectItem>
                            {availableCurrencies.map((currency) => (
                                <SelectItem key={currency} value={currency}>
                                    {currency}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </CardHeader>
            <CardContent className="flex-grow p-0 overflow-hidden">
                <ScrollArea className="h-full p-4">
                    {filteredTransactions.length === 0 ? (
                        <p className="text-center text-muted-foreground py-10">No transactions found{filterCurrency ? ` for ${filterCurrency}` : ''}.</p>
                    ) : (
                        <ul className="space-y-4">
                            {filteredTransactions.map((tx) => {
                                // Determine if this 'transfer-in' is the one we kept for an intra-member transfer
                                const isIntraMemberTransfer =
                                    mode === 'member' && // Only apply in member mode
                                    !filterEnvelopeId &&
                                    tx.transactionType === 'transfer-in' &&
                                    tx.sourceEnvelope?.familyMember?.id === familyMemberId &&
                                    tx.destinationEnvelope?.familyMember?.id === familyMemberId;

                                // Use the updated helper functions, passing the flag
                                const { sign, colorClass } = getTransactionStyle(tx, isIntraMemberTransfer);
                                const details = getTransactionDetails(tx, isIntraMemberTransfer);
                                const actorLabel = getTransactionActorLabel(tx, familyMemberNamesById);
                                const displayAmount = isIntraMemberTransfer ? Math.abs(tx.amount) : tx.amount; // Use absolute only for the styled intra-member one
                                const formattedAmountString = formatBalances({ [tx.currency]: Math.abs(displayAmount) }, unitDefinitions); // Format absolute for consistency display
                                const displayType = getDisplayTransactionType(tx, isIntraMemberTransfer);
                                const withdrawal = withdrawalsById.get(tx.id);
                                const balance = tx.transactionType === 'init' ? undefined : balances.get(tx.id);

                                return (
                                    <li key={tx.id} className="flex items-center space-x-4 border-b pb-3 last:border-b-0">
                                        {/* Amount Display */}
                                        <div className="flex-shrink-0 w-24 text-right pr-2">
                                            {/* An envelope's opening row moved nothing, so it shows no amount in a currency nobody chose */}
                                            {tx.transactionType !== 'init' && (
                                                <>
                                                    <span className={`text-lg font-semibold ${colorClass}`}>
                                                        {/* Show sign only if NOT the specially styled intra-member transfer */}
                                                        {!isIntraMemberTransfer && tx.amount > 0 ? '+' : ''}
                                                        {formattedAmountString}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground block">{tx.currency}</span>
                                                </>
                                            )}
                                        </div>
                                        {/* Details Display */}
                                        <div className="flex-grow">
                                            {/* Use the potentially more detailed 'details' string */}
                                            <p className="text-sm font-medium leading-none">{details}</p>
                                            {/* Show explicit description only if it exists AND differs from the generated details */}
                                            {tx.description && tx.description !== details && (
                                                <p className="text-xs text-muted-foreground pt-1 italic">{tx.description}</p>
                                            )}
                                            <p className="text-xs text-muted-foreground pt-1">{momentName(tx.createdAt, 'short')}</p>
                                            {actorLabel && <p className="text-xs text-muted-foreground pt-1">Created by {actorLabel}</p>}
                                            {withdrawal && (
                                                <p className={`pt-1 text-xs font-medium ${withdrawal.outcome === null ? 'text-amber-700' : 'text-muted-foreground'}`}>
                                                    {outcomeInWords(withdrawal, (id) => familyMemberNamesById.get(id) ?? 'someone')}
                                                </p>
                                            )}
                                        </div>
                                        {/* Transaction type, and what there was after it */}
                                        <div className="flex flex-shrink-0 flex-col items-end gap-1.5">
                                            <Badge variant="outline">{displayType}</Badge>
                                            {balance !== undefined && (
                                                <p className="text-xs tabular-nums text-muted-foreground" data-testid={`balance-after-${tx.id}`}>
                                                    {filterEnvelopeId ? 'Balance' : 'Total'} {formatBalances({ [tx.currency]: heldIn({ balances: { [tx.currency]: balance } }, tx.currency, unitDefinitions) }, unitDefinitions)}
                                                </p>
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </ScrollArea>
            </CardContent>
        </Card>
    );
};

export default TransactionHistoryView;
