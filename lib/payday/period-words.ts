import { addAmounts, dayName, type BoardReview, type JobChange, type PeriodChange, type UnitAmounts } from '@family-organizer/data';
import { describeBaseSplit } from '../money';
import { formatBalances, type UnitDefinition } from '../money-format';

// What a period of someone's allowance is made of, in words and figures. The web and the phone draw the same.

export const formatWeight = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });
const signed = (value: number, text: string) => `${value > 0 ? '+' : '−'}${text}`;
const percentageOf = (part: number, whole: number) => (whole === 0 ? 0 : (part / whole) * 100);

/** Whether an amount typed differs from the one worked out as the currency counts it: £0.63, not £0.625. */
const isEdited = (typed: number | null | undefined, calculated: number, precision: number): typed is number =>
    typed != null && Number.isFinite(typed) && Math.abs(typed - calculated) >= 0.5 * 10 ** -precision;

/** One figure of a sum that reads top to bottom. The last is what the ones above come to. */
export interface SumLine {
    label: string;
    notes: string[];
    figure: string;
    isTotal?: boolean;
}

interface PeriodWordsOptions {
    /** The unit an amount is typed in: the base's, or the last of two. */
    currency: string;
    unitDefinitions: UnitDefinition[];
    editedAmount?: number | null;
    /** How many decimal places the currency is counted to. */
    precision?: number;
}

/** What of a period its sum is made from. */
export type PeriodFigures = Pick<BoardReview, 'totalWeight' | 'completedWeight' | 'upForGrabsWeight' | 'share' | 'baseParts' | 'fixedRewards'>;

/** A period not settled yet: the share from weighted chores, the fixed rewards, and what the two come to. */
export function periodSum(review: PeriodFigures, { currency, unitDefinitions, editedAmount, precision = 2, isInProgress = false }: PeriodWordsOptions & { isInProgress?: boolean }): SumLine[] {
    const unit = currency.toUpperCase();
    const calculated = review.share[unit] ?? 0;
    const format = (balances: UnitAmounts) => formatBalances(Object.values(balances).some((amount) => amount !== 0) ? balances : { [unit]: 0 }, unitDefinitions);
    const hasEdit = isEdited(editedAmount, calculated, precision);
    const share = hasEdit ? { ...review.share, [unit]: editedAmount } : review.share;
    const fixed = Object.fromEntries(Object.entries(review.fixedRewards).filter(([, amount]) => amount !== 0));
    const split = describeBaseSplit(review.baseParts, unitDefinitions);
    const upForGrabs = percentageOf(review.upForGrabsWeight, review.totalWeight);
    return [
        {
            label: 'Chore share',
            notes: [
                `${formatWeight(review.completedWeight)} of ${formatWeight(review.totalWeight)} weight done · ${percentageOf(review.completedWeight, review.totalWeight).toFixed(1)}%`,
                ...(split ? [split] : []),
                ...(upForGrabs > 0 ? [`${upForGrabs.toFixed(1)}% of that came from up-for-grabs chores`] : []),
                ...(hasEdit ? [`Edited from ${format({ [unit]: calculated })}`] : []),
            ],
            figure: format(share),
        },
        ...(Object.keys(fixed).length > 0 ? [{ label: 'Fixed rewards', notes: ['Up-for-grabs chores, paid in full'], figure: format(fixed) }] : []),
        { label: isInProgress ? 'Would pay so far' : 'This period pays', notes: [], figure: format(addAmounts(share, fixed)), isTotal: true },
    ];
}

const CHANGES: Record<Exclude<PeriodChange['kind'], 'reward'>, string> = {
    late: 'done after it was settled',
    marked: 'now counted',
    unmarked: 'no longer done',
    removed: 'no longer theirs',
    lost: 'an earlier claim won it',
};

const describeChange = (change: PeriodChange) =>
    change.kind !== 'reward' ? CHANGES[change.kind] : change.reward && change.reward.amount > 0 ? 'its reward is theirs to be paid now' : 'its reward went to someone else';

