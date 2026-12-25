import type { FamilyMember } from '../family/types';
import { currentDevice } from '../powersync/current';
import { toFamilyMember } from '../powersync/family';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, asRecord, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';

// The family's history as a device holds it: what happened, who did it, whom it touched, the files kept with it,
// and the message it records, if it records one. Read a page at a time, from either end.

export interface HistoryAttachment {
    id: string;
    name: string;
    type: string;
    url: string;
    kind: string | null;
    sizeBytes: number | null;
    width: number | null;
    height: number | null;
    durationSec: number | null;
    thumbnailUrl: string | null;
    thumbnailWidth: number | null;
    thumbnailHeight: number | null;
    blurhash: string | null;
    waveformPeaks: number[] | null;
}

/** A message an entry records, as the history shows it. */
export interface HistoryMessage {
    id: string;
    body: string;
    createdAt: string;
    editedAt: string | null;
    authorFamilyMemberId: string | null;
    author: FamilyMember | null;
    attachments: HistoryAttachment[];
}

export interface HistoryEvent {
    id: string;
    domain: string;
    actionType: string;
    source: string | null;
    summary: string;
    /** ISO 8601. */
    occurredAt: string;
    actorFamilyMemberId: string | null;
    choreId: string | null;
    taskSeriesId: string | null;
    taskId: string | null;
    calendarItemId: string | null;
    allowanceTransactionId: string | null;
    messageThreadId: string | null;
    messageId: string | null;
    /** The day the thing was scheduled for, `YYYY-MM-DD`. */
    scheduledFor: string | null;
    restoreTiming: string | null;
    metadata: Record<string, unknown> | null;
    actor: FamilyMember | null;
    affectedFamilyMembers: FamilyMember[];
    attachments: HistoryAttachment[];
    message: HistoryMessage | null;
}

type EventRow = ClientDatabase['history_events'];
type FileRow = ClientDatabase['history_event_attachments'];
type MemberRow = ClientDatabase['family_members'];
type MessageRow = ClientDatabase['messages'];
type MessageFileRow = ClientDatabase['message_attachments'];

export interface RawHistory {
    events: EventRow[];
    affected: Array<{ history_event_id: string | null; family_member_id: string | null }>;
    files: FileRow[];
    members: MemberRow[];
    messages: MessageRow[];
    messageFiles: MessageFileRow[];
}

export interface HistoryWindow {
    /** How many entries, at most. */
    limit: number;
    newestFirst: boolean;
    /** Only what happened to one task, or to one series. */
    taskId?: string;
    taskSeriesId?: string;
}

export async function readHistory(reader: Reader, page: HistoryWindow): Promise<RawHistory> {
    const direction = page.newestFirst ? 'desc' : 'asc';
    let wanted = sqlFor.selectFrom('history_events').selectAll();
    if (page.taskId !== undefined) wanted = wanted.where('task_id', '=', page.taskId);
    if (page.taskSeriesId !== undefined) wanted = wanted.where('task_series_id', '=', page.taskSeriesId);
    const events = await all<EventRow>(reader, wanted.orderBy('occurred_at', direction).orderBy('id', direction).limit(page.limit));
    const ids = events.map((event) => event.id);
    const messageIds = Array.from(new Set(events.map((event) => event.message_id).filter((id): id is string => !!id)));
    return {
        events,
        affected: ids.length ? await all(reader, sqlFor.selectFrom('history_event_members').select(['history_event_id', 'family_member_id']).where('history_event_id', 'in', ids)) : [],
        files: ids.length ? await all<FileRow>(reader, sqlFor.selectFrom('history_event_attachments').selectAll().where('history_event_id', 'in', ids).orderBy('created_at').orderBy('id')) : [],
        members: await all<MemberRow>(reader, sqlFor.selectFrom('family_members').selectAll().orderBy('sort_order').orderBy('id')),
        messages: messageIds.length ? await all<MessageRow>(reader, sqlFor.selectFrom('messages').selectAll().where('id', 'in', messageIds)) : [],
        messageFiles: messageIds.length ? await all<MessageFileRow>(reader, sqlFor.selectFrom('message_attachments').selectAll().where('message_id', 'in', messageIds).orderBy('created_at').orderBy('id')) : [],
    };
}

