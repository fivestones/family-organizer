import {
    formatMinuteOfDay,
    formatMinuteRange,
    getDayBoundaryMinute,
    getFamilyDayKey,
    getRoutineMarkerPreset,
    getTimeBucketDefinition,
    normalizeSharedScheduleSettings,
    parseTimeOfDayToMinutes,
    type SharedScheduleSettings,
    type SharedTimeBucketDefinition,
} from '@family-organizer/shared-core';
import { dayToDate } from './family-day';
import { isDone } from './schedule';
import type { Chore, ChoreCompletion, ChoreTiming, RoutineMarkerStatus } from './types';
import { choreStart } from './versions';

// When in the day a chore is due, worked out for one day: the window it is due in, how to say so, and whether it
// is late, due now or still to come.
//
// Times are counted in minutes from the start of the family's day, its day boundary (3 a.m. unless the family has
// chosen otherwise), so a window that runs past midnight is still one window. A window or deadline that ends at the
// minute the next family day starts ends with this one. A named window may not run past that minute; one that
// does ends there (see `fitWindowsToFamilyDay`). A chore timed against a household
// moment or another chore takes that moment's real time once it has happened, and until then the time it usually
// happens, or the fallback the chore gives.

export type TimingMode = ChoreTiming['mode'];
export type TimingSection = 'late' | 'now' | 'upcoming';

export interface ResolvedTiming {
    mode: TimingMode;
    /** The same for every chore timed by the same rule, so they can be grouped. */
    ruleKey: string;
    label: string;
    summary: string;
    /** Where the day list puts it: with its status, or with what is done once its time has passed. */
    sectionKey: TimingSection | 'done';
    sectionLabel: 'Late' | 'Now' | 'Upcoming' | 'Done';
    sectionOrder: number;
    status: TimingSection;
    isActiveNow: boolean;
    /** Minutes from the start of the family's day; `null` where it cannot be known. */
    startOffset: number | null;
    endOffset: number | null;
    /** The minute of the day the chore is timed against, for a chore timed against a time or a moment. */
    anchorMinute: number | null;
}

export interface TimingContext {
    /** The day, at UTC midnight. */
    date: Date;
    now?: Date;
    /** When the household's moments happened. */
    markers?: readonly RoutineMarkerStatus[] | null;
    /** Every chore, for a chore timed against another. */
    chores?: readonly Chore[] | null;
    /** What has been done on the day, for a chore timed against another's completion. */
    completions?: readonly ChoreCompletion[] | null;
    schedule?: SharedScheduleSettings | null;
}

const text = (value: unknown) => String(value || '').trim();

