import React from 'react';
import type { UnitDefinition } from '@/lib/money-format';
import { periodSum, type PeriodFigures } from '@/lib/payday/period-words';
import { SumLines } from './SumLines';

interface PeriodBreakdownProps {
    period: PeriodFigures;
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

/**
 * What one allowance period is made of, as a sum that reads top to bottom:
 * the share earned from weighted chores, the fixed rewards from up-for-grabs
 * chores, and what the two come to.
 */
export default function PeriodBreakdown({ period, ...options }: PeriodBreakdownProps) {
    return <SumLines lines={periodSum(period, options)} className="mt-2" data-testid="period-breakdown" />;
}