function toAttachment(row: FileRow | MessageFileRow): HistoryAttachment {
    const peaks = fromJson(row.waveform_peaks);
    return {
        id: row.id,
        name: row.name ?? '',
        type: row.type ?? '',
        url: row.url ?? '',
        kind: row.kind,
        sizeBytes: row.size_bytes,
        width: row.width,
        height: row.height,
        durationSec: row.duration_sec,
        thumbnailUrl: row.thumbnail_url,
        thumbnailWidth: row.thumbnail_width,
        thumbnailHeight: row.thumbnail_height,
        blurhash: row.blurhash,
        waveformPeaks: Array.isArray(peaks) ? peaks.filter((value): value is number => typeof value === 'number') : null,
    };
}

export function toHistory(raw: RawHistory): HistoryEvent[] {
    const members = new Map(raw.members.map((row) => [row.id, toFamilyMember(row)]));
    const group = <Row, Key extends keyof Row>(rows: readonly Row[], key: Key) => {
        const map = new Map<string, Row[]>();
        for (const row of rows) {
            const owner = row[key] as unknown as string | null;
            if (owner) map.set(owner, [...(map.get(owner) ?? []), row]);
        }
        return map;
    };
    const affected = group(raw.affected, 'history_event_id');
    const files = group(raw.files, 'history_event_id');
    const messageFiles = group(raw.messageFiles, 'message_id');
    const messages = new Map(
        raw.messages.map((row): [string, HistoryMessage] => [
            row.id,
            {
                id: row.id,
                body: row.body ?? '',
                createdAt: row.created_at ?? '',
                editedAt: row.edited_at,
                authorFamilyMemberId: row.author_id,
                author: row.author_id ? members.get(row.author_id) ?? null : null,
                attachments: (messageFiles.get(row.id) ?? []).map(toAttachment),
            },
        ])
    );
    return raw.events.map((row) => ({
        id: row.id,
        domain: row.domain ?? 'system',
        actionType: row.action_type ?? '',
        source: row.source,
        summary: row.summary ?? '',
        occurredAt: row.occurred_at ?? '',
        actorFamilyMemberId: row.actor_id,
        choreId: row.chore_id,
        taskSeriesId: row.task_series_id,
        taskId: row.task_id,
        calendarItemId: row.calendar_item_id,
        allowanceTransactionId: row.allowance_transaction_id,
        messageThreadId: row.message_thread_id,
        messageId: row.message_id,
        scheduledFor: row.scheduled_for,
        restoreTiming: row.restore_timing,
        metadata: asRecord(fromJson(row.metadata)),
        actor: row.actor_id ? members.get(row.actor_id) ?? null : null,
        affectedFamilyMembers: (affected.get(row.id) ?? []).flatMap((link) => (link.family_member_id ? members.get(link.family_member_id) ?? [] : [])),
        attachments: (files.get(row.id) ?? []).map(toAttachment),
        message: row.message_id ? messages.get(row.message_id) ?? null : null,
    }));
}

const NO_HISTORY: HistoryEvent[] = [];
export const HISTORY_TABLES = ['history_events', 'history_event_members', 'history_event_attachments', 'family_members', 'messages', 'message_attachments'] as const;

/** Live. A page of the family's history, newest or oldest first. */
export function useHistory(page: HistoryWindow, options?: ReadOptions): QueryResult<HistoryEvent[]> {
    return useLiveRead(currentDevice().db, HISTORY_TABLES, (reader) => readHistory(reader, page), toHistory, NO_HISTORY, [page.limit, page.newestFirst, page.taskId, page.taskSeriesId], options);
}
