import { describe, expect, it } from 'vitest';
import { withSkip, type ChoreCompletion } from '@family-organizer/data';
import {
    baseOf,
    readSettlementLedgerKey,
    reviewPeriod as reviewWithBase,
    roundAmount,
    settlementLedgerKey,
    tidyAmounts,
    unitPrecision,
    type PeriodEvidence,
    type PeriodReview,
    type RewardPayment,
    type Settlement,
    type SettlementItem,
    type BasePart,
} from '@family-organizer/data/chores/settlement';
import { createAllowanceDistributionKey } from '@/lib/allowance-distribution-key';
import { aChore, aCompletion, changedFrom, aTimeOff } from '../../utils/chores';

// Settling an allowance period and putting it right afterwards, on the Bristol walkthrough's figures: Theo's £5 a
// week for feeding the cat every day and folding towels on Mondays, with a £2 sweep up for grabs on Nov 4.

const THEO = 'theo';
const IRIS = 'iris';
const precision = (unit: string) => unitPrecision(unit);
const cat = aChore({ id: 'cat', startDate: '2026-11-02', rrule: 'FREQ=DAILY', assigneeIds: [THEO], weight: 1 });
const towels = aChore({ id: 'towels', startDate: '2026-11-02', rrule: 'FREQ=WEEKLY;BYDAY=MO', isJoint: true, assigneeIds: [IRIS, THEO], weight: 1 });
const sweep = aChore({ id: 'sweep', startDate: '2026-11-04', rrule: null, isUpForGrabs: true, rewardType: 'fixed', rewardAmount: 2, rewardCurrency: 'GBP', assigneeIds: [IRIS, THEO] });
const chores = [cat, towels, sweep];
/** One set of terms over a whole week. */
const weekAt = (amount: number, termsId: string, unit = 'GBP'): BasePart => ({ termsId, firstDay: '2026-11-02', lastDay: '2026-11-08', amount, unit, fraction: 1 });
const theo = { id: THEO, base: baseOf([weekAt(5, 'terms-theo')], precision) };
const iris = { id: IRIS, base: baseOf([weekAt(10, 'terms-iris')], precision) };

/** A member's period reviewed with their own base, unless the evidence gives another. */
type Evidence = Omit<PeriodEvidence, 'base'> & { base?: PeriodEvidence['base'] };
const reviewPeriod = (member: typeof theo, given: Evidence, places: (unit: string) => number) =>
    reviewWithBase({ id: member.id }, { ...given, base: given.base ?? member.base }, places);

/** Theo's first week as he did it: the cat every day but Thursday, towels, and the first claim on the sweep. */
function weekOne(): ChoreCompletion[] {
    return [
        ...['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06', '2026-11-07', '2026-11-08'].map((day) => aCompletion('cat', THEO, day)),
        aCompletion('towels', THEO, '2026-11-02'),
        aCompletion('sweep', THEO, '2026-11-04', { completedAt: '2026-11-04T16:00:00.000Z' }),
    ];
}

function evidence(completions: ChoreCompletion[], more: Partial<PeriodEvidence> = {}): Evidence {
    return {
        periodStart: '2026-11-02',
        periodEnd: '2026-11-08',
        chores,
        completions,
        settlements: [],
        items: [],
        coveredElsewhere: new Set(),
        rewardPayments: [],
        legacyPaid: {},
        ...more,
    };
}

/** What the server records when a review is settled, as it would read back. */
function settle(review: PeriodReview, member: string, outcome: 'paid' | 'skipped', paid = review.due, extra: Partial<Settlement> = {}) {
    const id = `settlement-${member}-${review.basis + 1}`;
    const settlement: Settlement = {
        id,
        familyMemberId: member,
        periodStart: review.periodStart,
        periodEnd: review.periodEnd,
        revision: review.basis + 1,
        outcome,
        unit: review.unit,
        baseParts: [...review.baseParts],
        assignedWeights: review.assignedWeights,
        totalWeight: review.totalWeight,
        completedWeight: review.completedWeight,
        entitlement: review.entitlement,
        paid: outcome === 'paid' ? paid : {},
        edited: false,
        createdBy: 'ruth',
        createdAt: '2026-11-09T18:00:00.000Z',
        ...extra,
    };
    const items: SettlementItem[] = review.covered.map((item) => ({ ...item, settlementId: id }));
    const rewards: RewardPayment[] = items
        .filter((item) => item.rewardPaid)
        .map((item) => ({ choreId: item.choreId, dateDue: item.dateDue, familyMemberId: member, completionId: item.completionId, amount: item.rewardAmount!, unit: item.rewardUnit!, settlementId: id, transactionId: null }));
    return { settlement, items, rewards };
}

