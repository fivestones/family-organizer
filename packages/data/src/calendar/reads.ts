import { useMemo } from 'react';
import { currentDevice } from '../powersync/current';
import { toFamilyMember } from '../powersync/family';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, asRecord, flag, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import { useNepaliVersion } from './nepali-years';
import type { CalendarItem, CalendarItemStatus, CalendarItemSyncStatus, CalendarTag } from './types';

// The calendar as a device holds it, read at one moment: every event with whom it is for and its tags. A family's
// calendar is a few hundred rows, so a device reads all of it and the calendar shows what falls in view.

type ItemRow = ClientDatabase['calendar_items'];
type TagRow = ClientDatabase['calendar_tags'];
type MemberRow = ClientDatabase['family_members'];

export const CALENDAR_TABLES = ['calendar_items', 'calendar_item_members', 'calendar_item_tags', 'calendar_tags', 'family_members'] as const;

export interface RawCalendar {
    items: ItemRow[];
    itemMembers: Array<{ calendar_item_id: string | null; family_member_id: string | null }>;
    itemTags: Array<{ calendar_item_id: string | null; tag_id: string | null }>;
    tags: TagRow[];
    members: MemberRow[];
}

export async function readCalendar(reader: Reader): Promise<RawCalendar> {
    return {
        items: await all<ItemRow>(reader, sqlFor.selectFrom('calendar_items').selectAll().orderBy('id')),
        itemMembers: await all(reader, sqlFor.selectFrom('calendar_item_members').select(['calendar_item_id', 'family_member_id'])),
        itemTags: await all(reader, sqlFor.selectFrom('calendar_item_tags').select(['calendar_item_id', 'tag_id'])),
        tags: await all<TagRow>(reader, sqlFor.selectFrom('calendar_tags').selectAll().orderBy('name').orderBy('id')),
        members: await all<MemberRow>(reader, sqlFor.selectFrom('family_members').selectAll().orderBy('sort_order').orderBy('id')),
    };
}

const STATUSES: readonly CalendarItemStatus[] = ['tentative', 'confirmed', 'cancelled'];
const SYNC_STATUSES: readonly CalendarItemSyncStatus[] = ['active', 'cancelled', 'deleted-remote'];
const texts = (text: string | null): string[] => {
    const value = fromJson(text);
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
};
const list = (text: string | null): unknown[] | null => {
    const value = fromJson(text);
    return Array.isArray(value) ? value : null;
};

export function toCalendarTag(row: TagRow): CalendarTag {
    return { id: row.id, name: row.name ?? '', createdAt: row.created_at ?? '', updatedAt: row.updated_at ?? '' };
}

/** An event as the calendar reads it, before whom it is for and its tags are added. */
export function toCalendarItem(row: ItemRow): Omit<CalendarItem, 'pertainsTo' | 'tags'> {
    const isAllDay = row.start_date !== null;
    return {
        id: row.id,
        title: row.title ?? '',
        description: row.description,
        location: row.location,
        url: row.url,
        isAllDay,
        startDate: (isAllDay ? row.start_date : row.starts_at) ?? '',
        endDate: (isAllDay ? row.end_date : row.ends_at) ?? '',
        timeZone: row.time_zone,
        nepaliStart: row.nepali_start,
        status: STATUSES.includes(row.status as CalendarItemStatus) ? (row.status as CalendarItemStatus) : 'confirmed',
        eventType: row.event_type ?? 'default',
        visibility: row.visibility ?? 'default',
        transparency: row.transparency === 'transparent' ? 'transparent' : 'opaque',
        priority: row.priority,
        uid: row.uid,
        sequence: row.sequence ?? 0,
        dtStamp: row.dtstamp,
        lastModified: row.last_modified,
        rrule: row.rrule,
        rdates: texts(row.rdates),
        exdates: texts(row.exdates),
        recurringEventId: row.recurring_event_id,
        recurrenceId: row.recurrence_id,
        recurrenceIdRange: row.recurrence_id_range,
        organizer: asRecord(fromJson(row.organizer)),
        attendees: list(row.attendees),
        alarms: list(row.alarms),
        xProps: asRecord(fromJson(row.x_props)),
        travelDurationBeforeMinutes: row.travel_duration_before_minutes,
        travelDurationAfterMinutes: row.travel_duration_after_minutes,
        sourceType: row.source_type,
        sourceReadOnly: flag(row.source_read_only),
        sourceSyncStatus: SYNC_STATUSES.includes(row.source_sync_status as CalendarItemSyncStatus) ? (row.source_sync_status as CalendarItemSyncStatus) : null,
        sourceCalendarName: row.source_calendar_name,
        sourceExternalId: row.source_external_id,
        sourceRemoteUrl: row.source_remote_url,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
    };
}

export interface Calendar {
    items: CalendarItem[];
    tags: CalendarTag[];
}

export function toCalendar(raw: RawCalendar): Calendar {
    const members = raw.members.map(toFamilyMember);
    const tags = raw.tags.map(toCalendarTag);

    const memberIdsOf = new Map<string, Set<string>>();
    for (const row of raw.itemMembers) {
        if (!row.calendar_item_id || !row.family_member_id) continue;
        const held = memberIdsOf.get(row.calendar_item_id) ?? new Set<string>();
        held.add(row.family_member_id);
        memberIdsOf.set(row.calendar_item_id, held);
    }
    const tagIdsOf = new Map<string, Set<string>>();
    for (const row of raw.itemTags) {
        if (!row.calendar_item_id || !row.tag_id) continue;
        const held = tagIdsOf.get(row.calendar_item_id) ?? new Set<string>();
        held.add(row.tag_id);
        tagIdsOf.set(row.calendar_item_id, held);
    }

    return {
        items: raw.items.map((row) => {
            const memberIds = memberIdsOf.get(row.id) ?? new Set<string>();
            const tagIds = tagIdsOf.get(row.id) ?? new Set<string>();
            return {
                ...toCalendarItem(row),
                pertainsTo: members.filter((member) => memberIds.has(member.id)),
                tags: tags.filter((tag) => tagIds.has(tag.id)),
            };
        }),
        tags,
    };
}

const NO_CALENDAR: Calendar = { items: [], tags: [] };

/** Live. Every event on the calendar, with whom each is for and its tags, and every tag. */
export function useCalendar(options?: ReadOptions): QueryResult<Calendar> {
    const read = useLiveRead(currentDevice().db, CALENDAR_TABLES, readCalendar, toCalendar, NO_CALENDAR, [], options);
    // An event that keeps to a Nepali date is on other days once the calendar is corrected, whether or not its row changes.
    const version = useNepaliVersion();
    const { items, tags } = read.data;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const data = useMemo(() => ({ items: [...items], tags }), [items, tags, version]);
    return { ...read, data };
}

const NO_TAGS: CalendarTag[] = [];

/** Live. Every tag, by name. */
export function useCalendarTags(options?: ReadOptions): QueryResult<CalendarTag[]> {
    return useLiveRead(
        currentDevice().db,
        ['calendar_tags'],
        (reader) => all<TagRow>(reader, sqlFor.selectFrom('calendar_tags').selectAll().orderBy('name').orderBy('id')),
        (rows) => rows.map(toCalendarTag),
        NO_TAGS,
        [],
        options
    );
}
