import type { Device } from './device';
import { insertRow } from './rows';
import type { Writer } from './sql';

// An entry in the family's history, written with the change it records, in the same transaction.

export interface HistoryEntry {
    domain: 'tasks' | 'chores' | 'calendar' | 'finance' | 'messages' | 'system';
    actionType: string;
    summary: string;
    /** Whom it affected. Repeats and gaps are ignored. */
    affectedMemberIds?: ReadonlyArray<string | null | undefined>;
    choreId?: string | null;
    taskSeriesId?: string | null;
    taskId?: string | null;
    calendarItemId?: string | null;
    /** The day the thing was scheduled for, `YYYY-MM-DD`. */
    scheduledFor?: string | null;
    restoreTiming?: string | null;
    /** Whatever else is needed to show it as it was. */
    metadata?: Record<string, unknown>;
    /** Files that went with it, kept with the entry so the history still shows them. */
    attachments?: ReadonlyArray<HistoryFile>;
}

/** A file as the history keeps it. */
export interface HistoryFile {
    id: string;
    name: string;
    type: string;
    url: string;
    kind?: string | null;
    sizeBytes?: number | null;
    width?: number | null;
    height?: number | null;
    durationSec?: number | null;
    thumbnailUrl?: string | null;
    thumbnailWidth?: number | null;
    thumbnailHeight?: number | null;
    blurhash?: string | null;
    waveformPeaks?: number[] | null;
}

/** Records something done on this device, by whoever is logged in or picked to check off chores. Answers with the entry's id. */
export async function recordHistory(device: Device, writer: Writer, entry: HistoryEntry): Promise<string> {
    const id = await insertRow(device, writer, 'history_events', {
        id: device.createId(),
        occurred_at: device.now().toISOString(),
        domain: entry.domain,
        action_type: entry.actionType,
        summary: entry.summary,
        source: 'manual',
        actor_id: device.actor(),
        chore_id: entry.choreId ?? null,
        task_series_id: entry.taskSeriesId ?? null,
        task_id: entry.taskId ?? null,
        calendar_item_id: entry.calendarItemId ?? null,
        scheduled_for: entry.scheduledFor ?? null,
        restore_timing: entry.restoreTiming ?? null,
        metadata: entry.metadata ?? {},
    });
    const affected = (entry.affectedMemberIds ?? []).filter((memberId, index, all): memberId is string => Boolean(memberId) && all.indexOf(memberId) === index);
    for (const memberId of affected) await insertRow(device, writer, 'history_event_members', { history_event_id: id, family_member_id: memberId });
    const at = device.now().toISOString();
    for (const file of entry.attachments ?? []) {
        await insertRow(device, writer, 'history_event_attachments', {
            id: file.id,
            history_event_id: id,
            name: file.name,
            type: file.type,
            url: file.url,
            kind: file.kind ?? null,
            size_bytes: file.sizeBytes ?? null,
            width: file.width ?? null,
            height: file.height ?? null,
            duration_sec: file.durationSec ?? null,
            thumbnail_url: file.thumbnailUrl ?? null,
            thumbnail_width: file.thumbnailWidth ?? null,
            thumbnail_height: file.thumbnailHeight ?? null,
            blurhash: file.blurhash ?? null,
            waveform_peaks: file.waveformPeaks ?? null,
            created_at: at,
            updated_at: at,
        });
    }
    return id;
}