describe('amounts', () => {
    it('are rounded once, half away from zero, at the precision of their unit', () => {
        expect(roundAmount(4.375, 2)).toBe(4.38);
        expect(roundAmount(0.625, 2)).toBe(0.63);
        expect(roundAmount(-0.625, 2)).toBe(-0.63);
        expect(roundAmount(1.005, 2)).toBe(1.01);
        expect(roundAmount(-0.001, 2)).toBe(0);
        expect(unitPrecision('GBP')).toBe(2);
        expect(unitPrecision('JPY')).toBe(0);
        expect(unitPrecision('stars', [{ code: 'STARS', isMonetary: false, decimalPlaces: null }])).toBe(0);
        expect(unitPrecision('NPR', [{ code: 'NPR', isMonetary: true, decimalPlaces: 2 }])).toBe(2);
        expect(tidyAmounts({ gbp: 4.375, STARS: 0.2, NPR: 0 }, (unit) => (unit === 'STARS' ? 0 : 2))).toEqual({ GBP: 4.38 });
    });

    it('are recorded in the ledger under the key a first payout always had, and each correction under its own', () => {
        expect(settlementLedgerKey(THEO, '2026-11-02', '2026-11-08', 'gbp', 0)).toBe(createAllowanceDistributionKey(THEO, '2026-11-02', '2026-11-08', 'GBP'));
        expect(readSettlementLedgerKey(settlementLedgerKey(THEO, '2026-11-02', '2026-11-08', 'GBP', 2))).toEqual({ memberId: THEO, periodStart: '2026-11-02', periodEnd: '2026-11-08', unit: 'GBP', revision: 2 });
        expect(readSettlementLedgerKey('something else')).toBeNull();
    });
});

describe('a period never settled', () => {
    it("pays the chore share rounded once, and the fixed reward of the first claim: Theo's £6.38", () => {
        const review = reviewPeriod(theo, evidence(weekOne()), precision);
        expect(review).toMatchObject({ kind: 'new', basis: -1, totalWeight: 8, completedWeight: 7, share: { GBP: 4.38 }, fixedRewards: { GBP: 2 }, entitlement: { GBP: 6.38 }, due: { GBP: 6.38 } });
        expect(review.covered).toHaveLength(8);
    });

    it('pays a reward in another unit alongside, and only the winning claim gets it', () => {
        const stars = aChore({ ...sweep, id: 'stars', rewardCurrency: 'stars', rewardAmount: 3 });
        const completions = [aCompletion('stars', IRIS, '2026-11-04', { completedAt: '2026-11-04T15:00:00.000Z' }), aCompletion('stars', THEO, '2026-11-04', { completedAt: '2026-11-04T16:00:00.000Z' })];
        const both = evidence(completions, { chores: [cat, towels, stars] });
        expect(reviewPeriod(iris, both, (unit) => (unit === 'STARS' ? 0 : 2)).fixedRewards).toEqual({ STARS: 3 });
        expect(reviewPeriod(theo, both, (unit) => (unit === 'STARS' ? 0 : 2)).fixedRewards).toEqual({});
    });

    it('leaves out a reward a parent said a deposit already paid', () => {
        const completions = weekOne();
        const claim = completions.find((completion) => completion.choreId === 'sweep')!;
        const linked: RewardPayment = { choreId: 'sweep', dateDue: '2026-11-04', familyMemberId: THEO, completionId: claim.id, amount: 2, unit: 'GBP', settlementId: null, transactionId: 'deposit-1' };
        expect(reviewPeriod(theo, evidence(completions, { rewardPayments: [linked] }), precision).due).toEqual({ GBP: 4.38 });
    });
});

