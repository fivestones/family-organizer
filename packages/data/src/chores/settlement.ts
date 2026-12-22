import { assignedWeight, upForGrabsClaims } from './allowance';
import { dayToDate } from './family-day';
import { isDone } from './schedule';
import type { Chore, ChoreCompletion, Day } from './types';

// Settling an allowance period, and putting one right afterwards (docs/chore-walkthroughs/implementation-plan.md,
// "3. Settlement and corrections").
//
// A parent pays or skips a period, and the server records what it covered: the inputs, the denominator, each
// completion as it stood, and what was owed in full. Work marked, unmarked or claimed after that is compared with
// the record, never worked out afresh from chores that may have changed since, so a correction is only ever the
// change in the work. The device and the server run this same code: the device to show what a payment would be,
// the server to check that it still is before it pays.

/** An amount of each unit: a currency, or anything else the family counts. */
export type UnitAmounts = Record<string, number>;

export interface Settlement {
    id: string;
    familyMemberId: string;
    periodStart: Day;
    periodEnd: Day;
    /** 0 for the period's first settlement, then one more for each correction. */
    revision: number;
    /** `legacy`: settled before settlements were kept. Its ledger rows are known, its inputs are not. */
    outcome: 'paid' | 'skipped' | 'legacy';
    /** The base's unit, the last it was in. `null` with no base, for a child paid only fixed rewards. */
    unit: string | null;
    /** The base it was worked out with: see `baseOf`. `null` for `legacy`. */
    baseParts: BasePart[] | null;
    timeOffWeight?: number;
    totalWeight: number | null;
    completedWeight: number | null;
    /** What the period was owed in full by this revision. `null` for `legacy`. */
    entitlement: UnitAmounts | null;
    /** What this revision moved. */
    paid: UnitAmounts;
    /** A parent paid something other than what was worked out. */
    edited: boolean;
    createdBy: string | null;
    /** ISO 8601. */
    createdAt: string;
}

/** A completion as a settlement counted it. */
export interface SettlementItem {
    settlementId: string;
    completionId: string;
    choreId: string;
    dateDue: Day;
    /** Counted when it was settled: done, and for a chore up for grabs, the claim that won. */
    done: boolean;
    /** What it counts for whenever it is counted: its chore's weight and fixed reward when it was settled. */
    weight: number;
    rewardAmount: number | null;
    rewardUnit: string | null;
    /** The settlement paid that reward: not when someone else had been paid it first, or a deposit already had. */
    rewardPaid: boolean;
}

/** Who a fixed reward for one chore on one day went to. */
export interface RewardPayment {
    choreId: string;
    dateDue: Day;
    familyMemberId: string;
    completionId: string;
    amount: number;
    unit: string;
    /** Paid with this settlement... */
    settlementId: string | null;
    /** ...or by this deposit, which a parent said already paid it. */
    transactionId: string | null;
}

// ---- Amounts ----

export interface UnitRule {
    code: string;
    isMonetary: boolean;
    decimalPlaces: number | null;
}

// The currencies ISO 4217 does not count to two places. They are written out because engines disagree: one gives
// forints no decimals and another two, and a device and the server have to count alike.
const NO_PLACES = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_PLACES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/** How many decimal places a unit is counted to: its own setting, a currency's usual, or two. */
export function unitPrecision(unit: string, units: readonly UnitRule[] = []): number {
    const code = unit.trim().toUpperCase();
    const definition = units.find((candidate) => candidate.code.trim().toUpperCase() === code);
    if (definition) return definition.decimalPlaces ?? (definition.isMonetary ? 2 : 0);
    return NO_PLACES.has(code) ? 0 : THREE_PLACES.has(code) ? 3 : 2;
}

/** An amount at a unit's precision, half away from zero. */
export function roundAmount(amount: number, places: number): number {
    if (!Number.isFinite(amount)) return 0;
    const factor = 10 ** places;
    const magnitude = Math.round(Math.abs(amount) * factor * (1 + Number.EPSILON)) / factor;
    return magnitude === 0 ? 0 : amount < 0 ? -magnitude : magnitude;
}

