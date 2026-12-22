import { getDayBoundaryMinute, getRoutineMarkerPreset, type CountdownSettings, type SharedScheduleSettings } from '@family-organizer/shared-core';
import { dayKey } from './occurrences';
import { assigneesOn, isDone } from './schedule';
import { resolveTiming, type TimingContext, type TimingMode } from './timing';
import type { Chore, ChoreCompletion, ChoreTiming, RoutineMarkerStatus } from './types';
import { termsOn } from './versions';

// The countdown's plan for a day: when each person should start each timed chore so that everything is done in
// time. It is the yardstick the countdown measures ahead and behind by, never the clock that drives it
// (docs/countdown-redesign.md).
//
// A chore due before something is packed as late as its deadline allows, the latest first, each just before the
// one after it. A chore due after something starts once that has happened and its delay has passed, each after the
// one before it. A chore done together starts at the same moment for everyone in it. When a chore is finished
// during its countdown, the one stacked after it moves to start then.

/** A chore as the plan needs it on one day. */
export interface CountdownChore {
    id: string;
    title: string;
    estimatedDurationSecs: number | null;
    /** Its XP, which stands in for a duration, a minute each, when it has none. */
    weight: number | null;
    sortOrder: number | null;
    isJoint: boolean;
    /** Who it is for on the day. */
    assigneeIds: readonly string[];
    timing: ChoreTiming;
    /** When everyone had done it, or `null`. */
    completedAt: string | null;
    /** When each person did it, by who. */
    memberCompletions: Readonly<Record<string, string>>;
}

export interface CountdownPlanInput {
    chores: readonly CountdownChore[];
    markers: readonly RoutineMarkerStatus[];
    /** Every chore, for a chore timed against another. */
    allChores: readonly Chore[];
    /** The day's completions, for a chore timed against another's. */
    completions: readonly ChoreCompletion[];
    countdownSettings: CountdownSettings;
    schedule: SharedScheduleSettings;
    now: Date;
    /** The family day, at UTC midnight. */
    date: Date;
}

export type CountdownSlotState = 'upcoming' | 'active' | 'overdue_active' | 'completed';

export interface CountdownSlot {
    choreId: string;
    choreTitle: string;
    personId: string;
    /** When its countdown starts, after any move made by the chore before it being finished early or late. */
    countdownStartMs: number;
    countdownEndMs: number;
    /** When it was planned to start had everything run on time; how far ahead or behind is measured from it. */
    targetStartMs: number;
    targetEndMs: number;
    durationSecs: number;
    state: CountdownSlotState;
    isJoint: boolean;
    /** Everyone doing it, for a chore done together. */
    jointParticipantIds: string[];
    /** The deadline it is packed against, in minutes from the start of the family's day. */
    deadlineOffset: number | null;
    /** The same deadline as a moment. */
    deadlineMs: number | null;
    scheduleType: 'deadline' | 'start';
}

export interface CountdownWarning {
    personId: string;
    message: string;
    severity: 'info' | 'warning' | 'error';
}

export interface PersonCountdownTimeline {
    personId: string;
    slots: CountdownSlot[];
    warnings: CountdownWarning[];
}

export interface CountdownPlan {
    /** By person. */
    timelines: Record<string, PersonCountdownTimeline>;
}

/**
 * The chores due on `date` (the family day, at UTC midnight), as the countdown needs them. Every timing is kept:
 * an anytime or untimed chore is a step the countdown runs, though the plan has no place for it. A chore up for
 * grabs that someone has done is off everyone else's plate for the day.
 */
