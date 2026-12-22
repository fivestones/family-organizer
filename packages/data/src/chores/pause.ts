import { endOf, versionDayFor } from './edits';
import { addDays, dayToDate } from './family-day';
import { dayKey, nextOccurrence, occurrencesBetween } from './occurrences';
import type { Chore, ChorePauseState, ChoreScheduleEndCondition, ChoreVersion, Day } from './types';
import { stretchesOf, stretchOn, type Scheduled } from './versions';

// Pausing a repeating chore, ending it, and starting it again.
//
// A pause with a day to come back on skips each day the chore would have fallen due in between, and names them so that
// undoing it leaves the days a parent skipped by hand. A pause with none stops the chore by being there, until someone
// resumes it. An end is a version of the chore that is due on no day, so what the chore was before it stays.
//
// Every date here is a day key, and every sum is done on days. A pause is a range on the family's calendar, so it
// must not matter which side of UTC the device that saved it was on.

/** What pausing, ending or resuming changes about a chore. */
export type ChoreSchedule = Pick<Chore, 'versions' | 'exdates' | 'pauseState'>;

export interface ChorePauseStatus {
    /** `ends_later` and `pauses_later` have yet to begin; `pause_over` is one whose day to come back on has arrived. */
    kind: 'none' | 'pauses_later' | 'paused' | 'pause_over' | 'ends_later' | 'ended';
    pauseState: ChorePauseState | null;
    /** The first day it is no longer due, for a chore that has ended or will. */
    endsFrom: Day | null;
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

const sorted = (days: readonly Day[]): Day[] => Array.from(new Set(days)).sort();

/** Whether a pause's day to come back on has arrived. */
const isOver = (pause: ChorePauseState, on: Day) => pause.mode === 'bounded' && Boolean(pause.resumeOnDate) && on >= pause.resumeOnDate!;

/** Where a chore's pause, or its end, stands on a day. */
export function pauseStatus(chore: Pick<Chore, 'pauseState' | 'versions'>, on: Day): ChorePauseStatus {
    const pauseState = chore.pauseState ?? null;
    const end = endOf(chore, on);
    const is = (kind: ChorePauseStatus['kind']): ChorePauseStatus => ({ kind, pauseState, endsFrom: end?.from ?? null });
    if (end?.reached) return is('ended');
    if (pauseState && !isOver(pauseState, on)) return is(on < pauseState.pauseStartDate ? 'pauses_later' : 'paused');
    if (end) return is('ends_later');
    return is(pauseState ? 'pause_over' : 'none');
}

/** The rule a chore repeats by on a day, and the version that gave it. */
function repeatOn(chore: Pick<Chore, 'versions'>, day: Day): { from: Day; rrule: string | null } {
    const { rrule } = stretchOn(chore.versions, day).terms;
    const gave = chore.versions.filter((version, index) => index === 0 || (version.from <= day && version.startDate !== undefined)).pop()!;
    return { from: gave.from, rrule };
}

/** The versions with a rule that runs so many times made to run another number. A rule that ends some other way is left alone. */
function runningFor(chore: Pick<Chore, 'versions'>, day: Day, times: number): readonly ChoreVersion[] {
    const { from, rrule } = repeatOn(chore, day);
    if (endConditionOf(rrule).type !== 'count') return chore.versions;
    const rule = [...partsOf(rrule).filter((part) => !isEnd(part)), `COUNT=${Math.max(1, Math.trunc(times))}`].join(';');
    return chore.versions.map((version) => (version.from === from ? { ...version, rrule: rule } : version));
}

/** The chore as it would be with its pause taken away. A pause that is over has had its effect, which stays. */
function withoutPause<T extends Scheduled>(chore: T, today: Day): T {
    const { pauseState } = chore;
    if (!pauseState || isOver(pauseState, today)) return { ...chore, exdates: sorted(chore.exdates), pauseState: null };
    const skippedByPause = new Set(pauseState.generatedExdates ?? []);
    const { originalEndCondition: finish } = pauseState;
    return {
        ...chore,
        versions: pauseState.mode === 'bounded' && finish.type === 'count' ? runningFor(chore, pauseState.pauseStartDate, finish.count) : chore.versions,
        exdates: sorted(chore.exdates.filter((day) => !skippedByPause.has(day))),
        pauseState: null,
    };
}

/** The chore with the days from `from` until the day before `backOn` skipped. A rule that runs so many times gets those times back later. */
function skipping<T extends Scheduled>(chore: T, from: Day, backOn: Day): { chore: T; skipped: Day[] } {
    const skipped = occurrencesBetween(chore, dayToDate(from), dayToDate(addDays(backOn, -1))).map(dayKey);
    const finish = endConditionOf(repeatOn(chore, from).rrule);
    return {
        chore: { ...chore, versions: finish.type === 'count' ? runningFor(chore, from, finish.count + skipped.length) : chore.versions, exdates: sorted([...chore.exdates, ...skipped]) },
        skipped,
    };
}

export interface PauseRequest {
    /** The first day it is paused. */
    from: Day;
    /** The first day it is back, or `null` to stay paused until someone resumes it. */
    backOn: Day | null;
    /** The family's today. */
    today: Day;
    now?: Date;
}

const scheduleOf = ({ versions, exdates, pauseState }: ChoreSchedule): ChoreSchedule => ({ versions, exdates, pauseState });

/** Pauses a repeating chore, or changes the pause it has. A chore that does not repeat, or a pause that would skip nothing, is left unpaused. */
export function pauseChore(chore: Scheduled, { from, backOn, today, now = new Date() }: PauseRequest): ChoreSchedule {
    const base = withoutPause(chore, today);
    const { rrule } = repeatOn(base, from);
    if (!rrule || (backOn && backOn <= from) || !nextOccurrence(base, dayToDate(from), true)) return scheduleOf(base);
    const pause = { pauseStartDate: from, resumeOnDate: backOn, originalEndCondition: endConditionOf(rrule), createdAt: now.toISOString() };
    if (!backOn) return { ...scheduleOf(base), pauseState: { ...pause, mode: 'open-ended', generatedExdates: [] } };
    const { chore: paused, skipped } = skipping(base, from, backOn);
    return { ...scheduleOf(paused), pauseState: { ...pause, mode: 'bounded', generatedExdates: skipped } };
}

/** Takes a pause away as if it had never been. */
export const cancelPause = (chore: Scheduled, today: Day): ChoreSchedule => scheduleOf(withoutPause(chore, today));

/** Brings a paused chore back on a day. The days it was away for stay skipped. */
export function resumeChore(chore: Scheduled, { on, today, now }: { on: Day; today: Day; now?: Date }): ChoreSchedule {
    const pause = chore.pauseState;
    if (!pause || on <= pause.pauseStartDate) return cancelPause(chore, today);
    if (pause.mode === 'bounded') return pauseChore(chore, { from: pause.pauseStartDate, backOn: on, today, now });
    return scheduleOf(skipping(withoutPause(chore, today), pause.pauseStartDate, on).chore);
}

export interface EndRequest {
    /** The last day it is due. */
    lastDay: Day;
    today: Day;
    changedBy: string | null;
    now?: Date;
}

/** A version of a chore that stops or restarts it from a day, among its others. `null` says nothing of its own, so the one before holds. */
function markingEnd(chore: ChoreSchedule, day: Day, isEnded: boolean | null, changedBy: string | null, now: Date): ChoreSchedule {
    const from = versionDayFor(chore, day);
    const held = chore.versions.find((version) => version.from === from);
    const { isEnded: _was, ...rest } = held ?? { from, changedBy, changedAt: '' };
    // The first version leaves nothing out.
    const said = isEnded ?? (from === chore.versions[0]!.from ? false : null);
    const next: ChoreVersion = { ...rest, ...(said !== null && { isEnded: said }), changedBy, changedAt: now.toISOString() };
    return { ...scheduleOf(chore), versions: [...chore.versions.filter((version) => version.from !== from), next].sort((left, right) => (left.from < right.from ? -1 : 1)) };
}

/** Takes away a chore's end, or the end it is going to have, as if it had never been. */
export function cancelEnd(chore: ChoreSchedule, { today, changedBy, now = new Date() }: Omit<EndRequest, 'lastDay'>): ChoreSchedule {
    const end = endOf(chore, today);
    return end ? markingEnd(chore, end.from, null, changedBy, now) : scheduleOf(chore);
}

/** Ends a chore after its last day, or moves the end it has. Everything before stays as it was. */
export function endChore(chore: ChoreSchedule, request: EndRequest): ChoreSchedule {
    return markingEnd(cancelEnd(chore, request), addDays(request.lastDay, 1), true, request.changedBy, request.now ?? new Date());
}

/** Starts an ended chore again on a day. It stays off the days between. */
export function restartChore(chore: ChoreSchedule, { on, today, changedBy, now = new Date() }: { on: Day; today: Day; changedBy: string | null; now?: Date }): ChoreSchedule {
    const end = endOf(chore, today);
    if (!end || on <= end.from) return cancelEnd(chore, { today, changedBy, now });
    return markingEnd(chore, on, false, changedBy, now);
}

/** The first day from `from` that the chore would fall due if it were neither paused nor ended. */
export function nextDayWithoutPause(chore: Scheduled, from: Day, today: Day): Day | null {
    const going = { ...withoutPause(chore, today), versions: stretchesOf(chore.versions).map(({ from: day, terms }) => ({ ...terms, isEnded: false, from: day, changedBy: null, changedAt: '' })) };
    const next = nextOccurrence(going, dayToDate(from), true);
    return next ? dayKey(next) : null;
}
