import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    addAmounts,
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
    type AllowanceSettlementPeriod,
    type BoardReview,
    type Day,
    type FamilyMember,
    type UnitAmounts,
} from '@family-organizer/data';
import { getAllowanceAmountWarning, type AllowanceAmountWarning } from '../allowance-distribution-state';
import { formatBalances } from '../money-format';

// Payday: who is owed what, what a parent changes of it, and paying it. The web's page and the phone's are both drawn
// from this, so that neither can work out a payment that the other would not.

export interface MemberAllowance {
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

/** What a parent is asked before money moves that they may not have meant to move. */
export interface PaydayQuestion {
    title: string;
    description: string;
    confirmLabel: string;
    run: () => void;
}

/** What settling a period now moves, from the figures and what the parent typed. */
export interface PeriodPlan {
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

/** Someone who can be paid with a single press: nothing about it needs looking at first. */
export interface ReadyPayment {
    allowance: MemberAllowance;
    chosen: BoardReview[];
    amounts: UnitAmounts;
    edited: boolean;
}

export const NEEDS_CONNECTION = 'Paying needs a connection';
export const periodKey = (review: BoardReview) => `${review.memberId}:${review.periodStart}`;
export const isDebitPlan = (plan: PeriodPlan) => plan.amountInUnit < 0 || Object.values(plan.other).some((amount) => amount < 0);
const isEmptyPlan = (plan: PeriodPlan) => plan.amountInUnit === 0 && Object.values(plan.other).every((amount) => amount === 0);

function describeAmountWarning(warning: AllowanceAmountWarning, currency: string, lastDay: Day) {
    const periodEnd = dayName(lastDay, 'full');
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

interface PaydayDeskOptions {
    /** What is due is worked out as of this day. */
    day: Day;
    isDayLoading: boolean;
    /** Shows a parent a question, and calls its `run` if they agree. */
    ask: (question: PaydayQuestion) => void;
    /** Someone's payment is about to be asked of the server. */
    onSettling?: (memberId: string) => void;
}

export function usePaydayDesk({ day, isDayLoading, ask, onSettling }: PaydayDeskOptions) {
    const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
    const [selected, setSelected] = useState<string[]>([]);
    const [payingGroup, setPayingGroup] = useState(false);
    const [processingMemberId, setProcessingMemberId] = useState<string | null>(null);
    const [edits, setEdits] = useState<Record<string, PeriodEdit>>({});
    // A request whose answer never came is sent again as itself, so that it is never paid twice.
    const requestIds = useRef(new Map<string, string>());
    const active = useRef(true);
    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);

    const memberQuery = useFamilyMembers();
    const boardQuery = useAllowanceBoard(day, { enabled: /^\d{4}-\d{2}-\d{2}$/.test(day) });
    const { data: unitDefinitions } = useUnitDefinitions();
    const { main: mainCurrency } = useCurrencies().data;
    const connection = useSettlementConnection();
    const offline = !connection.connected;
    const isLoading = memberQuery.isLoading || boardQuery.isLoading || isDayLoading;
    const error = memberQuery.error || boardQuery.error;
    const members = memberQuery.data;
    const board = boardQuery.data;

    /** Several currencies in one line, the family's main one first. */
    const moneyText = (amounts: UnitAmounts) => formatBalances(mainFirst(amounts, mainCurrency), unitDefinitions);
    const baseText = (amounts: UnitAmounts) => (Object.keys(amounts).length > 0 ? moneyText(amounts) : 'no base');
    const movedText = (moved: UnitAmounts) => moneyText(Object.fromEntries(Object.entries(moved).map(([unit, amount]) => [unit, Math.abs(amount)])));
    const tookBack = (moved: UnitAmounts) => Object.values(moved).some((amount) => amount < 0);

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

    const choreTitles = useMemo(() => new Map(board.chores.map((chore) => [chore.id, chore.title])), [board.chores]);
    const memberNames = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
    const termsOf = useCallback((memberId: string) => versionOn(board.terms.filter((terms) => terms.memberId === memberId), day), [board.terms, day]);

    // Each member's periods, worked out from the board.
    const allowances = useMemo(() => {
        const found: MemberAllowance[] = [];
        if (isLoading) return found;
        for (const member of members) {
            const reviews = reviewAllowance(member, board, precision);
            const unit = termsOf(member.id)?.unit ?? reviews.find((review) => review.unit)?.unit ?? reviews.flatMap((review) => Object.keys(review.due))[0] ?? mainCurrency;
            found.push({
                member,
                unit,
                pending: reviews.filter((review) => review.kind === 'new'),
                corrections: reviews.filter((review) => review.kind === 'correction' || review.kind === 'legacy'),
                // A skipped period whose changes come to nothing has nothing to reopen it for.
                skipped: reviews.filter((review) => review.kind === 'skipped' && Object.keys(review.due).length > 0),
            });
        }
        return found;
    }, [isLoading, mainCurrency, members, board, precision, termsOf]);

    /** The figure a period's box starts at, in the member's currency: the chore share, or a correction's difference. */
    const calculatedFor = (review: BoardReview, unit: string) => roundAmount((review.kind === 'new' ? review.share[unit] : review.due[unit]) ?? 0, precision(unit));
    const figureOf = (review: BoardReview) => JSON.stringify([review.basis, review.due, review.share]);
    const typedFor = (review: BoardReview, unit: string): string => {
        const edit = edits[periodKey(review)];
        return edit && edit.against === figureOf(review) ? edit.value : calculatedFor(review, unit).toFixed(precision(unit));
    };
    const typeAmount = (review: BoardReview, value: string) => setEdits((previous) => ({ ...previous, [periodKey(review)]: { value, against: figureOf(review) } }));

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

    /** Why a period cannot be paid by itself, or `null`. One never settled with nothing to pay waits; a correction that nets to nothing can still be closed. */
    const whyNotPay = (review: BoardReview, unit: string): string | null => {
        const plan = planFor(review, unit);
        return offline ? NEEDS_CONNECTION : !plan.valid ? 'Enter an amount' : review.kind === 'new' && isEmptyPlan(plan) ? 'Nothing to pay' : null;
    };

    const settle = async (
        { member, unit }: MemberAllowance,
        chosen: BoardReview[],
        outcome: 'paid' | 'skipped',
        confirmDebit: boolean,
        noticeOf: (moved: UnitAmounts) => { title: string; description: string }
    ) => {
        onSettling?.(member.id);
        const report = (ok: boolean, message: string) => {
            if (active.current) setResults((previous) => ({ ...previous, [member.id]: { ok, message } }));
            return ok;
        };
        setProcessingMemberId(member.id);
        let periods: AllowanceSettlementPeriod[];
        try {
            periods = chosen.map((review) => {
                const plan = planFor(review, unit);
                if (outcome === 'paid' && !plan.valid) throw new Error(`Enter a valid amount for the period ending ${dayName(review.periodEnd, 'full')}.`);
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
        } catch (problem: any) {
            setProcessingMemberId(null);
            return report(false, problem.message);
        }

        const signature = JSON.stringify([member.id, periods]);
        const requestId = requestIds.current.get(signature) ?? newId();
        requestIds.current.set(signature, requestId);
        try {
            const result = await settleAllowance(member.id, requestId, periods);
            requestIds.current.delete(signature);
            const notice = noticeOf(result.amountsByCurrency);
            return report(true, result.repeated ? 'Already recorded. No money moved again.' : notice.title + ' · ' + notice.description);
        } catch (problem: any) {
            if (!isOfflineError(problem)) requestIds.current.delete(signature);
            return report(false, (isStaleSettlement(problem) ? 'Figures changed. Review the updated amounts. ' : '') + problem.message);
        } finally {
            setProcessingMemberId(null);
        }
    };

    const skipPeriod = (allowance: MemberAllowance, review: BoardReview) =>
        void settle(allowance, [review], 'skipped', false, () => ({
            title: 'Period Skipped',
            description: `Allowance period ending ${dayName(review.periodEnd, 'full')} marked as skipped.`,
        }));

    /** Asks first when the amount looks wrong or takes money back; then settles. */
    const confirmThen = ({ member, unit }: MemberAllowance, chosen: BoardReview[], run: (confirmDebit: boolean) => void) => {
        const warnings = chosen
            .map((review) => {
                const plan = planFor(review, unit);
                const warning = plan.edited === null ? null : getAllowanceAmountWarning(plan.calculated, plan.edited);
                return warning ? { review, warning } : null;
            })
            .filter((entry): entry is { review: BoardReview; warning: AllowanceAmountWarning } => Boolean(entry));
        const debits = chosen.map((review) => ({ review, plan: planFor(review, unit) })).filter(({ plan }) => isDebitPlan(plan));

        if (warnings.length > 0) {
            const first = warnings[0]!;
            const extra = warnings.length > 1 ? ` ${warnings.length - 1} other period amount(s) also look unusual.` : '';
            ask({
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
            ask({
                title: 'Take money back?',
                description: `This takes ${movedText(taken)} back from ${member.name}'s envelope, for work that no longer counts. Nothing is taken back unless you confirm.`,
                confirmLabel: 'Take it back',
                run: () => run(true),
            });
            return;
        }
        run(false);
    };

    const payPeriod = (allowance: MemberAllowance, review: BoardReview) =>
        confirmThen(
            allowance,
            [review],
            (confirmDebit) =>
                void settle(allowance, [review], 'paid', confirmDebit, (moved) => ({
                    title: tookBack(moved) ? 'Period Processed' : 'Period Deposited',
                    description: `${movedText(moved)} for period ending ${dayName(review.periodEnd, 'full')} processed.`,
                }))
        );

    /** What someone's card pays together: periods now due and corrections that only add, none a parent must look at first. */
    const payableTogether = (allowance: MemberAllowance) => [
        ...allowance.corrections.filter(
            (review) =>
                review.jobChanges.length === 0 &&
                review.reviewReason === null &&
                (!review.unit || review.unit === allowance.unit) &&
                !isDebitPlan(planFor(review, allowance.unit))
        ),
        ...allowance.pending.filter((review) => review.state === 'due' && !review.scheduleReview && (!review.unit || review.unit === allowance.unit)),
    ];

    const payTogether = (allowance: MemberAllowance) => {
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

    /** What someone's card comes to when paid together, with what of it is from fixed rewards, and why it cannot be paid. */
    const totalsOf = (allowance: MemberAllowance) => {
        const { unit } = allowance;
        const together = payableTogether(allowance);
        let inUnit = 0;
        let fixedInUnit = 0;
        let other: UnitAmounts = {};
        let newOther: UnitAmounts = {};
        for (const review of together) {
            const plan = planFor(review, unit);
            inUnit += plan.amountInUnit;
            other = Object.entries(plan.other).reduce((sum, [code, amount]) => ({ ...sum, [code]: (sum[code] ?? 0) + amount }), other);
            if (review.kind !== 'new') continue;
            fixedInUnit += review.fixedRewards[unit] ?? 0;
            newOther = addAmounts(newOther, plan.other);
        }
        const total = roundAmount(inUnit, precision(unit));
        const periods = [...allowance.corrections, ...allowance.pending];
        const whyNot = offline
            ? NEEDS_CONNECTION
            : together.length === 0
              ? periods.some((review) => review.kind !== 'new' || review.state === 'due')
                  ? 'Review and pay these one at a time'
                  : 'No period is ready to pay yet'
              : total === 0 && !Object.values(other).some((amount) => amount !== 0)
                ? 'Nothing to pay'
                : null;
        return { total, totalText: total.toFixed(precision(unit)), other, fixedInUnit, newOther, whyNot };
    };

    // A batch contains only straightforward deposits. Debits, unusual edits and ambiguous corrections are confirmed one
    // at a time. The figures are fixed at the moment of asking.
    const queue: ReadyPayment[] = allowances.flatMap((allowance) => {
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
        return Object.keys(amounts).length ? [{ allowance, chosen, amounts, edited }] : [];
    });
    const checked = queue.filter((row) => selected.includes(row.allowance.member.id));
    const sum = (rows: ReadyPayment[]) => {
        const totals: UnitAmounts = {};
        for (const row of rows) for (const [unit, amount] of Object.entries(row.amounts)) totals[unit] = roundAmount((totals[unit] ?? 0) + amount, precision(unit));
        return moneyText(totals);
    };
    /** What a ready payment is made of, in a few words. */
    const describeReady = ({ chosen, edited }: ReadyPayment) =>
        [
            `${chosen.length} ${chosen.length === 1 ? 'period' : 'periods'}`,
            chosen.some((review) => review.kind !== 'new') ? 'Correction' : null,
            chosen.some((review) => Object.keys(review.fixedRewards).length) ? 'Fixed rewards' : null,
            edited ? 'Edited' : null,
        ]
            .filter(Boolean)
            .join(' · ');
    const payGroup = async (rows: ReadyPayment[]) => {
        setPayingGroup(true);
        for (const row of rows) {
            if (!active.current) return;
            const ok = await settle(row.allowance, row.chosen, 'paid', false, (moved) => ({ title: 'Paid', description: movedText(moved) }));
            if (ok) setSelected((ids) => ids.filter((id) => id !== row.allowance.member.id));
        }
        if (active.current) setPayingGroup(false);
    };
    const paySelected = () =>
        ask({
            title: 'Confirm payments',
            description:
                checked.map((row) => row.allowance.member.name + ' · ' + moneyText(row.amounts) + (row.edited ? ' (edited)' : '')).join(' / ') +
                '. Total ' +
                sum(checked) +
                '. Each recipient is processed separately.',
            confirmLabel: 'Pay selected',
            run: () => void payGroup(checked),
        });
    const toggle = (memberId: string) => setSelected((ids) => (ids.includes(memberId) ? ids.filter((id) => id !== memberId) : [...ids, memberId]));
    const toggleAll = () => setSelected(checked.length === queue.length ? [] : queue.map((row) => row.allowance.member.id));
    /** For another day: nobody is chosen, and nothing has come of anything yet. */
    const startAgain = () => {
        setSelected([]);
        setResults({});
    };

    return {
        isLoading, error, offline, waitingToSend: connection.pendingChanges,
        members, board, allowances, unitDefinitions, choreTitles, memberNames, precision, termsOf,
        moneyText, baseText, movedText,
        typedFor, typeAmount, planFor, whyNotPay, totalsOf,
        results, processingMemberId, payingGroup, locked: payingGroup || processingMemberId !== null,
        queue, checked, sum, describeReady, toggle, toggleAll, startAgain,
        payPeriod, skipPeriod, payTogether, paySelected, linkReward: linkAllowanceReward,
    };
}

export type PaydayDesk = ReturnType<typeof usePaydayDesk>;
