// app/sync/allowance-distribution/page.tsx
'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Loader2, XCircle, DollarSign, TrendingDown, Info, CalendarIcon, AlertTriangle, CloudOff, RotateCcw } from 'lucide-react';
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
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/components/ui/use-toast';
import { formatBalances } from '@/lib/money-format';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import SettledPeriodReview from '@/components/sync/money/SettledPeriodReview';
import RewardAlreadyPaidDialog, { type UnpaidReward } from '@/components/sync/money/RewardAlreadyPaidDialog';
import { getAllowanceAmountWarning, type AllowanceAmountWarning } from '@/lib/allowance-distribution-state';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { ParentOnly } from '@/components/sync/ParentOnly';
import { useFamilyDay, useShownDay } from '@/components/sync/useFamilyDay';
import { PendingAllowancePolicyNotice } from '@/components/allowance/PendingAllowancePolicyNotice';
import {
    versionOn,
    dateToDay,
    wallClock,
    isOfflineError,
    isStaleSettlement,
    linkAllowanceReward,
    newId,
    reviewAllowance,
    roundAmount,
    settleAllowance,
    unitPrecision,
    useAllowanceBoard,
    useFamilyMembers,
    useSettlementConnection,
    useUnitDefinitions,
    type AllowanceSettlementPeriod,
    type BoardReview,
    type Day,
    type FamilyMember,
    type UnitAmounts,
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

function dateRange(start: Day, end: Day): string {
    const periodStart = onLocalClock(start);
    const periodEnd = onLocalClock(end);
    if (start === end) return format(periodStart, 'MMM d, yyyy');
    return `${format(periodStart, 'MMM d')}${periodStart.getFullYear() !== periodEnd.getFullYear() ? ', ' + periodStart.getFullYear() : ''} - ${format(periodEnd, 'MMM d, yyyy')}`;
}

// --- Component Types ---

interface MemberAllowance {
    member: FamilyMember;
    unit: string;
    /** Never settled: due, still running, or waiting out the member's delay. */
    pending: BoardReview[];
    /** Settled, and the work has changed since. */
    corrections: BoardReview[];
    /** Skipped, and the work has changed since. Closed unless a parent reopens one. */
    skipped: BoardReview[];
}

/** What the parent has typed for a period, and the figure it was typed against: a new figure replaces it. */
interface PeriodEdit {
    value: string;
    against: string;
}

interface PendingConfirmation {
    title: string;
    description: string;
    confirmLabel: string;
    run: () => void;
}

/** What settling a period now moves, from the figures and what the parent typed. */
interface PeriodPlan {
    /** In the member's own currency, all of it. */
    amountInUnit: number;
    /** In any other unit. */
    other: UnitAmounts;
    /** What the parent typed instead, in the member's currency with its fixed rewards, or `null` when unchanged. */
    amount: number | null;
    /** The figure the box shows the parent's amount against: the chore share, or a correction's difference. */
    calculated: number;
    edited: number | null;
    valid: boolean;
}

const periodKey = (review: BoardReview) => `${review.memberId}:${review.periodStart}`;
const isDebitPlan = (plan: PeriodPlan) => plan.amountInUnit < 0 || Object.values(plan.other).some((amount) => amount < 0);
const isEmptyPlan = (plan: PeriodPlan) => plan.amountInUnit === 0 && Object.values(plan.other).every((amount) => amount === 0);

function describeAmountWarning(warning: AllowanceAmountWarning, currency: string, periodEnd: Day) {
    const calculated = `${currency.toUpperCase()} ${warning.calculatedAmount.toFixed(2)}`;
    const edited = `${currency.toUpperCase()} ${warning.editedAmount.toFixed(2)}`;

    if (warning.kind === 'direction-change') {
        return `The period ending ${periodEnd} was calculated as ${calculated}, but the edit changes its direction to ${edited}.`;
    }
    if (warning.kind === 'zero-baseline') {
        return `The period ending ${periodEnd} was calculated as zero, but the edit will move ${edited}.`;
    }
    return `The period ending ${periodEnd} was calculated as ${calculated}, but the edit is ${edited} (${warning.multiplier?.toFixed(1)}× larger).`;
}

// --- Component ---

export default function AllowanceDistributionPage() {
    const { toast } = useToast();
    const [processingMemberId, setProcessingMemberId] = useState<string | null>(null);
    // The family's today, and the day the page works out what is due as of: today, unless a parent picks another.
    const { today, isLoading: isTodayLoading } = useFamilyDay();
    const [simulatedDay, chooseSimulatedDay] = useShownDay(today);
    const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
    const [edits, setEdits] = useState<Record<string, PeriodEdit>>({});
    const [rewardDialog, setRewardDialog] = useState<{ member: FamilyMember; rewards: UnpaidReward[] } | null>(null);
    // A request whose answer never came is sent again as itself, so that it is never paid twice.
    const requestIds = useRef(new Map<string, string>());

    // --- Data Fetching ---
    const memberQuery = useFamilyMembers();
    const boardQuery = useAllowanceBoard(simulatedDay, { enabled: /^\d{4}-\d{2}-\d{2}$/.test(simulatedDay) });
    const { data: unitDefinitions } = useUnitDefinitions();
    const connection = useSettlementConnection();
    const isDataLoading = memberQuery.isLoading || boardQuery.isLoading || isTodayLoading;
    const dataError = memberQuery.error || boardQuery.error;

    const precision = useCallback(
        (unit: string) =>
            unitPrecision(
                unit,
                unitDefinitions.map((definition) => ({ code: definition.code, isMonetary: Boolean(definition.isMonetary), decimalPlaces: definition.decimalPlaces ?? null }))
            ),
        [unitDefinitions]
    );

    const choreTitles = useMemo(() => new Map(boardQuery.data.chores.map((chore) => [chore.id, chore.title])), [boardQuery.data.chores]);
    const memberNames = useMemo(() => new Map(memberQuery.data.map((member) => [member.id, member.name])), [memberQuery.data]);

    // --- Each member's periods, worked out from the board ---
    const allowances = useMemo(() => {
        const results: MemberAllowance[] = [];
        if (isDataLoading) return results;
        for (const member of memberQuery.data) {
            const reviews = reviewAllowance(member, boardQuery.data, precision);
            const terms = versionOn(boardQuery.data.terms.filter(t => t.memberId === member.id), simulatedDay);
            const unit = terms?.unit ?? reviews.find(r => r.unit)?.unit ?? reviews.flatMap(r=>Object.keys(r.due))[0] ?? '';
            results.push({
                member,
                unit,
                pending: reviews.filter((review) => review.kind === 'new'),
                corrections: reviews.filter((review) => review.kind === 'correction' || review.kind === 'legacy'),
                // A skipped period whose changes come to nothing has nothing to reopen it for.
                skipped: reviews.filter((review) => review.kind === 'skipped' && Object.keys(review.due).length > 0),
            });
        }
        return results;
    }, [isDataLoading, memberQuery.data, boardQuery.data, precision, simulatedDay]);

    /** The figure a period's box starts at, in the member's currency: the chore share, or a correction's difference. */
    const calculatedFor = useCallback(
        (review: BoardReview, unit: string) => roundAmount(review.kind === 'new' ? review.share : (review.due[unit] ?? 0), precision(unit)),
        [precision]
    );
    const figureOf = (review: BoardReview) => JSON.stringify([review.basis, review.due, review.share]);
    const typedFor = (review: BoardReview, unit: string): string => {
        const edit = edits[periodKey(review)];
        return edit && edit.against === figureOf(review) ? edit.value : calculatedFor(review, unit).toFixed(precision(unit));
    };

    const planFor = (review: BoardReview, unit: string): PeriodPlan => {
        const places = precision(unit);
        const calculated = calculatedFor(review, unit);
        const typed = typedFor(review, unit);
        const value = typed.trim() ? Number(typed) : Number.NaN;
        const valid = Number.isFinite(value);
        const edited = valid && Math.abs(value - calculated) >= 0.5 * 10 ** -places ? roundAmount(value, places) : null;
        const fixedInUnit = review.kind === 'new' ? (review.fixedRewards[unit] ?? 0) : 0;
        const other = Object.fromEntries(Object.entries(review.due).filter(([code]) => code !== unit));
        const amountInUnit = roundAmount((edited ?? calculated) + fixedInUnit, places);
        return { amountInUnit, other, amount: edited === null ? null : amountInUnit, calculated, edited, valid };
    };

    // --- Event Handlers ---

    const handlePeriodAmountChange = (review: BoardReview, value: string) => {
        setEdits((previous) => ({ ...previous, [periodKey(review)]: { value, against: figureOf(review) } }));
    };

    const settle = async (allowance: MemberAllowance, chosen: BoardReview[], outcome: 'paid' | 'skipped', confirmDebit: boolean, successToast: (moved: UnitAmounts) => { title: string; description: string }) => {
        const { member, unit } = allowance;
        setProcessingMemberId(member.id);
        let periods: AllowanceSettlementPeriod[];
        try {
            periods = chosen.map((review) => {
                const plan = planFor(review, unit);
                if (outcome === 'paid' && !plan.valid) throw new Error(`Enter a valid amount for the period ending ${review.periodEnd}.`);
                return {
                    periodStart: review.periodStart,
                    periodEnd: review.periodEnd,
                    basis: review.basis,
                    expected: review.due,
                    outcome,
                    amount: outcome === 'paid' ? plan.amount : null,
                    confirmDebit,
                };
            });
        } catch (error: any) {
            toast({ title: 'Invalid Amount', description: error.message, variant: 'destructive' });
            setProcessingMemberId(null);
            return;
        }

        const signature = JSON.stringify([member.id, periods]);
        const requestId = requestIds.current.get(signature) ?? newId();
        requestIds.current.set(signature, requestId);
        try {
            const result = await settleAllowance(member.id, requestId, periods);
            requestIds.current.delete(signature);
            if (result.repeated) {
                toast({ title: 'Already Recorded', description: 'This was recorded when it was first sent. No money moved again.' });
                return;
            }
            toast(successToast(result.amountsByCurrency));
        } catch (error: any) {
            if (!isOfflineError(error)) requestIds.current.delete(signature);
            if (isStaleSettlement(error)) {
                toast({
                    title: 'The Figures Have Changed',
                    description: error.message,
                    action: (
                        <ToastAction altText="Refresh the figures" onClick={() => window.location.reload()}>
                            Refresh
                        </ToastAction>
                    ),
                });
            } else {
                toast({ title: outcome === 'skipped' ? 'Error Skipping Period' : 'Processing Failed', description: error.message, variant: 'destructive' });
            }
        } finally {
            setProcessingMemberId(null);
        }
    };

    const movedText = (moved: UnitAmounts) => formatBalances(Object.fromEntries(Object.entries(moved).map(([unit, amount]) => [unit, Math.abs(amount)])), unitDefinitions);
    const tookBack = (moved: UnitAmounts) => Object.values(moved).some((amount) => amount < 0);

    const handleSkipPeriod = (allowance: MemberAllowance, review: BoardReview) => {
        void settle(allowance, [review], 'skipped', false, () => ({
            title: 'Period Skipped',
            description: `Allowance period ending ${review.periodEnd} marked as skipped.`,
        }));
    };

    /** Asks first when the amount looks wrong or takes money back; then settles. */
    const confirmThen = (allowance: MemberAllowance, chosen: BoardReview[], run: (confirmDebit: boolean) => void) => {
        const { member, unit } = allowance;
        const warnings = chosen
            .map((review) => {
                const plan = planFor(review, unit);
                const warning = plan.edited === null ? null : getAllowanceAmountWarning(plan.calculated, plan.edited);
                return warning ? { review, warning } : null;
            })
            .filter((entry): entry is { review: BoardReview; warning: AllowanceAmountWarning } => Boolean(entry));
        const debits = chosen.map((review) => ({ review, plan: planFor(review, unit) })).filter(({ plan }) => isDebitPlan(plan));

        if (warnings.length > 0) {
            const [first] = warnings;
            const extra = warnings.length > 1 ? ` ${warnings.length - 1} other period amount(s) also look unusual.` : '';
            setPendingConfirmation({
                title: 'Confirm unusual allowance amount',
                description: `${describeAmountWarning(first.warning, unit, first.review.periodEnd)}${extra} Check the period amount before continuing; this action writes the ledger and updates the envelope balance.`,
                confirmLabel: debits.length > 0 ? 'Confirm withdrawal' : 'Confirm amount',
                run: () => run(debits.length > 0),
            });
            return;
        }
        if (debits.length > 0) {
            const taken = debits.reduce<UnitAmounts>((total, { plan }) => {
                const next = { ...total };
                if (plan.amountInUnit < 0) next[unit] = (next[unit] ?? 0) + plan.amountInUnit;
                for (const [code, amount] of Object.entries(plan.other)) if (amount < 0) next[code] = (next[code] ?? 0) + amount;
                return next;
            }, {});
            setPendingConfirmation({
                title: 'Take money back?',
                description: `This takes ${movedText(taken)} back from ${member.name}'s envelope, for work that no longer counts. Nothing is taken back unless you confirm.`,
                confirmLabel: 'Take it back',
                run: () => run(true),
            });
            return;
        }
        run(false);
    };

    const handleSettlePeriod = (allowance: MemberAllowance, review: BoardReview) => {
        confirmThen(allowance, [review], (confirmDebit) =>
            void settle(allowance, [review], 'paid', confirmDebit, (moved) => ({
                title: tookBack(moved) ? 'Period Processed' : 'Period Deposited',
                description: `${movedText(moved)} for period ending ${review.periodEnd} processed.`,
            }))
        );
    };

    /** What the footer pays together: periods now due and corrections that only add, none a parent must look at first. */
    const payableTogether = (allowance: MemberAllowance) => [
        ...allowance.corrections.filter((review) => review.priorWeight == null && review.reviewReason === null && (!review.unit || review.unit === allowance.unit) && !isDebitPlan(planFor(review, allowance.unit))),
        ...allowance.pending.filter((review) => review.state === 'due' && !review.scheduleReview && (!review.unit || review.unit === allowance.unit)),
    ];

    const handleSettleAll = (allowance: MemberAllowance) => {
        const chosen = payableTogether(allowance);
        if (chosen.length === 0) return;
        confirmThen(allowance, chosen, (confirmDebit) =>
            void settle(allowance, chosen, 'paid', confirmDebit, (moved) => ({
                title: tookBack(moved) ? 'Allowance Processed' : 'Allowance Deposited',
                description: `${movedText(moved)} processed successfully.`,
            }))
        );
    };

    const handleLinkReward = async (completionId: string, transactionId: string) => {
        await linkAllowanceReward(completionId, transactionId);
        toast({ title: 'Reward Recorded as Paid', description: 'It is left out of every payment from now on.' });
    };

    // --- Render ---
    const showLoading = isDataLoading;
    const offline = !connection.connected;

    const amountBox = (allowance: MemberAllowance, review: BoardReview) => {
        const { member, unit } = allowance;
        const plan = planFor(review, unit);
        const isDebit = isDebitPlan(plan);
        const isBusy = processingMemberId === member.id;
        const label = review.kind === 'new' ? 'Period' : 'Correction';
        return (
            <div className="flex items-center gap-1 justify-end">
                <div className="flex items-center bg-white dark:bg-gray-900 border rounded-md overflow-hidden h-8">
                    <span className="pl-1.5 pr-0.5 text-sm font-semibold">{unit}</span>
                    <Input
                        id={`periodAmount-${periodKey(review)}`}
                        type="number"
                        step={10 ** -precision(unit)}
                        value={review.unit ? typedFor(review, unit) : plan.amountInUnit}
                        onChange={(event) => handlePeriodAmountChange(review, event.target.value)}
                        className="w-20 text-sm font-semibold border-0 rounded-none focus-visible:ring-0 h-full p-1"
                        disabled={isBusy || !review.unit}
                        aria-label={`${label} amount for the period ending ${review.periodEnd}`}
                    />
                </div>
                <Button
                    size="sm"
                    className="h-8"
                    onClick={() => handleSettlePeriod(allowance, review)}
                    // A period never settled with nothing to pay waits; a correction that nets to nothing can still be closed.
                    disabled={isBusy || offline || !plan.valid || (review.kind === 'new' && isEmptyPlan(plan))}
                    variant={isDebit ? 'destructive' : 'default'}
                >
                    {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : isDebit ? <TrendingDown className="h-4 w-4" /> : <DollarSign className="h-4 w-4" />}
                    <span className="sr-only">
                        {isDebit ? 'Withdraw' : 'Deposit'} {label}
                    </span>
                </Button>
            </div>
        );
    };

    const skipButton = (allowance: MemberAllowance, review: BoardReview, disabledReason: string | null) => (
        <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground hover:text-destructive"
            onClick={() => handleSkipPeriod(allowance, review)}
            disabled={processingMemberId === allowance.member.id || offline || disabledReason !== null}
            title={disabledReason ?? (review.kind === 'new' ? 'Mark period as processed without deposit/withdrawal' : 'Close this correction without moving money')}
        >
            <XCircle className="h-4 w-4 mr-1" /> Skip
        </Button>
    );

    return (
        <ParentOnly>
            <div className="container mx-auto p-4 md:p-8 space-y-6">
                <AlertDialog
                    open={Boolean(pendingConfirmation)}
                    onOpenChange={(open) => {
                        if (!open) setPendingConfirmation(null);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2">
                                <AlertTriangle className="h-5 w-5 text-amber-500" /> {pendingConfirmation?.title}
                            </AlertDialogTitle>
                            <AlertDialogDescription>{pendingConfirmation?.description}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Go back</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => {
                                    const run = pendingConfirmation?.run;
                                    setPendingConfirmation(null);
                                    run?.();
                                }}
                            >
                                {pendingConfirmation?.confirmLabel || 'Confirm amount'}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                {rewardDialog && (
                    <RewardAlreadyPaidDialog
                        open
                        onOpenChange={(open) => {
                            if (!open) setRewardDialog(null);
                        }}
                        memberId={rewardDialog.member.id}
                        memberName={rewardDialog.member.name}
                        rewards={rewardDialog.rewards}
                        unitDefinitions={unitDefinitions}
                        onLink={handleLinkReward}
                    />
                )}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                    <h1 className="text-3xl font-bold">Allowance Distribution</h1>
                    <div className="flex items-center gap-2">
                        <Label htmlFor="simulated-date" className="whitespace-nowrap">
                            Simulated Date:
                        </Label>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant={'outline'} className={cn('w-[200px] justify-start text-left font-normal')}>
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

                {!showLoading && offline && (
                    <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-testid="allowance-offline">
                        <CloudOff className="h-4 w-4 flex-shrink-0" />
                        <span>
                            Paying needs a connection. Chores ticked here are kept
                            {connection.pendingChanges > 0 ? `, ${connection.pendingChanges === 1 ? 'one change is' : `${connection.pendingChanges} changes are`} waiting to send,` : ''} and the
                            figures catch up when this device is back online.
                        </span>
                    </div>
                )}

                {!showLoading && !boardQuery.data.paydays.length && <a className="block rounded-lg border p-4 text-sm underline" href="/settings#family-payday">Set a family payday to include everyone’s fixed rewards</a>}
                {boardQuery.data.unscheduled.map(item => <a key={item.choreId+item.day} className="block rounded-lg border border-amber-300 p-4 text-sm" href="/settings#family-payday">
                    {memberNames.get(item.memberId)} · {choreTitles.get(item.choreId)} · {item.unit} {item.amount} — <u>Choose a payday covering {item.day}</u>
                </a>)}
                {showLoading && (
                    <div className="p-4 flex items-center justify-center ">
                        <Loader2 className="h-8 w-8 animate-spin mr-2" /> Loading allowance data...
                    </div>
                )}

                {!showLoading && dataError && <div className="p-4 text-red-600 text-center">Error loading data: {dataError.message}</div>}

                {!showLoading &&
                    !dataError &&
                    (memberQuery.data.length === 0 ? (
                        <p className="text-muted-foreground italic text-center py-10">No family members found.</p>
                    ) : (
                        memberQuery.data.map((member) => {
                            const allowance = allowances.find((entry) => entry.member.id === member.id);
                            const periods = allowance ? [...allowance.corrections, ...allowance.pending] : [];
                            const hasAnyPeriodsToShow = periods.length > 0;
                            const together = allowance ? payableTogether(allowance) : [];
                            const unit = allowance?.unit ?? '';
                            const memberUnit = unit;
                            const memberAllowance = allowance!;
                            const totals = together.reduce<{ inUnit: number; other: UnitAmounts; fixedInUnit: number; fixedOther: UnitAmounts }>(
                                (sum, review) => {
                                    const plan = planFor(review, unit);
                                    const next = { inUnit: sum.inUnit + plan.amountInUnit, other: { ...sum.other }, fixedInUnit: sum.fixedInUnit, fixedOther: { ...sum.fixedOther } };
                                    for (const [code, amount] of Object.entries(plan.other)) next.other[code] = (next.other[code] ?? 0) + amount;
                                    if (review.kind === 'new') {
                                        next.fixedInUnit += review.fixedRewards[unit] ?? 0;
                                        for (const [code, amount] of Object.entries(review.fixedRewards)) if (code !== unit) next.fixedOther[code] = (next.fixedOther[code] ?? 0) + amount;
                                    }
                                    return next;
                                },
                                { inUnit: 0, other: {}, fixedInUnit: 0, fixedOther: {} }
                            );
                            const displayTotal = allowance ? roundAmount(totals.inUnit, precision(unit)).toFixed(precision(unit)) : '0.00';
                            const hasOtherUnits = Object.values(totals.other).some((amount) => amount !== 0);
                            const hasOtherFixed = Object.keys(totals.fixedOther).length > 0;

                            const terms = versionOn(boardQuery.data.terms.filter(t => t.memberId === member.id), simulatedDay);
                            const memberBaseAllowanceText = terms?.amount && terms.unit
                                ? formatBalances({ [terms.unit]: terms.amount }, unitDefinitions) + ' / period' : 'Rewards only';
                            const paid = boardQuery.data.settlements.filter(s => s.familyMemberId === member.id && s.outcome === 'paid');
                            return (
                                <Card key={member.id} className="overflow-hidden shadow-md mb-6">
                                    <CardHeader className="bg-gray-50 dark:bg-gray-800">
                                        <CardTitle className="text-xl">{member.name}</CardTitle>
                                        <p className="text-sm text-muted-foreground">{memberBaseAllowanceText} · {terms?.schedule ? 'Individual payday' : 'Uses family payday'}</p>
                                    </CardHeader>
                                    <CardContent className="p-4 space-y-4">
                                        {paid.length > 0 && <details className="rounded-md bg-muted/50 p-3 text-sm"><summary className="cursor-pointer font-medium">Already paid ({paid.length})</summary>
                                            {paid.slice().reverse().map(s=><p key={s.id}>{dateRange(s.periodStart,s.periodEnd)} · {s.revision ? 'Correction · ' : ''}{formatBalances(s.paid,unitDefinitions)}</p>)}</details>}
                                        <h3 className="text-lg font-semibold mb-2 border-b pb-2">Pending Allowance Periods (up to {format(onLocalClock(simulatedDay), 'PPP')})</h3>
                                        {!hasAnyPeriodsToShow || !allowance ? (
                                            <div className="flex items-center text-muted-foreground text-sm p-3 bg-secondary rounded-md">
                                                <Info className="h-4 w-4 mr-2 flex-shrink-0" />
                                                <span>No allowance periods due for {member.name} based on the current settings and simulated date.</span>
                                            </div>
                                        ) : (
                                            periods.map((review) => {
                                                const unit = review.unit ?? Object.keys(review.due)[0] ?? memberUnit;
                                                const allowance = { ...memberAllowance, unit };
                                                const isCorrection = review.kind !== 'new';
                                                const isInProgress = review.kind === 'new' && review.state !== 'due';
                                                const hasEnded = review.periodEnd < simulatedDay;
                                                const plan = planFor(review, allowance.unit);
                                                const fixedPrimary = review.fixedRewards[allowance.unit] ?? 0;
                                                const fixedOther = Object.fromEntries(Object.entries(review.fixedRewards).filter(([code]) => code !== allowance.unit));
                                                const hasFixedOther = Object.keys(fixedOther).length > 0;
                                                const paidRewards: UnpaidReward[] = review.covered
                                                    .filter((item) => item.rewardPaid && item.rewardAmount !== null && item.rewardUnit)
                                                    .map((item) => ({
                                                        completionId: item.completionId,
                                                        choreTitle: choreTitles.get(item.choreId) || 'A chore',
                                                        dateDue: item.dateDue,
                                                        amount: item.rewardAmount!,
                                                        unit: item.rewardUnit!,
                                                    }));

                                                return (
                                                    <div
                                                        key={periodKey(review)}
                                                        className={cn(
                                                            'p-3 border rounded bg-white dark:bg-gray-700 space-y-1 flex justify-between items-start gap-2',
                                                            isCorrection && 'border-l-4 border-l-amber-400'
                                                        )}
                                                        data-testid={isCorrection ? 'allowance-correction' : 'allowance-period'}
                                                    >
                                                        <div className="flex-grow">
                                                            <p className="font-medium text-base">
                                                                {dateRange(review.periodStart, review.periodEnd)}{' '}
                                                                {isInProgress && (
                                                                    <span className="text-xs font-normal text-blue-600 dark:text-blue-400 italic ml-1">({hasEnded ? 'Ended' : 'In Progress'})</span>
                                                                )}
                                                                {isCorrection && (
                                                                    <span className="text-xs font-normal text-amber-700 dark:text-amber-300 italic ml-1">
                                                                        ({review.reviewReason ? 'Needs review' : 'Correction'})
                                                                    </span>
                                                                )}
                                                            </p>
                                                            {review.scheduleReview && <p className="rounded-md bg-amber-100 p-2 text-sm text-amber-950">Needs review · Partial period ({Math.round(review.fraction*100)}% of a cycle). Base {review.allowanceAmount} {review.unit}. Pay separately after checking these dates.</p>}
                                                            {review.priorWeight != null && <p className="text-sm text-amber-700">Review time off · Assigned weight changed from {review.priorWeight} to {review.totalWeight}.</p>}
                                                            {review.baseChange && <p className="text-sm">Base changed from {review.baseChange.from} {review.baseChange.fromUnit} to {review.baseChange.to} {review.baseChange.toUnit}</p>}
                                                            {isInProgress && review.payableOn ? (
                                                                <p className="text-xs text-muted-foreground" data-testid="allowance-period-payable-on">
                                                                    Ready to pay {format(onLocalClock(review.payableOn), 'EEE, MMM d')}
                                                                </p>
                                                            ) : null}
                                                            {isCorrection ? (
                                                                <SettledPeriodReview
                                                                    review={review}
                                                                    currency={unit}
                                                                    unitDefinitions={unitDefinitions}
                                                                    editedAmount={plan.edited}
                                                                    precision={precision(allowance.unit)}
                                                                    choreTitles={choreTitles}
                                                                    memberNames={memberNames}
                                                                />
                                                            ) : (
                                                                <>
                                                                    <PeriodBreakdown
                                                                        period={{
                                                                            totalWeight: review.totalWeight,
                                                                            completedWeight: review.completedWeight,
                                                                            percentage: review.totalWeight === 0 ? 0 : (review.completedWeight / review.totalWeight) * 100,
                                                                            calculatedAmount: review.share,
                                                                            fixedRewardsEarned: review.fixedRewards,
                                                                            upForGrabsContributionPercentage: review.totalWeight === 0 ? 0 : (review.upForGrabsWeight / review.totalWeight) * 100,
                                                                        }}
                                                                        currency={unit}
                                                                        unitDefinitions={unitDefinitions}
                                                                        editedAmount={isInProgress ? null : plan.edited}
                                                                        isInProgress={isInProgress}
                                                                        precision={precision(allowance.unit)}
                                                                    />
                                                                    {review.heldRewards.map((held) => (
                                                                        <p key={`${held.choreId}:${held.dateDue}`} className="mt-1 text-xs text-muted-foreground">
                                                                            {choreTitles.get(held.choreId) || 'A chore'}: its {formatBalances({ [held.unit]: held.amount }, unitDefinitions)} reward was paid to{' '}
                                                                            {memberNames.get(held.paidTo) || 'someone else'} first. It can be paid here once that is put right.
                                                                        </p>
                                                                    ))}
                                                                    {!isInProgress && paidRewards.length > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                                                            onClick={() => setRewardDialog({ member, rewards: paidRewards })}
                                                                            disabled={offline}
                                                                        >
                                                                            Already paid a reward by hand?
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>

                                                        <div className="flex flex-col items-end gap-1">
                                                            {!isInProgress && amountBox(allowance, review)}
                                                            {!isInProgress && !isCorrection && (fixedPrimary > 0 || hasFixedOther) && (
                                                                <div className="text-xs text-muted-foreground text-right w-full pr-1 mt-0.5">
                                                                    {fixedPrimary > 0 && hasFixedOther && (
                                                                        <span>
                                                                            (Deposit includes {formatBalances({ [unit]: fixedPrimary }, unitDefinitions)}. Also includes{' '}
                                                                            {formatBalances(fixedOther, unitDefinitions)}.)
                                                                        </span>
                                                                    )}
                                                                    {fixedPrimary > 0 && !hasFixedOther && (
                                                                        <span>(Deposit includes {formatBalances({ [unit]: fixedPrimary }, unitDefinitions)} from fixed rewards.)</span>
                                                                    )}
                                                                    {fixedPrimary === 0 && hasFixedOther && <span>(Also includes {formatBalances(fixedOther, unitDefinitions)} from fixed rewards.)</span>}
                                                                </div>
                                                            )}
                                                            {skipButton(allowance, review, isInProgress ? 'Cannot skip period in progress' : null)}
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}

                                        {allowance && allowance.skipped.length > 0 && (
                                            <details className="rounded-md border border-dashed p-3 text-sm" data-testid="allowance-skipped-changes">
                                                <summary className="cursor-pointer select-none font-medium text-muted-foreground">
                                                    Skipped periods with later changes ({allowance.skipped.length})
                                                </summary>
                                                <div className="mt-3 space-y-3">
                                                    {allowance.skipped.map((review) => {
                                                        const plan = planFor(review, allowance.unit);
                                                        const isDebit = isDebitPlan(plan);
                                                        return (
                                                            <div key={periodKey(review)} className="rounded border bg-white p-3 dark:bg-gray-700">
                                                                <p className="font-medium">{dateRange(review.periodStart, review.periodEnd)}</p>
                                                                <SettledPeriodReview
                                                                    review={review}
                                                                    currency={unit}
                                                                    unitDefinitions={unitDefinitions}
                                                                    precision={precision(allowance.unit)}
                                                                    choreTitles={choreTitles}
                                                                    memberNames={memberNames}
                                                                />
                                                                <div className="mt-2 flex justify-end">
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline"
                                                                        onClick={() => handleSettlePeriod(allowance, review)}
                                                                        disabled={processingMemberId === member.id || offline}
                                                                    >
                                                                        <RotateCcw className="mr-1 h-4 w-4" />
                                                                        {isDebit ? 'Reopen and take back' : 'Reopen and pay'} {movedText({ [allowance.unit]: plan.amountInUnit, ...plan.other })}
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </details>
                                        )}
                                    </CardContent>
                                    {hasAnyPeriodsToShow && allowance && (
                                        <CardFooter className="bg-gray-100 dark:bg-gray-800/50 p-4 flex flex-col items-start space-y-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
                                            <div className="flex flex-col items-start gap-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <Label htmlFor={`editAmount-${member.id}`} className="font-semibold text-lg whitespace-nowrap">
                                                        Total Due:
                                                    </Label>
                                                    <div className="flex items-center bg-white dark:bg-gray-900 border rounded-md overflow-hidden">
                                                        <span className="pl-2 pr-1 text-lg font-semibold">{unit}</span>
                                                        <Input
                                                            id={`editAmount-${member.id}`}
                                                            type="number"
                                                            value={displayTotal}
                                                            className="w-28 text-lg font-semibold border-0 rounded-none focus-visible:ring-0"
                                                            readOnly
                                                            aria-label={`Submitted total for ${member.name}`}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="text-xs text-muted-foreground pl-1 h-4">
                                                    {totals.fixedInUnit === 0 && !hasOtherFixed ? (
                                                        <span>&nbsp;</span>
                                                    ) : (
                                                        <>
                                                            {'('}
                                                            {totals.fixedInUnit > 0 && <span>Deposit amount includes {formatBalances({ [unit]: totals.fixedInUnit }, unitDefinitions)}</span>}
                                                            {totals.fixedInUnit > 0 && hasOtherFixed && <span>. </span>}
                                                            {hasOtherFixed && <span>Also depositing {formatBalances(totals.fixedOther, unitDefinitions)}</span>}
                                                            {totals.fixedInUnit > 0 ? <span> from fixed rewards.)</span> : <span>.)</span>}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <Button
                                                onClick={() => handleSettleAll(allowance)}
                                                disabled={processingMemberId === member.id || offline || together.length === 0 || (parseFloat(displayTotal || '0') === 0 && !hasOtherUnits)}
                                                variant={parseFloat(displayTotal || '0') < 0 ? 'destructive' : 'default'}
                                                size="lg"
                                            >
                                                {processingMemberId === member.id ? (
                                                    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                                                ) : parseFloat(displayTotal || '0') < 0 ? (
                                                    <TrendingDown className="h-5 w-5 mr-2" />
                                                ) : (
                                                    <DollarSign className="h-5 w-5 mr-2" />
                                                )}
                                                {processingMemberId === member.id ? 'Processing...' : parseFloat(displayTotal || '0') < 0 ? 'Withdraw Amount' : 'Deposit Amount'}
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