export function countdownChoresOn(chores: readonly Chore[], completions: readonly ChoreCompletion[], date: Date, now: Date = new Date()): CountdownChore[] {
    const day = dayKey(date);
    const result: CountdownChore[] = [];
    for (const chore of chores) {
        const assigned = assigneesOn(chore, date);
        if (assigned.length === 0) continue;

        const memberCompletions: Record<string, string> = {};
        for (const completion of completions) {
            if (completion.choreId !== chore.id || completion.dateDue !== day || !isDone(completion)) continue;
            memberCompletions[completion.completedBy] = completion.completedAt ?? now.toISOString();
        }

        const terms = termsOn(chore, day);
        const claimedBy = terms.isUpForGrabs ? Object.keys(memberCompletions) : [];
        result.push({
            id: chore.id,
            title: chore.title,
            estimatedDurationSecs: chore.estimatedDurationSecs,
            weight: terms.weight,
            sortOrder: chore.sortOrder,
            isJoint: terms.isJoint,
            assigneeIds: claimedBy.length > 0 ? claimedBy : assigned,
            timing: chore.timing,
            completedAt: null,
            memberCompletions,
        });
    }
    return result;
}

/**
 * A moment, from minutes since the start of the family's day on `date` (the calendar day, at UTC midnight). Minutes
 * are read off the clock on the wall, so half past seven is half past seven on the day the clocks change too.
 */
export function offsetToTimestampMs(offsetMinutes: number, date: Date, schedule: SharedScheduleSettings): number {
    const minutes = getDayBoundaryMinute(schedule) + offsetMinutes;
    const whole = Math.floor(minutes);
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, whole).getTime() + (minutes - whole) * 60_000;
}

export function timestampMsToOffset(timestampMs: number, date: Date, schedule: SharedScheduleSettings): number {
    const at = new Date(timestampMs);
    const days = (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) - date.getTime()) / 86_400_000;
    const minute = at.getHours() * 60 + at.getMinutes() + (at.getSeconds() * 1000 + at.getMilliseconds()) / 60_000;
    return days * 1440 + minute - getDayBoundaryMinute(schedule);
}

/** A chore's own time: its estimated duration, else a minute per XP. `null` means it is untimed. */
export function countdownDurationSecs(chore: Pick<CountdownChore, 'estimatedDurationSecs' | 'weight'>): number | null {
    if (chore.estimatedDurationSecs !== null && chore.estimatedDurationSecs > 0) return chore.estimatedDurationSecs;
    if (chore.weight !== null && chore.weight > 0) return chore.weight * 60;
    return null;
}

/** The chore a chore is timed against, if it is. */
export function anchorChoreId(timing: ChoreTiming): string | null {
    return timing.mode === 'before_chore' || timing.mode === 'after_chore' ? timing.choreId || null : null;
}

/** Timings with a deadline the plan packs against. */
export const COUNTDOWN_DEADLINE_MODES: ReadonlySet<TimingMode> = new Set<TimingMode>(['before_time', 'before_marker', 'before_chore', 'named_window', 'between_times']);
const START_MODES: ReadonlySet<TimingMode> = new Set<TimingMode>(['after_time', 'after_marker', 'after_chore']);

interface Resolved {
    chore: CountdownChore;
    durationSecs: number;
    mode: TimingMode;
    deadlineOffset: number | null;
    startAnchorOffset: number | null;
    scheduleType: 'deadline' | 'start';
}

export function countdownTimingContext(input: CountdownPlanInput): TimingContext {
    return { date: input.date, now: input.now, markers: input.markers, chores: input.allChores, completions: input.completions, schedule: input.schedule };
}

function resolveChores(input: CountdownPlanInput): Resolved[] {
    const context = countdownTimingContext(input);
    const resolved: Resolved[] = [];
    for (const chore of input.chores) {
        if (chore.completedAt !== null) continue;
        const durationSecs = countdownDurationSecs(chore);
        if (durationSecs === null || durationSecs <= 0) continue;
        const mode = chore.timing.mode;
        // An anytime chore has no deadline and no start, so the plan has no place for it; the countdown still runs it.
        if (mode === 'anytime') continue;
        const timing = resolveTiming({ id: chore.id, timing: chore.timing }, context);
        if (COUNTDOWN_DEADLINE_MODES.has(mode)) {
            if (timing.endOffset === null) continue;
            resolved.push({ chore, durationSecs, mode, deadlineOffset: timing.endOffset, startAnchorOffset: timing.startOffset, scheduleType: 'deadline' });
        } else if (START_MODES.has(mode)) {
            if (timing.startOffset === null) continue;
            resolved.push({ chore, durationSecs, mode, deadlineOffset: timing.endOffset, startAnchorOffset: timing.startOffset, scheduleType: 'start' });
        }
    }
    return resolved;
}

