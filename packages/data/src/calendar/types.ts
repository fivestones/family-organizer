import type { FamilyMember } from '../family/types';

// The family's calendar as a device holds it: its own events and the ones brought in from a calendar elsewhere,
// in iCalendar's terms. A parent changes it; everyone reads it.

export type CalendarItemStatus = 'tentative' | 'confirmed' | 'cancelled';
export type CalendarItemTransparency = 'opaque' | 'transparent';
export type CalendarItemSyncStatus = 'active' | 'cancelled' | 'deleted-remote';

export interface CalendarTag {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
}

export interface CalendarItem {
    id: string;
    title: string;
    description: string | null;
    location: string | null;
    url: string | null;
    isAllDay: boolean;
    /** An all-day event's first day, `YYYY-MM-DD`, or a timed event's start, ISO 8601. */
    startDate: string;
    /** The day after an all-day event's last, `YYYY-MM-DD`, or a timed event's end, ISO 8601. */
    endDate: string;
    timeZone: string | null;
    /**
     * The Nepali date it keeps to, `2084-03-01` for Asar 1. Its start is on that date, and moves when Nepal's calendar turns
     * out to be other than was expected. `null` for an event that keeps to its Gregorian date.
     */
    nepaliStart: string | null;
    status: CalendarItemStatus;
    eventType: string;
    visibility: string;
    transparency: CalendarItemTransparency;
    priority: number | null;
    uid: string | null;
    sequence: number;
    dtStamp: string | null;
    lastModified: string | null;
    /** How it repeats, without its `RRULE:` label. */
    rrule: string | null;
    /** Occurrences added to the rule, and taken out of it, each a day or a date and time. */
    rdates: string[];
    exdates: string[];
    /** For one changed occurrence of a repeating event: the event, and which occurrence it replaces. */
    recurringEventId: string | null;
    recurrenceId: string | null;
    recurrenceIdRange: string | null;
    organizer: Record<string, unknown> | null;
    attendees: unknown[] | null;
    alarms: unknown[] | null;
    /** Whatever else the event form or the import keeps, read and written whole. */
    xProps: Record<string, unknown> | null;
    travelDurationBeforeMinutes: number | null;
    travelDurationAfterMinutes: number | null;
    /** For an event brought in from elsewhere: from what kind of calendar, which one, and what it is known as there. */
    sourceType: string | null;
    sourceReadOnly: boolean;
    sourceSyncStatus: CalendarItemSyncStatus | null;
    sourceCalendarName: string | null;
    sourceExternalId: string | null;
    sourceRemoteUrl: string | null;
    createdAt: string;
    updatedAt: string;
    /** Whom it is for, in the family's order. Nobody named means everyone. */
    pertainsTo: FamilyMember[];
    tags: CalendarTag[];
}

/** Whether an event brought in from another calendar has since been canceled or taken off it. A screen leaves it out. */
export function isRemovedElsewhere(item: Pick<CalendarItem, 'sourceType' | 'sourceSyncStatus' | 'status'>): boolean {
    if (item.sourceType !== 'apple-caldav') return false;
    return (item.sourceSyncStatus !== null && item.sourceSyncStatus !== 'active') || item.status === 'cancelled';
}

/** What an event may be given or changed to. A save merges these onto what the event already has. */
export type CalendarItemFields = Partial<Omit<CalendarItem, 'id' | 'pertainsTo' | 'tags'>>;

/**
 * One change to the calendar. A change to a repeating event touches several rows at once — the series, the
 * occurrence split from it, the people on each — so the calendar asks for a list of them, made together.
 */
export type CalendarChange =
    /** Makes an event, or changes one; `memberIds` and `tagIds`, when given, become exactly whom it is for and its tags. */
    | { type: 'save'; id: string; fields: CalendarItemFields; memberIds?: readonly string[]; tagIds?: readonly string[] }
    /** Removes an event, and every changed occurrence of it. */
    | { type: 'remove'; id: string }
    /** Makes a tag, or renames one. */
    | { type: 'saveTag'; id: string; name: string };
