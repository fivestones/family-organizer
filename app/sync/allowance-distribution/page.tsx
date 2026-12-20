// app/sync/allowance-distribution/page.tsx
'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { format } from 'date-fns';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Loader2, CheckCircle, XCircle, DollarSign, TrendingDown, Info, CalendarIcon, AlertTriangle } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/use-toast';
import { formatBalances } from '@/lib/money-format';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import {
    addProcessedPeriodIds,
    buildPeriodPayoutAmounts,
    calculateEditableAllowanceTotal,
    excludeProcessedPeriods,
    getAllowanceAmountWarning,
    type AllowanceAmountWarning,
} from '@/lib/allowance-distribution-state';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { ParentOnly } from '@/components/sync/ParentOnly';
import { useFamilyDay, useShownDay } from '@/components/sync/useFamilyDay';
import { PendingAllowancePolicyNotice } from '@/components/allowance/PendingAllowancePolicyNotice';
import {
    allowancePeriodDetails as calculatePeriodDetails,
    allowancePeriodForDate as getAllowancePeriodForDate,
    allowanceRule as createRRuleWithStartDate,
    addDays as addDayKeys,
    allowanceWindows,
    dateToDay,
    dayToDate,
    wallClock,
    expandUpForGrabsAwardIds as expandUpForGrabsAwardCompletionIds,
    markCompletionsPaid,
    requestFinance,
    toUtcDay as toUTCDate,
    upForGrabsClaims as buildUpForGrabsClaimDeduplication,
    useAllowanceBoard,
    useFamilyMembers,
    useUnitDefinitions,
    type AllowancePayoutResult,
    type Day,
    type AllowancePeriod,
    type FamilyMember,
} from '@/lib/data';

/**
 * A family day, or a period's day at UTC midnight, on this device's clock at midnight, for date-fns to write out as
 * the old page did. Written straight from a UTC midnight, a day west of UTC came out as the day before.
 */
function onLocalClock(day: Day | Date): Date {
    const key = typeof day === 'string' ? day : dateToDay(day);
    const [year, month, date] = key.split('-').map(Number);
    return new Date(year, month - 1, date);
}

// --- Component Types ---

// The period worked out by the data layer's allowancePeriodDetails.
type CalculatedPeriod = AllowancePeriod;

type FamilyMemberWithAllowance = FamilyMember;

interface MemberAllowanceInfo {
    member: FamilyMemberWithAllowance;
    pendingPeriods: CalculatedPeriod[]; // Includes pending AND in-progress
    // +++ Add storage for fixed rewards +++
    totalFixedRewardsInPrimaryCurrency: number;
    totalFixedRewardsInOtherCurrencies: { [currency: string]: number };
}

// +++ NEW STATE: Store editable amounts per period +++
interface EditablePeriodAmounts {
    [periodId: string]: string;
}

interface PendingAmountConfirmation {
    description: string;
    confirmLabel: string;
    run: () => void;
}

function describeAmountWarning(warning: AllowanceAmountWarning, currency: string, periodEndDate: Date) {
    const calculated = `${currency.toUpperCase()} ${warning.calculatedAmount.toFixed(2)}`;
    const edited = `${currency.toUpperCase()} ${warning.editedAmount.toFixed(2)}`;
    const periodLabel = dateToDay(periodEndDate);

    if (warning.kind === 'direction-change') {
        return `The period ending ${periodLabel} was calculated as ${calculated}, but the edit changes its direction to ${edited}.`;
    }
    if (warning.kind === 'zero-baseline') {
        return `The period ending ${periodLabel} was calculated as zero, but the edit will move ${edited}.`;
    }
    return `The period ending ${periodLabel} was calculated as ${calculated}, but the edit is ${edited} (${warning.multiplier?.toFixed(1)}× larger).`;
}

// --- Component ---

