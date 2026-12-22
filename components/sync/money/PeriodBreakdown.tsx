import React from 'react';
import { addAmounts, type UnitAmounts } from '@/lib/data';
import { formatBalances, type UnitDefinition } from '@/lib/money-format';

interface PeriodBreakdownProps {
    period: {
        totalWeight: number;
        completedWeight: number;
        percentage: number;
        /** The chore share, in each unit the base was in. */
        share: UnitAmounts;
        /** The base's rates by days, when it changed partway through. */
        split?: string | null;
        fixedRewardsEarned?: UnitAmounts | null;
        upForGrabsContributionPercentage: number;
    };
    /** The unit an amount is typed in: the base's, or the last of two. */
    currency: string;
    unitDefinitions: UnitDefinition[];
    /** The chore share as typed into the period's amount box, when it has been edited. */
    editedAmount?: number | null;
    /** The period is still running, so the figures are what it would pay so far. */
    isInProgress?: boolean;
    /** How many decimal places the currency is counted to. */
    precision?: number;
}

function formatWeight(value: number): string {
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/**
 * What one allowance period is made of, as a sum that reads top to bottom:
 * the share earned from weighted chores, the fixed rewards from up-for-grabs
 * chores, and what the two come to.
 */
export default function PeriodBreakdown({ period, currency, unitDefinitions, editedAmount, isInProgress = false, precision = 2 }: PeriodBreakdownProps) {
    const unit = currency.toUpperCase();
    const calculated = period.share[unit] ?? 0;
    const format = (balances: UnitAmounts) => formatBalances(Object.values(balances).some((amount) => amount !== 0) ? balances : { [unit]: 0 }, unitDefinitions);
    // Edited only when the amount typed differs from the share as the currency counts it: £0.63, not £0.625.
    const hasEdit = editedAmount != null && Number.isFinite(editedAmount) && Math.abs(editedAmount - calculated) >= 0.5 * 10 ** -precision;
    const choreShare = hasEdit ? { ...period.share, [unit]: editedAmount! } : period.share;

    const fixedRewards = Object.fromEntries(Object.entries(period.fixedRewardsEarned || {}).filter(([, amount]) => amount !== 0));
    const hasFixedRewards = Object.keys(fixedRewards).length > 0;

    const row = 'flex items-baseline justify-between gap-4';
    const note = 'block text-xs font-normal text-muted-foreground';
    const figure = 'shrink-0 text-right font-mono tabular-nums';

    return (
        <dl className="mt-2 space-y-2 text-sm" data-testid="period-breakdown">
            <div className={row}>
                <dt>
                    <span className="font-medium">Chore share</span>
                    <span className={note}>
                        {formatWeight(period.completedWeight)} of {formatWeight(period.totalWeight)} weight done ·{' '}
                        {period.percentage.toFixed(1)}%
                    </span>
                    {period.split && <span className={note}>{period.split}</span>}
                    {period.upForGrabsContributionPercentage > 0 && (
                        <span className={note}>
                            {period.upForGrabsContributionPercentage.toFixed(1)}% of that came from up-for-grabs chores
                        </span>
                    )}
                    {hasEdit && <span className={note}>Edited from {format({ [unit]: calculated })}</span>}
                </dt>
                <dd className={figure}>{format(choreShare)}</dd>
            </div>

            {hasFixedRewards && (
                <div className={row}>
                    <dt>
                        <span className="font-medium">Fixed rewards</span>
                        <span className={note}>Up-for-grabs chores, paid in full</span>
                    </dt>
                    <dd className={figure}>{format(fixedRewards)}</dd>
                </div>
            )}

            <div className={`${row} border-t pt-2 font-semibold`}>
                <dt>{isInProgress ? 'Would pay so far' : 'This period pays'}</dt>
                <dd className={figure}>{format(addAmounts(choreShare, fixedRewards))}</dd>
            </div>
        </dl>
    );
}
