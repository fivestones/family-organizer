import { parseRecurrenceUiStateFromRrule, recurrenceSummary } from '@/lib/recurrence';
import { dayKey, dayToDate, formatDay, nextOccurrence, occurrencesBetween, pauseStatus, repeats, termsOn, type Chore, type ChoreTerms, type Day } from '@/lib/data';

// What the list of all chores says about each one on a day: whether it is active, paused, still to start or over, and
// when it is next due.

export type ChoreCatalogFilter = 'active' | 'paused' | 'starts_later' | 'ended' | 'one_time' | 'all';
export type ChoreCatalogSort = 'smart' | 'alpha_asc' | 'alpha_desc' | 'next_active_asc' | 'next_active_desc' | 'start_asc' | 'start_desc' | 'created_asc' | 'created_desc';
export type ChoreCatalogStatus = 'active' | 'paused' | 'starts_later' | 'ended';

export interface ChoreCatalogState {
    status: ChoreCatalogStatus;
    isOneTime: boolean;
    oneTimeTiming: 'past' | 'today' | 'future' | null;
    occursToday: boolean;
    nextActiveDate: Date | null;
    createdAtDate: Date | null;
    startDateToken: Day;
    statusBadge: string;
    statusTone: ChoreCatalogStatus;
    auxiliaryBadge: string | null;
    auxiliaryTone: 'slate' | 'sky' | 'amber';
}

/** "Mar 22, 2027" */
export const formatCatalogDateLabel = (day: Day | Date) => formatDay(typeof day === 'string' ? day : dayKey(day), { month: 'short', day: 'numeric', year: 'numeric' });

export function getChoreRecurrenceSummary(chore: Pick<ChoreTerms, 'rrule' | 'startDate'>): string {
    if (!chore.rrule) return 'One-time';
    try {
        return recurrenceSummary(parseRecurrenceUiStateFromRrule(chore.rrule, chore.startDate), chore.startDate);
    } catch {
        return 'Custom repeat rule';
    }
}

export function getChoreCatalogState(chore: Chore, day: Day): ChoreCatalogState {
    const date = dayToDate(day);
    const { startDate } = termsOn(chore, day);
    const pause = pauseStatus(chore, day);
    const next = nextOccurrence(chore, date, true);
    const created = chore.createdAt ? new Date(chore.createdAt) : null;
    const known = {
        isOneTime: !repeats(chore),
        oneTimeTiming: null,
        occursToday: occurrencesBetween(chore, date, date).length > 0,
        nextActiveDate: next,
        createdAtDate: created && !Number.isNaN(created.getTime()) ? created : null,
        startDateToken: startDate,
        auxiliaryBadge: null,
        auxiliaryTone: 'slate' as const,
    };
    const is = (status: ChoreCatalogStatus, statusBadge: string): ChoreCatalogState => ({ ...known, status, statusTone: status, statusBadge });

    if (known.isOneTime) {
        const when = startDate === day ? 'Today' : startDate > day ? 'Future' : 'Past';
        const state = when === 'Today' ? is('active', 'Active') : when === 'Future' ? is('starts_later', 'Starts later') : is('ended', 'Ended');
        return { ...state, oneTimeTiming: when.toLowerCase() as 'today' | 'future' | 'past', auxiliaryBadge: `One-time • ${when}`, auxiliaryTone: 'sky' };
    }
    if (pause.kind === 'paused') {
        const back = pause.pauseState?.mode === 'bounded' ? pause.pauseState.resumeOnDate : null;
        return is('paused', back ? `Paused until ${formatCatalogDateLabel(back)}` : 'Paused');
    }
    if (pause.kind === 'ended') return is('ended', 'Ended');
    if (startDate > day) return is('starts_later', `Starts ${formatCatalogDateLabel(startDate)}`);
    if (!next) return is('ended', 'Ended');
    const planned = pause.kind === 'pauses_later' ? 'Pause scheduled' : pause.kind === 'ends_later' ? 'End scheduled' : null;
    return planned ? { ...is('active', 'Active'), auxiliaryBadge: planned, auxiliaryTone: 'amber' } : is('active', 'Active');
}

export function choreMatchesCatalogFilter(state: ChoreCatalogState, filter: ChoreCatalogFilter): boolean {
    if (filter === 'all') return true;
    if (filter === 'one_time') return state.isOneTime;
    return state.status === filter;
}