export default function AllowanceDistributionPage() {
    const { toast } = useToast();
    const [isLoading, setIsLoading] = useState(true); // Overall processing state
    const [error, setError] = useState<Error | null>(null);
    // State still holds only members WITH pending periods after processing
    const [processedAllowances, setProcessedAllowances] = useState<MemberAllowanceInfo[]>([]);
    const [processingMemberId, setProcessingMemberId] = useState<string | null>(null); // Track processing state for specific member actions
    // The family's today, and the day the page works out what is due as of: today, unless a parent picks another.
    const { today, isLoading: isTodayLoading } = useFamilyDay();
    const [simulatedDay, chooseSimulatedDay] = useShownDay(today);
    const [locallyProcessedPeriodIds, setLocallyProcessedPeriodIds] = useState<ReadonlySet<string>>(() => new Set());
    const [pendingAmountConfirmation, setPendingAmountConfirmation] = useState<PendingAmountConfirmation | null>(null);

    // +++ NEW STATE: Add state for editable period amounts +++
    const [editablePeriodAmounts, setEditablePeriodAmounts] = useState<EditablePeriodAmounts>({});

    // --- Data Fetching ---
    // Fetch necessary data for calculations
    const memberQuery = useFamilyMembers();
    const boardQuery = useAllowanceBoard();
    const isDataLoading = memberQuery.isLoading || boardQuery.isLoading || isTodayLoading;
    const dataError = memberQuery.error || boardQuery.error;

    const typedData = useMemo(
        () =>
            isDataLoading
                ? undefined
                : {
                      familyMembers: memberQuery.data,
                      choreCompletions: boardQuery.data.unpaidCompletions,
                      chores: boardQuery.data.chores,
                      lastPaidDayByMember: boardQuery.data.lastPaidDayByMember,
                  },
        [isDataLoading, memberQuery.data, boardQuery.data]
    );
    const { data: unitDefinitions } = useUnitDefinitions();

    // --- Calculation and Processing Logic ---
    const processAllowanceData = useCallback(
        async (currentDay: Day) => {
            if (isDataLoading || !typedData) {
                console.log('Data still loading or not available for processing.');
                return;
            }
            setIsLoading(true);
            setError(null);

            const { familyMembers, choreCompletions: allUnawardedCompletions, chores, lastPaidDayByMember } = typedData;
            const upForGrabsClaims = buildUpForGrabsClaimDeduplication(allUnawardedCompletions, chores);
            const results: MemberAllowanceInfo[] = [];
            // +++ NEW: Reset period amounts on each process run +++
            const newEditablePeriodAmounts: EditablePeriodAmounts = {};

            try {
                for (const member of familyMembers) {
                    // Skip members without necessary allowance configuration
                    if (!member.allowanceRrule || !member.allowanceStartDate || !member.allowanceAmount || !member.allowanceCurrency) {
                        continue;
                    }

                    const allowanceStartDate = toUTCDate(member.allowanceStartDate); // Ensure UTC start
                    const rule = createRRuleWithStartDate(member.allowanceRrule, allowanceStartDate);
                    if (!rule) {
                        console.warn(`Invalid RRULE for member ${member.id}`);
                        continue;
                    }
                    const delayDays = member.allowancePayoutDelayDays ?? 0; // Get delay days

                    const memberUnawardedCompletions = allUnawardedCompletions.filter(
                        (c) => c.completedBy === member.id && !upForGrabsClaims.supersededCompletionIds.has(c.id)
                    );

                    // 1. Determine the date to start searching for relevant periods
                    const lastPaidDay = lastPaidDayByMember[member.id];
                    let searchStartDate: Date = allowanceStartDate; // Default to allowance start

                    if (lastPaidDay) {
                        const lastAwardedDate = toUTCDate(`${lastPaidDay}T00:00:00Z`);
                        // Find the *allowance period* the last awarded completion fell into
                        // Note: getAllowancePeriodForDate should correctly use the rule occurrences now
                        const lastAwardedPeriod = getAllowancePeriodForDate(lastAwardedDate, member.allowanceRrule, allowanceStartDate);
                        if (lastAwardedPeriod) {
                            // Start searching for the *next* period boundary after the last processed one ended
                            searchStartDate = dayToDate(addDayKeys(dateToDay(lastAwardedPeriod.endDate), 1));
                        }
                    }
                    // Never past work that is still unpaid, whichever period was paid last.
                    const earliestUnpaid = memberUnawardedCompletions[0]?.dateDue;
                    if (earliestUnpaid && toUTCDate(`${earliestUnpaid}T00:00:00Z`) < searchStartDate) {
                        searchStartDate = toUTCDate(`${earliestUnpaid}T00:00:00Z`);
                    }

                    // 2. Its periods from there to the one the day in view is in, by the family's days. A period whose
                    // payday has not come is shown with the day it can be paid, while it runs and through any delay.
                    const windows = allowanceWindows(member.allowanceRrule, allowanceStartDate, delayDays, searchStartDate, currentDay);

                    const memberPendingPeriods: CalculatedPeriod[] = [];
                    for (const window of windows) {
                        const periodStartMillis = window.startDate.getTime();
                        const periodEndMillis = dayToDate(addDayKeys(dateToDay(window.endDate), 1)).getTime(); // The day after it ends.
                        const completionsForThisPeriod = memberUnawardedCompletions.filter((comp) => {
                            if (!comp.dateDue) return false;
                            const dueMillis = toUTCDate(`${comp.dateDue}T00:00:00Z`).getTime();
                            return dueMillis >= periodStartMillis && dueMillis < periodEndMillis;
                        });

                        const details = calculatePeriodDetails(
                            member.id,
                            window.startDate,
                            window.endDate,
                            member.allowanceAmount,
                            chores,
                            completionsForThisPeriod
                        );
                        details.completionsToMark = expandUpForGrabsAwardCompletionIds(details.completionsToMark, upForGrabsClaims.completionIdsByWinnerId);
                        details.payableOn = window.payableOn;
                        // Running, or ended and waiting out its delay: not yet to be paid. Due from its payday on.
                        details.status = window.state === 'due' ? 'pending' : 'in-progress';
                        memberPendingPeriods.push(details);
                    }

                    if (memberPendingPeriods.length > 0) {
                        // No need to sort again if boundaries were sorted

                        // +++ FILTERING STEP: Remove periods that are 'pending' but have no unawarded completions +++
                        const displayablePeriods = excludeProcessedPeriods(memberPendingPeriods, locallyProcessedPeriodIds).filter((p) => {
                            // Always keep 'in-progress' periods for display
                            if (p.status === 'in-progress') return true;
                            // Keep 'pending' periods ONLY if they still have completions to mark OR fixed rewards earned
                            if (p.status === 'pending' && (p.completionsToMark.length > 0 || Object.keys(p.fixedRewardsEarned || {}).length > 0)) return true;
                            // Filter out 'pending' periods with no work done
                            return false;
                        });

                        // +++ Proceed only if there are displayable periods left +++
                        if (displayablePeriods.length > 0) {
                            // +++ Populate initial editable period amounts ONLY for displayable periods +++
                            displayablePeriods.forEach((p) => {
                                // Populate for pending or in-progress
                                if (p.status === 'pending' || p.status === 'in-progress') {
                                    newEditablePeriodAmounts[p.id] = String(p.calculatedAmount.toFixed(2));
                                }
                            });

                            // Aggregate non-editable fixed rewards for the submitted totals.
                            const aggregatedFixedRewards: {
                                [currency: string]: number;
                            } = {};
                            displayablePeriods
                                .filter((p) => p.status === 'pending') // Only sum pending ones
                                .forEach((p) => {
                                    // Aggregate fixed rewards
                                    for (const [currency, amount] of Object.entries(p.fixedRewardsEarned || {})) {
                                        aggregatedFixedRewards[currency] = (aggregatedFixedRewards[currency] || 0) + amount;
                                    }
                                });

                            const primaryCurrency = member.allowanceCurrency?.toUpperCase();
                            const totalFixedPrimary = primaryCurrency ? aggregatedFixedRewards[primaryCurrency] || 0 : 0;
                            const totalFixedOther: {
                                [currency: string]: number;
                            } = {};
                            for (const [currency, amount] of Object.entries(aggregatedFixedRewards)) {
                                if (currency !== primaryCurrency) {
                                    totalFixedOther[currency] = amount;
                                }
                            }

                            // +++ Push filtered periods and calculated totals to results +++
                            results.push({
                                member,
                                pendingPeriods: displayablePeriods,
                                totalFixedRewardsInPrimaryCurrency: totalFixedPrimary,
                                totalFixedRewardsInOtherCurrencies: totalFixedOther,
                            });
                        } // End check for displayable periods length
                    }
                } // End loop through members

                // +++ Update state variables (editablePeriodAmounts should now only contain entries for displayable periods) +++

                setProcessedAllowances(results);
                setEditablePeriodAmounts(newEditablePeriodAmounts);
            } catch (e: any) {
                console.error('Error processing allowance data:', e);
                setError(e);
                toast({
                    title: 'Error Calculating Allowances',
                    description: e.message,
                    variant: 'destructive',
                });
            } finally {
                setIsLoading(false);
            }
        },
        [isDataLoading, typedData, locallyProcessedPeriodIds, toast]
    ); // Dependencies

    // Trigger processing when fetched data changes OR simulatedDate changes
    useEffect(() => {
        if (!isDataLoading && typedData) {
            processAllowanceData(simulatedDay);
        }
        if (dataError) {
            setError(dataError as Error);
            setIsLoading(false);
        }
    }, [isDataLoading, typedData, dataError, processAllowanceData, simulatedDay]);

    // --- Event Handlers ---

    const handleSkipPeriod = async (memberId: string, period: CalculatedPeriod) => {
        setProcessingMemberId(memberId);
        try {
            await markCompletionsPaid(period.completionsToMark);
            setLocallyProcessedPeriodIds((current) => addProcessedPeriodIds(current, [period.id]));
            toast({
                title: 'Period Skipped',
                description: `Allowance period ending ${dateToDay(period.periodEndDate)} marked as skipped.`,
            });
        } catch (err: any) {
            console.error('Error skipping period:', err);
            toast({
                title: 'Error Skipping Period',
                description: err.message,
                variant: 'destructive',
            });
        } finally {
            setProcessingMemberId(null);
        }
    };

    // +++ NEW: Handler for individual period amount changes +++
    const handlePeriodAmountChange = (periodId: string, value: string) => {
        setEditablePeriodAmounts((prev) => ({ ...prev, [periodId]: value }));
    };

    // +++ NEW: Handler for depositing/withdrawing a single period +++
    const executeDepositWithdrawPeriod = async (memberId: string, period: CalculatedPeriod) => {
        setProcessingMemberId(memberId); // Use member ID to disable all buttons for that member

        // The amount being deposited/withdrawn for a *single* period should be the editable weight-based amount
        // PLUS any fixed rewards earned *in that specific period*.
        const editableAmountString = editablePeriodAmounts[period.id];
        const editableAmount = editableAmountString?.trim() ? Number(editableAmountString) : Number.NaN;
        if (isNaN(editableAmount)) {
            toast({
                title: 'Invalid Amount',
                description: "Please enter a valid number for the period's calculated amount.",
                variant: 'destructive',
            });
            setProcessingMemberId(null);
            return;
        }

        const member = processedAllowances.find((pa) => pa.member.id === memberId)?.member;
        if (!member) {
            toast({
                title: 'Error',
                description: 'Could not find member data.',
                variant: 'destructive',
            });
            setProcessingMemberId(null);
            return;
        }
        const primaryCurrency = member.allowanceCurrency;
        if (!primaryCurrency) {
            toast({
                title: 'Missing Configuration',
                description: 'Allowance currency is not set for this member.',
                variant: 'destructive',
            });
            setProcessingMemberId(null);
            return;
        }

        // Fixed rewards in the allowance currency join the period total; any other unit is paid alongside it.
        const { amount: finalPeriodTotal, additionalAmountsByCurrency } = buildPeriodPayoutAmounts(
            editableAmount,
            period.fixedRewardsEarned,
            primaryCurrency
        );

        const description = `Allowance distribution for period ending ${dateToDay(period.periodEndDate)}`;

        try {
            const result = await requestFinance<AllowancePayoutResult>({
                operation: 'allowance-payout',
                memberId,
                primaryCurrency,
                periods: [
                    {
                        id: period.id,
                        periodStartDate: period.periodStartDate,
                        periodEndDate: period.periodEndDate,
                        amount: finalPeriodTotal,
                        additionalAmountsByCurrency,
                        completionsToMark: period.completionsToMark,
                        description,
                    },
                ],
            });

            if (result.processedPeriodIds.length === 0) {
                toast({
                    title: 'Period Already Processed',
                    description: `The period ending ${dateToDay(period.periodEndDate)} was already recorded. No money moved.`,
                });
                return;
            }

            setLocallyProcessedPeriodIds((current) => addProcessedPeriodIds(current, result.processedPeriodIds));

            const processedAmounts = Object.fromEntries(
                Object.entries(result.amountsByCurrency).map(([currency, amount]) => [currency, Math.abs(amount)])
            );
            toast({
                title: Object.values(result.amountsByCurrency).some((amount) => amount < 0) ? 'Period Processed' : 'Period Deposited',
                description: `${formatBalances(processedAmounts, unitDefinitions)} for period ending ${dateToDay(period.periodEndDate)} processed.`,
            });
        } catch (err: any) {
            console.error('Error processing period deposit/withdrawal:', err);
            toast({
                title: 'Period Processing Failed',
                description: err.message,
                variant: 'destructive',
            });
        } finally {
            setProcessingMemberId(null);
        }
    };

    const handleDepositWithdrawPeriod = (memberId: string, period: CalculatedPeriod) => {
        const allowanceInfo = processedAllowances.find((entry) => entry.member.id === memberId);
        const currency = allowanceInfo?.member.allowanceCurrency;
        const rawAmount = editablePeriodAmounts[period.id];
        const editedAmount = rawAmount?.trim() ? Number(rawAmount) : Number.NaN;
        const warning = currency ? getAllowanceAmountWarning(period.calculatedAmount, editedAmount) : null;

        if (warning && currency) {
            setPendingAmountConfirmation({
                description: describeAmountWarning(warning, currency, period.periodEndDate),
                confirmLabel: warning.editedAmount < 0 ? 'Confirm withdrawal' : 'Confirm amount',
                run: () => void executeDepositWithdrawPeriod(memberId, period),
            });
            return;
        }

        void executeDepositWithdrawPeriod(memberId, period);
    };

    const executeDepositWithdraw = async (memberId: string) => {
        setProcessingMemberId(memberId);

        const allowanceInfo = processedAllowances.find((pa) => pa.member.id === memberId);
        if (!allowanceInfo) {
            toast({
                title: 'Error',
                description: 'Could not find allowance data for this member.',
                variant: 'destructive',
            });
            setProcessingMemberId(null);
            return;
        }

        const currency = allowanceInfo.member.allowanceCurrency;
        if (!currency) {
            toast({
                title: 'Missing Configuration',
                description: 'Allowance currency is not set for this member.',
                variant: 'destructive',
            });
            setProcessingMemberId(null);
            return;
        }

        // Named for the last period this payment covers, never one still running.
        const payable = allowanceInfo.pendingPeriods.filter((period) => period.status === 'pending');
        const lastPayable = payable[payable.length - 1];
        if (!lastPayable) {
            setProcessingMemberId(null);
            return;
        }
        const description = `Allowance distribution covering periods up to ${dateToDay(lastPayable.periodEndDate)}`;

        try {
            const periods = payable.map((period) => {
                    const amountString = editablePeriodAmounts[period.id];
                    const editableAmount = amountString?.trim() ? Number(amountString) : Number.NaN;
                    if (!Number.isFinite(editableAmount)) {
                        throw new Error(`Enter a valid amount for the period ending ${dateToDay(period.periodEndDate)}.`);
                    }
                    return {
                        id: period.id,
                        periodStartDate: period.periodStartDate,
                        periodEndDate: period.periodEndDate,
                        ...buildPeriodPayoutAmounts(editableAmount, period.fixedRewardsEarned, currency),
                        completionsToMark: period.completionsToMark,
                        description,
                    };
                });
            const result = await requestFinance<AllowancePayoutResult>({
                operation: 'allowance-payout',
                memberId,
                primaryCurrency: currency,
                periods,
            });

            if (result.processedPeriodIds.length === 0) {
                toast({
                    title: 'Allowance Already Processed',
                    description: 'Every selected period was already recorded. No money moved.',
                });
                return;
            }

            setLocallyProcessedPeriodIds((current) => addProcessedPeriodIds(current, result.processedPeriodIds));

            const processedAmounts = Object.fromEntries(
                Object.entries(result.amountsByCurrency).map(([processedCurrency, amount]) => [processedCurrency, Math.abs(amount)])
            );
            toast({
                title: Object.values(result.amountsByCurrency).some((amount) => amount < 0)
                    ? 'Allowance Processed'
                    : 'Allowance Deposited',
                description: `${formatBalances(processedAmounts, unitDefinitions)} processed successfully.`,
            });

        } catch (err: any) {
            console.error('Error processing deposit/withdrawal:', err);
            toast({
                title: 'Processing Failed',
                description: err.message,
                variant: 'destructive',
            });
        } finally {
            setProcessingMemberId(null);
        }
    };

    const handleDepositWithdraw = (memberId: string) => {
        const allowanceInfo = processedAllowances.find((entry) => entry.member.id === memberId);
        const currency = allowanceInfo?.member.allowanceCurrency;
        if (!allowanceInfo || !currency) {
            void executeDepositWithdraw(memberId);
            return;
        }

        const warnings = allowanceInfo.pendingPeriods
            .filter((period) => period.status === 'pending')
            .map((period) => {
                const rawAmount = editablePeriodAmounts[period.id];
                const editedAmount = rawAmount?.trim() ? Number(rawAmount) : Number.NaN;
                const warning = getAllowanceAmountWarning(period.calculatedAmount, editedAmount);
                return warning ? { period, warning } : null;
            })
            .filter((entry): entry is { period: CalculatedPeriod; warning: AllowanceAmountWarning } => Boolean(entry));

        if (warnings.length > 0) {
            const firstWarning = warnings[0];
            const extraWarningText = warnings.length > 1 ? ` ${warnings.length - 1} other period amount(s) also look unusual.` : '';
            setPendingAmountConfirmation({
                description: `${describeAmountWarning(firstWarning.warning, currency, firstWarning.period.periodEndDate)}${extraWarningText}`,
                confirmLabel: warnings.some(({ warning }) => warning.editedAmount < 0) ? 'Confirm adjustments' : 'Confirm amounts',
                run: () => void executeDepositWithdraw(memberId),
            });
            return;
        }

        void executeDepositWithdraw(memberId);
    };

    // --- Render ---
    const showLoading = isLoading || isDataLoading;

    return (
        <ParentOnly>
            <div className="container mx-auto p-4 md:p-8 space-y-6">
                <AlertDialog
                    open={Boolean(pendingAmountConfirmation)}
                    onOpenChange={(open) => {
                        if (!open) setPendingAmountConfirmation(null);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2">
                                <AlertTriangle className="h-5 w-5 text-amber-500" /> Confirm unusual allowance amount
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {pendingAmountConfirmation?.description} Check the period amount before continuing; this action writes the ledger and
                                updates the envelope balance.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Go back</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => {
                                    const run = pendingAmountConfirmation?.run;
                                    setPendingAmountConfirmation(null);
                                    run?.();
                                }}
                            >
                                {pendingAmountConfirmation?.confirmLabel || 'Confirm amount'}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                    <h1 className="text-3xl font-bold">Allowance Distribution</h1>
                    <div className="flex items-center gap-2">
                        <Label htmlFor="simulated-date" className="whitespace-nowrap">
                            Simulated Date:
                        </Label>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button
                                    variant={'outline'}
                                    className={cn('w-[200px] justify-start text-left font-normal')}
                                >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {format(onLocalClock(simulatedDay), 'PPP')}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                                <Calendar
                                    mode="single"
                                    selected={onLocalClock(simulatedDay)}
                                    onSelect={(date) => chooseSimulatedDay(date ? wallClock(date).day : today)}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                    </div>
                </div>

                <PendingAllowancePolicyNotice />

                {showLoading && (
                    <div className="p-4 flex items-center justify-center ">
                        <Loader2 className="h-8 w-8 animate-spin mr-2" /> Loading allowance data...
                    </div>
                )}

                {!showLoading && (error || dataError) && (
                    <div className="p-4 text-red-600 text-center">Error loading data: {error?.message || dataError?.message}</div>
                )}

                {!showLoading &&
                    !(error || dataError) &&
                    ((typedData?.familyMembers || []).length === 0 ? (
                        <p className="text-muted-foreground italic text-center py-10">No family members found.</p>
                    ) : (
                        (typedData?.familyMembers || []).map((member) => {
                            const allowanceInfo = processedAllowances.find((pa) => pa.member.id === member.id);
                            const hasAnyPeriodsToShow = allowanceInfo && allowanceInfo.pendingPeriods.length > 0;
                            const displayEditableAmount = calculateEditableAllowanceTotal(
                                allowanceInfo?.pendingPeriods || [],
                                editablePeriodAmounts,
                                allowanceInfo?.totalFixedRewardsInPrimaryCurrency || 0
                            ).toFixed(2);
                            const hasOtherCurrencyRewards = Object.values(
                                allowanceInfo?.totalFixedRewardsInOtherCurrencies || {}
                            ).some((amount) => amount !== 0);

                            const memberBaseAllowanceText =
                                member.allowanceAmount && member.allowanceCurrency
                                    ? `${formatBalances(
                                          {
                                              [member.allowanceCurrency]: member.allowanceAmount,
                                          },
                                          unitDefinitions
                                      )} / period`
                                    : 'Not Configured';

                            return (
                                <Card key={member.id} className="overflow-hidden shadow-md mb-6">
                                    <CardHeader className="bg-gray-50 dark:bg-gray-800">
                                        <CardTitle className="text-xl">{member.name}</CardTitle>
                                        <p className="text-sm text-muted-foreground">Base Allowance: {memberBaseAllowanceText}</p>
                                    </CardHeader>
                                    <CardContent className="p-4 space-y-4">
                                        <h3 className="text-lg font-semibold mb-2 border-b pb-2">
                                            Pending Allowance Periods (up to {format(onLocalClock(simulatedDay), 'PPP')})
                                        </h3>
                                        {!hasAnyPeriodsToShow ? (
                                            <div className="flex items-center text-muted-foreground text-sm p-3 bg-secondary rounded-md">
                                                <Info className="h-4 w-4 mr-2 flex-shrink-0" />
                                                <span>No allowance periods due for {member.name} based on the current settings and simulated date.</span>
                                            </div>
                                        ) : (
                                            allowanceInfo.pendingPeriods.map((period) => {
                                                // The period's own days, written as the family's dates.
                                                const periodStart = onLocalClock(period.periodStartDate);
                                                const periodEnd = onLocalClock(period.periodEndDate);
                                                const startYear = periodStart.getFullYear();
                                                const endYear = periodEnd.getFullYear();
                                                const displayDateRange =
                                                    dateToDay(period.periodStartDate) === dateToDay(period.periodEndDate)
                                                        ? format(periodStart, 'MMM d, yyyy')
                                                        : `${format(periodStart, 'MMM d')}${startYear !== endYear ? ', ' + startYear : ''} - ${format(periodEnd, 'MMM d, yyyy')}`;

                                                const isInProgress = period.status === 'in-progress';
                                                // Not yet payable: still running, or ended and waiting out the member's delay.
                                                const hasEnded = dateToDay(period.periodEndDate) < simulatedDay;
                                                const periodFixedPrimary = allowanceInfo.member.allowanceCurrency
                                                    ? period.fixedRewardsEarned?.[allowanceInfo.member.allowanceCurrency.toUpperCase()] || 0
                                                    : 0;
                                                const periodFixedOther = {
                                                    ...period.fixedRewardsEarned,
                                                };
                                                if (allowanceInfo.member.allowanceCurrency)
                                                    delete periodFixedOther[allowanceInfo.member.allowanceCurrency.toUpperCase()];
                                                const hasOtherCurrencyReward = Object.values(periodFixedOther).some((amount) => amount !== 0);

                                                return (
                                                    <div
                                                        key={period.id}
                                                        className="p-3 border rounded bg-white dark:bg-gray-700 space-y-1 flex justify-between items-start gap-2"
                                                    >
                                                        <div className="flex-grow">
                                                            {/* Use the calculated displayDateRange */}
                                                            <p className="font-medium text-base">
                                                                {displayDateRange}{' '}
                                                                {isInProgress && (
                                                                    <span className="text-xs font-normal text-blue-600 dark:text-blue-400 italic ml-1">
                                                                        ({hasEnded ? 'Ended' : 'In Progress'})
                                                                    </span>
                                                                )}
                                                            </p>
                                                            {isInProgress && period.payableOn ? (
                                                                <p className="text-xs text-muted-foreground" data-testid="allowance-period-payable-on">
                                                                    Ready to pay {format(onLocalClock(period.payableOn), 'EEE, MMM d')}
                                                                </p>
                                                            ) : null}
                                                            <PeriodBreakdown
                                                                period={period}
                                                                currency={allowanceInfo.member.allowanceCurrency!}
                                                                unitDefinitions={unitDefinitions}
                                                                editedAmount={
                                                                    isInProgress || !editablePeriodAmounts[period.id]?.trim()
                                                                        ? null
                                                                        : Number(editablePeriodAmounts[period.id])
                                                                }
                                                                isInProgress={isInProgress}
                                                            />
                                                        </div>

                                                        {/* +++ NEW: Per-period Edit/Deposit/Skip controls (Right Aligned) +++ */}
                                                        <div className="flex flex-col items-end gap-1">
                                                            {' '}
                                                            {/* Wrap controls in flex-col for alignment */}
                                                            {!isInProgress && ( // Only show edit/deposit for pending periods
                                                                <div className="flex items-center gap-1 justify-end">
                                                                    {/* +++ Input now only shows the calculated weight-based amount +++ */}
                                                                    <div className="flex items-center bg-white dark:bg-gray-900 border rounded-md overflow-hidden h-8">
                                                                        <span className="pl-1.5 pr-0.5 text-sm font-semibold">
                                                                            {allowanceInfo.member.allowanceCurrency}
                                                                        </span>
                                                                        <Input
                                                                            id={`periodAmount-${period.id}`}
                                                                            type="number"
                                                                            step="0.01"
                                                                            value={editablePeriodAmounts[period.id] ?? '0'} // Editable part
                                                                            onChange={(e) => handlePeriodAmountChange(period.id, e.target.value)}
                                                                            className="w-20 text-sm font-semibold border-0 rounded-none focus-visible:ring-0 h-full p-1" // Adjust size/padding
                                                                            disabled={processingMemberId === member.id}
                                                                        />
                                                                    </div>
                                                                    <Button
                                                                        size="sm" // Smaller button
                                                                        className="h-8" // Match input height
                                                                        onClick={() => handleDepositWithdrawPeriod(member.id, period)} // Use updated handler
                                                                        // Deposit button considers editable amount + fixed primary amount for enabling/styling
                                                                        disabled={
                                                                            processingMemberId === member.id ||
                                                                            (parseFloat(editablePeriodAmounts[period.id] || '0') +
                                                                                periodFixedPrimary ===
                                                                                0 &&
                                                                                !hasOtherCurrencyReward)
                                                                        }
                                                                        variant={
                                                                            parseFloat(editablePeriodAmounts[period.id] || '0') + periodFixedPrimary < 0
                                                                                ? 'destructive'
                                                                                : 'default'
                                                                        }
                                                                    >
                                                                        {processingMemberId === member.id ? (
                                                                            <Loader2 className="h-4 w-4 animate-spin" />
                                                                        ) : // Check combined amount for icon
                                                                        parseFloat(editablePeriodAmounts[period.id] || '0') + periodFixedPrimary < 0 ? (
                                                                            <TrendingDown className="h-4 w-4" />
                                                                        ) : (
                                                                            <DollarSign className="h-4 w-4" />
                                                                        )}
                                                                        <span className="sr-only">
                                                                            {parseFloat(editablePeriodAmounts[period.id] || '0') + periodFixedPrimary < 0
                                                                                ? 'Withdraw'
                                                                                : 'Deposit'}{' '}
                                                                            Period
                                                                        </span>
                                                                    </Button>
                                                                </div>
                                                            )}
                                                            {/* +++ Add Per-Period Breakdown Text Here +++ */}
                                                            {!isInProgress && (periodFixedPrimary > 0 || Object.keys(periodFixedOther).length > 0) && (
                                                                <div className="text-xs text-muted-foreground text-right w-full pr-1 mt-0.5">
                                                                    {' '}
                                                                    {/* Align text right, add slight margin-top */}
                                                                    {/* Case 1: Both primary and other currency fixed rewards */}
                                                                    {periodFixedPrimary > 0 && Object.keys(periodFixedOther).length > 0 && (
                                                                        <span>
                                                                            (Deposit includes{' '}
                                                                            {formatBalances(
                                                                                { [allowanceInfo.member.allowanceCurrency!]: periodFixedPrimary },
                                                                                unitDefinitions
                                                                            )}
                                                                            . Also includes {formatBalances(periodFixedOther, unitDefinitions)}
                                                                            .)
                                                                        </span>
                                                                    )}
                                                                    {/* Case 2: Only primary currency fixed rewards */}
                                                                    {periodFixedPrimary > 0 && Object.keys(periodFixedOther).length === 0 && (
                                                                        <span>
                                                                            (Deposit includes{' '}
                                                                            {formatBalances(
                                                                                { [allowanceInfo.member.allowanceCurrency!]: periodFixedPrimary },
                                                                                unitDefinitions
                                                                            )}{' '}
                                                                            from fixed rewards.)
                                                                        </span>
                                                                    )}
                                                                    {/* Case 3: Only other currency fixed rewards */}
                                                                    {periodFixedPrimary === 0 && Object.keys(periodFixedOther).length > 0 && (
                                                                        <span>
                                                                            (Also includes {formatBalances(periodFixedOther, unitDefinitions)}{' '}
                                                                            from fixed rewards.)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {/* Original Skip Button */}
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="text-xs text-muted-foreground hover:text-destructive"
                                                                onClick={() => handleSkipPeriod(member.id, period)}
                                                                disabled={processingMemberId === member.id || isInProgress} // Disable skip for in-progress
                                                                title={
                                                                    isInProgress
                                                                        ? 'Cannot skip period in progress'
                                                                        : 'Mark period as processed without deposit/withdrawal'
                                                                }
                                                            >
                                                                <XCircle className="h-4 w-4 mr-1" /> Skip
                                                            </Button>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </CardContent>
                                    {/* Footer only shown if there are ANY periods to show (pending or in-progress) */}
                                    {hasAnyPeriodsToShow && allowanceInfo && (
                                        <CardFooter className="bg-gray-100 dark:bg-gray-800/50 p-4 flex flex-col items-start space-y-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
                                            <div className="flex flex-col items-start gap-1">
                                                {' '}
                                                {/* Use flex-col for label and breakdown */}
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {' '}
                                                    {/* Keep amount/input horizontal */}
                                                    <Label htmlFor={`editAmount-${member.id}`} className="font-semibold text-lg whitespace-nowrap">
                                                        Total Due:
                                                    </Label>
                                                    <div className="flex items-center bg-white dark:bg-gray-900 border rounded-md overflow-hidden">
                                                        <span className="pl-2 pr-1 text-lg font-semibold">{allowanceInfo.member.allowanceCurrency}</span>
                                                        <Input
                                                            id={`editAmount-${member.id}`}
                                                            type="number"
                                                            step="0.01"
                                                            value={displayEditableAmount}
                                                            className="w-28 text-lg font-semibold border-0 rounded-none focus-visible:ring-0"
                                                            readOnly
                                                            aria-label={`Submitted total for ${member.name}`}
                                                        />
                                                    </div>
                                                </div>
                                                {/* +++ Enhanced Footer Breakdown Text Logic +++ */}
                                                <div className="text-xs text-muted-foreground pl-1 h-4">
                                                    {' '}
                                                    {/* Ensure consistent height */}
                                                    {/* Check if there are ANY fixed rewards (primary or other) */}
                                                    {allowanceInfo.totalFixedRewardsInPrimaryCurrency === 0 &&
                                                    Object.keys(allowanceInfo.totalFixedRewardsInOtherCurrencies).length === 0 ? (
                                                        <span>&nbsp;</span> // Render nothing or placeholder if no fixed rewards
                                                    ) : (
                                                        <>
                                                            {'('} {/* Opening parenthesis */}
                                                            {allowanceInfo.totalFixedRewardsInPrimaryCurrency > 0 && (
                                                                <span>
                                                                    Deposit amount includes{' '}
                                                                    {formatBalances(
                                                                        {
                                                                            [allowanceInfo.member.allowanceCurrency!]:
                                                                                allowanceInfo.totalFixedRewardsInPrimaryCurrency,
                                                                        },
                                                                        unitDefinitions
                                                                    )}
                                                                </span>
                                                            )}
                                                            {allowanceInfo.totalFixedRewardsInPrimaryCurrency > 0 &&
                                                                Object.keys(allowanceInfo.totalFixedRewardsInOtherCurrencies).length > 0 && <span>. </span>}
                                                            {/* Separator */}
                                                            {Object.keys(allowanceInfo.totalFixedRewardsInOtherCurrencies).length > 0 && (
                                                                <span>
                                                                    Also depositing{' '}
                                                                    {formatBalances(
                                                                        allowanceInfo.totalFixedRewardsInOtherCurrencies,
                                                                        unitDefinitions
                                                                    )}
                                                                </span>
                                                            )}
                                                            {/* Add closing text only if there were rewards */}
                                                            {allowanceInfo.totalFixedRewardsInPrimaryCurrency > 0 ||
                                                            Object.keys(allowanceInfo.totalFixedRewardsInOtherCurrencies).length > 0 ? (
                                                                allowanceInfo.totalFixedRewardsInPrimaryCurrency > 0 ? (
                                                                    <span> from fixed rewards.)</span>
                                                                ) : (
                                                                    <span>.)</span>
                                                                )
                                                            ) : null}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <Button
                                                onClick={() => handleDepositWithdraw(member.id)} // Pass memberId only
                                                // Disable button based on the PARSED value of the editable amount
                                                disabled={
                                                    processingMemberId === member.id ||
                                                    (parseFloat(displayEditableAmount || '0') === 0 && !hasOtherCurrencyRewards)
                                                }
                                                variant={parseFloat(displayEditableAmount || '0') < 0 ? 'destructive' : 'default'}
                                                size="lg"
                                            >
                                                {processingMemberId === member.id ? (
                                                    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                                                ) : parseFloat(displayEditableAmount || '0') < 0 ? (
                                                    <TrendingDown className="h-5 w-5 mr-2" />
                                                ) : (
                                                    <DollarSign className="h-5 w-5 mr-2" />
                                                )}
                                                {processingMemberId === member.id
                                                    ? 'Processing...'
                                                    : parseFloat(displayEditableAmount || '0') < 0
                                                    ? 'Withdraw Amount'
                                                    : 'Deposit Amount'}
                                            </Button>
                                        </CardFooter>
                                    )}
                                </Card>
                            );
                        })
                    ))}
            </div>
        </ParentOnly>
    );
}
