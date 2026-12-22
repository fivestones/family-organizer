import { allowanceRule } from './allowance';
import { addDays, dateToDay, dayToDate, daysBetween, formatDay } from './family-day';
import type { BasePart } from './settlement';
import type { Day } from './types';

// When each member is paid, and how much. The family has one payday; a member follows it unless they have a schedule
// of their own. A member's terms say what base allowance they get for a whole period, in what unit, if any: a child
// with none is paid only the fixed rewards they win. Both the payday and each member's terms are kept as every
// version they have had, each from a first day, and for any day the highest version whose first day has come is the
// one that applies. A change made for days already past therefore applies to them, and a period it changes that was
// settled already is put right with a correction.
//
// Shared by the device and the server: what one shows as owed is what the other pays.

/** When periods end and the next begins: by a recurrence rule counted from a first day, and paid some days after. */
export interface AllowanceSchedule {
    rrule: string;
    /** The first day of a cycle, which the rule counts from. */
    startDate: Day;
    /** How many days after a period's last day it can be paid. */
    delayDays: number;
}

/** A version of the family's payday. */
export interface Payday extends AllowanceSchedule {
    id: string;
    version: number;
    /** The first day of work it covers. */
    effectiveFrom: Day;
    createdAt: string;
    createdBy: string | null;
}

/** A version of a member's allowance terms. */
export interface AllowanceTerms {
    id: string;
    memberId: string;
    version: number;
    effectiveFrom: Day;
    /** For a whole period, in `unit`. `null`: rewards only. */
    amount: number | null;
    unit: string | null;
    /** Their own schedule. `null`: the family payday. */
    schedule: AllowanceSchedule | null;
    createdAt: string;
    createdBy: string | null;
}

/** The version that applies on a day: the highest whose first day has come. */
export function versionOn<T extends { version: number; effectiveFrom: Day }>(versions: readonly T[], day: Day): T | null {
    let found: T | null = null;
    for (const version of versions) {
        if (version.effectiveFrom <= day && (!found || version.version > found.version)) found = version;
    }
    return found;
}

/** The schedule a member is paid on, on a day, and whose it is. `null`: none, so no period covers the day. */
export function scheduleOn(
    day: Day,
    paydays: readonly Payday[],
    terms: readonly AllowanceTerms[]
): { schedule: AllowanceSchedule; source: 'family' | 'own' } | null {
    const own = versionOn(terms, day)?.schedule;
    if (own) return { schedule: own, source: 'own' };
    const payday = versionOn(paydays, day);
    return payday ? { schedule: { rrule: payday.rrule, startDate: payday.startDate, delayDays: payday.delayDays }, source: 'family' } : null;
}

/**
 * A rule's parts in one order and spelling. The schedule form writes a rule back in its own words, "every 1 month" for
 * "every month", and a raise saved from it must not look like a new schedule, which would cut the period in two.
 */
const ruleParts = (rrule: string) =>
    rrule
        .trim()
        .toUpperCase()
        .replace(/^RRULE:/, '')
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part && part !== 'INTERVAL=1')
        .map((part) => {
            const [name, values = ''] = part.split('=');
            return `${name}=${values.split(',').sort().join(',')}`;
        })
        .sort()
        .join(';');

const sameSchedule = (left: AllowanceSchedule, right: AllowanceSchedule) =>
    ruleParts(left.rrule) === ruleParts(right.rrule) && left.startDate === right.startDate && left.delayDays === right.delayDays;

/** A period a member is owed for, by their schedule, not yet settled. */
export interface ScheduledPeriod {
    memberId: string;
    periodStart: Day;
    periodEnd: Day;
    /** The first family day it can be paid. */
    payableOn: Day;
    state: 'running' | 'waiting' | 'due';
    schedule: AllowanceSchedule;
    source: 'family' | 'own';
    /** Its days by the terms in force on them, which say its base: see `baseOf`. */
    baseParts: BasePart[];
    /** How much of a whole cycle it is: 1, or less where a schedule changed part way through a cycle. */
    fraction: number;
    /**
     * Why a parent must look at it before it is paid: `partial`, a part of a cycle at a change of schedule;
     * `clipped`, what is left of a cycle that a period settled under an earlier schedule overlapped.
     */
    review: 'partial' | 'clipped' | null;
}