/** Each amount at its unit's precision, units upper-cased, and none that comes to nothing. */
export function tidyAmounts(amounts: Readonly<UnitAmounts>, precision: (unit: string) => number): UnitAmounts {
    const tidy: UnitAmounts = {};
    for (const [unit, amount] of Object.entries(amounts)) {
        const code = unit.trim().toUpperCase();
        tidy[code] = (tidy[code] ?? 0) + amount;
    }
    for (const unit of Object.keys(tidy)) {
        tidy[unit] = roundAmount(tidy[unit] ?? 0, precision(unit));
        if (tidy[unit] === 0) delete tidy[unit];
    }
    return tidy;
}

export function addAmounts(...all: ReadonlyArray<Readonly<UnitAmounts>>): UnitAmounts {
    const total: UnitAmounts = {};
    for (const amounts of all) for (const [unit, amount] of Object.entries(amounts)) total[unit.toUpperCase()] = (total[unit.toUpperCase()] ?? 0) + amount;
    return total;
}

export const subtractAmounts = (from: Readonly<UnitAmounts>, take: Readonly<UnitAmounts>): UnitAmounts =>
    addAmounts(from, Object.fromEntries(Object.entries(take).map(([unit, amount]) => [unit, -amount])));

/** Whether two sets of amounts agree to each unit's precision. */
export function sameAmounts(left: Readonly<UnitAmounts>, right: Readonly<UnitAmounts>, precision: (unit: string) => number): boolean {
    return Object.keys(tidyAmounts(subtractAmounts(left, right), precision)).length === 0;
}

// ---- The base ----

/** A run of a period's days under one version of a member's terms. */
export interface BasePart {
    /** `null` before the member had any terms. */
    termsId: string | null;
    firstDay: Day;
    lastDay: Day;
    /** What the terms give for a whole cycle, in `unit`. Neither: rewards only. */
    amount: number | null;
    unit: string | null;
    /** How much of a whole cycle these days are. */
    fraction: number;
}

/** A period's base allowance: what its parts come to. */
export interface PeriodBase {
    parts: readonly BasePart[];
    /** In each unit, at that unit's precision. Empty for rewards only. */
    amounts: UnitAmounts;
    /** The unit it is in, or the last of two. A parent's own amount for the period is typed in it. */
    unit: string | null;
}

export function baseOf(parts: readonly BasePart[], precision: (unit: string) => number): PeriodBase {
    const amounts: UnitAmounts = {};
    let unit: string | null = null;
    for (const part of parts) {
        if (!part.amount || !part.unit) continue;
        unit = part.unit.trim().toUpperCase();
        amounts[unit] = (amounts[unit] ?? 0) + part.amount * part.fraction;
    }
    return { parts, amounts: tidyAmounts(amounts, precision), unit };
}

/** How much of a whole cycle a period's parts are, together. */
export const fractionOf = (parts: readonly BasePart[]): number => (parts.length === 0 ? 1 : Math.min(1, parts.reduce((sum, part) => sum + part.fraction, 0)));

/** The newest version of a member's terms that a period's parts name: the one on its last day. */
export const latestTermsIn = (parts: readonly BasePart[] | null): string | null => parts?.[parts.length - 1]?.termsId ?? null;

/** The first day two bases pay a different rate. */
function firstDifference(before: readonly BasePart[], after: readonly BasePart[]): Day {
    const rateOn = (parts: readonly BasePart[], day: Day) => {
        const part = parts.find((candidate) => candidate.firstDay <= day && candidate.lastDay >= day);
        return part?.amount && part.unit ? `${part.amount} ${part.unit}` : '';
    };
    const days = Array.from(new Set([...before, ...after].map((part) => part.firstDay))).sort();
    return days.find((day) => rateOn(before, day) !== rateOn(after, day)) ?? days[0]!;
}

