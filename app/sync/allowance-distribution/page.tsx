// app/sync/allowance-distribution/page.tsx
'use client';

import React, { useRef, useState } from 'react';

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
import { formatReward } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { isTimeMachineEnabled } from '@/lib/time-machine-config';
import PeriodBreakdown from '@/components/sync/money/PeriodBreakdown';
import SettledPeriodReview from '@/components/sync/money/SettledPeriodReview';
import { WhyNot } from '@/components/sync/money/WhyNot';
import RewardAlreadyPaidDialog from '@/components/sync/money/RewardAlreadyPaidDialog';
import { alsoPays, heldRewardLines, rewardsIn, type UnpaidReward } from '@/lib/payday/period-words';
import { isDebitPlan, periodKey, usePaydayDesk, NEEDS_CONNECTION, type MemberAllowance, type PaydayQuestion } from '@/lib/payday/usePaydayDesk';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { ParentOnly } from '@/components/sync/ParentOnly';
import { useFamilyDay, useShownDay } from '@/components/sync/useFamilyDay';
import { PendingAllowancePolicyNotice } from '@/components/allowance/PendingAllowancePolicyNotice';
import { dayName, daySpanName, wallClock, type BoardReview, type Day, type FamilyMember } from '@/lib/data';

/** A family day at midnight on this device's clock, for the calendar to show as picked. */
function onLocalClock(day: Day): Date {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date);
}

// --- Component ---

