import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { recordHistory, type HistoryEntry } from '../powersync/history';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, readRow, updateRow } from '../powersync/rows';
import { all, sqlFor, type Writer } from '../powersync/sql';
import type { CalendarChange, CalendarItemFields } from './types';

// Changing the calendar, a parent's to do. The calendar asks for a list of changes made together: a change to a
// repeating event is several rows at once, and they must not be seen half made. What it did goes into the
// family's history in the same transaction.

/** What the calendar records of a change to it. */
export type CalendarHistory = Omit<HistoryEntry, 'domain'>;

type Row = Record<string, unknown>;

/** An event's row as the device holds it, in the calendar's own terms, to merge a change onto. */
function fieldsOf(row: Row): CalendarItemFields {
    const isAllDay = row.start_date != null;
    return {
        title: row.title as string,
        description: row.description as string | null,
        location: row.location as string | null,
        url: row.url as string | null,
        isAllDay,
        startDate: (isAllDay ? row.start_date : row.starts_at) as string,
        endDate: (isAllDay ? row.end_date : row.ends_at) as string,
        timeZone: row.time_zone as string | null,
        nepaliStart: row.nepali_start as string | null,
        status: row.status as CalendarItemFields['status'],
        eventType: row.event_type as string,
        visibility: row.visibility as string,
        transparency: row.transparency as CalendarItemFields['transparency'],
        priority: row.priority as number | null,
        uid: row.uid as string | null,
        sequence: row.sequence as number,
        dtStamp: row.dtstamp as string | null,
        lastModified: row.last_modified as string | null,
        rrule: row.rrule as string | null,
        rdates: (row.rdates as string[] | null) ?? [],
        exdates: (row.exdates as string[] | null) ?? [],
        recurringEventId: row.recurring_event_id as string | null,
        recurrenceId: row.recurrence_id as string | null,
        recurrenceIdRange: row.recurrence_id_range as string | null,
        organizer: row.organizer as Record<string, unknown> | null,
        attendees: row.attendees as unknown[] | null,
        alarms: row.alarms as unknown[] | null,
        xProps: row.x_props as Record<string, unknown> | null,
        travelDurationBeforeMinutes: row.travel_duration_before_minutes as number | null,
        travelDurationAfterMinutes: row.travel_duration_after_minutes as number | null,
        sourceType: row.source_type as string | null,
        sourceReadOnly: row.source_read_only === true,
        sourceSyncStatus: row.source_sync_status as CalendarItemFields['sourceSyncStatus'],
        sourceCalendarName: row.source_calendar_name as string | null,
        sourceExternalId: row.source_external_id as string | null,
        sourceRemoteUrl: row.source_remote_url as string | null,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
    };
}

/** A day from a day or an instant written for one, `YYYY-MM-DD`. */
const asDay = (value: string | null | undefined): string | null => (value ? value.slice(0, 10) : null);
/** An instant in the one form the database gives back, or what was given when it is not one. */
function asInstant(value: string | null | undefined): string | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toISOString();
}
const blankAsNone = (value: string | null | undefined): string | null => (typeof value === 'string' && value.trim() ? value : null);
const listOrNone = (value: unknown[] | null | undefined): unknown[] | null => (Array.isArray(value) && value.length > 0 ? value : null);
const recordOrNone = (value: Record<string, unknown> | null | undefined): Record<string, unknown> | null =>
    value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0 ? value : null;