// ---- The ledger ----

/**
 * The key of a settlement's ledger row in one unit. A period's first settlement keeps the key its payouts always
 * had, so one paid before settlements were kept is recognised; each correction has its own.
 */
export function settlementLedgerKey(memberId: string, periodStart: Day, periodEnd: Day, unit: string, revision: number): string {
    const key = `allowance:${memberId}:${periodStart}:${periodEnd}:${unit.trim().toUpperCase()}`;
    return revision === 0 ? key : `${key}:correction:${revision}`;
}

/** What a ledger key says it paid for, or `null` for a key that is not a settlement's. */
export function readSettlementLedgerKey(key: string): { memberId: string; periodStart: Day; periodEnd: Day; unit: string; revision: number } | null {
    const match = /^allowance:([^:]+):(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}):([^:]+)(?::correction:(\d+))?$/.exec(key);
    if (!match) return null;
    return { memberId: match[1]!, periodStart: match[2]!, periodEnd: match[3]!, unit: match[4]!, revision: match[5] ? Number(match[5]) : 0 };
}

// ---- Reviewing a period ----

export interface SettlementMember {
    id: string;
}

/** Everything a period's settlement is worked out from. Lists may hold more than the period's: they are filtered. */
export interface PeriodEvidence {
    periodStart: Day;
    periodEnd: Day;
    /**
     * The base the member's terms give the period now. A settled period keeps the base it was settled with unless
     * the terms for its days have changed since, when the difference is put right.
     */
    base: PeriodBase;
    chores: readonly Chore[];
    /** Every completion due in the period, anyone's: claims on a chore up for grabs are decided among them all. */
    completions: readonly ChoreCompletion[];
    /** The member's settlements of the period, every revision. */
    settlements: readonly Settlement[];
    /** What the latest of them counted. */
    items: readonly SettlementItem[];
    /** Completions the member's settlements of other periods counted, which this one must not count again. */
    coveredElsewhere: ReadonlySet<string>;
    rewardPayments: readonly RewardPayment[];
    /** For a period paid before settlements were kept: what its ledger rows paid, by unit. */
    legacyPaid: Readonly<UnitAmounts>;
}

export type ReviewKind =
    /** Never settled. */
    | 'new'
    /** Settled, and nothing it counted has changed. */
    | 'settled'
    /** Paid, and the work has changed since. */
    | 'correction'
    /** Skipped, and the work has changed since. It stays closed unless a parent opens it again. */
    | 'skipped'
    /** Settled before settlements were kept, with work since that was never paid for. */
    | 'legacy';

export interface PeriodChange {
    completionId: string;
    choreId: string;
    dateDue: Day;
    /**
     * `late`: done after the period was settled. `marked`: counted now and not then. `unmarked`: counted then and
     * not now. `removed`: its completion is gone. `lost`: someone's earlier claim on a chore up for grabs won.
     * `reward`: counted then and now, and its fixed reward has been freed for it or taken from it since.
     */
    kind: 'late' | 'marked' | 'unmarked' | 'removed' | 'lost' | 'reward';
    /** What it adds to the period, or takes away when negative. */
    weight: number;
    reward: { amount: number; unit: string } | null;
}

/** A completion as a settlement made now would record it. */
export type CoveredItem = Omit<SettlementItem, 'settlementId'>;