interface Placed {
    choreId: string;
    choreTitle: string;
    personId: string;
    startMs: number;
    endMs: number;
    targetStartMs: number;
    targetEndMs: number;
    durationSecs: number;
    isJoint: boolean;
    jointParticipantIds: string[];
    deadlineOffset: number | null;
    scheduleType: 'deadline' | 'start';
    anchorChoreId: string | null;
}

function placed(chore: Resolved, personId: string, startMs: number, endMs: number): Placed {
    return {
        choreId: chore.chore.id,
        choreTitle: chore.chore.title,
        personId,
        startMs,
        endMs,
        targetStartMs: startMs,
        targetEndMs: endMs,
        durationSecs: chore.durationSecs,
        isJoint: chore.chore.isJoint,
        jointParticipantIds: chore.chore.isJoint ? [...chore.chore.assigneeIds] : [],
        deadlineOffset: chore.deadlineOffset,
        scheduleType: chore.scheduleType,
        anchorChoreId: anchorChoreId(chore.chore.timing),
    };
}

/** Packs right to left from each deadline: the earliest deadline first, and of equal deadlines the latest in the family's order nearest it. */
function packDeadlines(chores: Resolved[], personId: string, input: CountdownPlanInput): Placed[] {
    const due = chores
        .filter((chore) => chore.scheduleType === 'deadline')
        .sort((a, b) => {
            const da = a.deadlineOffset ?? Infinity;
            const db = b.deadlineOffset ?? Infinity;
            if (da !== db) return da - db;
            const sa = a.chore.sortOrder ?? Number.MAX_SAFE_INTEGER;
            const sb = b.chore.sortOrder ?? Number.MAX_SAFE_INTEGER;
            if (sa !== sb) return sb - sa;
            return (b.chore.title || '').localeCompare(a.chore.title || '');
        });
    const bufferMs = input.countdownSettings.stackBufferSecs * 1000;
    const slots: Placed[] = [];
    for (const chore of due) {
        // Moved earlier only by a slot it would really overlap: a chore with a later deadline is not forced before
        // one that sits in a different part of the day.
        let endMs = offsetToTimestampMs(chore.deadlineOffset ?? 0, input.date, input.schedule);
        let moved = true;
        while (moved) {
            moved = false;
            const startMs = endMs - chore.durationSecs * 1000;
            for (const existing of slots) {
                if (existing.startMs < endMs && existing.endMs > startMs) {
                    endMs = existing.startMs - bufferMs;
                    moved = true;
                    break;
                }
            }
        }
        slots.push(placed(chore, personId, endMs - chore.durationSecs * 1000, endMs));
    }
    return slots.sort((a, b) => a.startMs - b.startMs);
}

/** The pause after a household moment before a chore due after it starts: the family's setting for that moment, the moment's own, or the usual. */
function afterDelaySecs(chore: Resolved, input: CountdownPlanInput): number {
    const timing = chore.chore.timing;
    if (timing.mode === 'after_marker' && timing.markerKey) {
        const override = input.countdownSettings.perMarkerAfterDelaySecs?.[timing.markerKey];
        if (override !== undefined && override !== null) return override;
        const preset = getRoutineMarkerPreset(timing.markerKey, input.schedule);
        if (preset?.afterDelaySecs !== undefined && preset.afterDelaySecs !== null) return preset.afterDelaySecs;
    }
    return input.countdownSettings.afterAnchorDefaultDelaySecs;
}

