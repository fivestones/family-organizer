import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { BoardReview } from '@/lib/data';
import type { UnitDefinition } from '@/lib/money-format';
import { heldRewardLines, settledPeriodWords } from '@/lib/payday/period-words';
import { SumLines } from './SumLines';

interface SettledPeriodReviewProps {
    review: BoardReview;
    /** The member's allowance currency. */
    currency: string;
    unitDefinitions: UnitDefinition[];
    /** What the parent typed for the difference in the member's currency, when they changed it. */
    editedAmount?: number | null;
    precision?: number;
    choreTitles: ReadonlyMap<string, string>;
    memberNames: ReadonlyMap<string, string>;
}

/** A settled period whose work has changed since: the sum of it, then what changed, and anything to know before paying. */
export default function SettledPeriodReview({ review, ...options }: SettledPeriodReviewProps) {
    const { sum, jobs, changes, reason } = settledPeriodWords(review, options);
    const held = heldRewardLines(review, { ...options, withDay: true });

    return (
        <div className="mt-2 space-y-3 text-sm" data-testid="settled-period-review">
            <SumLines lines={sum} totalTestId="settled-period-difference" />

            {(changes.length > 0 || jobs.length > 0) && (
                <ul className="space-y-1 text-xs text-muted-foreground" aria-label="What changed">
                    {jobs.map((job) => (
                        <li key={job.key} className="flex items-baseline justify-between gap-3">
                            <span>
                                <span className="font-medium text-foreground">{job.label}</span>
                                {job.detail && <span className="block">{job.detail}</span>}
                            </span>
                            <span className="shrink-0 text-right font-mono tabular-nums">{job.figure}</span>
                        </li>
                    ))}
                    {changes.map((change) => (
                        <li key={change.key} className="flex items-baseline justify-between gap-3">
                            <span>
                                <span className="font-medium text-foreground">{change.label}</span>, {change.detail}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums">{change.figure}</span>
                        </li>
                    ))}
                </ul>
            )}

            {held.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                    {held.map(({ key, text }) => (
                        <li key={key}>{text}</li>
                    ))}
                </ul>
            )}

            {reason && (
                <p className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                    <span>{reason}</span>
                </p>
            )}
        </div>
    );
}