export interface PeriodReview {
    timeOffWeight?: number;
    priorWeight?: number;
    kind: ReviewKind;
    periodStart: Day;
    periodEnd: Day;
    /** The latest revision, or -1 when there is none. A payment is refused unless it is still the latest. */
    basis: number;
    /** The base the share is of, by unit, and what it is made of: by the member's terms now, or as it was settled. */
    base: UnitAmounts;
    baseParts: readonly BasePart[];
    /** The unit of the base, or the last of two. */
    unit: string | null;
    /** The terms for its days changed after it was settled, from `since`, and so did its base. */
    baseChange: { since: Day; from: UnitAmounts; to: UnitAmounts } | null;
    totalWeight: number;
    completedWeight: number;
    upForGrabsWeight: number;
    /** The chore share of the base in each unit, rounded once at the unit's precision. */
    share: UnitAmounts;
    fixedRewards: UnitAmounts;
    /** What the period is owed in full, as the work stands. */
    entitlement: UnitAmounts;
    /** What it was owed when it was last settled: recorded, or for `legacy` worked out from the work paid for then. */
    settledEntitlement: UnitAmounts | null;
    /** What has been paid for it so far, its first payment and every correction. */
    paid: UnitAmounts;
    originalPaid: UnitAmounts;
    correctionsPaid: UnitAmounts;
    /** What settling it now would pay, or take back where negative. */
    due: UnitAmounts;
    /** A parent's own judgement is needed: they paid it by hand before, or it was settled before records were kept. */
    reviewReason: 'edited' | 'legacy-paid' | 'legacy-unrecorded' | null;
    changes: PeriodChange[];
    covered: CoveredItem[];
    /** Fixed rewards the member won that went to someone else first, and wait for that to be given back. */
    heldRewards: Array<{ choreId: string; dateDue: Day; paidTo: string; amount: number; unit: string }>;
}

interface Credit {
    counted: boolean;
    /** What it counts for when counted. */
    weight: number;
    reward: { amount: number; unit: string } | null;
    upForGrabs: boolean;
    lost: boolean;
    /** Whom its fixed reward has already gone to, when that is someone else. */
    heldBy: string | null;
    /** Its fixed reward was paid by a deposit a parent linked to it. */
    linked: boolean;
}

const occurrence = (choreId: string, dateDue: Day) => `${choreId}:${dateDue}`;