/** The days a cycle of a schedule runs, the one a day falls in: from the payday on or before it to the next. */
export function cycleAround(schedule: AllowanceSchedule, day: Day): { start: Day; end: Day } | null {
    const rule = allowanceRule(schedule.rrule, schedule.startDate);
    if (!rule) return null;
    try {
        const at = dayToDate(day);
        const next = rule.after(at, false);
        let previous = rule.before(at, true);
        if (!previous) {
            // Before the rule's first payday: a cycle as long as its first.
            const first = rule.after(dayToDate(addDays(schedule.startDate, -1)), false);
            const second = first ? rule.after(first, false) : null;
            if (!first || !second) return null;
            const length = daysBetween(dateToDay(first), dateToDay(second));
            const end = addDays(dateToDay(first), -1);
            return { start: addDays(end, 1 - length), end };
        }
        if (!next) return null;
        return { start: dateToDay(previous), end: addDays(dateToDay(next), -1) };
    } catch {
        return null;
    }
}

/** How much of the cycle it falls in a run of days is: 1 for a whole cycle, or one it cannot be measured against. */
export function cycleFraction(schedule: AllowanceSchedule, start: Day, end: Day): number {
    const cycle = cycleAround(schedule, start);
    if (!cycle) return 1;
    const length = daysBetween(cycle.start, cycle.end) + 1;
    return Math.min(1, (daysBetween(start, end) + 1) / length);
}

interface Segment {
    start: Day;
    /** Inclusive; `null` while it lasts. */
    end: Day | null;
    schedule: AllowanceSchedule;
    source: 'family' | 'own';
}

/** The runs of days a member keeps one schedule over, from the first day any applies. */
function segmentsOf(paydays: readonly Payday[], terms: readonly AllowanceTerms[]): Segment[] {
    const changes = Array.from(new Set([...paydays.map((payday) => payday.effectiveFrom), ...terms.map((version) => version.effectiveFrom)])).sort();
    const segments: Segment[] = [];
    for (const start of changes) {
        const found = scheduleOn(start, paydays, terms);
        const last = segments[segments.length - 1];
        if (last && last.end === null) {
            // A change of something else, such as the base, leaves the periods as they were.
            if (found && sameSchedule(last.schedule, found.schedule)) {
                last.source = found.source;
                continue;
            }
            last.end = addDays(start, -1);
        }
        // Days before a schedule's first day are in no period of it.
        if (found)
            segments.push({
                start: start < found.schedule.startDate ? found.schedule.startDate : start,
                end: null,
                schedule: found.schedule,
                source: found.source,
            });
    }
    return segments.filter((segment) => segment.end === null || segment.end >= segment.start);
}

/** The days of a run not covered by any of some ranges, as runs, in order. */
function uncovered(start: Day, end: Day, covered: ReadonlyArray<{ periodStart: Day; periodEnd: Day }>): Array<{ start: Day; end: Day }> {
    let pieces = [{ start, end }];
    for (const range of covered) {
        pieces = pieces.flatMap((piece) => {
            if (range.periodEnd < piece.start || range.periodStart > piece.end) return [piece];
            const left = range.periodStart > piece.start ? [{ start: piece.start, end: addDays(range.periodStart, -1) }] : [];
            const right = range.periodEnd < piece.end ? [{ start: addDays(range.periodEnd, 1), end: piece.end }] : [];
            return [...left, ...right];
        });
    }
    return pieces;
}

/**
 * A member's periods from the one `from` falls in to the one `asOf` falls in, by the schedules they have been on,
 * leaving out every day a settlement covers. A period exactly as settled is left out whole: it is reviewed as it was
 * settled. What is left of one that a settlement only partly covers is offered for a parent to look at.
 */
export function memberPeriods(
    memberId: string,
    versions: { paydays: readonly Payday[]; terms: readonly AllowanceTerms[] },
    settled: ReadonlyArray<{ periodStart: Day; periodEnd: Day }>,
    from: Day,
    asOf: Day
): ScheduledPeriod[] {
    const terms = versions.terms.filter((version) => version.memberId === memberId);
    const periods: ScheduledPeriod[] = [];
    for (const segment of segmentsOf(versions.paydays, terms)) {
        if (segment.start > asOf) break;
        if (segment.end !== null && segment.end < from) continue;
        const rule = allowanceRule(segment.schedule.rrule, segment.schedule.startDate);
        if (!rule) continue;

        // From the boundary on or before `from`, so a period that `from` is part way through is found whole.
        let cursor = segment.start;
        if (from > segment.start) {
            try {
                const before = rule.before(dayToDate(from), true);
                if (before && dateToDay(before) > segment.start) cursor = dateToDay(before);
            } catch {
                continue;
            }
        }
        while (cursor <= asOf && (segment.end === null || cursor <= segment.end)) {
            let next: Date | null;
            try {
                next = rule.after(dayToDate(cursor), false);
            } catch {
                break;
            }
            let end = next ? addDays(dateToDay(next), -1) : segment.end;
            if (end === null || end < cursor) break;
            if (segment.end !== null && end > segment.end) end = segment.end;
            const start = cursor;
            cursor = addDays(end, 1);
            if (end < from) continue;
            if (settled.some((range) => range.periodStart === start && range.periodEnd === end)) continue;

            const whole = cycleFraction(segment.schedule, start, end);
            const pieces = uncovered(start, end, settled);
            for (const piece of pieces) {
                const clipped = piece.start !== start || piece.end !== end;
                const fraction = clipped ? cycleFraction(segment.schedule, piece.start, piece.end) : whole;
                const payableOn = addDays(piece.end, Math.max(0, Math.floor(segment.schedule.delayDays) || 0));
                periods.push({
                    memberId,
                    periodStart: piece.start,
                    periodEnd: piece.end,
                    payableOn,
                    state: asOf >= payableOn ? 'due' : asOf <= piece.end ? 'running' : 'waiting',
                    schedule: segment.schedule,
                    source: segment.source,
                    baseParts: basePartsOf(terms, piece.start, piece.end, fraction),
                    fraction,
                    review: clipped ? 'clipped' : fraction < 1 ? 'partial' : null,
                });
            }
        }
    }
    return periods;
}

