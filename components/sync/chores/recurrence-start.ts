import { getDefaultRecurrenceUiState, parseRecurrenceUiStateFromRrule, type RecurrenceUiState } from '@/lib/recurrence';
import { dayKey, dayName, daysBetween, dayToDate, nextOccurrence, type Day, type DayNameLength, type Scheduled } from '@/lib/data';

// How a new chore's repeat follows its start date, how a saved one is read back, and what the form says about the days
// it gives.

const sameList = (left: readonly unknown[], right: readonly unknown[]) => left.length === right.length && left.every((value, index) => value === right[index]);

/**
 * A new chore's repeat after its start date moves from one day to another. Each part of the repeat that a start date
 * fills in, the weekday of a weekly repeat, the day of a monthly one, the month of a yearly one, follows the new date
 * while it still holds what the old date gave it. A part someone chose stays as they chose it.
 */
export function followStartDate(state: RecurrenceUiState, from: Day, to: Day): RecurrenceUiState {
    if (from === to) return state;
    const before = getDefaultRecurrenceUiState(from);
    const after = getDefaultRecurrenceUiState(to);
    return {
        ...state,
        customWeekDays: sameList(state.customWeekDays, before.customWeekDays) ? after.customWeekDays : state.customWeekDays,
        customMonthDays: sameList(state.customMonthDays, before.customMonthDays) ? after.customMonthDays : state.customMonthDays,
        customMonthWeekday: state.customMonthWeekday === before.customMonthWeekday ? after.customMonthWeekday : state.customMonthWeekday,
        customYearMonths: sameList(state.customYearMonths, before.customYearMonths) ? after.customYearMonths : state.customYearMonths,
        customYearWeekday: state.customYearWeekday === before.customYearWeekday ? after.customYearWeekday : state.customYearWeekday,
    };
}

/**
 * A saved chore's repeat, as the form shows it. "Every week" and "Every 2 weeks" say nothing of the days, so a repeat
 * on any but the start date's own weekday opens as Custom, which shows them.
 */
export function savedRepeat(rrule: string | null, startDate: Day): RecurrenceUiState {
    const fresh = getDefaultRecurrenceUiState(startDate);
    if (!rrule) return { ...fresh, mode: 'never' };
    const state = parseRecurrenceUiStateFromRrule(rrule, startDate);
    if ((state.mode !== 'weekly' && state.mode !== 'biweekly') || sameList(state.customWeekDays, fresh.customWeekDays)) return state;
    return { ...state, mode: 'custom', customUnit: 'week', customInterval: state.mode === 'weekly' ? 1 : 2, customExpanded: true };
}

export interface FirstOccurrences {
    /** The first two days the chore falls due from the day asked about, fewer when it stops before then. */
    days: Day[];
    /**
     * Set when the first of them is a week or more after that day, which for a start date is seldom what was meant. A
     * weekend job that starts on a Friday is first due a day later, and that needs no warning.
     */
    startsLate: boolean;
}

const LATE_START_DAYS = 7;

/** The first two days a chore as the form stands falls due, from a day on. */
export function firstOccurrences(chore: Scheduled, from: Day): FirstOccurrences {
    const first = nextOccurrence(chore, dayToDate(from), true);
    if (!first) return { days: [], startsLate: false };
    const firstDay = dayKey(first);
    const second = nextOccurrence(chore, first, false);
    return { days: second ? [firstDay, dayKey(second)] : [firstDay], startsLate: daysBetween(from, firstDay) >= LATE_START_DAYS };
}

/** "Sat, Nov 7", for the form's list of first days. */
export const formatOccurrence = (day: Day, length: DayNameLength = 'short') => dayName(day, length);