/** Packs left to right from each start: the earliest start first, then the family's order, then title. */
function packStarts(chores: Resolved[], personId: string, input: CountdownPlanInput): Placed[] {
    const due = chores
        .filter((chore) => chore.scheduleType === 'start')
        .sort((a, b) => {
            const sa = a.startAnchorOffset ?? -Infinity;
            const sb = b.startAnchorOffset ?? -Infinity;
            if (sa !== sb) return sa - sb;
            const oa = a.chore.sortOrder ?? Number.MAX_SAFE_INTEGER;
            const ob = b.chore.sortOrder ?? Number.MAX_SAFE_INTEGER;
            if (oa !== ob) return oa - ob;
            return (a.chore.title || '').localeCompare(b.chore.title || '');
        });
    const bufferMs = input.countdownSettings.stackBufferSecs * 1000;
    const byId = new Map(input.chores.map((chore) => [chore.id, chore]));
    const slots: Placed[] = [];
    for (const chore of due) {
        // After another chore that this person has done: from the moment they did it, to the second.
        const anchorId = anchorChoreId(chore.chore.timing);
        const anchorDone = anchorId ? byId.get(anchorId)?.memberCompletions[personId] : undefined;
        const anchorMs =
            anchorDone && chore.mode === 'after_chore' ? new Date(anchorDone).getTime() : offsetToTimestampMs(chore.startAnchorOffset ?? 0, input.date, input.schedule);
        let startMs = anchorMs + afterDelaySecs(chore, input) * 1000;
        for (const existing of slots) {
            // A slot placed from its anchor's completion is tied to that moment, not to what is left of the anchor's slot.
            if (anchorDone && existing.choreId === anchorId) continue;
            if (startMs < existing.targetEndMs + bufferMs) startMs = existing.targetEndMs + bufferMs;
        }
        slots.push(placed(chore, personId, startMs, startMs + chore.durationSecs * 1000));
    }
    return slots;
}

/** Everyone in a chore done together starts it when the earliest of them would, and what each has before it moves earlier to fit. */
function alignJointChores(timelines: Map<string, Placed[]>, bufferSecs: number): void {
    for (let pass = 0; pass < 10; pass++) {
        let changed = false;
        const joint = new Set<string>();
        for (const slots of Array.from(timelines.values())) for (const slot of slots) if (slot.isJoint) joint.add(slot.choreId);

        for (const choreId of Array.from(joint)) {
            let earliest = Infinity;
            const found: Array<{ personId: string; slot: Placed; index: number }> = [];
            for (const [personId, slots] of Array.from(timelines)) {
                slots.forEach((slot, index) => {
                    if (slot.choreId !== choreId) return;
                    found.push({ personId, slot, index });
                    earliest = Math.min(earliest, slot.startMs);
                });
            }
            if (found.length <= 1) continue;

            for (const { personId, slot, index } of found) {
                if (slot.startMs === earliest) continue;
                const slots = timelines.get(personId);
                if (!slots) continue;
                const end = earliest + slot.durationSecs * 1000;
                slots[index] = { ...slot, startMs: earliest, endMs: end, targetStartMs: earliest, targetEndMs: end };
                for (let i = index - 1; i >= 0; i--) {
                    const previous = slots[i];
                    const following = slots[i + 1];
                    if (!previous || !following) continue;
                    const requiredEnd = following.startMs - bufferSecs * 1000;
                    if (previous.endMs > requiredEnd) {
                        const start = requiredEnd - previous.durationSecs * 1000;
                        slots[i] = { ...previous, endMs: requiredEnd, startMs: start, targetStartMs: start, targetEndMs: requiredEnd };
                        changed = true;
                    }
                }
                changed = true;
            }
        }
        if (!changed) break;
    }
}

function slotState(slot: Placed, nowMs: number): CountdownSlotState {
    if (nowMs < slot.startMs) return 'upcoming';
    if (nowMs < slot.endMs) return 'active';
    return 'overdue_active';
}