/**
 * A period's days by the version of a member's terms in force on them, in order. The part of a cycle the period is, is
 * shared out between them by days, so a raise from the 10th pays nine days at the old rate and the rest at the new.
 *
 * A higher version applies from its first day on, whatever came before it, so the last part always names the newest
 * version that touches the period.
 */
export function basePartsOf(terms: readonly AllowanceTerms[], start: Day, end: Day, fraction: number): BasePart[] {
    const firsts = [start, ...terms.map((version) => version.effectiveFrom).filter((day) => day > start && day <= end)].sort();
    const parts: BasePart[] = [];
    for (const firstDay of Array.from(new Set(firsts))) {
        const version = versionOn(terms, firstDay);
        const last = parts[parts.length - 1];
        if (last && last.termsId === (version?.id ?? null)) continue;
        if (last) last.lastDay = addDays(firstDay, -1);
        const unit = version?.amount && version.unit ? version.unit.trim().toUpperCase() : null;
        parts.push({ termsId: version?.id ?? null, firstDay, lastDay: end, amount: unit ? version!.amount : null, unit, fraction });
    }
    if (parts.length > 1) {
        const days = daysBetween(start, end) + 1;
        for (const part of parts) part.fraction = (fraction * (daysBetween(part.firstDay, part.lastDay) + 1)) / days;
    }
    return parts;
}

/** The next few cycles of a schedule from a day: what work each covers and when it can be paid. */
export function upcomingCycles(schedule: AllowanceSchedule, from: Day, count: number): Array<{ start: Day; end: Day; payableOn: Day }> {
    const rule = allowanceRule(schedule.rrule, schedule.startDate);
    if (!rule) return [];
    const cycles: Array<{ start: Day; end: Day; payableOn: Day }> = [];
    let cursor = from < schedule.startDate ? schedule.startDate : (cycleAround(schedule, from)?.start ?? from);
    try {
        while (cycles.length < count) {
            const next = rule.after(dayToDate(cursor), false);
            if (!next || dateToDay(next) <= cursor) break;
            const end = addDays(dateToDay(next), -1);
            cycles.push({ start: cursor, end, payableOn: addDays(end, schedule.delayDays) });
            cursor = dateToDay(next);
        }
    } catch {
        return cycles;
    }
    return cycles;
}

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

/** The suggested first family payday: a week from Monday to Sunday, looked at on the Monday after, from this week's. */
export function suggestedPayday(today: Day): AllowanceSchedule {
    const weekday = (dayToDate(today).getUTCDay() + 6) % 7;
    return { rrule: 'FREQ=WEEKLY;BYDAY=MO', startDate: addDays(today, -weekday), delayDays: 1 };
}

/** A schedule in a few words: "Weekly, Monday to Sunday, paid the next day". */
export function describePayday(schedule: AllowanceSchedule): string {
    const cycle = cycleAround(schedule, schedule.startDate);
    const rule = allowanceRule(schedule.rrule, schedule.startDate);
    const delay = schedule.delayDays === 0 ? 'paid on the last day' : schedule.delayDays === 1 ? 'paid the next day' : `paid ${schedule.delayDays} days later`;
    if (!rule || !cycle) return 'A schedule that cannot be read';
    const weekday = (day: Day) => formatDay(day, { weekday: 'long' });
    const text = rule.toText();
    const length = daysBetween(cycle.start, cycle.end) + 1;
    const span = length === 7 ? `, ${weekday(cycle.start)} to ${weekday(cycle.end)}` : '';
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}${span}, ${delay}`;
}

export { WEEKDAYS as PAYDAY_WEEKDAYS };
