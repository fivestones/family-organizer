import { addDays, dayToDate } from './family-day';
import { dayKey, nextOccurrence, occurrencesBetween } from './schedule';
import type { Chore, ChorePauseState, ChoreScheduleEndCondition, Day } from './types';

// Pausing a repeating chore, ending it, and starting it again.
//
// A pause with a day to come back on skips each day the chore would have fallen due in between. A pause with none, and
// an end, stop the rule on the day before. Either way the pause remembers what it changed, so undoing it puts back
// exactly that and leaves the days a parent skipped by hand.
//
// Every date here is a day key, and every sum is done on days. A pause is a range on the family's calendar, so it
// must not matter which side of UTC the device that saved it was on.

/** What a pause reads from a chore. */
export type PausableChore = Pick<Chore, 'startDate' | 'rrule' | 'exdates' | 'pauseState'>;

/** What pausing or resuming changes about a chore. */
export type ChoreSchedule = Pick<Chore, 'rrule' | 'exdates' | 'pauseState'>;

export interface ChorePauseStatus {
    /** `scheduled` before it begins, `completed` once the day to come back on has arrived. */
    kind: 'none' | 'scheduled' | 'paused' | 'ended' | 'completed';
    pauseState: ChorePauseState | null;
}

const partsOf = (rule: string | null): string[] =>
    String(rule ?? '')
        .trim()
        .replace(/^RRULE:/i, '')
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean);

const isEnd = (part: string) => /^(COUNT|UNTIL)=/i.test(part);

/** How a rule ends: after so many times, on a day, or never. */
export function endConditionOf(rule: string | null): ChoreScheduleEndCondition {
    for (const part of partsOf(rule)) {
        const value = part.slice(part.indexOf('=') + 1).trim();
        if (/^COUNT=/i.test(part) && Number(value) > 0) return { type: 'count', count: Math.trunc(Number(value)) };
        if (/^UNTIL=/i.test(part) && value) return { type: 'until', value };
    }
    return { type: 'none' };
}

/** A rule with its ending replaced. A chore with no rule has no ending to replace. */
function endingWith(rule: string | null, end: ChoreScheduleEndCondition): string | null {
    const parts = partsOf(rule).filter((part) => !isEnd(part));
    if (parts.length === 0) return null;
    if (end.type === 'until') parts.push(`UNTIL=${end.value}`);
    if (end.type === 'count') parts.push(`COUNT=${Math.max(1, Math.trunc(end.count))}`);
    return parts.join(';');
}

const sorted = (days: readonly Day[]): Day[] => Array.from(new Set(days)).sort();

/** Where a chore's pause stands on a day. */
export function pauseStatus(chore: Pick<Chore, 'pauseState'>, on: Day): ChorePauseStatus {
    const pauseState = chore.pauseState ?? null;
    if (!pauseState) return { kind: 'none', pauseState: null };
    if (on < pauseState.pauseStartDate) return { kind: 'scheduled', pauseState };
    if (pauseState.mode === 'bounded') return { kind: pauseState.resumeOnDate && on >= pauseState.resumeOnDate ? 'completed' : 'paused', pauseState };
    return { kind: pauseState.intent === 'ended' ? 'ended' : 'paused', pauseState };
}

/** The chore as it would be with its pause taken away. A pause that is over has had its effect, which stays. */
function withoutPause(chore: PausableChore, today: Day): Pick<Chore, 'rrule' | 'exdates'> {
    const { kind, pauseState } = pauseStatus(chore, today);
    if (!pauseState || kind === 'completed') return { rrule: endingWith(chore.rrule, endConditionOf(chore.rrule)), exdates: sorted(chore.exdates) };
    const skippedByPause = new Set(pauseState.generatedExdates ?? []);
    return { rrule: endingWith(chore.rrule, pauseState.originalEndCondition), exdates: sorted(chore.exdates.filter((day) => !skippedByPause.has(day))) };
}