export function reviewPeriod(member: SettlementMember, evidence: PeriodEvidence, precision: (unit: string) => number): PeriodReview {
    const { periodStart, periodEnd } = evidence;
    const choresById = new Map(evidence.chores.map((chore) => [chore.id, chore]));
    const everyone = evidence.completions.filter((completion) => completion.dateDue >= periodStart && completion.dateDue <= periodEnd);
    const winners = new Map<string, string>();
    for (const [winnerId] of Array.from(upForGrabsClaims(everyone, evidence.chores).completionIdsByWinnerId)) {
        const winner = everyone.find((completion) => completion.id === winnerId);
        if (winner) winners.set(occurrence(winner.choreId, winner.dateDue), winnerId);
    }
    const rewardsPaid = new Map(evidence.rewardPayments.map((payment) => [occurrence(payment.choreId, payment.dateDue), payment]));
    const mine = everyone.filter((completion) => completion.completedBy === member.id && !evidence.coveredElsewhere.has(completion.id) && choresById.has(completion.choreId));

    /** What a completion of the member's counts for now, with a chore's own figures or those a settlement recorded. */
    const creditOf = (completion: ChoreCompletion | undefined, figures?: { weight: number; reward: { amount: number; unit: string } | null }): Credit => {
        const chore = completion ? choresById.get(completion.choreId) : undefined;
        const nothing: Credit = { counted: false, weight: figures?.weight ?? 0, reward: figures?.reward ?? null, upForGrabs: false, lost: false, heldBy: null, linked: false };
        if (!completion || completion.completedBy !== member.id) return nothing;
        const upForGrabs = chore?.isUpForGrabs ?? false;
        const weight = figures ? figures.weight : !chore ? 0 : !upForGrabs ? (chore.weight ?? 0) : chore.rewardType === 'weight' ? (chore.weight ?? 0) : 0;
        const reward = figures
            ? figures.reward
            : chore && upForGrabs && chore.rewardType === 'fixed' && chore.rewardAmount && chore.rewardCurrency
              ? { amount: chore.rewardAmount, unit: chore.rewardCurrency.trim().toUpperCase() }
              : null;
        const won = !upForGrabs || winners.get(occurrence(completion.choreId, completion.dateDue)) === completion.id;
        const counted = isDone(completion) && won;
        const payment = reward ? rewardsPaid.get(occurrence(completion.choreId, completion.dateDue)) : undefined;
        const heldBy = payment && payment.familyMemberId !== member.id ? payment.familyMemberId : null;
        const linked = Boolean(payment && payment.familyMemberId === member.id && payment.transactionId);
        return { counted, weight, reward, upForGrabs, lost: isDone(completion) && !won, heldBy, linked };
    };

    /** The weight and the rewards a set of credits comes to. */
    const tally = (credits: Credit[]) => {
        let completed = 0;
        let upForGrabsWeight = 0;
        const fixed: UnitAmounts = {};
        for (const credit of credits) {
            if (!credit.counted) continue;
            completed += credit.weight;
            if (credit.upForGrabs) upForGrabsWeight += credit.weight;
            if (credit.reward && !credit.heldBy && !credit.linked) fixed[credit.reward.unit] = (fixed[credit.reward.unit] ?? 0) + credit.reward.amount;
        }
        return { completed, upForGrabsWeight, fixed };
    };

    /** The share of a base the work earns, rounded once, and with the fixed rewards what the period is owed. */
    const entitlementOf = (base: PeriodBase, total: number, completed: number, fixed: UnitAmounts) => {
        const share = total === 0 ? {} : tidyAmounts(Object.fromEntries(Object.entries(base.amounts).map(([unit, amount]) => [unit, (amount * completed) / total])), precision);
        return { share, entitlement: tidyAmounts(addAmounts(share, fixed), precision) };
    };

    /** The fixed reward a credit pays: counted, and not gone to someone else or paid by a deposit. */
    const rewardPaid = (credit: Credit) => (credit.counted && credit.reward && !credit.heldBy && !credit.linked ? credit.reward : null);

    const coveredOf = (completion: { id: string; choreId: string; dateDue: Day }, credit: Credit): CoveredItem => ({
        completionId: completion.id,
        choreId: completion.choreId,
        dateDue: completion.dateDue,
        done: credit.counted,
        weight: credit.weight,
        rewardAmount: credit.reward?.amount ?? null,
        rewardUnit: credit.reward?.unit ?? null,
        rewardPaid: Boolean(rewardPaid(credit)),
    });

    const held = (pairs: Array<{ completion: { choreId: string; dateDue: Day }; credit: Credit }>) =>
        pairs
            .filter(({ credit }) => credit.counted && credit.reward && credit.heldBy)
            .map(({ completion, credit }) => ({ choreId: completion.choreId, dateDue: completion.dateDue, paidTo: credit.heldBy!, amount: credit.reward!.amount, unit: credit.reward!.unit }));

    const settlements = evidence.settlements
        .filter((settlement) => settlement.familyMemberId === member.id && settlement.periodStart === periodStart)
        .sort((left, right) => left.revision - right.revision);
    const latest = settlements[settlements.length - 1] ?? null;
    const legacyPaid = tidyAmounts(evidence.legacyPaid, precision);
    const affected = evidence.chores.filter(c => c.timeOff?.length && c.assigneeIds.includes(member.id));
    const weightOf = (list: Chore[]) => assignedWeight(member.id,dayToDate(periodStart),dayToDate(periodEnd),list);
    const timeOffWeight = weightOf(affected) - weightOf(affected.map(c => ({...c,timeOff:[]})));
    const common = { timeOffWeight, periodStart, periodEnd, basis: latest?.revision ?? -1 };
    const shownBase = (base: PeriodBase) => ({ base: base.amounts, baseParts: base.parts, unit: base.unit });

    // Never settled, and nothing says it was paid before settlements were kept.
    if (!latest && Object.keys(legacyPaid).length === 0 && !mine.some((completion) => completion.allowanceAwarded)) {
        const totalWeight = assignedWeight(member.id, dayToDate(periodStart), dayToDate(periodEnd), evidence.chores);
        const credits = mine.map((completion) => ({ completion, credit: creditOf(completion) }));
        const { completed, upForGrabsWeight, fixed } = tally(credits.map(({ credit }) => credit));
        const { share, entitlement } = entitlementOf(evidence.base, totalWeight, completed, fixed);
        return {
            ...common,
            kind: 'new',
            ...shownBase(evidence.base),
            baseChange: null,
            totalWeight,
            completedWeight: completed,
            upForGrabsWeight,
            share,
            fixedRewards: tidyAmounts(fixed, precision),
            entitlement,
            settledEntitlement: null,
            paid: {},
            originalPaid: {},
            correctionsPaid: {},
            due: entitlement,
            reviewReason: null,
            changes: [],
            covered: credits.map(({ completion, credit }) => coveredOf(completion, credit)),
            heldRewards: held(credits),
        };
    }

    // Settled before settlements were kept. What it counted then is not known: the work marked paid then is the
    // best guess at it, and anything since is offered for a parent to review, never paid on its own.
    if (!latest) {
        const totalWeight = assignedWeight(member.id, dayToDate(periodStart), dayToDate(periodEnd), evidence.chores);
        const credits = mine.map((completion) => ({ completion, credit: creditOf(completion) }));
        const before = tally(credits.filter(({ completion }) => completion.allowanceAwarded).map(({ credit }) => credit));
        const now = tally(credits.map(({ credit }) => credit));
        const settledEntitlement = entitlementOf(evidence.base, totalWeight, before.completed, before.fixed).entitlement;
        const { share, entitlement } = entitlementOf(evidence.base, totalWeight, now.completed, now.fixed);
        const changes: PeriodChange[] = credits
            .filter(({ completion, credit }) => !completion.allowanceAwarded && credit.counted)
            .map(({ completion, credit }) => ({
                completionId: completion.id,
                choreId: completion.choreId,
                dateDue: completion.dateDue,
                kind: 'late',
                weight: credit.weight,
                reward: rewardPaid(credit),
            }));
        return {
            ...common,
            kind: changes.length > 0 ? 'legacy' : 'settled',
            ...shownBase(evidence.base),
            baseChange: null,
            totalWeight,
            completedWeight: now.completed,
            upForGrabsWeight: now.upForGrabsWeight,
            share,
            fixedRewards: tidyAmounts(now.fixed, precision),
            entitlement,
            settledEntitlement,
            paid: legacyPaid,
            originalPaid: legacyPaid,
            correctionsPaid: {},
            due: changes.length > 0 ? tidyAmounts(subtractAmounts(entitlement, settledEntitlement), precision) : {},
            reviewReason: Object.keys(legacyPaid).length > 0 ? 'legacy-paid' : 'legacy-unrecorded',
            changes,
            covered: credits.map(({ completion, credit }) => coveredOf(completion, credit)),
            heldRewards: held(credits),
        };
    }

    // Settled: each completion it counted, as it stands now, and any it did not know about.
    const prior = latest.totalWeight ?? 0;
    const totalWeight = prior + timeOffWeight - (latest.timeOffWeight ?? 0);
    // The base it was settled with, unless the terms for its days have changed since and give another. How a base is
    // worked out from the same terms may change too, and that alone never reopens what was paid.
    const settledBase = baseOf(latest.baseParts ?? [], precision);
    let periodBase = settledBase;
    let baseChange: PeriodReview['baseChange'] = null;
    if (latestTermsIn(evidence.base.parts) !== latestTermsIn(latest.baseParts) && !sameAmounts(evidence.base.amounts, settledBase.amounts, precision)) {
        periodBase = evidence.base;
        baseChange = { since: firstDifference(settledBase.parts, periodBase.parts), from: settledBase.amounts, to: periodBase.amounts };
    }
    const byId = new Map(everyone.map((completion) => [completion.id, completion]));
    const counted = new Set(evidence.items.map((item) => item.completionId));
    const changes: PeriodChange[] = [];
    const pairs: Array<{ completion: { choreId: string; dateDue: Day }; credit: Credit; covered: CoveredItem }> = [];

    for (const item of evidence.items) {
        const completion = byId.get(item.completionId);
        // The weight and the reward it was settled with, whatever its chore says now.
        const reward = item.rewardAmount !== null && item.rewardUnit ? { amount: item.rewardAmount, unit: item.rewardUnit.trim().toUpperCase() } : null;
        const credit = creditOf(completion, { weight: item.weight, reward });
        pairs.push({ completion: item, credit, covered: coveredOf({ id: item.completionId, choreId: item.choreId, dateDue: item.dateDue }, credit) });
        const paidNow = Boolean(rewardPaid(credit));
        const wasPaid = item.done && item.rewardPaid;
        if (credit.counted === item.done && paidNow === wasPaid) continue;
        const kind: PeriodChange['kind'] =
            credit.counted === item.done ? 'reward' : credit.counted ? 'marked' : !completion || completion.completedBy !== member.id ? 'removed' : credit.lost ? 'lost' : 'unmarked';
        const weight = (credit.counted ? item.weight : 0) - (item.done ? item.weight : 0);
        const rewardChange = reward ? (paidNow ? reward.amount : 0) - (wasPaid ? reward.amount : 0) : 0;
        changes.push({ completionId: item.completionId, choreId: item.choreId, dateDue: item.dateDue, kind, weight, reward: reward && rewardChange !== 0 ? { amount: rewardChange, unit: reward.unit } : null });
    }
    for (const completion of mine) {
        if (counted.has(completion.id)) continue;
        const credit = creditOf(completion);
        pairs.push({ completion, credit, covered: coveredOf(completion, credit) });
        if (!credit.counted) continue;
        changes.push({
            completionId: completion.id,
            choreId: completion.choreId,
            dateDue: completion.dateDue,
            kind: 'late',
            weight: credit.weight,
            reward: rewardPaid(credit),
        });
    }

    const { completed, upForGrabsWeight, fixed } = tally(pairs.map(({ credit }) => credit));
    const { share, entitlement } = entitlementOf(periodBase, totalWeight, completed, fixed);
    const paid = tidyAmounts(addAmounts(...settlements.map((settlement) => settlement.paid)), precision);
    const originalPaid = tidyAmounts(settlements[0]?.paid ?? {}, precision);
    const settledEntitlement = tidyAmounts(latest.entitlement ?? {}, precision);
    // A parent who once paid something other than what was worked out meant to. A correction then is only the
    // change in the work, and so it is for a period first settled before records were kept.
    const byHand = settlements.some((settlement) => settlement.edited);
    const baseline = byHand || settlements.some((settlement) => settlement.outcome === 'legacy') || latest.outcome === 'skipped' ? settledEntitlement : paid;
    const kind: ReviewKind = changes.length === 0 && !baseChange && totalWeight === prior ? 'settled' : latest.outcome === 'skipped' ? 'skipped' : 'correction';

    return {
        ...common,
        kind,
        priorWeight: totalWeight !== prior ? prior : undefined,
        ...shownBase(periodBase),
        baseChange,
        totalWeight,
        completedWeight: completed,
        upForGrabsWeight,
        share,
        fixedRewards: tidyAmounts(fixed, precision),
        entitlement,
        settledEntitlement,
        paid,
        originalPaid,
        correctionsPaid: tidyAmounts(subtractAmounts(paid, originalPaid), precision),
        due: kind === 'settled' ? {} : tidyAmounts(subtractAmounts(entitlement, baseline), precision),
        reviewReason: byHand ? 'edited' : settlements.some((settlement) => settlement.outcome === 'legacy') ? 'legacy-paid' : null,
        changes,
        covered: pairs.map(({ covered }) => covered),
        heldRewards: held(pairs),
    };
}
