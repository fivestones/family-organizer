import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { describeBaseSplit } from '@/lib/money';
import { formatBalances, type UnitDefinition } from '@/lib/money-format';
import { dayName, type BoardReview, type JobChange, type PeriodChange, type UnitAmounts } from '@/lib/data';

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

function formatWeight(value: number): string {
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function shortDay(day: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function describeChange(change: PeriodChange): string {
    switch (change.kind) {
        case 'late':
            return 'done after it was settled';
        case 'marked':
            return 'now counted';
        case 'unmarked':
            return 'no longer done';
        case 'removed':
            return 'no longer theirs';
        case 'lost':
            return 'an earlier claim won it';
        case 'reward':
            return change.reward && change.reward.amount > 0 ? 'its reward is theirs to be paid now' : 'its reward went to someone else';
    }
}

/** One line for each chore that is itself different, and one for a time off however many chores it is from. */
function linesOf(changes: readonly JobChange[], titles: ReadonlyMap<string, string>, names: ReadonlyMap<string, string>) {
    const lines = new Map<string, { label: string; chores: string[]; toDo: number; done: number; rewards: Record<string, number> }>();
    for (const { choreId, cause, assigned, done, rewards } of changes) {
        const title = titles.get(choreId) || 'A chore';
        const away = cause.kind === 'time-off' ? cause.memberIds.map((id) => names.get(id) || 'someone').join(', ') : null;
        const label = away
            ? `Time off for ${away}`
            : cause.kind === 'added' || cause.kind === 'changed'
              ? `${title} ${cause.kind} from ${dayName(cause.from, 'short')}`
              : cause.kind === 'skipped'
                ? `${title} skipped on ${cause.days.length === 1 ? dayName(cause.days[0]!, 'short') : `${cause.days.length} days`}`
                : `${title} skipped, paused or brought back on some days`;
        const key = away ? label : choreId;
        const line = lines.get(key) ?? { label, chores: [], toDo: 0, done: 0, rewards: {} };
        if (away) line.chores.push(title);
        line.toDo += assigned.after - assigned.before;
        line.done += done.after - done.before;
        for (const [unit, amount] of Object.entries(rewards)) line.rewards[unit] = (line.rewards[unit] ?? 0) + amount;
        lines.set(key, line);
    }
    return Array.from(lines, ([key, line]) => ({ key, ...line }));
}

const signed = (value: number, text: string) => `${value > 0 ? '+' : '−'}${text}`;

/**
 * A settled period whose work has changed since, as a sum that reads top to bottom: what it was paid, what it is
 * owed in full now, and the difference to settle; then each chore that is different and each piece of work that changed. Where a parent chose an
 * amount before, or the period was paid before settlements were kept, only the change in the work is offered, and
 * the card says why.
 */
export default function SettledPeriodReview({ review, currency, unitDefinitions, editedAmount, precision = 2, choreTitles, memberNames }: SettledPeriodReviewProps) {
    const format = (balances: UnitAmounts) => (Object.keys(balances).length === 0 ? formatBalances({ [currency]: 0 }, unitDefinitions) : formatBalances(balances, unitDefinitions));
    const unit = currency.toUpperCase();
    const calculated = review.due[unit] ?? 0;
    const hasEdit = editedAmount != null && Number.isFinite(editedAmount) && Math.abs(editedAmount - calculated) >= 0.5 * 10 ** -precision;
    const difference = hasEdit ? { ...review.due, [unit]: editedAmount! } : review.due;
    // Measured against what was owed when it was settled, not what was paid: a parent's own amount, a skip, or a
    // payment made before settlements were kept.
    const againstEntitlement = review.reviewReason !== null || review.kind === 'skipped';
    const split = describeBaseSplit(review.baseParts, unitDefinitions);
    const jobs = linesOf(review.jobChanges, choreTitles, memberNames);
    const percentage = review.totalWeight === 0 ? 0 : (review.completedWeight / review.totalWeight) * 100;

    const row = 'flex items-baseline justify-between gap-4';
    const note = 'block text-xs font-normal text-muted-foreground';
    const figure = 'shrink-0 text-right font-mono tabular-nums';

    const reason =
        review.reviewReason === 'edited'
            ? `It was paid ${format(review.paid)} by hand. Only the change in the work since is offered.`
            : review.reviewReason === 'legacy-paid'
              ? `Paid before settlements were kept: the ledger shows ${format(review.paid)} for it. Check the work below before paying the difference.`
              : review.reviewReason === 'legacy-unrecorded'
                ? 'Its work was marked paid before settlements were kept, but no payment for it is in the ledger. Check before paying the difference.'
                : review.kind === 'skipped'
                  ? 'This period was skipped. It stays closed unless you reopen it.'
                  : null;

    return (
        <div className="mt-2 space-y-3 text-sm" data-testid="settled-period-review">
            <dl className="space-y-2">
                {againstEntitlement ? (
                    <div className={row}>
                        <dt>
                            <span className="font-medium">{review.kind === 'skipped' ? 'Skipped, owed then' : 'Owed when settled'}</span>
                        </dt>
                        <dd className={figure}>{format(review.settledEntitlement ?? {})}</dd>
                    </div>
                ) : (
                    <>
                        <div className={row}>
                            <dt>
                                <span className="font-medium">Paid</span>
                                <span className={note}>When it was settled</span>
                            </dt>
                            <dd className={figure}>{format(review.originalPaid)}</dd>
                        </div>
                        {Object.keys(review.correctionsPaid).length > 0 && (
                            <div className={row}>
                                <dt>
                                    <span className="font-medium">Corrections so far</span>
                                </dt>
                                <dd className={figure}>{format(review.correctionsPaid)}</dd>
                            </div>
                        )}
                    </>
                )}
                <div className={row}>
                    <dt>
                        <span className="font-medium">Now owed in full</span>
                        <span className={note}>
                            {formatWeight(review.completedWeight)} of {formatWeight(review.totalWeight)} weight done · {percentage.toFixed(1)}%
                        </span>
                        {split && <span className={note}>{split}</span>}
                    </dt>
                    <dd className={figure}>{format(review.entitlement)}</dd>
                </div>
                <div className={`${row} border-t pt-2 font-semibold`}>
                    <dt>
                        Difference
                        {hasEdit && <span className={note}>Edited from {format({ [unit]: calculated })}</span>}
                    </dt>
                    <dd className={figure} data-testid="settled-period-difference">
                        {format(difference)}
                    </dd>
                </div>
            </dl>

            {(review.changes.length > 0 || jobs.length > 0) && (
                <ul className="space-y-1 text-xs text-muted-foreground" aria-label="What changed">
                    {jobs.map((job) => (
                        <li key={job.key} className="flex items-baseline justify-between gap-3">
                            <span>
                                <span className="font-medium text-foreground">{job.label}</span>
                                {job.chores.length > 0 && <span className="block">{job.chores.join(', ')}</span>}
                            </span>
                            <span className="shrink-0 text-right font-mono tabular-nums">
                                {[
                                    job.toDo !== 0 ? `${signed(job.toDo, formatWeight(Math.abs(job.toDo)))} weight to do` : null,
                                    job.done !== 0 ? `${signed(job.done, formatWeight(Math.abs(job.done)))} weight done` : null,
                                    ...Object.entries(job.rewards)
                                        .filter(([, amount]) => amount !== 0)
                                        .map(([code, amount]) => signed(amount, formatBalances({ [code]: Math.abs(amount) }, unitDefinitions))),
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                        </li>
                    ))}
                    {review.changes.map((change) => (
                        <li key={change.completionId} className="flex items-baseline justify-between gap-3">
                            <span>
                                <span className="font-medium text-foreground">{choreTitles.get(change.choreId) || 'A chore'}</span>, {shortDay(change.dateDue)}:{' '}
                                {describeChange(change)}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums">
                                {[
                                    change.weight !== 0 ? `${signed(change.weight, formatWeight(Math.abs(change.weight)))} weight` : null,
                                    change.reward ? signed(change.reward.amount, formatBalances({ [change.reward.unit]: Math.abs(change.reward.amount) }, unitDefinitions)) : null,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                        </li>
                    ))}
                </ul>
            )}

            {review.heldRewards.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                    {review.heldRewards.map((held) => (
                        <li key={`${held.choreId}:${held.dateDue}`}>
                            {choreTitles.get(held.choreId) || 'A chore'}, {shortDay(held.dateDue)}: its {formatBalances({ [held.unit]: held.amount }, unitDefinitions)} reward was paid to{' '}
                            {memberNames.get(held.paidTo) || 'someone else'} first. It can be paid here once that is put right.
                        </li>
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