/**
 * When a chore in a stack is finished during or after its countdown, the next starts then, after the buffer. Two
 * slots are stacked when the packer put them tight together, or when the second is timed after the first. The
 * planned times are left alone: they are what ahead and behind are measured from.
 */
function chainCompletions(slots: Placed[], chores: readonly CountdownChore[], personId: string, bufferSecs: number): void {
    slots.sort((a, b) => a.targetStartMs - b.targetStartMs);
    const bufferMs = bufferSecs * 1000;
    const byId = new Map(chores.map((chore) => [chore.id, chore]));
    for (let i = 0; i < slots.length - 1; i++) {
        const slot = slots[i];
        const next = slots[i + 1];
        if (!slot || !next) continue;
        if (slot.targetEndMs + bufferMs !== next.targetStartMs && next.anchorChoreId !== slot.choreId) continue;
        // Done before its countdown began, from the chore list say, the next is already placed from that moment.
        const done = byId.get(slot.choreId)?.memberCompletions[personId];
        if (!done) continue;
        const doneMs = new Date(done).getTime();
        if (doneMs >= slot.startMs) {
            next.startMs = doneMs + bufferMs;
            next.endMs = next.startMs + next.durationSecs * 1000;
        }
    }
}

function warningsFor(slots: Placed[], personId: string, date: Date, schedule: SharedScheduleSettings): CountdownWarning[] {
    const dayStartMs = offsetToTimestampMs(0, date, schedule);
    const early = slots.find((slot) => slot.startMs < dayStartMs);
    return early
        ? [{ personId, message: `"${early.choreTitle}" is scheduled to start before the family day begins. There may not be enough time for all chores.`, severity: 'warning' }]
        : [];
}

export function planCountdowns(input: CountdownPlanInput): CountdownPlan {
    const nowMs = input.now.getTime();
    const bufferSecs = input.countdownSettings.stackBufferSecs;
    const byPerson = new Map<string, Resolved[]>();
    for (const chore of resolveChores(input)) {
        for (const personId of chore.chore.assigneeIds) {
            const list = byPerson.get(personId) ?? [];
            list.push(chore);
            byPerson.set(personId, list);
        }
    }

    // Each person is packed alone. A deadline slot and a start slot may overlap: the plan says where things were
    // meant to be, and the countdown turns an overlap into a forecast.
    const timelines = new Map<string, Placed[]>();
    for (const [personId, chores] of Array.from(byPerson)) {
        timelines.set(personId, [...packDeadlines(chores, personId, input), ...packStarts(chores, personId, input)].sort((a, b) => a.startMs - b.startMs));
    }
    alignJointChores(timelines, bufferSecs);

    const byId = new Map(input.chores.map((chore) => [chore.id, chore]));
    const plan: CountdownPlan = { timelines: {} };
    for (const [personId, placedSlots] of Array.from(timelines)) {
        chainCompletions(placedSlots, input.chores, personId, bufferSecs);
        const slots: CountdownSlot[] = placedSlots.map((slot) => ({
            choreId: slot.choreId,
            choreTitle: slot.choreTitle,
            personId: slot.personId,
            countdownStartMs: slot.startMs,
            countdownEndMs: slot.endMs,
            targetStartMs: slot.targetStartMs,
            targetEndMs: slot.targetEndMs,
            durationSecs: slot.durationSecs,
            state: byId.get(slot.choreId)?.memberCompletions[personId] ? 'completed' : slotState(slot, nowMs),
            isJoint: slot.isJoint,
            jointParticipantIds: slot.jointParticipantIds,
            deadlineOffset: slot.deadlineOffset,
            deadlineMs: slot.scheduleType === 'deadline' && slot.deadlineOffset !== null ? offsetToTimestampMs(slot.deadlineOffset, input.date, input.schedule) : null,
            scheduleType: slot.scheduleType,
        }));
        plan.timelines[personId] = { personId, slots, warnings: warningsFor(placedSlots, personId, input.date, input.schedule) };
    }
    return plan;
}
