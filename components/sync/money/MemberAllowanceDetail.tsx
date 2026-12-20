// components/allowance/MemberAllowanceDetail.tsx
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Loader2, Check, ChevronsUpDown, MinusCircle, Users, History, Target, Settings, Save, CalendarDays, Info } from 'lucide-react'; // Added Settings, Save, CalendarDays, Info
// --- Shadcn UI Imports ---
import { cn } from '@/lib/utils';
// --- REMOVED Command Imports ---
// import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
// --- REMOVED Popover Imports ---
// import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'; // Import Select components
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'; // Import RadioGroup
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card'; // Import Card components
// --- Import Components ---
import EnvelopeItem from './EnvelopeItem';
import AddEditEnvelopeForm from './AddEditEnvelopeForm';
import TransferFundsForm from '@/components/allowance/TransferFundsForm'; // From envelope to envelope of the same person
import DeleteEnvelopeDialog from '@/components/allowance/DeleteEnvelopeDialog';
// --- REMOVED DefineUnitForm Import (Handled by CurrencySelector) ---
// import DefineUnitForm from '@/components/allowance/DefineUnitForm';
import WithdrawForm from '@/components/allowance/WithdrawForm';
import TransferToPersonForm from './TransferToPersonForm';
import TransactionHistoryView from './TransactionHistoryView';
import CombinedBalanceDisplay from '@/components/allowance/CombinedBalanceDisplay';
import { PaydaySettings } from './PaydaySettings';
import CurrencySelector from '@/components/CurrencySelector'; // +++ Import CurrencySelector +++

// --- Import Utilities ---
import {
    ensureFirstEnvelope,
    refreshExchangeRates,
    requestFinance,
    setDefaultEnvelope,
    updateFamilyMember,
    useEnvelopes,
    useExchangeRates,
    useFamilyMember,
    type Envelope,
    type ReconcileResult,
    type UnitDefinition,
} from '@/lib/data';
import { claimRateRefresh, combineBalances, totalBalances as sumBalances } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';

// +++ NEW IMPORTS +++
import { useCurrentMember, useIsParent } from '@/components/sync/session';
import { validateRestriction } from '@/lib/auth-utils';
import { RestrictedButton } from '@/components/ui/RestrictedButton';

// --- Types ---
interface BasicFamilyMember {
    id: string;
    name: string;
}

// --- Component Props ---
interface MemberAllowanceDetailProps {
    memberId: string; // Changed from string | null previously? Ensure consistency.
    allFamilyMembers: BasicFamilyMember[]; // Added prop
    allMonetaryCurrenciesInUse: string[]; // e.g., ["USD", "NPR", "EUR"] - this is passed from parent
    unitDefinitions: UnitDefinition[];
}

// --- Constants ---
// --- REMOVED db initialization (passed as prop) ---

// Define props for the component
// interface MemberAllowanceDetailProps {
//     //
//     memberId: string; //
// }