/** An event's columns from its fields. An all-day event has days and a timed one instants, never both. */
function columnsOf(fields: CalendarItemFields, now: string): Row {
    const isAllDay = fields.isAllDay === true;
    return {
        title: String(fields.title ?? '').trim() || 'Untitled event',
        description: blankAsNone(fields.description),
        location: blankAsNone(fields.location),
        url: blankAsNone(fields.url),
        start_date: isAllDay ? asDay(fields.startDate) : null,
        end_date: isAllDay ? asDay(fields.endDate) : null,
        starts_at: isAllDay ? null : asInstant(fields.startDate),
        ends_at: isAllDay ? null : asInstant(fields.endDate),
        time_zone: blankAsNone(fields.timeZone),
        nepali_start: fields.nepaliStart ?? null,
        status: fields.status ?? 'confirmed',
        event_type: blankAsNone(fields.eventType) ?? 'default',
        visibility: blankAsNone(fields.visibility) ?? 'default',
        transparency: fields.transparency ?? 'opaque',
        priority: fields.priority ?? null,
        uid: blankAsNone(fields.uid),
        sequence: fields.sequence ?? 0,
        dtstamp: asInstant(fields.dtStamp),
        last_modified: asInstant(fields.lastModified),
        rrule: blankAsNone(fields.rrule)?.replace(/^RRULE:/i, '') ?? null,
        rdates: [...(fields.rdates ?? [])],
        exdates: [...(fields.exdates ?? [])],
        recurring_event_id: fields.recurringEventId || null,
        recurrence_id: fields.recurringEventId ? blankAsNone(fields.recurrenceId) : null,
        recurrence_id_range: fields.recurringEventId ? blankAsNone(fields.recurrenceIdRange) : null,
        organizer: recordOrNone(fields.organizer),
        attendees: listOrNone(fields.attendees),
        alarms: listOrNone(fields.alarms),
        x_props: recordOrNone(fields.xProps),
        travel_duration_before_minutes: fields.travelDurationBeforeMinutes ?? null,
        travel_duration_after_minutes: fields.travelDurationAfterMinutes ?? null,
        source_type: blankAsNone(fields.sourceType),
        source_read_only: fields.sourceReadOnly === true,
        source_sync_status: fields.sourceSyncStatus ?? null,
        source_calendar_name: blankAsNone(fields.sourceCalendarName),
        source_external_id: blankAsNone(fields.sourceExternalId),
        source_remote_url: blankAsNone(fields.sourceRemoteUrl),
        created_at: asInstant(fields.createdAt) ?? now,
        updated_at: asInstant(fields.updatedAt) ?? now,
    };
}

/** Makes the rows joining an event to people or tags exactly these. */
async function setJoined(device: Device, writer: Writer, table: 'calendar_item_members' | 'calendar_item_tags', itemId: string, wanted: readonly string[]): Promise<void> {
    const column = table === 'calendar_item_members' ? 'family_member_id' : 'tag_id';
    const held =
        table === 'calendar_item_members'
            ? (await all(writer, sqlFor.selectFrom('calendar_item_members').select(['id', 'family_member_id as other']).where('calendar_item_id', '=', itemId)))
            : await all(writer, sqlFor.selectFrom('calendar_item_tags').select(['id', 'tag_id as other']).where('calendar_item_id', '=', itemId));
    const want = new Set(wanted.filter(Boolean));
    for (const row of held) if (!row.other || !want.has(row.other)) await deleteRow(device, writer, table, row.id);
    const have = new Set(held.map((row) => row.other));
    for (const id of Array.from(want)) if (!have.has(id)) await insertRow(device, writer, table, { calendar_item_id: itemId, [column]: id });
}

async function removeItem(device: Device, writer: Writer, itemId: string): Promise<void> {
    // Its changed occurrences go first, then the event: each with whom it is for and its tags.
    const occurrences = await all(writer, sqlFor.selectFrom('calendar_items').select('id').where('recurring_event_id', '=', itemId));
    for (const id of [...occurrences.map((row) => row.id), itemId]) {
        await setJoined(device, writer, 'calendar_item_members', id, []);
        await setJoined(device, writer, 'calendar_item_tags', id, []);
        await deleteRow(device, writer, 'calendar_items', id);
    }
}

/** Makes the changes, in order, in one transaction, and records what was done when the calendar says. */
export async function changeCalendar(changes: readonly CalendarChange[], history?: CalendarHistory | null): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'changeCalendar', async (writer) => {
        const now = device.now().toISOString();
        for (const change of changes) {
            if (change.type === 'remove') {
                await removeItem(device, writer, change.id);
            } else if (change.type === 'saveTag') {
                const held = await readRow(writer, 'calendar_tags', change.id);
                if (held) await updateRow(device, writer, 'calendar_tags', change.id, { name: change.name.trim(), updated_at: now });
                else await insertRow(device, writer, 'calendar_tags', { id: change.id, name: change.name.trim(), created_at: now, updated_at: now });
            } else {
                const held = await readRow(writer, 'calendar_items', change.id);
                const merged: CalendarItemFields = { ...(held ? fieldsOf(held) : {}), ...change.fields };
                if (!('updatedAt' in change.fields)) merged.updatedAt = now;
                const columns = columnsOf(merged, now);
                if (held) await updateRow(device, writer, 'calendar_items', change.id, columns);
                else await insertRow(device, writer, 'calendar_items', { id: change.id, ...columns });
                if (change.memberIds) await setJoined(device, writer, 'calendar_item_members', change.id, change.memberIds);
                if (change.tagIds) await setJoined(device, writer, 'calendar_item_tags', change.id, change.tagIds);
            }
        }
        if (history) await recordHistory(device, writer, { domain: 'calendar', ...history });
    });
}