describe('a period paid, and then the work changes', () => {
    it("is put right by the difference against what was paid: Theo's Thursday cat brings £6.38 to £7.00 with one £0.62", () => {
        const completions = weekOne();
        const first = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'paid');
        const settled = { settlements: [first.settlement], items: first.items, rewardPayments: first.rewards };
        expect(reviewPeriod(theo, evidence(completions, settled), precision)).toMatchObject({ kind: 'settled', basis: 0, due: {} });

        // Ruth backfills Thursday after paying.
        const thursday = aCompletion('cat', THEO, '2026-11-05');
        const review = reviewPeriod(theo, evidence([...completions, thursday], settled), precision);
        expect(review).toMatchObject({
            kind: 'correction',
            basis: 0,
            totalWeight: 8,
            completedWeight: 8,
            entitlement: { GBP: 7 },
            paid: { GBP: 6.38 },
            originalPaid: { GBP: 6.38 },
            correctionsPaid: {},
            due: { GBP: 0.62 },
            reviewReason: null,
        });
        expect(review.changes).toEqual([{ completionId: thursday.id, choreId: 'cat', dateDue: '2026-11-05', kind: 'late', weight: 1, reward: null }]);

        // Once the correction is settled, nothing more is owed, and the next change is against both payments.
        const second = settle(review, THEO, 'paid');
        const both = { settlements: [first.settlement, second.settlement], items: second.items, rewardPayments: first.rewards };
        expect(reviewPeriod(theo, evidence([...completions, thursday], both), precision)).toMatchObject({ kind: 'settled', basis: 1, paid: { GBP: 7 } });
        const undone = completions.map((completion) => (completion.dateDue === '2026-11-08' && completion.choreId === 'cat' ? { ...completion, completedAt: null } : completion));
        expect(reviewPeriod(theo, evidence([...undone, thursday], both), precision)).toMatchObject({ kind: 'correction', basis: 1, correctionsPaid: { GBP: 0.62 }, entitlement: { GBP: 6.38 }, due: { GBP: -0.62 } });
    });

    it('keeps a parent\'s own amount, and offers only the change in the work, for review', () => {
        const completions = weekOne();
        const first = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'paid', { GBP: 7 }, { edited: true });
        const thursday = aCompletion('cat', THEO, '2026-11-05');
        const review = reviewPeriod(theo, evidence([...completions, thursday], { settlements: [first.settlement], items: first.items, rewardPayments: first.rewards }), precision);
        expect(review).toMatchObject({ kind: 'correction', paid: { GBP: 7 }, settledEntitlement: { GBP: 6.38 }, due: { GBP: 0.62 }, reviewReason: 'edited' });
    });

    it('stays closed once skipped, though it says what has changed', () => {
        const completions = weekOne();
        const skipped = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'skipped');
        const thursday = aCompletion('cat', THEO, '2026-11-05');
        expect(reviewPeriod(theo, evidence([...completions, thursday], { settlements: [skipped.settlement], items: skipped.items }), precision)).toMatchObject({ kind: 'skipped', paid: {}, due: { GBP: 0.62 } });
    });

    it('takes a reward back from a claim that lost to an earlier one, and holds it from the winner until it has been', () => {
        const completions = weekOne();
        const first = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'paid');
        // Iris's claim, made offline before Theo's, arrives after Theo was paid.
        const irisClaim = aCompletion('sweep', IRIS, '2026-11-04', { completedAt: '2026-11-04T09:00:00.000Z' });
        const now = [...completions, irisClaim];
        const settled = { settlements: [first.settlement], items: first.items, rewardPayments: first.rewards };

        const theos = reviewPeriod(theo, evidence(now, settled), precision);
        expect(theos).toMatchObject({ kind: 'correction', due: { GBP: -2 } });
        expect(theos.changes).toMatchObject([{ choreId: 'sweep', kind: 'lost', weight: 0, reward: { amount: -2, unit: 'GBP' } }]);

        const irises = reviewPeriod(iris, evidence(now, { rewardPayments: first.rewards }), precision);
        expect(irises.fixedRewards).toEqual({});
        expect(irises.heldRewards).toEqual([{ choreId: 'sweep', dateDue: '2026-11-04', paidTo: THEO, amount: 2, unit: 'GBP' }]);

        // Theo's correction gives the reward back, and then it is Iris's.
        expect(reviewPeriod(iris, evidence(now, { rewardPayments: [] }), precision).fixedRewards).toEqual({ GBP: 2 });
    });
});

