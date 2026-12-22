import type { Chore, ChoreOnDay, ChoreTerms, ChoreVersion, Day } from './types';

// A chore on a day.
//
// A chore's versions say what changed about it, and from when. What it is on a day is every change made from that day
// or before, the later over the earlier. A change to its weight alone leaves its turns running; one to who does it, or
// to when it falls due, begins them again from its own day with the person it names.

/** What a schedule is worked out from. */
export type Scheduled = Pick<Chore, 'versions' | 'exdates' | 'skips' | 'pauseState' | 'timeOff'>;

/** A run of days on which a chore is the same. */
export interface Stretch {
    from: Day;
    /** `null` for the last, which has no end. */
    until: Day | null;
    terms: ChoreTerms;
    /** Where the turns of these days are counted from: a stretch that leaves the rotation alone carries on the one before's. */
    turnsFrom: Day;
    startsWith: string | null;
}

/** What a version may change, each group together: a rule means nothing without its start, nor an amount without its kind. */
export const VERSION_GROUPS = [
    ['startDate', 'rrule'],
    ['isEnded'],
    ['assigneeIds'],
    ['rotationType'],
    ['isJoint'],
    ['isUpForGrabs'],
    ['rewardType', 'weight', 'rewardAmount', 'rewardCurrency'],
] as const satisfies ReadonlyArray<ReadonlyArray<keyof ChoreTerms>>;

export type VersionGroup = (typeof VERSION_GROUPS)[number];

/** Whether a version says something of its own about a group. */
export const setsGroup = (version: ChoreVersion, group: VersionGroup) => version[group[0]] !== undefined;

const TURN_FIELDS = ['startDate', 'assigneeIds', 'rotationType', 'isUpForGrabs'] as const;

/** Whether a version begins its chore's turns again. */
export const restartsTurns = (version: ChoreVersion) => Boolean(version.startsWith) || TURN_FIELDS.some((field) => version[field] !== undefined);

const NOTHING: Omit<ChoreTerms, 'startDate'> = {
    rrule: null,
    isEnded: false,
    assigneeIds: [],
    rotationType: 'none',
    isJoint: false,
    isUpForGrabs: false,
    rewardType: 'weight',
    weight: null,
    rewardAmount: null,
    rewardCurrency: null,
};

const kept = new WeakMap<readonly ChoreVersion[], Stretch[]>();

/** A chore's versions laid end to end, each with everything it does not say itself. */
export function stretchesOf(versions: readonly ChoreVersion[]): readonly Stretch[] {
    const known = kept.get(versions);
    if (known) return known;
    const stretches: Stretch[] = [];
    versions.forEach((version, index) => {
        const before = stretches[index - 1];
        const { from, startsWith, changedBy: _by, changedAt: _at, ...changes } = version;
        const said = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
        const terms: ChoreTerms = { ...(before?.terms ?? { startDate: from, ...NOTHING }), ...said };
        const restarts = !before || restartsTurns(version);
        // The first version holds from the chore's start, wherever that has been moved to since.
        const turnsFrom = !before ? terms.startDate : restarts ? from : before.turnsFrom;
        if (before) before.until = from;
        stretches.push({ from, until: null, terms, turnsFrom, startsWith: restarts ? (startsWith ?? null) : before!.startsWith });
    });
    kept.set(versions, stretches);
    return stretches;
}

/** The stretch a day falls in. A day before the first is in the first. */
export function stretchOn(versions: readonly ChoreVersion[], day: Day): Stretch {
    const stretches = stretchesOf(versions);
    let found = stretches[0]!;
    for (const stretch of stretches) {
        if (stretch.from > day) break;
        found = stretch;
    }
    return found;
}

/** What a chore is on a day. */
export const termsOn = (chore: Pick<Chore, 'versions'>, day: Day): ChoreTerms => stretchOn(chore.versions, day).terms;

/** A chore as it is on a day. */
export const choreOn = (chore: Chore, day: Day): ChoreOnDay => ({ ...chore, ...termsOn(chore, day), day });

/** Whether a chore ever repeats. One that does not is due once. */
export const repeats = (chore: Pick<Chore, 'versions'>) => stretchesOf(chore.versions).some((stretch) => stretch.terms.rrule);

/** Everyone a chore is assigned to on any day from one until another; with neither, whoever it ever was or will be. */
export function assignedDuring(chore: Pick<Chore, 'versions'>, from?: Day, until?: Day): string[] {
    const during = stretchesOf(chore.versions).filter((stretch, index) => (!until || index === 0 || stretch.from < until) && (!from || !stretch.until || stretch.until > from));
    return Array.from(new Set(during.flatMap((stretch) => stretch.terms.assigneeIds)));
}

export interface Worth {
    weight: number;
    /** What whoever wins it is paid, for a chore up for grabs with a fixed reward. */
    reward: { amount: number; unit: string } | null;
}

/** What doing a chore counts for toward an allowance, by its terms for the day. */
export function worthOf(terms: ChoreTerms): Worth {
    const weight = terms.isUpForGrabs && terms.rewardType === 'fixed' ? 0 : (terms.weight ?? 0);
    const paysReward = terms.isUpForGrabs && terms.rewardType === 'fixed' && terms.rewardAmount && terms.rewardCurrency;
    return { weight, reward: paysReward ? { amount: terms.rewardAmount!, unit: terms.rewardCurrency!.trim().toUpperCase() } : null };
}

/** The first day a chore can be due. */
export const choreStart = (chore: Pick<Chore, 'versions'>): Day => stretchesOf(chore.versions)[0]!.terms.startDate;
