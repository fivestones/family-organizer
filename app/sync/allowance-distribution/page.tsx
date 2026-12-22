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
import { useToast } from '@/components/ui/use-toast';
import { describeBaseSplit, formatReward } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { isTimeMachineEnabled } from '@/lib/time-machine-config';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import SettledPeriodReview from '@/components/sync/money/SettledPeriodReview';
import { WhyNot } from '@/components/sync/money/WhyNot';
import RewardAlreadyPaidDialog, { type UnpaidReward } from '@/components/sync/money/RewardAlreadyPaidDialog';
import { getAllowanceAmountWarning, type AllowanceAmountWarning } from '@/lib/allowance-distribution-state';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { ParentOnly } from '@/components/sync/ParentOnly';
import { useFamilyDay, useShownDay } from '@/components/sync/useFamilyDay';
import { PendingAllowancePolicyNotice } from '@/components/allowance/PendingAllowancePolicyNotice';
import {
    addAmounts,
    dateToDay,
    dayName,
    isOfflineError,
    isStaleSettlement,
    linkAllowanceReward,
    mainFirst,
    newId,
    reviewAllowance,
    roundAmount,
    settleAllowance,
    unitPrecision,
    useAllowanceBoard,
    useCurrencies,
    useFamilyMembers,
    useSettlementConnection,
    useUnitDefinitions,
    versionOn,
    wallClock,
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
const NEEDS_CONNECTION = 'Paying needs a connection';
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
    const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
    const [selected, setSelected] = useState<string[]>([]);
    const [payingGroup, setPayingGroup] = useState(false);
    const [expanded, setExpanded] = useState<string[]>([]);
    const active = useRef(true);
    React.useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);
    const paymentFocus = useRef<HTMLElement | null>(null);
    React.useLayoutEffect(() => {
        const card = paymentFocus.current;
        if (!card || !card.isConnected) return;
        if (document.activeElement === document.body) card.focus({preventScroll:true});
        if (!card.contains(document.activeElement)) paymentFocus.current = null;
    }, [results]);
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
    const { main: mainCurrency } = useCurrencies().data;
    /** Several currencies in one line, the family's main one first. */
    const moneyText = (amounts: UnitAmounts) => formatBalances(mainFirst(amounts, mainCurrency), unitDefinitions);
    const baseText = (amounts: UnitAmounts) => (Object.keys(amounts).length > 0 ? moneyText(amounts) : 'no base');
    const connection = useSettlementConnection();
    const isDataLoading = memberQuery.isLoading || boardQuery.isLoading || isTodayLoading;
    const dataError = memberQuery.error || boardQuery.error;

    const precision = useCallback(
        (unit: string) =>
            unitPrecision(
                unit,
                unitDefinitions.map((definition) => ({
                    code: definition.code,
                    isMonetary: Boolean(definition.isMonetary),
                    decimalPlaces: definition.decimalPlaces ?? null,
                }))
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
            const terms = versionOn(
                boardQuery.data.terms.filter((t) => t.memberId === member.id),
                simulatedDay
            );
            const unit = terms?.unit ?? reviews.find((r) => r.unit)?.unit ?? reviews.flatMap((r) => Object.keys(r.due))[0] ?? mainCurrency;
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
    }, [isDataLoading, mainCurrency, memberQuery.data, boardQuery.data, precision, simulatedDay]);

    /** The figure a period's box starts at, in the member's currency: the chore share, or a correction's difference. */
    const calculatedFor = useCallback(
        (review: BoardReview, unit: string) => roundAmount((review.kind === 'new' ? review.share[unit] : review.due[unit]) ?? 0, precision(unit)),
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

    const settle = async (
        allowance: MemberAllowance,
        chosen: BoardReview[],
        outcome: 'paid' | 'skipped',
        confirmDebit: boolean,
        successToast: (moved: UnitAmounts) => { title: string; description: string }
    ) => {
        const { member, unit } = allowance;
        const card = document.getElementById('pay-' + member.id);
        if (card?.contains(document.activeElement)) paymentFocus.current = card;
        const report = (ok: boolean, message: string) => {
            if (active.current) setResults((prev) => ({ ...prev, [member.id]: { ok, message } }));
            return ok;
        };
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
            setProcessingMemberId(null);
            return report(false, error.message);
        }

        const signature = JSON.stringify([member.id, periods]);
        const requestId = requestIds.current.get(signature) ?? newId();
        requestIds.current.set(signature, requestId);
        try {
            const result = await settleAllowance(member.id, requestId, periods);
            requestIds.current.delete(signature);
            const notice = successToast(result.amountsByCurrency);
            return report(true, result.repeated ? 'Already recorded. No money moved again.' : notice.title + ' · ' + notice.description);
        } catch (error: any) {
            if (!isOfflineError(error)) requestIds.current.delete(signature);
            return report(false, (isStaleSettlement(error) ? 'Figures changed. Review the updated amounts. ' : '') + error.message);
        } finally {
            setProcessingMemberId(null);
        }
    };

    const movedText = (moved: UnitAmounts) =>
        moneyText(Object.fromEntries(Object.entries(moved).map(([unit, amount]) => [unit, Math.abs(amount)])));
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
        confirmThen(
            allowance,
            [review],
            (confirmDebit) =>
                void settle(allowance, [review], 'paid', confirmDebit, (moved) => ({
                    title: tookBack(moved) ? 'Period Processed' : 'Period Deposited',
                    description: `${movedText(moved)} for period ending ${review.periodEnd} processed.`,
                }))
        );
    };

    /** What the footer pays together: periods now due and corrections that only add, none a parent must look at first. */
    const payableTogether = (allowance: MemberAllowance) => [
        ...allowance.corrections.filter(
            (review) =>
                review.priorWeight == null &&
                review.reviewReason === null &&
                (!review.unit || review.unit === allowance.unit) &&
                !isDebitPlan(planFor(review, allowance.unit))
        ),
        ...allowance.pending.filter((review) => review.state === 'due' && !review.scheduleReview && (!review.unit || review.unit === allowance.unit)),
    ];

    const handleSettleAll = (allowance: MemberAllowance) => {
        const chosen = payableTogether(allowance);
        if (chosen.length === 0) return;
        confirmThen(
            allowance,
            chosen,
            (confirmDebit) =>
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

    // A batch contains only straightforward deposits. Debits, unusual edits and ambiguous corrections
    // keep the existing individual confirmation. Freeze the selected figures in the confirmation callback.
    const queue = allowances.flatMap((allowance) => {
        const chosen = payableTogether(allowance);
        if (!chosen.length) return [];
        const amounts: UnitAmounts = {};
        let edited = false;
        for (const review of chosen) {
            const plan = planFor(review, allowance.unit);
            if (!plan.valid || isDebitPlan(plan) || (plan.edited !== null && getAllowanceAmountWarning(plan.calculated, plan.edited))) return [];
            edited ||= plan.edited !== null;
            for (const [unit, amount] of Object.entries({ ...plan.other, [allowance.unit]: plan.amountInUnit })) {
                if (amount) amounts[unit] = roundAmount((amounts[unit] ?? 0) + amount, precision(unit));
            }
        }
        if (!Object.keys(amounts).length) return [];
        return [{ allowance, chosen, amounts, edited }];
    });
    const checked = queue.filter((row) => selected.includes(row.allowance.member.id));
    const sum = (rows: typeof queue) => {
        const totals: UnitAmounts = {};
        for (const row of rows)
            for (const [unit, amount] of Object.entries(row.amounts)) totals[unit] = roundAmount((totals[unit] ?? 0) + amount, precision(unit));
        return moneyText(totals);
    };
    const payGroup = async (rows: typeof queue) => {
        setPayingGroup(true);
        for (const row of rows) {
            if (!active.current) return;
            const ok = await settle(row.allowance, row.chosen, 'paid', false, (moved) => ({ title: 'Paid', description: movedText(moved) }));
            if (ok) setSelected((ids) => ids.filter((id) => id !== row.allowance.member.id));
        }
        if (active.current) setPayingGroup(false);
    };
    const confirmGroup = () =>
        setPendingConfirmation({
            title: 'Confirm payments',
            description:
                checked.map((r) => r.allowance.member.name + ' · ' + moneyText(r.amounts) + (r.edited ? ' (edited)' : '')).join(' / ') +
                '. Total ' +
                sum(checked) +
                '. Each recipient is processed separately.',
            confirmLabel: 'Pay selected',
            run: () => void payGroup(checked),
        });
    const locked = payingGroup || processingMemberId !== null;

    const amountBox = (allowance: MemberAllowance, review: BoardReview) => {
        const { member, unit } = allowance;
        const plan = planFor(review, unit);
        const isDebit = isDebitPlan(plan);
        const isBusy = processingMemberId === member.id;
        const label = review.kind === 'new' ? 'Period' : 'Correction';
        // A period never settled with nothing to pay waits; a correction that nets to nothing can still be closed.
        const reason = offline ? NEEDS_CONNECTION : !plan.valid ? 'Enter an amount' : review.kind === 'new' && isEmptyPlan(plan) ? 'Nothing to pay' : null;
        const reasonId = `why-not-${periodKey(review)}`;
        return (
            <div className="space-y-1">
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
                            disabled={locked || !review.unit}
                            aria-label={`${label} amount for the period ending ${review.periodEnd}`}
                        />
                    </div>
                    <Button
                        size="sm"
                        className="h-8"
                        onClick={() => handleSettlePeriod(allowance, review)}
                        disabled={locked || reason !== null}
                        aria-describedby={reasonId}
                        variant={isDebit ? 'destructive' : 'default'}
                    >
                        {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isDebit ? (
                            <TrendingDown className="h-4 w-4" />
                        ) : (
                            <DollarSign className="h-4 w-4" />
                        )}
                        <span className="sr-only">
                            {isDebit ? 'Withdraw' : 'Deposit'} {label}
                        </span>
                    </Button>
                </div>
                {reason && <WhyNot id={reasonId} reason={reason} className="min-h-0 justify-end text-xs" />}
            </div>
        );
    };

    const skipButton = (allowance: MemberAllowance, review: BoardReview, disabledReason: string | null) => (
        <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground hover:text-destructive"
            onClick={() => handleSkipPeriod(allowance, review)}
            disabled={locked || offline || disabledReason !== null}
            title={
                disabledReason ?? (review.kind === 'new' ? 'Mark period as processed without deposit/withdrawal' : 'Close this correction without moving money')
            }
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
                    {isTimeMachineEnabled() && (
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
                                        onSelect={(date) => {
                                            setSelected([]);
                                            setResults({});
                                            chooseSimulatedDay(date ? wallClock(date).day : today);
                                        }}
                                        initialFocus
                                    />
                                </PopoverContent>
                            </Popover>
                        </div>
                    )}
                </div>

                {!showLoading && !dataError && (queue.length > 0 || Object.keys(results).length > 0) && (
                    <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm" aria-label="Payday review">
                        {queue.length > 0 && (
                            <>
                                <header className="flex flex-wrap items-center justify-between gap-2">
                                    <h2 className="text-lg font-semibold">Ready to deposit · {queue.length}</h2>
                                    <strong className="text-lg tabular-nums">{sum(queue)}</strong>
                                </header>
                                <div className="divide-y">
                                    {queue.map(({ allowance, amounts, chosen, edited }) => {
                                        const { id, name } = allowance.member;
                                        return (
                                            <div key={id} className="flex flex-wrap items-center gap-3 py-2">
                                                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                                                    <input
                                                        type="checkbox"
                                                        disabled={locked}
                                                        className="h-4 w-4"
                                                        aria-label={'Pay ' + name}
                                                        checked={selected.includes(id)}
                                                        onChange={(e) => setSelected(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id))}
                                                    />
                                                    <span className="break-words font-medium">
                                                        {name}
                                                        <span className="block text-xs text-muted-foreground">
                                                            {chosen.length} {chosen.length === 1 ? 'period' : 'periods'}
                                                            {chosen.some((r) => r.kind !== 'new') ? ' · Correction' : ''}
                                                            {chosen.some((r) => Object.keys(r.fixedRewards).length) ? ' · Fixed rewards' : ''}
                                                            {edited ? ' · Edited' : ''}
                                                        </span>
                                                    </span>
                                                </label>
                                                <span className="font-semibold tabular-nums">{moneyText(amounts)}</span>
                                                <a className="text-sm underline underline-offset-4" href={'#pay-' + id}>
                                                    Review
                                                </a>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <Button
                                        disabled={locked}
                                        variant="outline"
                                        onClick={() => setSelected(checked.length === queue.length ? [] : queue.map((r) => r.allowance.member.id))}
                                    >
                                        {checked.length === queue.length ? 'Clear selection' : 'Select all'}
                                    </Button>
                                    <div className="space-y-1">
                                        <Button disabled={locked || offline || !checked.length} onClick={confirmGroup} aria-describedby="why-not-review-payments">
                                            {payingGroup
                                                ? 'Paying…'
                                                : checked.some((r) => results[r.allowance.member.id]?.ok === false)
                                                  ? 'Review retry'
                                                  : 'Review payments'}
                                            {checked.length ? ' · ' + sum(checked) : ''}
                                        </Button>
                                        {!locked && (offline || !checked.length) && (
                                            <WhyNot id="why-not-review-payments" reason={offline ? NEEDS_CONNECTION : 'Choose who to pay'} className="min-h-0 justify-end text-xs" />
                                        )}
                                    </div>
                                </div>
                            </>
                        )}
                        <div aria-live="polite" className="space-y-1 text-sm" data-testid="payment-outcomes">
                            {Object.entries(results).map(([id, result]) => (
                                <p key={id} className={result.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-destructive'}>
                                    <strong>{memberNames.get(id)}</strong> · {result.message}
                                    {!result.ok && (
                                        <button className="ml-2 underline" onClick={() => window.location.reload()}>
                                            Refresh
                                        </button>
                                    )}
                                </p>
                            ))}
                        </div>
                    </section>
                )}
                <PendingAllowancePolicyNotice />

                {!showLoading && offline && (
                    <div
                        className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                        data-testid="allowance-offline"
                    >
                        <CloudOff className="h-4 w-4 flex-shrink-0" />
                        <span>
                            Paying needs a connection. Chores checked off here are kept
                            {connection.pendingChanges > 0
                                ? `, ${connection.pendingChanges === 1 ? 'one change is' : `${connection.pendingChanges} changes are`} waiting to send,`
                                : ''}{' '}
                            and the figures catch up when this device is back online.
                        </span>
                    </div>
                )}

                {!showLoading && !boardQuery.data.paydays.length && (
                    <a className="block rounded-lg border p-4 text-sm underline" href="/settings#family-payday">
                        Set a family payday to include everyone’s fixed rewards
                    </a>
                )}
                {boardQuery.data.unscheduled.map((item) => (
                    <a key={item.choreId + item.day} className="block rounded-lg border border-amber-300 p-4 text-sm" href="/settings#family-payday">
                        {memberNames.get(item.memberId)} · {choreTitles.get(item.choreId)} · {formatReward(item.amount, item.unit, unitDefinitions)} —{' '}
                        <u>Choose a payday covering {item.day}</u>
                    </a>
                ))}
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
                            const totals = together.reduce<{ inUnit: number; other: UnitAmounts; fixedInUnit: number; newOther: UnitAmounts }>(
                                (sum, review) => {
                                    const plan = planFor(review, unit);
                                    const next = {
                                        inUnit: sum.inUnit + plan.amountInUnit,
                                        other: { ...sum.other },
                                        fixedInUnit: sum.fixedInUnit,
                                        newOther: { ...sum.newOther },
                                    };
                                    for (const [code, amount] of Object.entries(plan.other)) next.other[code] = (next.other[code] ?? 0) + amount;
                                    if (review.kind === 'new') {
                                        next.fixedInUnit += review.fixedRewards[unit] ?? 0;
                                        next.newOther = addAmounts(next.newOther, plan.other);
                                    }
                                    return next;
                                },
                                { inUnit: 0, other: {}, fixedInUnit: 0, newOther: {} }
                            );
                            const displayTotal = allowance ? roundAmount(totals.inUnit, precision(unit)).toFixed(precision(unit)) : '0.00';
                            const hasOtherUnits = Object.values(totals.other).some((amount) => amount !== 0);
                            const hasNewOther = Object.keys(totals.newOther).length > 0;
                            const whyNotTogether = offline
                                ? NEEDS_CONNECTION
                                : together.length === 0
                                  ? periods.some((review) => review.kind !== 'new' || review.state === 'due')
                                      ? 'Review and pay these one at a time'
                                      : 'No period is ready to pay yet'
                                  : parseFloat(displayTotal || '0') === 0 && !hasOtherUnits
                                    ? 'Nothing to pay'
                                    : null;

                            const terms = versionOn(
                                boardQuery.data.terms.filter((t) => t.memberId === member.id),
                                simulatedDay
                            );
                            const memberBaseAllowanceText =
                                terms?.amount && terms.unit ? formatBalances({ [terms.unit]: terms.amount }, unitDefinitions) + ' / period' : 'Rewards only';
                            const paid = boardQuery.data.settlements.filter((s) => s.familyMemberId === member.id && s.outcome === 'paid');
                            return (
                                <Card key={member.id} tabIndex={-1} aria-label={member.name + ' allowance'} id={'pay-' + member.id} className="scroll-mt-24 overflow-hidden shadow-sm mb-4">
                                    {results[member.id] && <p className={cn('px-4 py-2 text-sm font-medium',results[member.id]?.ok?'bg-emerald-50 text-emerald-900':'bg-red-50 text-red-900')}>{results[member.id]?.message}</p>}
                                    {!hasAnyPeriodsToShow && !allowance?.skipped.length && (
                                        <button
                                            className="flex w-full items-center justify-between gap-2 p-4 text-left text-sm"
                                            aria-expanded={expanded.includes(member.id)}
                                            onClick={() =>
                                                setExpanded((ids) => (ids.includes(member.id) ? ids.filter((id) => id !== member.id) : [...ids, member.id]))
                                            }
                                        >
                                            <strong>{member.name}</strong>
                                            <span>
                                                {paid.length ? 'Already paid · ' + paid.length : 'Nothing due'} ·{' '}
                                                {expanded.includes(member.id) ? 'Hide' : 'Details'}
                                            </span>
                                        </button>
                                    )}
                                    {(hasAnyPeriodsToShow || !!allowance?.skipped.length || expanded.includes(member.id)) && (
                                        <>
                                            <CardHeader className="bg-gray-50 dark:bg-gray-800">
                                                <CardTitle className="text-xl">{member.name}</CardTitle>
                                                <p className="text-sm text-muted-foreground">
                                                    {memberBaseAllowanceText} · {terms?.schedule ? 'Individual payday' : 'Uses family payday'}
                                                </p>
                                            </CardHeader>
                                            <CardContent className="p-4 space-y-4">
                                                {paid.length > 0 && (
                                                    <details className="rounded-md bg-muted/50 p-3 text-sm">
                                                        <summary className="cursor-pointer font-medium">Already paid ({paid.length})</summary>
                                                        {paid
                                                            .slice()
                                                            .reverse()
                                                            .map((s) => (
                                                                <p key={s.id}>
                                                                    {dateRange(s.periodStart, s.periodEnd)} · {s.revision ? 'Correction · ' : ''}
                                                                    {moneyText(s.paid)}
                                                                </p>
                                                            ))}
                                                    </details>
                                                )}
                                                <h3 className="text-lg font-semibold mb-2 border-b pb-2">
                                                    Pending Allowance Periods (up to {format(onLocalClock(simulatedDay), 'PPP')})
                                                </h3>
                                                {!hasAnyPeriodsToShow || !allowance ? (
                                                    <div className="flex items-center text-muted-foreground text-sm p-3 bg-secondary rounded-md">
                                                        <Info className="h-4 w-4 mr-2 flex-shrink-0" />
                                                        <span>
                                                            No allowance periods due for {member.name} based on the current settings.
                                                        </span>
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
                                                        const fixedOther = Object.fromEntries(
                                                            Object.entries(review.fixedRewards).filter(([code]) => code !== allowance.unit)
                                                        );
                                                        const hasFixedOther = Object.keys(fixedOther).length > 0;
                                                        // A base that changed currency partway through has a share in both.
                                                        const shareElsewhere = Object.fromEntries(Object.entries(review.share).filter(([code]) => code !== allowance.unit));
                                                        const hasShareElsewhere = Object.keys(shareElsewhere).length > 0;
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
                                                                    'p-3 border rounded bg-white dark:bg-gray-700 space-y-1 flex flex-wrap justify-between items-start gap-2',
                                                                    isCorrection && 'border-l-4 border-l-amber-400'
                                                                )}
                                                                data-testid={isCorrection ? 'allowance-correction' : 'allowance-period'}
                                                            >
                                                                <div className="flex-grow">
                                                                    <p className="font-medium text-base">
                                                                        {dateRange(review.periodStart, review.periodEnd)}{' '}
                                                                        {isInProgress && (
                                                                            <span className="text-xs font-normal text-blue-600 dark:text-blue-400 italic ml-1">
                                                                                ({hasEnded ? 'Ended' : 'In Progress'})
                                                                            </span>
                                                                        )}
                                                                        {isCorrection && (
                                                                            <span className="text-xs font-normal text-amber-700 dark:text-amber-300 italic ml-1">
                                                                                ({review.reviewReason ? 'Needs review' : 'Correction'})
                                                                            </span>
                                                                        )}
                                                                    </p>
                                                                    {review.scheduleReview && (
                                                                        <p className="rounded-md bg-amber-100 p-2 text-sm text-amber-950">
                                                                            Needs review · Partial period ({Math.round(review.fraction * 100)}% of a cycle).{' '}
                                                                            {Object.keys(review.base).length > 0 && `Base ${moneyText(review.base)}. `}Pay
                                                                            separately after checking these dates.
                                                                        </p>
                                                                    )}
                                                                    {review.priorWeight != null && (
                                                                        <p className="text-sm text-amber-700">
                                                                            Review time off · Assigned weight changed from {review.priorWeight} to{' '}
                                                                            {review.totalWeight}.
                                                                        </p>
                                                                    )}
                                                                    {review.baseChange && (
                                                                        <p className="text-sm">
                                                                            Allowance changed from {dayName(review.baseChange.since, 'short', { today: simulatedDay })} ·{' '}
                                                                            {baseText(review.baseChange.from)} to {baseText(review.baseChange.to)} for this period
                                                                        </p>
                                                                    )}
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
                                                                                    percentage:
                                                                                        review.totalWeight === 0
                                                                                            ? 0
                                                                                            : (review.completedWeight / review.totalWeight) * 100,
                                                                                    share: review.share,
                                                                                    split: describeBaseSplit(review.baseParts, unitDefinitions),
                                                                                    fixedRewardsEarned: review.fixedRewards,
                                                                                    upForGrabsContributionPercentage:
                                                                                        review.totalWeight === 0
                                                                                            ? 0
                                                                                            : (review.upForGrabsWeight / review.totalWeight) * 100,
                                                                                }}
                                                                                currency={unit}
                                                                                unitDefinitions={unitDefinitions}
                                                                                editedAmount={isInProgress ? null : plan.edited}
                                                                                isInProgress={isInProgress}
                                                                                precision={precision(allowance.unit)}
                                                                            />
                                                                            {review.heldRewards.map((held) => (
                                                                                <p
                                                                                    key={`${held.choreId}:${held.dateDue}`}
                                                                                    className="mt-1 text-xs text-muted-foreground"
                                                                                >
                                                                                    {choreTitles.get(held.choreId) || 'A chore'}: its{' '}
                                                                                    {formatBalances({ [held.unit]: held.amount }, unitDefinitions)} reward was
                                                                                    paid to {memberNames.get(held.paidTo) || 'someone else'} first. It can be
                                                                                    paid here once that is put right.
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
                                                                    {!isInProgress && !isCorrection && (fixedPrimary > 0 || hasFixedOther || hasShareElsewhere) && (
                                                                        <div className="text-xs text-muted-foreground text-right w-full pr-1 mt-0.5">
                                                                            {hasShareElsewhere && <span>(Also pays {moneyText(shareElsewhere)} of the chore share.) </span>}
                                                                            {fixedPrimary > 0 && hasFixedOther && (
                                                                                <span>
                                                                                    (Deposit includes{' '}
                                                                                    {formatBalances({ [unit]: fixedPrimary }, unitDefinitions)}. Also includes{' '}
                                                                                    {formatBalances(fixedOther, unitDefinitions)}.)
                                                                                </span>
                                                                            )}
                                                                            {fixedPrimary > 0 && !hasFixedOther && (
                                                                                <span>
                                                                                    (Deposit includes{' '}
                                                                                    {formatBalances({ [unit]: fixedPrimary }, unitDefinitions)} from fixed
                                                                                    rewards.)
                                                                                </span>
                                                                            )}
                                                                            {fixedPrimary === 0 && hasFixedOther && (
                                                                                <span>
                                                                                    (Also includes {formatBalances(fixedOther, unitDefinitions)} from fixed
                                                                                    rewards.)
                                                                                </span>
                                                                            )}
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
                                                                                disabled={locked || offline}
                                                                            >
                                                                                <RotateCcw className="mr-1 h-4 w-4" />
                                                                                {isDebit ? 'Reopen and take back' : 'Reopen and pay'}{' '}
                                                                                {movedText({ [allowance.unit]: plan.amountInUnit, ...plan.other })}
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
                                                            {totals.fixedInUnit === 0 && !hasNewOther ? (
                                                                <span>&nbsp;</span>
                                                            ) : (
                                                                <>
                                                                    {'('}
                                                                    {totals.fixedInUnit > 0 && (
                                                                        <span>
                                                                            Deposit amount includes{' '}
                                                                            {formatBalances({ [unit]: totals.fixedInUnit }, unitDefinitions)} from fixed rewards.
                                                                        </span>
                                                                    )}
                                                                    {totals.fixedInUnit > 0 && hasNewOther && ' '}
                                                                    {hasNewOther && <span>Also depositing {moneyText(totals.newOther)}.</span>}
                                                                    {')'}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <Button
                                                            onClick={() => handleSettleAll(allowance)}
                                                            disabled={locked || whyNotTogether !== null}
                                                            aria-describedby={`why-not-total-${member.id}`}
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
                                                            {processingMemberId === member.id
                                                                ? 'Processing...'
                                                                : parseFloat(displayTotal || '0') < 0
                                                                  ? 'Withdraw Amount'
                                                                  : 'Deposit Amount'}
                                                        </Button>
                                                        {whyNotTogether && <WhyNot id={`why-not-total-${member.id}`} reason={whyNotTogether} className="min-h-0 justify-start text-xs sm:justify-end" />}
                                                    </div>
                                                </CardFooter>
                                            )}
                                        </>
                                    )}
                                </Card>
                            );
                        })
                    ))}
            </div>
        </ParentOnly>
    );
}