function slug(value: unknown): string {
    return text(value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
}

/** The minute of the day, by this device's clock, that an instant falls at. */
function minuteOf(value: string | null | undefined): number | null {
    if (!text(value)) return null;
    const parsed = new Date(text(value));
    return Number.isNaN(parsed.getTime()) ? null : parsed.getHours() * 60 + parsed.getMinutes();
}

/** A minute of the clock as minutes from the start of the family's day. */
function fromBoundary(minute: number | null, boundary: number): number | null {
    if (minute === null || !Number.isFinite(minute)) return null;
    return minute >= boundary ? minute - boundary : 1440 - boundary + minute;
}

/**
 * A minute of the clock that a window or deadline ends at, as minutes from the start of the family's day. Ending at
 * the minute the next family day starts is ending with this one, at 1440. Read as a start, the same minute is 0.
 */
function endFromBoundary(minute: number | null, boundary: number): number | null {
    const offset = fromBoundary(minute, boundary);
    return offset === 0 ? 1440 : offset;
}

/** Whether a named window lies within one family day. It may end as the next family day starts, but not after. */
export function windowFitsFamilyDay(window: Pick<SharedTimeBucketDefinition, 'startMinute' | 'endMinute'>, boundary: number): boolean {
    const start = fromBoundary(window.startMinute, boundary);
    const end = endFromBoundary(window.endMinute, boundary);
    return start !== null && end !== null && end > start;
}

/**
 * The household's schedule with each named window inside one family day: a window that would run on past the start
 * of the next family day ends there. Only the stock windows can need it, because Settings saves no window that does.
 * The stock "Middle of the night" runs from midnight to 4 a.m., past the stock 3 a.m. start, so a family that has
 * never saved its schedule has it from midnight to 3 a.m.
 */
export function fitWindowsToFamilyDay(schedule: SharedScheduleSettings): SharedScheduleSettings {
    const boundary = getDayBoundaryMinute(schedule);
    if (schedule.timeBuckets.every((window) => windowFitsFamilyDay(window, boundary))) return schedule;
    return {
        ...schedule,
        // A window held as a span of the clock runs past the day's start only when it starts before and ends after it.
        timeBuckets: schedule.timeBuckets.map((window) => (windowFitsFamilyDay(window, boundary) || window.startMinute >= boundary ? window : { ...window, endMinute: boundary })),
    };
}

/** The household's schedule as the day list reads it. */
const scheduleOf = (schedule: SharedScheduleSettings | null | undefined) => fitWindowsToFamilyDay(normalizeSharedScheduleSettings(schedule));

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** The rule a chore's timing follows, the same for every chore timed alike. */
export function timingRuleKey(chore: Pick<Chore, 'id' | 'timing'>): string {
    const timing = chore.timing;
    switch (timing.mode) {
        case 'anytime':
            return 'anytime';
        case 'named_window':
            return `named_window:${slug(timing.windowKey)}`;
        case 'before_time':
        case 'after_time':
            return `${timing.mode}:${text(timing.time)}`;
        case 'between_times':
            return `between_times:${text(timing.startTime)}:${text(timing.endTime)}`;
        case 'before_marker':
        case 'after_marker':
            return `${timing.mode}:${slug(timing.markerKey)}`;
        case 'before_chore':
        case 'after_chore':
            return `${timing.mode}:${text(timing.choreId)}`;
    }
}

/** When the household's moment happened on a day: when it finished, or else when it started. */
function markerMinute(markerKey: string, day: string, markers: TimingContext['markers']): number | null {
    const status = (markers || []).find((entry) => slug(entry.markerKey) === markerKey && entry.day === day);
    return minuteOf(text(status?.completedAt) || text(status?.startedAt) || null);
}

/** When another chore was first done on a day. */
function completionMinute(choreId: string, day: string, completions: TimingContext['completions']): number | null {
    const first = (completions || [])
        .filter((entry) => entry.choreId === choreId && entry.dateDue === day && isDone(entry))
        .sort((left, right) => text(left.completedAt).localeCompare(text(right.completedAt)))[0];
    return minuteOf(first?.completedAt ?? null);
}

type Window = Pick<ResolvedTiming, 'mode' | 'ruleKey' | 'label' | 'summary' | 'startOffset' | 'endOffset' | 'anchorMinute'>;

function windowOf(chore: Pick<Chore, 'id' | 'timing'>, context: TimingContext): Window {
    const schedule = scheduleOf(context.schedule);
    const boundary = getDayBoundaryMinute(schedule);
    const timing = chore.timing;
    const ruleKey = timingRuleKey(chore);
    const day = dayOf(context.date);

    switch (timing.mode) {
        case 'anytime':
            return { mode: 'anytime', ruleKey, label: 'Anytime', summary: 'Anytime', startOffset: 0, endOffset: 1440, anchorMinute: null };

        case 'named_window': {
            const window = getTimeBucketDefinition(slug(timing.windowKey), schedule);
            return {
                mode: 'named_window',
                ruleKey,
                label: window.label,
                summary: `${window.label} • ${formatMinuteRange(window.startMinute, window.endMinute)}`,
                startOffset: fromBoundary(window.startMinute, boundary),
                endOffset: endFromBoundary(window.endMinute, boundary),
                anchorMinute: null,
            };
        }

        case 'before_time':
        case 'after_time': {
            const minute = parseTimeOfDayToMinutes(timing.time);
            const before = timing.mode === 'before_time';
            const label = `${before ? 'Before' : 'After'} ${formatMinuteOfDay(minute)}`;
            return {
                mode: timing.mode,
                ruleKey,
                label,
                summary: before ? `${label} • ${formatMinuteRange(boundary, minute ?? boundary)}` : `${label} • ${formatMinuteOfDay(minute)}-${formatMinuteOfDay(boundary)}`,
                startOffset: before ? 0 : fromBoundary(minute, boundary),
                endOffset: before ? endFromBoundary(minute, boundary) : 1440,
                anchorMinute: minute,
            };
        }

        case 'between_times': {
            const start = parseTimeOfDayToMinutes(timing.startTime);
            const end = parseTimeOfDayToMinutes(timing.endTime);
            const known = start !== null && end !== null;
            return {
                mode: 'between_times',
                ruleKey,
                label: known ? formatMinuteRange(start, end) : 'Custom time',
                summary: known ? formatMinuteRange(start, end) : 'Custom time range',
                startOffset: fromBoundary(start, boundary),
                endOffset: endFromBoundary(end, boundary),
                anchorMinute: null,
            };
        }

        case 'before_marker':
        case 'after_marker': {
            const before = timing.mode === 'before_marker';
            const fallback = text(timing.fallbackTime);
            const marker = getRoutineMarkerPreset(timing.markerKey, schedule);
            const happened = marker ? markerMinute(marker.key, day, context.markers) : null;
            const anchorMinute = happened ?? parseTimeOfDayToMinutes(fallback || marker?.defaultTime || null);
            const label = `${before ? 'Before' : 'After'} ${marker?.label || 'marker'}`;
            const at = anchorMinute !== null ? formatMinuteOfDay(anchorMinute) : 'the marker time';
            const unlessMarked = fallback || marker?.defaultTime ? ' if it is not marked' : '';
            return {
                mode: timing.mode,
                ruleKey,
                label,
                summary: before ? `${label} • through ${at}${unlessMarked}` : `${label} • from ${at}${unlessMarked}`,
                startOffset: before ? 0 : fromBoundary(anchorMinute, boundary),
                endOffset: before ? fromBoundary(anchorMinute, boundary) : 1440,
                anchorMinute,
            };
        }

        case 'before_chore':
        case 'after_chore': {
            const before = timing.mode === 'before_chore';
            const fallback = text(timing.fallbackTime);
            const sourceId = text(timing.choreId);
            const sourceTitle = text((context.chores || []).find((candidate) => candidate.id === sourceId)?.title) || 'linked chore';
            const happened = sourceId ? completionMinute(sourceId, day, context.completions) : null;
            const anchorMinute = happened ?? parseTimeOfDayToMinutes(fallback || null);
            const label = `${before ? 'Before' : 'After'} ${sourceTitle}`;
            const at = anchorMinute !== null ? formatMinuteOfDay(anchorMinute) : 'the linked chore';
            const unlessDone = fallback ? ' if it is not completed' : '';
            return {
                mode: timing.mode,
                ruleKey,
                label,
                summary: before ? `${label} • through ${at}${unlessDone}` : `${label} • from ${at}${unlessDone}`,
                startOffset: before ? 0 : fromBoundary(anchorMinute, boundary),
                endOffset: before ? fromBoundary(anchorMinute, boundary) : 1440,
                anchorMinute,
            };
        }
    }
}

const NOON_MINUTE = 12 * 60;

/**
 * Which chores belong to the morning: due by noon, or timed against something that is. One with no time of its own does
 * not. A chore timed against another goes with that one.
 */
export function morningChores(chores: readonly Pick<Chore, 'id' | 'timing'>[], household?: SharedScheduleSettings | null): Set<string> {
    const schedule = scheduleOf(household);
    const boundary = getDayBoundaryMinute(schedule);
    const byNoon = (minute: number | null, offset: (minute: number | null, boundary: number) => number | null) => {
        const at = offset(minute, boundary);
        return at !== null && at <= fromBoundary(NOON_MINUTE, boundary)!;
    };
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    const isMorning = ({ timing }: Pick<Chore, 'timing'>, asked: readonly string[]): boolean => {
        switch (timing.mode) {
            case 'anytime':
            case 'after_time':
                return false;
            case 'named_window':
                return byNoon(getTimeBucketDefinition(slug(timing.windowKey), schedule).endMinute, endFromBoundary);
            case 'before_time':
                return byNoon(parseTimeOfDayToMinutes(timing.time), endFromBoundary);
            case 'between_times':
                return byNoon(parseTimeOfDayToMinutes(timing.endTime), endFromBoundary);
            case 'before_marker':
            case 'after_marker':
                return byNoon(parseTimeOfDayToMinutes(text(timing.fallbackTime) || getRoutineMarkerPreset(timing.markerKey, schedule)?.defaultTime || null), fromBoundary);
            case 'before_chore':
            case 'after_chore': {
                const other = byId.get(text(timing.choreId));
                if (other && !asked.includes(other.id)) return isMorning(other, [...asked, other.id]);
                return byNoon(parseTimeOfDayToMinutes(text(timing.fallbackTime) || null), fromBoundary);
            }
        }
    };
    return new Set(chores.filter((chore) => isMorning(chore, [chore.id])).map((chore) => chore.id));
}

/** How a chore's timing reads, worked out for its start day. */
export function timingSummary(chore: Chore, schedule?: SharedScheduleSettings | null): string {
    return windowOf(chore, { date: dayToDate(choreStart(chore)), schedule, chores: [chore] }).summary;
}

/** A chore's timing on a day, and whether, at `now`, it is late, due now or still to come. */
export function resolveTiming(chore: Pick<Chore, 'id' | 'timing'>, context: TimingContext): ResolvedTiming {
    const schedule = scheduleOf(context.schedule);
    const now = context.now || new Date();
    const today = getFamilyDayKey(now, schedule);
    const day = dayOf(context.date);
    const nowOffset = fromBoundary(now.getHours() * 60 + now.getMinutes(), getDayBoundaryMinute(schedule)) ?? 0;
    const window = windowOf(chore, context);

    let status: TimingSection;
    if (day < today) status = 'late';
    else if (day > today) status = 'upcoming';
    else if (window.mode === 'anytime') status = 'now';
    else if (window.startOffset !== null && nowOffset < window.startOffset) status = 'upcoming';
    else if (window.endOffset !== null && nowOffset >= window.endOffset) status = 'late';
    else status = 'now';

    return {
        ...window,
        sectionKey: status,
        sectionLabel: status === 'late' ? 'Late' : status === 'now' ? 'Now' : 'Upcoming',
        sectionOrder: status === 'late' ? 0 : status === 'now' ? 1 : 2,
        status,
        isActiveNow: status === 'now',
    };
}

const isBefore = (mode: TimingMode) => mode === 'before_time' || mode === 'before_marker' || mode === 'before_chore';

/** The minute a resolved timing sorts at, where it is known. An anytime chore has none of its own. */
function ownSortMinute(timing: ResolvedTiming): number | null {
    if (timing.mode === 'anytime') return null;
    return isBefore(timing.mode) ? (timing.endOffset ?? timing.anchorMinute ?? null) : (timing.startOffset ?? timing.anchorMinute ?? null);
}

/** The first edge of a named window at or after now, or the end of the day when every window is over. */
function nextWindowEdge(nowOffset: number, schedule: SharedScheduleSettings): number {
    const boundary = getDayBoundaryMinute(schedule);
    const edges = new Set<number>();
    for (const bucket of schedule.timeBuckets) {
        const start = fromBoundary(bucket.startMinute, boundary);
        const end = endFromBoundary(bucket.endMinute, boundary);
        if (start !== null) edges.add(start);
        if (end !== null) edges.add(end);
    }
    for (const edge of Array.from(edges).sort((a, b) => a - b)) if (edge >= nowOffset) return edge;
    return 1440;
}

/** Follows a chore timed against another, and that against another, to the first with a window of its own. */
function chainWindow(chore: Pick<Chore, 'id' | 'timing'>, every: readonly Chore[], context: TimingContext, seen: Set<string>): { startOffset: number; endOffset: number } | null {
    const timing = chore.timing;
    const sourceId = timing.mode === 'before_chore' || timing.mode === 'after_chore' ? text(timing.choreId) : '';
    if (!sourceId || seen.has(sourceId)) return null;
    seen.add(sourceId);
    const source = every.find((candidate) => candidate.id === sourceId);
    if (!source) return null;
    const mode = source.timing.mode;
    if (mode === 'before_chore' || mode === 'after_chore') return chainWindow(source, every, context, seen);
    if (mode === 'anytime') return null;
    const window = windowOf(source, context);
    return window.startOffset !== null && window.endOffset !== null ? { startOffset: window.startOffset, endOffset: window.endOffset } : null;
}

/**
 * The day's chores in the order the day list shows them: late, then due now, then still to come; within each by
 * when they are due; then by the family's order, then by title.
 *
 * A chore timed against another chore that has not happened yet, with no fallback, sorts just before or just after
 * the window the chain leads to, or at the very start or end of the day where there is none. An anytime chore sorts
 * at the next window edge after now, so it appears in the gap the day is in rather than always last.
 *
 * With `done`, a chore whose time has passed but is done comes last, in a section of its own: nothing done is late.
 */
export function sortForDay<T extends Pick<Chore, 'id' | 'title' | 'timing' | 'sortOrder'>>(
    chores: readonly T[],
    context: TimingContext,
    done?: (chore: T) => boolean
): Array<{ chore: T; timing: ResolvedTiming }> {
    const items = chores.map((chore) => {
        const timing = resolveTiming(chore, context);
        const settled = timing.status === 'late' && done?.(chore);
        return { chore, timing: settled ? { ...timing, sectionKey: 'done' as const, sectionLabel: 'Done' as const, sectionOrder: 3 } : timing };
    });
    const schedule = scheduleOf(context.schedule);
    const now = context.now || new Date();
    const nowOffset = fromBoundary(now.getHours() * 60 + now.getMinutes(), getDayBoundaryMinute(schedule)) ?? 0;
    const every = (context.chores ?? (chores as unknown as readonly Chore[])) as readonly Chore[];

    const sortMinute = new Map<string, number>();
    for (const { chore, timing } of items) {
        const own = ownSortMinute(timing);
        if (own !== null) sortMinute.set(chore.id, own);
        else if (timing.mode === 'anytime') sortMinute.set(chore.id, nextWindowEdge(nowOffset, schedule));
        else {
            const before = timing.mode === 'before_chore';
            const window = chainWindow(chore, every, context, new Set([chore.id]));
            sortMinute.set(chore.id, window ? (before ? window.startOffset : window.endOffset) : before ? 0 : 1440);
        }
    }

    const place = (value: number) => (Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER);
    return items.sort((left, right) => {
        if (left.timing.sectionOrder !== right.timing.sectionOrder) return left.timing.sectionOrder - right.timing.sectionOrder;
        const leftMinute = sortMinute.get(left.chore.id) ?? 0;
        const rightMinute = sortMinute.get(right.chore.id) ?? 0;
        if (leftMinute !== rightMinute) return leftMinute - rightMinute;
        const leftOrder = place(left.chore.sortOrder);
        const rightOrder = place(right.chore.sortOrder);
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
        return text(left.chore.title).localeCompare(text(right.chore.title), undefined, { sensitivity: 'base' });
    });
}

/** The place after every chore in the family's order. */
export function nextSortOrder(chores: readonly Pick<Chore, 'sortOrder'>[]): number {
    return chores.reduce((highest, chore) => (Number.isFinite(chore.sortOrder) ? Math.max(highest, chore.sortOrder) : highest), -1) + 1;
}

/** Whether timing one chore against another would make a loop, each waiting on the other. */
export function wouldCreateTimingCycle(choreId: string, sourceChoreId: string, chores: readonly Pick<Chore, 'id' | 'timing'>[]): boolean {
    if (!text(choreId) || !text(sourceChoreId)) return false;
    if (choreId === sourceChoreId) return true;
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    const seen = new Set<string>();
    let cursor = sourceChoreId;
    while (cursor) {
        if (cursor === choreId) return true;
        if (seen.has(cursor)) return false;
        seen.add(cursor);
        const timing = byId.get(cursor)?.timing;
        if (!timing || (timing.mode !== 'before_chore' && timing.mode !== 'after_chore')) return false;
        cursor = text(timing.choreId);
    }
    return false;
}
