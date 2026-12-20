import { getDefaultRecurrenceUiState, type RecurrenceUiState } from '@/lib/recurrence';
import { formatDay, nextOccurrence, toUtcDay, type Chore, type Day } from '@/lib/data';

// How a new chore's repeat follows its start date, and what the form says about the days it gives.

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

export interface FirstOccurrences {
    /** The first two days the chore falls due from its start date, fewer when it stops before then. */
    days: Day[];
    /** Set when the first of them is not the start date: the repeat begins later than the date suggests. */
    firstIsLater: boolean;
}

/** The first two days a chore as the form stands falls due, from its start date. */
export function firstOccurrences(chore: Pick<Chore, 'rrule' | 'startDate' | 'exdates'>): FirstOccurrences {
    const first = nextOccurrence(chore, toUtcDay(`${chore.startDate}T00:00:00Z`), true);
    if (!first) return { days: [], firstIsLater: false };
    const firstDay = toUtcDay(first).toISOString().slice(0, 10);
    const second = nextOccurrence(chore, first, false);
    const days = second ? [firstDay, toUtcDay(second).toISOString().slice(0, 10)] : [firstDay];
    return { days, firstIsLater: firstDay !== chore.startDate };
}

/** "Sat, Nov 7", for the form's list of first days. */
export const formatOccurrence = (day: Day) => formatDay(day, { weekday: 'short', month: 'short', day: 'numeric' });