export default function AllowanceDistributionPage() {
    const { toast } = useToast();
    const [expanded, setExpanded] = useState<string[]>([]);
    // The family's today, and the day the page works out what is due as of: today, unless a parent picks another.
    const { today, isLoading: isTodayLoading } = useFamilyDay();
    const [simulatedDay, chooseSimulatedDay] = useShownDay(today);
    const [pendingConfirmation, setPendingConfirmation] = useState<PaydayQuestion | null>(null);
    const [rewardDialog, setRewardDialog] = useState<{ member: FamilyMember; rewards: UnpaidReward[] } | null>(null);
    const paymentFocus = useRef<HTMLElement | null>(null);
    const desk = usePaydayDesk({
        day: simulatedDay,
        isDayLoading: isTodayLoading,
        ask: setPendingConfirmation,
        onSettling(memberId) {
            const card = document.getElementById('pay-' + memberId);
            if (card?.contains(document.activeElement)) paymentFocus.current = card;
        },
    });
    const { allowances, board, checked, choreTitles, locked, memberNames, members, moneyText, movedText, offline, payingGroup, planFor, precision, processingMemberId, queue, results, sum, unitDefinitions } = desk;
    React.useLayoutEffect(() => {
        const card = paymentFocus.current;
        if (!card || !card.isConnected) return;
        if (document.activeElement === document.body) card.focus({ preventScroll: true });
        if (!card.contains(document.activeElement)) paymentFocus.current = null;
    }, [results]);

    const handleLinkReward = async (completionId: string, transactionId: string) => {
        await desk.linkReward(completionId, transactionId);
        toast({ title: 'Reward Recorded as Paid', description: 'It is left out of every payment from now on.' });
    };

    const amountBox = (allowance: MemberAllowance, review: BoardReview) => {
        const { member, unit } = allowance;
        const plan = planFor(review, unit);
        const isDebit = isDebitPlan(plan);
        const isBusy = processingMemberId === member.id;
        const label = review.kind === 'new' ? 'Period' : 'Correction';
        const reason = desk.whyNotPay(review, unit);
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
                            value={review.unit ? desk.typedFor(review, unit) : plan.amountInUnit}
                            onChange={(event) => desk.typeAmount(review, event.target.value)}
                            className="w-20 text-sm font-semibold border-0 rounded-none focus-visible:ring-0 h-full p-1"
                            disabled={locked || !review.unit}
                            aria-label={`${label} amount for the period ending ${dayName(review.periodEnd, 'full', { today: simulatedDay })}`}
                        />
                    </div>
                    <Button
                        size="sm"
                        className="h-8"
                        onClick={() => desk.payPeriod(allowance, review)}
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
            onClick={() => desk.skipPeriod(allowance, review)}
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
                                        {dayName(simulatedDay, 'full')}
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0">
                                    <Calendar
                                        mode="single"
                                        selected={onLocalClock(simulatedDay)}
                                        onSelect={(date) => {
                                            desk.startAgain();
                                            chooseSimulatedDay(date ? wallClock(date).day : today);
                                        }}
                                        initialFocus
                                    />
                                </PopoverContent>
                            </Popover>
                        </div>
                    )}
                </div>

                {!desk.isLoading && !desk.error && (queue.length > 0 || Object.keys(results).length > 0) && (
                    <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm" aria-label="Payday review">
                        {queue.length > 0 && (
                            <>
                                <header className="flex flex-wrap items-center justify-between gap-2">
                                    <h2 className="text-lg font-semibold">Ready to deposit · {queue.length}</h2>
                                    <strong className="text-lg tabular-nums">{sum(queue)}</strong>
                                </header>
                                <div className="divide-y">
                                    {queue.map((row) => {
                                        const { id, name } = row.allowance.member;
                                        return (
                                            <div key={id} className="flex flex-wrap items-center gap-3 py-2">
                                                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                                                    <input
                                                        type="checkbox"
                                                        disabled={locked}
                                                        className="h-4 w-4"
                                                        aria-label={'Pay ' + name}
                                                        checked={checked.includes(row)}
                                                        onChange={() => desk.toggle(id)}
                                                    />
                                                    <span className="break-words font-medium">
                                                        {name}
                                                        <span className="block text-xs text-muted-foreground">
                                                            {desk.describeReady(row)}
                                                        </span>
                                                    </span>
                                                </label>
                                                <span className="font-semibold tabular-nums">{moneyText(row.amounts)}</span>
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
                                        onClick={desk.toggleAll}
                                    >
                                        {checked.length === queue.length ? 'Clear selection' : 'Select all'}
                                    </Button>
                                    <div className="space-y-1">
                                        <Button disabled={locked || offline || !checked.length} onClick={desk.paySelected} aria-describedby="why-not-review-payments">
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

                {!desk.isLoading && offline && (
                    <div
                        className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                        data-testid="allowance-offline"
                    >
                        <CloudOff className="h-4 w-4 flex-shrink-0" />
                        <span>
                            Paying needs a connection. Chores checked off here are kept
                            {desk.waitingToSend > 0
                                ? `, ${desk.waitingToSend === 1 ? 'one change is' : `${desk.waitingToSend} changes are`} waiting to send,`
                                : ''}{' '}
                            and the figures catch up when this device is back online.
                        </span>
                    </div>
                )}

                {!desk.isLoading && !board.paydays.length && (
                    <a className="block rounded-lg border p-4 text-sm underline" href="/settings#family-payday">
                        Set a family payday to include everyone’s fixed rewards
                    </a>
                )}
                {board.unscheduled.map((item) => (
                    <a key={item.choreId + item.day} className="block rounded-lg border border-amber-300 p-4 text-sm" href="/settings#family-payday">
                        {memberNames.get(item.memberId)} · {choreTitles.get(item.choreId)} · {formatReward(item.amount, item.unit, unitDefinitions)} —{' '}
                        <u>Choose a payday covering {dayName(item.day, 'full', { today: simulatedDay })}</u>
                    </a>
                ))}
                {desk.isLoading && (
                    <div className="p-4 flex items-center justify-center ">
                        <Loader2 className="h-8 w-8 animate-spin mr-2" /> Loading allowance data...
                    </div>
                )}

                {!desk.isLoading && desk.error && <div className="p-4 text-red-600 text-center">Error loading data: {desk.error.message}</div>}

                {!desk.isLoading &&
                    !desk.error &&
                    (members.length === 0 ? (
                        <p className="text-muted-foreground italic text-center py-10">No family members found.</p>
                    ) : (
                        members.map((member) => {
                            const allowance = allowances.find((entry) => entry.member.id === member.id);
                            const memberAllowance = allowance!;
                            const periods = allowance ? [...allowance.corrections, ...allowance.pending] : [];
                            const hasAnyPeriodsToShow = periods.length > 0;
                            const memberUnit = allowance?.unit ?? '';
                            const totals = allowance ? desk.totalsOf(allowance) : null;
                            const terms = desk.termsOf(member.id);
                            const memberBaseAllowanceText =
                                terms?.amount && terms.unit ? formatBalances({ [terms.unit]: terms.amount }, unitDefinitions) + ' / period' : 'Rewards only';
                            const paid = board.settlements.filter((s) => s.familyMemberId === member.id && s.outcome === 'paid');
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
                                                                    {daySpanName(s.periodStart, s.periodEnd, 'short', { today: simulatedDay })} · {s.revision ? 'Correction · ' : ''}
                                                                    {moneyText(s.paid)}
                                                                </p>
                                                            ))}
                                                    </details>
                                                )}
                                                <h3 className="text-lg font-semibold mb-2 border-b pb-2">
                                                    Pending Allowance Periods (up to {dayName(simulatedDay, 'full')})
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
                                                        const allowance: MemberAllowance = { ...memberAllowance, unit };
                                                        const isCorrection = review.kind !== 'new';
                                                        const isInProgress = review.kind === 'new' && review.state !== 'due';
                                                        const hasEnded = review.periodEnd < simulatedDay;
                                                        const plan = planFor(review, allowance.unit);
                                                        const paidRewards = rewardsIn(review, choreTitles);
                                                        const also = isInProgress || isCorrection ? null : alsoPays(review, unit, unitDefinitions, moneyText);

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
                                                                        {daySpanName(review.periodStart, review.periodEnd, 'short', { today: simulatedDay })}{' '}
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
                                                                    {review.baseChange && (
                                                                        <p className="text-sm">
                                                                            Allowance changed from {dayName(review.baseChange.since, 'short', { today: simulatedDay })} ·{' '}
                                                                            {desk.baseText(review.baseChange.from)} to {desk.baseText(review.baseChange.to)} for this period
                                                                        </p>
                                                                    )}
                                                                    {isInProgress && review.payableOn ? (
                                                                        <p className="text-xs text-muted-foreground" data-testid="allowance-period-payable-on">
                                                                            Ready to pay {dayName(review.payableOn, 'short', { today: simulatedDay })}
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
                                                                                period={review}
                                                                                currency={unit}
                                                                                unitDefinitions={unitDefinitions}
                                                                                editedAmount={isInProgress ? null : plan.edited}
                                                                                isInProgress={isInProgress}
                                                                                precision={precision(allowance.unit)}
                                                                            />
                                                                            {heldRewardLines(review, { unitDefinitions, choreTitles, memberNames }).map(({ key, text }) => (
                                                                                <p key={key} className="mt-1 text-xs text-muted-foreground">
                                                                                    {text}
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
                                                                    {also && <div className="text-xs text-muted-foreground text-right w-full pr-1 mt-0.5">{also}</div>}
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
                                                                        <p className="font-medium">{daySpanName(review.periodStart, review.periodEnd, 'short', { today: simulatedDay })}</p>
                                                                        <SettledPeriodReview
                                                                            review={review}
                                                                            currency={memberUnit}
                                                                            unitDefinitions={unitDefinitions}
                                                                            precision={precision(allowance.unit)}
                                                                            choreTitles={choreTitles}
                                                                            memberNames={memberNames}
                                                                        />
                                                                        <div className="mt-2 flex justify-end">
                                                                            <Button
                                                                                size="sm"
                                                                                variant="outline"
                                                                                onClick={() => desk.payPeriod(allowance, review)}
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
                                            {hasAnyPeriodsToShow && allowance && totals && (
                                                <CardFooter className="bg-gray-100 dark:bg-gray-800/50 p-4 flex flex-col items-start space-y-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
                                                    <div className="flex flex-col items-start gap-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <Label htmlFor={`editAmount-${member.id}`} className="font-semibold text-lg whitespace-nowrap">
                                                                Total Due:
                                                            </Label>
                                                            <div className="flex items-center bg-white dark:bg-gray-900 border rounded-md overflow-hidden">
                                                                <span className="pl-2 pr-1 text-lg font-semibold">{memberUnit}</span>
                                                                <Input
                                                                    id={`editAmount-${member.id}`}
                                                                    type="number"
                                                                    value={totals.totalText}
                                                                    className="w-28 text-lg font-semibold border-0 rounded-none focus-visible:ring-0"
                                                                    readOnly
                                                                    aria-label={`Submitted total for ${member.name}`}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="text-xs text-muted-foreground pl-1 h-4">
                                                            {totals.fixedInUnit === 0 && Object.keys(totals.newOther).length === 0 ? (
                                                                <span>&nbsp;</span>
                                                            ) : (
                                                                <>
                                                                    {'('}
                                                                    {totals.fixedInUnit > 0 && (
                                                                        <span>
                                                                            Deposit amount includes{' '}
                                                                            {formatBalances({ [memberUnit]: totals.fixedInUnit }, unitDefinitions)} from fixed rewards.
                                                                        </span>
                                                                    )}
                                                                    {totals.fixedInUnit > 0 && Object.keys(totals.newOther).length > 0 && ' '}
                                                                    {Object.keys(totals.newOther).length > 0 && <span>Also depositing {moneyText(totals.newOther)}.</span>}
                                                                    {')'}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <Button
                                                            onClick={() => desk.payTogether(allowance)}
                                                            disabled={locked || totals.whyNot !== null}
                                                            aria-describedby={`why-not-total-${member.id}`}
                                                            variant={totals.total < 0 ? 'destructive' : 'default'}
                                                            size="lg"
                                                        >
                                                            {processingMemberId === member.id ? (
                                                                <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                                                            ) : totals.total < 0 ? (
                                                                <TrendingDown className="h-5 w-5 mr-2" />
                                                            ) : (
                                                                <DollarSign className="h-5 w-5 mr-2" />
                                                            )}
                                                            {processingMemberId === member.id
                                                                ? 'Processing...'
                                                                : totals.total < 0
                                                                  ? 'Withdraw Amount'
                                                                  : 'Deposit Amount'}
                                                        </Button>
                                                        {totals.whyNot && <WhyNot id={`why-not-total-${member.id}`} reason={totals.whyNot} className="min-h-0 justify-start text-xs sm:justify-end" />}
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