describe('a chore that changes, for days already settled', () => {
    const completions = weekOne();
    const first = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'paid');
    const settled = { settlements: [first.settlement], items: first.items, rewardPayments: first.rewards };
    const after = (more: Partial<PeriodEvidence>, given = completions) => reviewPeriod(theo, evidence(given, { ...settled, ...more }), precision);

    it('leaves a settled period alone when the change is from a day after it', () => {
        const heavier = changedFrom(cat, '2026-11-09', { weight: 5 });
        expect(after({ chores: [heavier, towels, sweep] })).toMatchObject({ kind: 'settled', due: {}, jobChanges: [] });
        // A late checkoff is counted at what the chore was worth on its own day.
        const late = after({ chores: [heavier, towels, sweep] }, [...completions, aCompletion('cat', THEO, '2026-11-05')]);
        expect(late).toMatchObject({ totalWeight: 8, completedWeight: 8, due: { GBP: 0.62 }, jobChanges: [] });
    });

    it('puts it right from the day the chore changed, says which chore and when, and only once', () => {
        const heavier = changedFrom(cat, '2026-11-07', { weight: 5 }, '2026-11-10T09:00:00.000Z');
        const review = after({ chores: [heavier, towels, sweep] });
        // Five days at 1 and two at 5, with towels, are 16. All but Thursday are done: 15 of 16 of £5 is £4.69.
        expect(review).toMatchObject({ kind: 'correction', totalWeight: 16, completedWeight: 15, share: { GBP: 4.69 }, due: { GBP: 0.31 }, changes: [] });
        expect(review.jobChanges).toEqual([
            { choreId: 'cat', cause: { kind: 'changed', from: '2026-11-07' }, assigned: { before: 7, after: 15 }, done: { before: 6, after: 14 }, rewards: {} },
        ]);
        const second = settle(review, THEO, 'paid');
        expect(after({ chores: [heavier, towels, sweep], settlements: [first.settlement, second.settlement], items: second.items })).toMatchObject({ kind: 'settled', basis: 1 });
    });

    it('puts right a fixed reward that changed for its day', () => {
        const dearer = changedFrom(sweep, '2026-11-04', { rewardAmount: 3 }, '2026-11-10T09:00:00.000Z');
        const review = after({ chores: [cat, towels, dearer] });
        expect(review).toMatchObject({ kind: 'correction', due: { GBP: 1 }, changes: [] });
        expect(review.jobChanges).toMatchObject([{ choreId: 'sweep', cause: { kind: 'changed', from: '2026-11-04' }, rewards: { GBP: 1 } }]);
    });

    it('names time off for a member as the reason their days moved', () => {
        const away = { ...cat, timeOff: [aTimeOff(THEO, '2026-11-05', '2026-11-06')] };
        const review = after({ chores: [away, towels, sweep] });
        expect(review).toMatchObject({ kind: 'correction', totalWeight: 7, completedWeight: 7, due: { GBP: 0.62 } });
        expect(review.jobChanges).toMatchObject([{ choreId: 'cat', cause: { kind: 'time-off', memberIds: [THEO] }, assigned: { before: 7, after: 6 } }]);
    });

    it('says which days a chore was called off for since', () => {
        const off = withSkip(cat, '2026-11-05', { enteredOn: '2026-11-10', skippedAt: '2026-11-10T09:00:00.000Z' });
        const review = after({ chores: [off, towels, sweep] });
        expect(review).toMatchObject({ kind: 'correction', totalWeight: 7, completedWeight: 7, due: { GBP: 0.62 } });
        expect(review.jobChanges).toMatchObject([{ choreId: 'cat', cause: { kind: 'skipped', days: ['2026-11-05'] }, assigned: { before: 7, after: 6 } }]);
    });

    it('says when a chore was added for days already settled', () => {
        const bins = aChore({ id: 'bins', startDate: '2026-11-07', assigneeIds: [THEO], weight: 2, createdAt: '2026-11-10T09:00:00.000Z' });
        const review = after({ chores: [...chores, bins] });
        expect(review).toMatchObject({ kind: 'correction', totalWeight: 12, due: { GBP: -1.46 } });
        expect(review.jobChanges).toMatchObject([{ choreId: 'bins', cause: { kind: 'added', from: '2026-11-07' }, assigned: { before: 0, after: 4 } }]);
    });

    it('is not reopened by a chore that gives more to do without moving what is owed', () => {
        const idle = settle(reviewPeriod(theo, evidence([]), precision), THEO, 'paid');
        const heavier = changedFrom(cat, '2026-11-07', { weight: 5 }, '2026-11-10T09:00:00.000Z');
        expect(reviewPeriod(theo, evidence([], { chores: [heavier, towels, sweep], settlements: [idle.settlement] }), precision)).toMatchObject({ kind: 'settled', due: {} });
    });

    it('leaves what was paid for a chore alone once the chore is removed, and its completions with it', () => {
        expect(after({ chores: [towels, sweep] }, completions.filter((completion) => completion.choreId !== 'cat'))).toMatchObject({ kind: 'settled', due: {} });
        // Unchecking the towels is still a change of one in eight.
        const undone = completions.filter((completion) => completion.choreId === 'sweep');
        expect(after({ chores: [towels, sweep] }, undone)).toMatchObject({ kind: 'correction', totalWeight: 8, completedWeight: 6, due: { GBP: -0.63 } });
    });

    it('keeps the total of a period settled before each chore’s part was recorded', () => {
        const heavier = changedFrom(cat, '2026-11-07', { weight: 5 }, '2026-11-10T09:00:00.000Z');
        const old = { ...first.settlement, assignedWeights: null };
        expect(after({ chores: [heavier, towels, sweep], settlements: [old] })).toMatchObject({ kind: 'settled', due: {} });
    });
});