/** The chore with the days from `from` until the day before `backOn` skipped. A rule that ends after so many times gets those times back later. */
function skipping(chore: PausableChore, base: Pick<Chore, 'rrule' | 'exdates'>, end: ChoreScheduleEndCondition, from: Day, backOn: Day) {
    const skipped = occurrencesBetween({ ...base, startDate: chore.startDate }, dayToDate(from), dayToDate(addDays(backOn, -1))).map(dayKey);
    return {
        rrule: endingWith(base.rrule, end.type === 'count' ? { type: 'count', count: end.count + skipped.length } : end),
        exdates: sorted([...base.exdates, ...skipped]),
        skipped,
    };
}

export interface PauseRequest {
    /** The first day it is paused. */
    from: Day;
    /** The first day it is back, or `null` to stay paused until someone resumes it. */
    backOn: Day | null;
    intent?: ChorePauseState['intent'];
    /** The family's today. */
    today: Day;
    now?: Date;
}

/** Pauses a repeating chore, or changes the pause it has. A chore that does not repeat, or a pause that would skip nothing, is left unpaused. */
export function pauseChore(chore: PausableChore, { from, backOn, intent = 'paused', today, now = new Date() }: PauseRequest): ChoreSchedule {
    const base = withoutPause(chore, today);
    if (!base.rrule || (backOn && backOn <= from)) return { ...base, pauseState: null };
    const originalEndCondition = endConditionOf(base.rrule);
    const pause = { intent, pauseStartDate: from, resumeOnDate: backOn, originalEndCondition, createdAt: now.toISOString() };

    if (backOn) {
        const { rrule, exdates, skipped } = skipping(chore, base, originalEndCondition, from, backOn);
        return { rrule, exdates, pauseState: { ...pause, mode: 'bounded', generatedExdates: skipped } };
    }

    const firstSkipped = nextOccurrence({ ...base, startDate: chore.startDate }, dayToDate(from), true);
    if (!firstSkipped) return { ...base, pauseState: null };
    const lastDay = addDays(dayKey(firstSkipped), -1);
    return {
        rrule: endingWith(base.rrule, { type: 'until', value: lastDay.replaceAll('-', '') }),
        exdates: base.exdates,
        pauseState: { ...pause, mode: 'open-ended', generatedExdates: [] },
    };
}

/** Ends a repeating chore after its last day, keeping what is needed to start it again. */
export function endChore(chore: PausableChore, { lastDay, today, now }: { lastDay: Day; today: Day; now?: Date }): ChoreSchedule {
    return pauseChore(chore, { from: addDays(lastDay, 1), backOn: null, intent: 'ended', today, now });
}

/** Takes a pause away as if it had never been. */
export function cancelPause(chore: PausableChore, today: Day): ChoreSchedule {
    return { ...withoutPause(chore, today), pauseState: null };
}

/** Brings a paused or ended chore back on a day. The days it was away for stay skipped. */
export function resumeChore(chore: PausableChore, { on, today, now }: { on: Day; today: Day; now?: Date }): ChoreSchedule {
    const pause = chore.pauseState;
    if (!pause || on <= pause.pauseStartDate) return cancelPause(chore, today);
    if (pause.mode === 'bounded') return pauseChore(chore, { from: pause.pauseStartDate, backOn: on, intent: pause.intent, today, now });
    const base = withoutPause(chore, today);
    if (!base.rrule) return { ...base, pauseState: null };
    const { rrule, exdates } = skipping(chore, base, pause.originalEndCondition, pause.pauseStartDate, on);
    return { rrule, exdates, pauseState: null };
}

/** The first day from `from` that the chore would fall due if it were not paused. */
export function nextDayWithoutPause(chore: PausableChore, from: Day, today: Day): Day | null {
    const next = nextOccurrence({ ...withoutPause(chore, today), startDate: chore.startDate }, dayToDate(from), true);
    return next ? dayKey(next) : null;
}