// **** Destructure new props ****
export default function MemberAllowanceDetail({
    memberId,
    allFamilyMembers,
    allMonetaryCurrenciesInUse,
    unitDefinitions,
}: MemberAllowanceDetailProps) {
    const { toast } = useToast();
    // +++ NEW: Get Auth Context +++
    const currentUser = useCurrentMember();
    const isParentMode = useIsParent();

    const hasInitializedEnvelope = useRef(false);
    const hasSetInitialCurrency = useRef(false);
    const reconciliationSignatures = useRef(new Set<string>());

    // --- State ---
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [envelopeToEdit, setEnvelopeToEdit] = useState<Envelope | null>(null);
    const [transferSourceEnvelopeId, setTransferSourceEnvelopeId] = useState<string | null>(null);
    const [envelopeToDelete, setEnvelopeToDelete] = useState<Envelope | null>(null);
    // --- REMOVED isDefineUnitModalOpen (Handled by CurrencySelector) ---
    // const [isDefineUnitModalOpen, setIsDefineUnitModalOpen] = useState(false);
    const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
    const [isTransferToPersonModalOpen, setIsTransferToPersonModalOpen] = useState(false);
    const [selectedDisplayCurrency, setSelectedDisplayCurrency] = useState<string | null>(null);
    const [isLoadingRates, setIsLoadingRates] = useState(false);
    const [showingTransactions, setShowingTransactions] = useState(false);

    // ... (form states) ...
    const [depositAmount, setDepositAmount] = useState('');
    const [depositCurrency, setDepositCurrency] = useState('USD');
    const [depositDescription, setDepositDescription] = useState('');
    const [isDepositing, setIsDepositing] = useState(false);
    // --- REMOVED Currency Popover/Search/Ref State (Handled by CurrencySelector) ---
    // const [isCurrencyPopoverOpen, setIsCurrencyPopoverOpen] = useState(false);
    // const [currencySearchInput, setCurrencySearchInput] = useState('');
    // const itemSelectedRef = useRef(false);
    const [hasFetchedInitialPrefs, setHasFetchedInitialPrefs] = useState(false);
    const [combinedValue, setCombinedValue] = useState<number | null>(null);
    /** When each currency pair was last sent for a background rate refresh. */
    const rateRefreshAttempts = useRef(new Map<string, number>());
    const [tooltipLines, setTooltipLines] = useState<string[]>([]);
    const [nonMonetaryBalances, setNonMonetaryBalances] = useState<{ [c: string]: number }>({});

    // --- Data ---
    // The member, their envelopes and the exchange rates last fetched, each from this device's own database.
    const memberRead = useFamilyMember(memberId);
    const envelopesRead = useEnvelopes(memberId);
    const { data: rates } = useExchangeRates();
    const member = memberRead.data ?? undefined;
    const envelopes: Envelope[] = envelopesRead.data;
    const isLoadingData = memberRead.isLoading || envelopesRead.isLoading;
    const errorData = memberRead.error || envelopesRead.error;

    const isLastEnvelope = envelopes.length === 1;

    // The server checks each of the member's balances against its ledger when a parent opens the page, and says
    // so if it had to put one right. With both written together that should never be needed.
    useEffect(() => {
        if (isLoadingData || envelopes.length === 0 || !isParentMode) return;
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
    }, [envelopes.length, isLoadingData, isParentMode, memberId, toast]);

    // --- Generate Currency Options for Deposit & Allowance (using props) ---
    // Using a single computed list for both deposit and allowance currency dropdowns
    const depositAndAllowanceCurrencyOptions = useMemo(() => {
        const codes = new Set<string>();
        // Add codes from global definitions
        unitDefinitions.forEach((def) => codes.add(def.code.toUpperCase()));
        // Add codes currently used across *all* monetary balances (passed via prop)
        allMonetaryCurrenciesInUse.forEach((code) => codes.add(code.toUpperCase()));
        // Add codes currently used in *this member's* envelopes (in case they have unique non-monetary)
        // TODO: need to get all codes form every family member's envelopes, not just this one member's envelopes
        envelopes.forEach((env) => {
            if (env.balances) {
                Object.keys(env.balances).forEach((code) => codes.add(code.toUpperCase()));
            }
        });
        // Ensure common defaults like USD are present if defined or 3 letters
        const unitDefMap = new Map(unitDefinitions.map((def) => [def.code.toUpperCase(), def]));
        ['USD'].forEach((c) => {
            const def = unitDefMap.get(c);
            const isMonetary = def?.isMonetary ?? c.length === 3;
            if (isMonetary || codes.has(c)) {
                // Add if monetary or already used
                codes.add(c);
            }
        });

        const sortedCodes = Array.from(codes).sort();

        // Generate label including symbol/name from definitions
        const optionsWithLabels = sortedCodes.map((code) => {
            const def = unitDefMap.get(code);
            const symbol = def?.symbol;
            const name = def?.name;
            let label = code;
            if (symbol && name) label = `${code} (${symbol} - ${name})`;
            else if (symbol) label = `${code} (${symbol})`;
            else if (name) label = `${code} (${name})`;
            return { value: code, label: label };
        });

        return [
            ...optionsWithLabels,
            { value: '__DEFINE_NEW__', label: 'Define New Unit...' }, // Keep define new option
        ];
    }, [unitDefinitions, allMonetaryCurrenciesInUse, envelopes]);

    // --- Calculate Total Balances ---
    const totalBalances = useMemo(() => {
        const totals: { [currency: string]: number } = {};
        envelopes.forEach((envelope) => {
            if (envelope.balances) {
                Object.entries(envelope.balances).forEach(([currency, amount]) => {
                    totals[currency] = (totals[currency] || 0) + amount;
                });
            }
        });
        return totals;
    }, [envelopes]);

    // --- Helper to find first available monetary currency ---
    const getFirstMonetaryCurrency = useCallback(() => {
        const unitDefMap = new Map(unitDefinitions.map((def) => [def.code.toUpperCase(), def]));
        for (const code in totalBalances) {
            if (totalBalances[code] > 0) {
                const definition = unitDefMap.get(code.toUpperCase());
                const isMonetary = definition?.isMonetary ?? code.length === 3;
                if (isMonetary) {
                    return code;
                }
            }
        }
        // Fallback if no monetary currency found with balance
        const firstMonetaryDef = unitDefinitions.find((def) => def.isMonetary);
        return firstMonetaryDef?.code || 'USD'; // Absolute fallback
    }, [totalBalances, unitDefinitions]);

    // --- Effect for Initial Setup (Envelope & Currency Pref) ---
    useEffect(() => {
        if (isLoadingData || !member || hasFetchedInitialPrefs) return;
        // ... (logic to set initial selectedDisplayCurrency based on pref or default) ...
        console.log('Initial Pref/Default currency:', member.lastDisplayCurrency);
        let initialCurrency = member.lastDisplayCurrency;

        if (!initialCurrency || !allMonetaryCurrenciesInUse.includes(initialCurrency)) {
            initialCurrency = getFirstMonetaryCurrency();
            console.log('Pref missing or invalid, using default:', initialCurrency);
        }
        setSelectedDisplayCurrency(initialCurrency);
        setHasFetchedInitialPrefs(true); // Mark pref as fetched/set

        // A member with no envelope is given one by the server; one with envelopes and no default has the first
        // made their default, which this device may do itself.
        if (!hasInitializedEnvelope.current) {
            hasInitializedEnvelope.current = true;
            if (envelopes.length === 0) {
                ensureFirstEnvelope(memberId)
                    .then(() => toast({ title: "Created 'Savings' envelope." }))
                    .catch((err) => {
                        console.error('Failed to create initial Savings envelope:', err);
                        toast({ title: 'Error', description: err.message || 'Could not create envelope.', variant: 'destructive' });
                        hasInitializedEnvelope.current = false; // Allow retry if failed
                    });
            } else if (!envelopes.some((env: Envelope) => env.isDefault)) {
                setDefaultEnvelope(memberId, envelopes[0].id)
                    .then(() => toast({ title: 'Default Set', description: `Set '${envelopes[0].name}' as default.` }))
                    .catch((err) => {
                        console.error('Failed to set default envelope automatically:', err);
                        hasInitializedEnvelope.current = false;
                    });
            }
        }
    }, [isLoadingData, member, envelopes, hasFetchedInitialPrefs, allMonetaryCurrenciesInUse, getFirstMonetaryCurrency, unitDefinitions, memberId, toast]);

    // --- The combined balance ---
    // Worked out from the rates this device holds, so the figure is complete at once. A balance with no rate is
    // shown apart from the total. Where a rate is missing or old the server is asked for newer ones, in the
    // background; they arrive by sync and the figure works itself out again.
    useEffect(() => {
        if (!selectedDisplayCurrency || isLoadingData || !hasFetchedInitialPrefs) {
            setCombinedValue(null);
            setTooltipLines([]);
            setNonMonetaryBalances({});
            setIsLoadingRates(false);
            return;
        }
        const result = combineBalances({ totalBalances, displayCurrency: selectedDisplayCurrency, unitDefinitions, rates });
        setCombinedValue(result.combinedTotal);
        setTooltipLines(result.lines);
        setNonMonetaryBalances(result.separateBalances);
        setIsLoadingRates(false);

        if (claimRateRefresh(result.pairsNeedingRefresh, rateRefreshAttempts.current).length === 0) return;
        // With no connection the figure stands on the rates the device has.
        refreshExchangeRates().catch(() => undefined);
    }, [selectedDisplayCurrency, totalBalances, unitDefinitions, rates, hasFetchedInitialPrefs, isLoadingData]);

    // --- Event Handlers ---
    const handleDeposit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!memberId || isDepositing || !member) return;

        const amount = parseFloat(depositAmount);
        if (isNaN(amount) || amount <= 0) {
            toast({ title: 'Invalid Amount', variant: 'destructive' });
            return;
        }
        // **** UPDATED: Validate typed currency format ****
        const finalDepositCurrency = depositCurrency.trim().toUpperCase();
        if (!finalDepositCurrency || finalDepositCurrency === '__DEFINE_NEW__') {
            toast({ title: 'Invalid Currency', description: 'Please select or define a currency/unit.', variant: 'destructive' });
            return;
        }

        // ... (rest of deposit logic using finalDepositCurrency) ...
        const defaultEnvelope = envelopes.find((env) => env.isDefault);
        if (!defaultEnvelope) {
            toast({ title: 'Deposit Failed', description: 'Default envelope not found.', variant: 'destructive' });
            return;
        }

        setIsDepositing(true);
        try {
            await requestFinance({
                operation: 'deposit',
                envelopeId: defaultEnvelope.id,
                amount,
                currency: finalDepositCurrency,
                description: depositDescription.trim() || `Deposit to ${member?.name}`,
            });
            toast({ title: 'Success', description: `Deposited ${finalDepositCurrency} ${amount}` });
            setDepositAmount('');
            // setDepositCurrency('USD'); // Reset or keep?
            setDepositDescription('');
        } catch (err: any) {
            console.error('Failed to deposit:', err);
            toast({ title: 'Deposit Failed', description: err.message, variant: 'destructive' });
        } finally {
            setIsDepositing(false);
        }
    };

    // --- Other Handlers ---
    // ... (AddClick, EditClick, TransferClick, DeleteClick, TransferSubmit, DeleteConfirm, WithdrawClick, TransferToPersonClick, ShowTransactionsClick, DisplayCurrencyChange) ...
    const handleAddClick = () => setIsAddModalOpen(true);
    const handleEditClick = useCallback(
        (envelopeId: string) => {
            const envelope = envelopes.find((e) => e.id === envelopeId);
            if (envelope) {
                setEnvelopeToEdit(envelope);
                setIsEditModalOpen(true);
            }
        },
        [envelopes]
    );

    const handleTransferClick = useCallback((sourceId: string) => {
        setTransferSourceEnvelopeId(sourceId);
        setIsTransferModalOpen(true);
    }, []);

    const handleDeleteClick = useCallback(
        (envelopeId: string) => {
            const envelope = envelopes.find((e) => e.id === envelopeId);
            if (envelope) {
                // Prevent opening delete modal for the last envelope
                if (isLastEnvelope) {
                    toast({ title: 'Action Denied', description: 'Cannot delete the last envelope.', variant: 'destructive' });
                    return;
                }
                setEnvelopeToDelete(envelope);
                setIsDeleteModalOpen(true);
            }
        },
        [envelopes, isLastEnvelope, toast]
    ); // Added isLastEnvelope and toast dependencies //

    // **** NEW: Handler for Withdraw Button Click ****
    const handleWithdrawClick = () => {
        // Ensure there's an envelope to withdraw from before opening
        if (!envelopes || envelopes.length === 0) {
            toast({ title: 'Action Denied', description: 'You need at least one envelope to withdraw funds.', variant: 'destructive' });
            return;
        }
        setIsWithdrawModalOpen(true);
    };

    // **** NEW: Handler for Transfer to Person Button Click ****
    const handleTransferToPersonClick = () => {
        const otherMembers = allFamilyMembers.filter((m) => m.id !== memberId);
        if (!otherMembers || otherMembers.length === 0) {
            toast({ title: 'Action Denied', description: 'No other family members available to transfer to.', variant: 'destructive' });
            return;
        }
        if (!envelopes || envelopes.length === 0) {
            toast({ title: 'Action Denied', description: 'You need at least one envelope with funds to initiate a transfer.', variant: 'destructive' });
            return;
        }
        setIsTransferToPersonModalOpen(true);
    };

    // **** NEW: Handler to show transactions ****
    const handleShowTransactionsClick = () => {
        setShowingTransactions(true);
    };

    // --- **** NEW Handler to Change Display Currency **** ---
    const handleDisplayCurrencyChange = useCallback(
        (newCurrency: string) => {
            if (newCurrency && newCurrency !== selectedDisplayCurrency) {
                setSelectedDisplayCurrency(newCurrency);
                // Store preference asynchronously
                updateFamilyMember(memberId, { lastDisplayCurrency: newCurrency }).catch((err) =>
                    toast({ title: 'Warning', description: 'Could not save currency preference.', variant: 'default' })
                );
            }
        },
        [selectedDisplayCurrency, memberId, toast]
    );

    // --- Modal Submit Handlers & Callbacks ---
    // ... (handleTransferSubmit, handleDeleteConfirm, handleUnitDefined, handleWithdrawSubmit, handleTransferToPersonSubmit) ...
    const handleTransferSubmit = async (amount: number, currency: string, destinationEnvelopeId: string) => {
        // Basic validation moved to form, but keep checks here too
        if (!transferSourceEnvelopeId || !destinationEnvelopeId || amount <= 0) return;

        const sourceEnvelope = envelopes.find((e) => e.id === transferSourceEnvelopeId); //
        const destinationEnvelope = envelopes.find((e) => e.id === destinationEnvelopeId); //

        if (!sourceEnvelope || !destinationEnvelope) {
            toast({ title: 'Error', description: 'Could not find source or destination envelope.', variant: 'destructive' }); //
            return; //
        }

        // More robust validation before calling utility
        const sourceBalance = sourceEnvelope.balances?.[currency] ?? 0;
        if (amount > sourceBalance) {
            toast({
                title: 'Transfer Failed',
                description: `Insufficient ${currency} funds in ${sourceEnvelope.name}.`,
                variant: 'destructive',
            });
            return;
        }

        try {
            await requestFinance({ operation: 'transfer', sourceEnvelopeId: sourceEnvelope.id, destinationEnvelopeId: destinationEnvelope.id, amount, currency });
            toast({ title: 'Success', description: 'Funds transferred.' }); //
            setIsTransferModalOpen(false); //
            setTransferSourceEnvelopeId(null); //
        } catch (err: any) {
            toast({ title: 'Transfer Failed', description: err.message, variant: 'destructive' }); //
            // Don't close modal on error? Or handle within form? Decide on desired UX.
        }
    };

    const handleDeleteConfirm = async (transferTargetId: string, newDefaultId: string | null) => {
        if (!envelopeToDelete || !transferTargetId) return;
        // Added check: prevent deletion if it's the last one (belt-and-suspenders)
        if (envelopes.length <= 1) {
            toast({ title: 'Delete Failed', description: 'Cannot delete the last envelope.', variant: 'destructive' });
            setIsDeleteModalOpen(false);
            setEnvelopeToDelete(null);
            return;
        }

        try {
            await requestFinance({ operation: 'archive', envelopeId: envelopeToDelete.id, transferToEnvelopeId: transferTargetId, newDefaultEnvelopeId: newDefaultId });
            toast({ title: 'Success', description: `Envelope '${envelopeToDelete.name}' deleted.` }); //
            setIsDeleteModalOpen(false); //
            setEnvelopeToDelete(null); //
        } catch (err: any) {
            toast({ title: 'Delete Failed', description: err.message, variant: 'destructive' }); //
            // Consider keeping modal open on failure?
        }
    };

    // --- REMOVED handleUnitDefined (Handled by CurrencySelector) ---
    // const handleUnitDefined = (newCode: string) => {
    //     setIsDefineUnitModalOpen(false);
    //     // Update both deposit and allowance currency if the user defines a new one
    //     setDepositCurrency(newCode);
    //     setCurrencySearchInput(newCode);
    //     setAllowanceCurrencyInput(newCode); // Set allowance currency too
    //     setAllowanceCurrencySearch(newCode);
    // };

    const handleWithdrawSubmit = async (envelopeId: string, amount: number, currency: string, description?: string) => {
        const envelopeToWithdrawFrom = envelopes.find((e) => e.id === envelopeId);
        if (!envelopeToWithdrawFrom) {
            toast({ title: 'Error', description: 'Could not find the specified envelope.', variant: 'destructive' });
            return;
        }

        try {
            // Pass values to the utility function
            await requestFinance({ operation: 'withdraw', envelopeId: envelopeToWithdrawFrom.id, amount, currency, description });
            toast({ title: 'Success', description: 'Withdrawal successful.' });
            setIsWithdrawModalOpen(false); // Close modal on success
        } catch (err: any) {
            console.error('Withdrawal failed:', err);
            toast({ title: 'Withdrawal Failed', description: err.message || 'Could not process withdrawal.', variant: 'destructive' });
            // Keep modal open on error
        }
    };

    // **** NEW: Handler for TransferToPersonForm Submission ****
    const handleTransferToPersonSubmit = async (
        sourceEnvelopeId: string,
        // Receive the full destination envelope object
        destinationDefaultEnvelope: Envelope,
        amount: number,
        currency: string,
        description?: string
    ) => {
        const sourceEnvelope = envelopes.find((e) => e.id === sourceEnvelopeId);
        if (!sourceEnvelope) {
            toast({ title: 'Error', description: 'Source envelope not found.', variant: 'destructive' });
            return;
        }

        try {
            // **** Use the passed destinationDefaultEnvelope directly ****
            await requestFinance({ operation: 'transfer-person', sourceEnvelopeId: sourceEnvelope.id, destinationEnvelopeId: destinationDefaultEnvelope.id, amount, currency, description });

            toast({ title: 'Success', description: 'Funds transferred successfully.' });
            setIsTransferToPersonModalOpen(false); // Close modal on success
        } catch (err: any) {
            console.error('Transfer to person failed:', err);
            toast({ title: 'Transfer Failed', description: err.message || 'Could not complete transfer.', variant: 'destructive' });
            // Keep modal open on error
        }
    };

    // --- Render Logic ---
    if (!memberId) return <div className="p-4">Error: Missing required data.</div>;
    if (isLoadingData && !member) return <div className="p-4">Loading member details...</div>; // Show loading only if member isn't available yet
    if (errorData) return <div className="p-4 text-red-600">Error loading details: {errorData.message}</div>;
    if (!member) return <div className="p-4 text-muted-foreground">Member details not found.</div>;

    // --- Conditional Rendering for Transactions ---
    if (showingTransactions) {
        return (
            <div className="h-full">
                {' '}
                {/* Ensure container takes height */}
                <TransactionHistoryView
                    mode="member"
                    familyMemberId={memberId}
                    unitDefinitions={unitDefinitions}
                    onClose={() => setShowingTransactions(false)} // Set state back to false
                />
            </div>
        );
    }

    // +++ Permission Logic +++
    const isParent = isParentMode;
    const isSelf = currentUser?.id === memberId;
    const canInteract = isParent || isSelf;
    const restrictionMsg = `You need to be logged in as ${member.name} or a parent to use this function.`;

    // --- Original Allowance Detail View ---
    return (
        // Use h-full and flex/flex-col if needed to ensure height consistency
        <div className="p-4 space-y-6 border rounded-lg bg-card text-card-foreground h-full flex flex-col">
            {/* Header Section */}
            <div className="flex justify-between items-center pb-4 border-b">
                <h2 className="text-xl font-bold">Allowance for {member.name}</h2>
                {/* **** NEW: Show Transactions Button **** */}
                <Button variant="outline" size="sm" onClick={handleShowTransactionsClick}>
                    <History className="mr-2 h-4 w-4" />
                    View History
                </Button>
            </div>
            {/* Wrap content in a flex-grow ScrollArea */}
            <ScrollArea className="flex-grow -mr-4 pr-4">
                <div className="space-y-6 pb-4">
                    {isParent && <PaydaySettings member={member} />}

                    {/* Deposit Section */}
                    {isParent && (
                        <section className="p-4 border rounded-md">
                            <h3 className="text-lg font-semibold mb-3">Add to Allowance (Manual Deposit)</h3>
                            <form onSubmit={handleDeposit} className="space-y-3">
                                {/* Deposit Amount */}
                                <div>
                                    <Label htmlFor="deposit-amount">Amount</Label>
                                    <Input
                                        id="deposit-amount"
                                        type="number"
                                        value={depositAmount}
                                        onChange={(e) => setDepositAmount(e.target.value)}
                                        placeholder="e.g., 10.00"
                                        step="0.01"
                                        required
                                        disabled={isDepositing}
                                    />
                                </div>
                                {/* Deposit Currency */}
                                <div>
                                    <Label htmlFor="deposit-currency-input">Currency/Unit</Label>
                                    {/* +++ Use CurrencySelector for Deposit +++ */}
                                    <CurrencySelector
                                        value={depositCurrency}
                                        onChange={setDepositCurrency}
                                        currencyOptions={depositAndAllowanceCurrencyOptions}
                                        unitDefinitions={unitDefinitions}
                                        disabled={isDepositing}
                                        placeholder="Select or type unit..."
                                    />
                                </div>
                                {/* Deposit Description */}
                                <div>
                                    <Label htmlFor="deposit-description">Description (Optional)</Label>
                                    <Input
                                        id="deposit-description"
                                        type="text"
                                        value={depositDescription}
                                        onChange={(e) => setDepositDescription(e.target.value)}
                                        placeholder="e.g., Weekly allowance"
                                        disabled={isDepositing}
                                    />
                                </div>
                                <Button type="submit" disabled={isDepositing}>
                                    {isDepositing ? (
                                        <>
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Depositing...
                                        </>
                                    ) : (
                                        'Deposit Funds'
                                    )}
                                </Button>
                            </form>
                        </section>
                    )}

                    {/* Total Allowance Display & Actions */}
                    <section className="p-4 border rounded-md bg-muted/50">
                        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                            {/* Balance Display */}
                            <div className="flex-grow">
                                <h3 className="text-lg font-semibold mb-1">Total Balance</h3>
                                {/* Use CombinedBalanceDisplay */}
                                {selectedDisplayCurrency ? (
                                    <CombinedBalanceDisplay
                                        totalBalances={totalBalances}
                                        displayCurrency={selectedDisplayCurrency}
                                        combinedMonetaryValue={combinedValue} // Pass calculated value
                                        nonMonetaryBalances={nonMonetaryBalances} // Pass separated balances
                                        tooltipLines={tooltipLines} // Pass breakdown lines
                                        unitDefinitions={unitDefinitions}
                                        onCurrencyChange={handleDisplayCurrencyChange}
                                        className="mt-1"
                                        isLoading={isLoadingRates || (!hasFetchedInitialPrefs && isLoadingData)} // Combine loading states
                                        // **** NEW: Pass all monetary currencies ****
                                        allMonetaryCurrenciesInUse={allMonetaryCurrenciesInUse}
                                    />
                                ) : (
                                    // Fallback (should only show briefly during initial load)
                                    <p className="text-lg font-medium opacity-50">{formatBalances(totalBalances, unitDefinitions)}</p>
                                )}
                            </div>
                            {/* Action Buttons */}
                            <div className="flex flex-col sm:flex-row gap-2 shrink-0 pt-1">
                                <RestrictedButton
                                    isRestricted={!canInteract}
                                    restrictionMessage={restrictionMsg}
                                    variant="outline"
                                    onClick={handleWithdrawClick}
                                >
                                    {' '}
                                    <MinusCircle className="mr-2 h-4 w-4" /> Withdraw{' '}
                                </RestrictedButton>
                                {/* **** UPDATED: Added onClick handler **** */}
                                <RestrictedButton
                                    isRestricted={!canInteract}
                                    restrictionMessage={restrictionMsg}
                                    variant="outline"
                                    onClick={handleTransferToPersonClick}
                                >
                                    {' '}
                                    <Users className="mr-2 h-4 w-4" /> Transfer to Person{' '}
                                </RestrictedButton>
                            </div>
                        </div>
                    </section>

                    {/* Envelopes Section */}
                    <section>
                        {/* ... Envelope list mapping EnvelopeItem ... */}
                        <div className="flex justify-between items-center mb-3">
                            <h3 className="text-lg font-semibold">Envelopes</h3>
                            <RestrictedButton isRestricted={!canInteract} restrictionMessage={restrictionMsg} onClick={handleAddClick} size="sm">
                                + Add Envelope
                            </RestrictedButton>
                        </div>
                        {/* ... loading/empty states ... */}
                        {envelopes.length === 0 && !isLoadingData && <p className="text-muted-foreground italic">No envelopes created yet.</p>}
                        {isLoadingData && envelopes.length === 0 && <p className="text-muted-foreground italic">Loading envelopes...</p>}
                        <div>
                            {envelopes.map((envelope) => (
                                <EnvelopeItem
                                    key={envelope.id}
                                    envelope={envelope}
                                    isLastEnvelope={isLastEnvelope}
                                    unitDefinitions={unitDefinitions}
                                    // **** Pass cached rates down ****
                                    rates={rates}
                                    onEdit={(id) => {
                                        if (!validateRestriction(currentUser, memberId, member.name)) return;
                                        handleEditClick(id);
                                    }}
                                    onTransfer={(id) => {
                                        if (!validateRestriction(currentUser, memberId, member.name)) return;
                                        handleTransferClick(id);
                                    }}
                                    onDelete={(id) => {
                                        if (!validateRestriction(currentUser, memberId, member.name)) return;
                                        handleDeleteClick(id);
                                    }}
                                />
                            ))}
                        </div>
                    </section>
                </div>
                {/* End inner padding div */}
            </ScrollArea>{' '}
            {/* End ScrollArea */}
            {/* --- Modals --- */}
            <AddEditEnvelopeForm
                isOpen={isAddModalOpen || isEditModalOpen}
                onClose={() => {
                    setIsAddModalOpen(false);
                    setIsEditModalOpen(false);
                    setEnvelopeToEdit(null);
                }}
                initialData={envelopeToEdit}
                memberId={memberId}
                allMemberEnvelopes={envelopes}
                // **** Pass unit definitions to Add/Edit form ****
                unitDefinitions={unitDefinitions}
                allMonetaryCurrenciesInUse={allMonetaryCurrenciesInUse}
            />
            <TransferFundsForm
                isOpen={isTransferModalOpen}
                onClose={() => {
                    setIsTransferModalOpen(false);
                    setTransferSourceEnvelopeId(null);
                }}
                onSubmit={handleTransferSubmit}
                sourceEnvelopeId={transferSourceEnvelopeId}
                allEnvelopes={envelopes}
                // **** Pass unit definitions if needed by Transfer form for formatting ****
                unitDefinitions={unitDefinitions}
            />
            <DeleteEnvelopeDialog
                isOpen={isDeleteModalOpen}
                onClose={() => {
                    setIsDeleteModalOpen(false);
                    setEnvelopeToDelete(null);
                }}
                onConfirm={handleDeleteConfirm}
                envelopeToDelete={envelopeToDelete}
                allEnvelopes={envelopes}
            />
            {/* --- REMOVED DefineUnitForm (Handled by CurrencySelector) --- */}
            {/* <DefineUnitForm
                isOpen={isDefineUnitModalOpen}
                onClose={() => setIsDefineUnitModalOpen(false)}
                onUnitDefined={handleUnitDefined} // Pass the callback
            /> */}
            {/* **** NEW: Withdraw Modal **** */}
            <WithdrawForm
                isOpen={isWithdrawModalOpen}
                onClose={() => setIsWithdrawModalOpen(false)}
                onSubmit={handleWithdrawSubmit}
                memberEnvelopes={envelopes}
                unitDefinitions={unitDefinitions}
            />
            {/* **** NEW: Transfer to Person Modal **** */}
            <TransferToPersonForm
                isOpen={isTransferToPersonModalOpen}
                onClose={() => setIsTransferToPersonModalOpen(false)}
                onSubmit={handleTransferToPersonSubmit} // Pass the new handler
                sourceMemberId={memberId} // Pass current member's ID
                allFamilyMembers={allFamilyMembers} // Pass the list from props
                sourceMemberEnvelopes={envelopes} // Pass current member's envelopes
                unitDefinitions={unitDefinitions} // Pass definitions
            />
        </div>
    );
}