/** One line for each chore that is itself different, and one for a time off however many chores it is from. */
function jobLines(changes: readonly JobChange[], titles: ReadonlyMap<string, string>, names: ReadonlyMap<string, string>) {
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

export interface ChangeLine {
    key: string;
    label: string;
    /** What is said after the label, on its line or under it. */
    detail: string;
    figure: string;
}

interface SettledWordsOptions extends PeriodWordsOptions {
    choreTitles: ReadonlyMap<string, string>;
    memberNames: ReadonlyMap<string, string>;
}

/**
 * A settled period whose work has changed since: what it was paid, what it is owed in full now, and the difference to
 * settle; then each chore that is different and each piece of work that changed. Where a parent chose an amount before,
 * or the period was paid before settlements were kept, only the change in the work is offered, and `reason` says why.
 */
export function settledPeriodWords(review: BoardReview, { currency, unitDefinitions, editedAmount, precision = 2, choreTitles, memberNames }: SettledWordsOptions) {
    const unit = currency.toUpperCase();
    const format = (balances: UnitAmounts) => formatBalances(Object.keys(balances).length === 0 ? { [currency]: 0 } : balances, unitDefinitions);
    const calculated = review.due[unit] ?? 0;
    const hasEdit = isEdited(editedAmount, calculated, precision);
    const split = describeBaseSplit(review.baseParts, unitDefinitions);
    const isSkipped = review.kind === 'skipped';
    // Measured against what was owed when it was settled, not what was paid: a parent's own amount, a skip, or a
    // payment made before settlements were kept.
    const before: SumLine[] =
        review.reviewReason !== null || isSkipped
            ? [{ label: isSkipped ? 'Skipped, owed then' : 'Owed when settled', notes: [], figure: format(review.settledEntitlement ?? {}) }]
            : [
                  { label: 'Paid', notes: ['When it was settled'], figure: format(review.originalPaid) },
                  ...(Object.keys(review.correctionsPaid).length > 0 ? [{ label: 'Corrections so far', notes: [], figure: format(review.correctionsPaid) }] : []),
              ];
    const sum: SumLine[] = [
        ...before,
        {
            label: 'Now owed in full',
            notes: [`${formatWeight(review.completedWeight)} of ${formatWeight(review.totalWeight)} weight done · ${percentageOf(review.completedWeight, review.totalWeight).toFixed(1)}%`, ...(split ? [split] : [])],
            figure: format(review.entitlement),
        },
        { label: 'Difference', notes: hasEdit ? [`Edited from ${format({ [unit]: calculated })}`] : [], figure: format(hasEdit ? { ...review.due, [unit]: editedAmount } : review.due), isTotal: true },
    ];

    const amountText = (code: string, amount: number) => signed(amount, formatBalances({ [code]: Math.abs(amount) }, unitDefinitions));
    const weightText = (weight: number, what: string) => (weight === 0 ? [] : [`${signed(weight, formatWeight(Math.abs(weight)))} ${what}`]);
    const jobs: ChangeLine[] = jobLines(review.jobChanges, choreTitles, memberNames).map((job) => ({
        key: job.key,
        label: job.label,
        detail: job.chores.join(', '),
        figure: [
            ...weightText(job.toDo, 'weight to do'),
            ...weightText(job.done, 'weight done'),
            ...Object.entries(job.rewards).filter(([, amount]) => amount !== 0).map(([code, amount]) => amountText(code, amount)),
        ].join(' · '),
    }));
    const changes: ChangeLine[] = review.changes.map((change) => ({
        key: change.completionId,
        label: choreTitles.get(change.choreId) || 'A chore',
        detail: `${dayName(change.dateDue, 'short')}: ${describeChange(change)}`,
        figure: [...weightText(change.weight, 'weight'), ...(change.reward ? [amountText(change.reward.unit, change.reward.amount)] : [])].join(' · '),
    }));

    const reason =
        review.reviewReason === 'edited'
            ? `It was paid ${format(review.paid)} by hand. Only the change in the work since is offered.`
            : review.reviewReason === 'legacy-paid'
              ? `Paid before settlements were kept: the ledger shows ${format(review.paid)} for it. Check the work below before paying the difference.`
              : review.reviewReason === 'legacy-unrecorded'
                ? 'Its work was marked paid before settlements were kept, but no payment for it is in the ledger. Check before paying the difference.'
                : isSkipped
                  ? 'This period was skipped. It stays closed unless you reopen it.'
                  : null;
    return { sum, jobs, changes, reason };
}

/** Each reward that someone else was paid first, and is held back from this person until that is put right. */
export const heldRewardLines = (review: BoardReview, { unitDefinitions, choreTitles, memberNames, withDay = false }: Pick<SettledWordsOptions, 'unitDefinitions' | 'choreTitles' | 'memberNames'> & { withDay?: boolean }) =>
    review.heldRewards.map((held) => ({
        key: `${held.choreId}:${held.dateDue}`,
        text: `${choreTitles.get(held.choreId) || 'A chore'}${withDay ? `, ${dayName(held.dateDue, 'full')}` : ''}: its ${formatBalances({ [held.unit]: held.amount }, unitDefinitions)} reward was paid to ${memberNames.get(held.paidTo) || 'someone else'} first. It can be paid here once that is put right.`,
    }));

export interface UnpaidReward {
    completionId: string;
    choreTitle: string;
    dateDue: string;
    amount: number;
    unit: string;
}

/** The fixed rewards in a period, which a parent may have paid by hand already. */
export const rewardsIn = (review: BoardReview, choreTitles: ReadonlyMap<string, string>): UnpaidReward[] =>
    review.covered
        .filter((item) => item.rewardPaid && item.rewardAmount !== null && item.rewardUnit)
        .map((item) => ({ completionId: item.completionId, choreTitle: choreTitles.get(item.choreId) || 'A chore', dateDue: item.dateDue, amount: item.rewardAmount!, unit: item.rewardUnit! }));

/** What a period pays beside the amount in its box, or `null`. */
export function alsoPays(review: BoardReview, unit: string, unitDefinitions: UnitDefinition[], moneyText: (amounts: UnitAmounts) => string): string | null {
    const but = (amounts: UnitAmounts) => Object.fromEntries(Object.entries(amounts).filter(([code]) => code !== unit));
    // A base that changed currency partway through has a share in both.
    const shareElsewhere = but(review.share);
    const fixedElsewhere = but(review.fixedRewards);
    const fixed = review.fixedRewards[unit] ?? 0;
    const hasElsewhere = Object.keys(fixedElsewhere).length > 0;
    const parts = [
        Object.keys(shareElsewhere).length > 0 ? `(Also pays ${moneyText(shareElsewhere)} of the chore share.)` : null,
        fixed > 0
            ? hasElsewhere
                ? `(Deposit includes ${formatBalances({ [unit]: fixed }, unitDefinitions)}. Also includes ${formatBalances(fixedElsewhere, unitDefinitions)}.)`
                : `(Deposit includes ${formatBalances({ [unit]: fixed }, unitDefinitions)} from fixed rewards.)`
            : hasElsewhere
              ? `(Also includes ${formatBalances(fixedElsewhere, unitDefinitions)} from fixed rewards.)`
              : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' ') : null;
}