describe('terms that change for days already settled', () => {
    const completions = weekOne();
    const first = settle(reviewPeriod(theo, evidence(completions), precision), THEO, 'paid');
    const settled = { settlements: [first.settlement], items: first.items, rewardPayments: first.rewards };
    /** Theo's week with his £5 until Wednesday and a new rate from Thursday. */
    const fromThursday = (amount: number | null, unit: string | null = 'GBP') =>
        baseOf(
            [
                { ...weekAt(5, 'terms-theo'), lastDay: '2026-11-04', fraction: 3 / 7 },
                { termsId: 'terms-theo-2', firstDay: '2026-11-05', lastDay: '2026-11-08', amount, unit, fraction: 4 / 7 },
            ],
            precision
        );

    it('are put right with one correction, from the day they changed, and not offered again', () => {
        const review = reviewPeriod(theo, evidence(completions, { ...settled, base: fromThursday(12) }), precision);
        // 3 days at £5 and 4 at £12 are £9, and 7 of 8 weight is £7.88, against the £4.38 paid.
        expect(review).toMatchObject({ kind: 'correction', changes: [], base: { GBP: 9 }, share: { GBP: 7.88 }, due: { GBP: 3.5 }, baseChange: { since: '2026-11-05', from: { GBP: 5 }, to: { GBP: 9 } } });
        expect(review.jobChanges).toEqual([]);

        const second = settle(review, THEO, 'paid');
        expect(second.settlement.baseParts).toHaveLength(2);
        const both = { settlements: [first.settlement, second.settlement], items: second.items, rewardPayments: first.rewards, base: fromThursday(12) };
        expect(reviewPeriod(theo, evidence(completions, both), precision)).toMatchObject({ kind: 'settled', due: {}, baseChange: null });
    });

    it('can change the unit: each is put right in its own', () => {
        const review = reviewPeriod(theo, evidence(completions, { ...settled, base: fromThursday(14, 'EUR') }), precision);
        expect(review).toMatchObject({ kind: 'correction', unit: 'EUR', base: { GBP: 2.14, EUR: 8 }, share: { GBP: 1.87, EUR: 7 }, due: { GBP: -2.51, EUR: 7 } });
    });

    it('change nothing when the base comes to the same', () => {
        expect(reviewPeriod(theo, evidence(completions, { ...settled, base: fromThursday(5) }), precision)).toMatchObject({ kind: 'settled', baseChange: null });
    });

    it('never reopen a period settled when its last day\'s terms covered all of it', () => {
        // Recorded as one part at the new rate, which is how such a period was paid before a base was shared out by days.
        const whole = settle(reviewPeriod({ id: THEO, base: baseOf([weekAt(12, 'terms-theo-2')], precision) }, evidence(completions), precision), THEO, 'paid');
        const review = reviewPeriod(theo, evidence(completions, { settlements: [whole.settlement], items: whole.items, rewardPayments: whole.rewards, base: fromThursday(12) }), precision);
        expect(review).toMatchObject({ kind: 'settled', due: {}, baseChange: null });
    });
});

describe('a period paid before settlements were kept', () => {
    const paidThen = () => weekOne().map((completion) => ({ ...completion, allowanceAwarded: true }));

    it('is left alone when nothing has happened since', () => {
        expect(reviewPeriod(theo, evidence(paidThen(), { legacyPaid: { GBP: 6.38 } }), precision)).toMatchObject({ kind: 'settled', basis: -1 });
    });

    it('offers the late work for a parent to review against what the ledger shows was paid', () => {
        const thursday = aCompletion('cat', THEO, '2026-11-05');
        expect(reviewPeriod(theo, evidence([...paidThen(), thursday], { legacyPaid: { GBP: 6.38 } }), precision)).toMatchObject({
            kind: 'legacy',
            basis: -1,
            paid: { GBP: 6.38 },
            settledEntitlement: { GBP: 6.38 },
            entitlement: { GBP: 7 },
            due: { GBP: 0.62 },
            reviewReason: 'legacy-paid',
        });
    });

    it('says so when its work was marked paid and no payment for it is in the ledger', () => {
        const thursday = aCompletion('cat', THEO, '2026-11-05');
        expect(reviewPeriod(theo, evidence([...paidThen(), thursday]), precision)).toMatchObject({ kind: 'legacy', paid: {}, due: { GBP: 0.62 }, reviewReason: 'legacy-unrecorded' });
    });
});
