import { currentDevice } from '../powersync/current';
import type { Device } from '../powersync/device';
import { mutate } from '../powersync/mutate';
import { deleteRow, insertRow, readRow, updateRow } from '../powersync/rows';
import { all, first, sqlFor, type Writer } from '../powersync/sql';
import { toContentQueueItem } from './reads';
import type { ContentCategory, ContentFileInput, ContentQueueItem } from './types';

// Changing what the family posts, a parent's to do. Each change is one transaction with the files on it.

type FileOwner = 'announcement_id' | 'queue_item_id' | 'rule_version_id';

const blankAsNone = (value: string | null | undefined): string | null => (typeof value === 'string' && value.trim() ? value : null);
const positiveOrNone = (value: number | null | undefined): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null);

function fileRow(file: ContentFileInput, owner: FileOwner, ownerId: string, now: string, id: string = file.id) {
    return {
        id,
        announcement_id: owner === 'announcement_id' ? ownerId : null,
        queue_item_id: owner === 'queue_item_id' ? ownerId : null,
        rule_version_id: owner === 'rule_version_id' ? ownerId : null,
        name: file.name,
        type: file.type,
        url: file.url,
        kind: blankAsNone(file.kind),
        size_bytes: positiveOrNone(file.sizeBytes),
        width: positiveOrNone(file.width),
        height: positiveOrNone(file.height),
        duration_sec: typeof file.durationSec === 'number' && file.durationSec > 0 ? file.durationSec : null,
        thumbnail_url: blankAsNone(file.thumbnailUrl),
        thumbnail_width: positiveOrNone(file.thumbnailWidth),
        thumbnail_height: positiveOrNone(file.thumbnailHeight),
        blurhash: blankAsNone(file.blurhash),
        waveform_peaks: Array.isArray(file.waveformPeaks) && file.waveformPeaks.length > 0 ? file.waveformPeaks : null,
        created_at: now,
        updated_at: now,
    };
}

/** Makes the files on something exactly these: new ones are added, ones left out are removed. */
async function setFiles(device: Device, writer: Writer, owner: FileOwner, ownerId: string, files: readonly ContentFileInput[], now: string): Promise<void> {
    const held = await all(writer, sqlFor.selectFrom('content_attachments').select('id').where(owner, '=', ownerId));
    const wanted = new Set(files.map((file) => file.id));
    for (const row of held) if (!wanted.has(row.id)) await deleteRow(device, writer, 'content_attachments', row.id);
    const have = new Set(held.map((row) => row.id));
    for (const file of files) if (!have.has(file.id)) await insertRow(device, writer, 'content_attachments', fileRow(file, owner, ownerId, now));
}

async function removeFilesOn(device: Device, writer: Writer, owner: FileOwner, ownerId: string): Promise<void> {
    const held = await all(writer, sqlFor.selectFrom('content_attachments').select('id').where(owner, '=', ownerId));
    for (const row of held) await deleteRow(device, writer, 'content_attachments', row.id);
}

// ---- Announcements ----

export interface AnnouncementDraft {
    /** The announcement being edited; absent for a new one. */
    id?: string | null;
    title: string;
    richTextContent: string;
    linkUrl: string;
    /** When it stops showing by itself; `null` for never. */
    expiresAt: string | null;
    attachments: readonly ContentFileInput[];
}

/** Makes or changes an announcement, which then shows, with exactly these files. Answers with its id. */
export async function saveAnnouncement(draft: AnnouncementDraft): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'saveAnnouncement', async (writer) => {
        const now = device.now().toISOString();
        const fields = {
            title: draft.title.trim(),
            rich_text_content: blankAsNone(draft.richTextContent),
            link_url: blankAsNone(draft.linkUrl?.trim()),
            expires_at: draft.expiresAt || null,
            archived_at: null,
            updated_at: now,
        };
        const held = draft.id ? await readRow(writer, 'announcements', draft.id) : null;
        const id = held ? draft.id! : draft.id || device.createId();
        if (held) await updateRow(device, writer, 'announcements', id, fields);
        else await insertRow(device, writer, 'announcements', { id, ...fields, created_by: device.principal.familyMemberId, created_at: now });
        await setFiles(device, writer, 'announcement_id', id, draft.attachments, now);
        return id;
    });
}

export async function removeAnnouncement(id: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeAnnouncement', async (writer) => {
        await removeFilesOn(device, writer, 'announcement_id', id);
        await deleteRow(device, writer, 'announcements', id);
    });
}

/** Shows a taken-down announcement again, with no end. */
export async function restoreAnnouncement(id: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'restoreAnnouncement', async (writer) => {
        await updateRow(device, writer, 'announcements', id, { archived_at: null, expires_at: null, updated_at: device.now().toISOString() });
    });
}

/** Takes down every showing announcement whose time is up. Answers with how many. */
export async function expireAnnouncements(): Promise<number> {
    const device = currentDevice();
    const now = device.now().toISOString();
    const due = await all(device.db, sqlFor.selectFrom('announcements').select(['id', 'expires_at']).where('archived_at', 'is', null).where('expires_at', 'is not', null));
    const expired = due.filter((row) => row.expires_at && Date.parse(row.expires_at) <= Date.parse(now));
    if (expired.length === 0) return 0;
    return mutate(device, 'expireAnnouncements', async (writer) => {
        for (const row of expired) await updateRow(device, writer, 'announcements', row.id, { archived_at: now, updated_at: now });
        return expired.length;
    });
}

// ---- The content queues ----

export interface ContentCategoryDraft {
    id?: string | null;
    name: string;
    slug: string;
    defaultDurationMs: number;
    loopWhenEmpty: boolean;
}

export async function saveContentCategory(draft: ContentCategoryDraft): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'saveContentCategory', async (writer) => {
        const now = device.now().toISOString();
        const fields = { name: draft.name.trim(), slug: draft.slug.trim(), default_duration_ms: Math.max(0, Math.round(draft.defaultDurationMs)), loop_when_empty: draft.loopWhenEmpty, updated_at: now };
        const held = draft.id ? await readRow(writer, 'content_categories', draft.id) : null;
        const id = held ? draft.id! : draft.id || device.createId();
        if (held) await updateRow(device, writer, 'content_categories', id, fields);
        else await insertRow(device, writer, 'content_categories', { id, ...fields, created_at: now });
        return id;
    });
}

/** Removes a queue with its items and their files. */
export async function removeContentCategory(id: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeContentCategory', async (writer) => {
        const items = await all(writer, sqlFor.selectFrom('content_queue_items').select('id').where('category_id', '=', id));
        for (const item of items) {
            await removeFilesOn(device, writer, 'queue_item_id', item.id);
            await deleteRow(device, writer, 'content_queue_items', item.id);
        }
        await deleteRow(device, writer, 'content_categories', id);
    });
}

export interface ContentQueueItemDraft {
    id?: string | null;
    categoryId: string;
    title: string;
    richTextContent: string;
    linkUrl: string;
    /** How long it shows; nothing for the category's own length. */
    durationMs: number | null;
    /** Where a new item goes in its queue. */
    sortOrder: number;
    attachments: readonly ContentFileInput[];
}

/** Adds an item to a queue, waiting its turn, or changes one, with exactly these files. Answers with its id. */
export async function saveContentQueueItem(draft: ContentQueueItemDraft): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'saveContentQueueItem', async (writer) => {
        const now = device.now().toISOString();
        const fields = { title: draft.title.trim(), rich_text_content: blankAsNone(draft.richTextContent), link_url: blankAsNone(draft.linkUrl?.trim()), duration_ms: positiveOrNone(draft.durationMs), updated_at: now };
        const held = draft.id ? await readRow(writer, 'content_queue_items', draft.id) : null;
        const id = held ? draft.id! : draft.id || device.createId();
        if (held) await updateRow(device, writer, 'content_queue_items', id, fields);
        else await insertRow(device, writer, 'content_queue_items', { id, ...fields, category_id: draft.categoryId, status: 'queued', sort_order: draft.sortOrder, created_by: device.principal.familyMemberId, created_at: now });
        await setFiles(device, writer, 'queue_item_id', id, draft.attachments, now);
        return id;
    });
}

export async function removeContentQueueItem(id: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'removeContentQueueItem', async (writer) => {
        await removeFilesOn(device, writer, 'queue_item_id', id);
        await deleteRow(device, writer, 'content_queue_items', id);
    });
}

/** A change to one queue item, in the columns it touches. */
export interface QueueItemChange {
    id: string;
    status: 'queued' | 'live' | 'archived';
    liveAt?: string | null;
    liveUntil?: string | null;
    archivedAt?: string | null;
    sortOrder?: number;
}

const showingFor = (item: Pick<ContentQueueItem, 'durationMs'>, category: Pick<ContentCategory, 'defaultDurationMs'>): number =>
    item.durationMs && item.durationMs > 0 ? item.durationMs : category.defaultDurationMs;

/**
 * How a queue moves on at a moment: what is showing is put away once its time is up (or at once, when forced), and
 * the first item waiting is shown for its length. A queue that loops starts again from the first when nothing is
 * waiting. Nothing, while what is showing still has time.
 */
export function contentQueueAdvance(category: Pick<ContentCategory, 'defaultDurationMs' | 'loopWhenEmpty'>, items: readonly ContentQueueItem[], now: Date, force = false): QueueItemChange[] {
    const changes: QueueItemChange[] = [];
    const at = now.toISOString();
    const live = items.find((item) => item.status === 'live');
    if (live) {
        if (!force && (!live.liveUntil || new Date(live.liveUntil) > now)) return [];
        changes.push({ id: live.id, status: 'archived', archivedAt: at });
    }

    const bySortOrder = (left: ContentQueueItem, right: ContentQueueItem) => left.sortOrder - right.sortOrder;
    let waiting = items.filter((item) => item.status === 'queued').sort(bySortOrder);
    if (waiting.length === 0 && category.loopWhenEmpty) {
        waiting = items.filter((item) => item.status === 'archived' && item.id !== live?.id).sort(bySortOrder);
        for (const item of waiting) changes.push({ id: item.id, status: 'queued', liveAt: null, liveUntil: null, archivedAt: null });
    }

    const next = waiting[0];
    if (next) {
        const promoted = { id: next.id, status: 'live' as const, liveAt: at, liveUntil: new Date(now.getTime() + showingFor(next, category)).toISOString() };
        const looped = changes.findIndex((change) => change.id === next.id);
        if (looped >= 0) changes[looped] = { ...changes[looped], ...promoted };
        else changes.push(promoted);
    }
    return changes;
}

async function applyQueueChanges(device: Device, writer: Writer, changes: readonly QueueItemChange[], now: string): Promise<void> {
    for (const change of changes) {
        const columns: Record<string, unknown> = { status: change.status, updated_at: now };
        if (change.liveAt !== undefined) columns.live_at = change.liveAt;
        if (change.liveUntil !== undefined) columns.live_until = change.liveUntil;
        if (change.archivedAt !== undefined) columns.archived_at = change.archivedAt;
        if (change.sortOrder !== undefined) columns.sort_order = change.sortOrder;
        await updateRow(device, writer, 'content_queue_items', change.id, columns);
    }
}

async function queueOf(writer: Writer, categoryId: string) {
    const category = await first(writer, sqlFor.selectFrom('content_categories').select(['id', 'default_duration_ms', 'loop_when_empty']).where('id', '=', categoryId));
    if (!category) throw new Error('That queue no longer exists.');
    const items = (await all(writer, sqlFor.selectFrom('content_queue_items').selectAll().where('category_id', '=', categoryId))).map((row) => toContentQueueItem(row));
    return { category: { defaultDurationMs: category.default_duration_ms ?? 0, loopWhenEmpty: category.loop_when_empty === 1 }, items };
}

/** Moves a queue on if its time is up, or at once when forced. Answers with whether anything changed. */
export async function advanceContentQueue(categoryId: string, options: { force?: boolean } = {}): Promise<boolean> {
    const device = currentDevice();
    return mutate(device, 'advanceContentQueue', async (writer) => {
        const now = device.now();
        const { category, items } = await queueOf(writer, categoryId);
        const changes = contentQueueAdvance(category, items, now, options.force === true);
        await applyQueueChanges(device, writer, changes, now.toISOString());
        return changes.length > 0;
    });
}

/** Shows an item now, for its length, putting away what was showing. */
export async function makeContentQueueItemLive(itemId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'makeContentQueueItemLive', async (writer) => {
        const now = device.now();
        const held = await first(writer, sqlFor.selectFrom('content_queue_items').select('category_id').where('id', '=', itemId));
        if (!held?.category_id) throw new Error('That item no longer exists.');
        const { category, items } = await queueOf(writer, held.category_id);
        const item = items.find((candidate) => candidate.id === itemId)!;
        const at = now.toISOString();
        const changes: QueueItemChange[] = items.filter((candidate) => candidate.status === 'live' && candidate.id !== itemId).map((live) => ({ id: live.id, status: 'archived', archivedAt: at }));
        changes.push({ id: itemId, status: 'live', liveAt: at, liveUntil: new Date(now.getTime() + showingFor(item, category)).toISOString() });
        await applyQueueChanges(device, writer, changes, at);
    });
}

export async function archiveContentQueueItem(itemId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'archiveContentQueueItem', async (writer) => {
        const now = device.now().toISOString();
        await applyQueueChanges(device, writer, [{ id: itemId, status: 'archived', archivedAt: now }], now);
    });
}

/** Puts an item back in its queue, last. */
export async function requeueContentQueueItem(itemId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'requeueContentQueueItem', async (writer) => {
        const now = device.now().toISOString();
        const held = await first(writer, sqlFor.selectFrom('content_queue_items').select('category_id').where('id', '=', itemId));
        if (!held?.category_id) throw new Error('That item no longer exists.');
        const places = await all(writer, sqlFor.selectFrom('content_queue_items').select('sort_order').where('category_id', '=', held.category_id));
        const last = places.reduce((highest, row) => Math.max(highest, row.sort_order ?? 0), 0);
        await applyQueueChanges(device, writer, [{ id: itemId, status: 'queued', sortOrder: last + 1, archivedAt: null, liveAt: null, liveUntil: null }], now);
    });
}

// ---- The house rules ----

/** Makes a rule with its first version. Answers with its id. */
export async function createFamilyRule(input: { title: string; richTextContent: string }): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'createFamilyRule', async (writer) => {
        const now = device.now().toISOString();
        const places = await all(writer, sqlFor.selectFrom('family_rules').select('sort_order'));
        const last = places.reduce((highest, row) => Math.max(highest, row.sort_order ?? 0), 0);
        const ruleId = device.createId();
        const versionId = device.createId();
        // The rule and its first version name each other; the database checks that when the transaction ends.
        await insertRow(device, writer, 'family_rules', { id: ruleId, title: input.title.trim(), sort_order: last + 1, is_archived: false, active_version_id: versionId, created_at: now, updated_at: now });
        await insertRow(device, writer, 'family_rule_versions', {
            id: versionId,
            rule_id: ruleId,
            version_number: 1,
            rich_text_content: input.richTextContent,
            edit_note: 'Initial version',
            previous_version_id: null,
            created_by: device.principal.familyMemberId,
            created_at: now,
        });
        return ruleId;
    });
}

/**
 * Writes a rule's words again as a new version, which it then reads as; the old ones are kept as they were. The
 * files kept from the version before are put on the new one too, beside any new ones. Answers with its id.
 */
export async function reviseFamilyRule(input: { ruleId: string; richTextContent: string; editNote?: string | null; attachments: readonly ContentFileInput[] }): Promise<string> {
    const device = currentDevice();
    return mutate(device, 'reviseFamilyRule', async (writer) => {
        const now = device.now().toISOString();
        const rule = await first(writer, sqlFor.selectFrom('family_rules').select(['id', 'active_version_id']).where('id', '=', input.ruleId));
        if (!rule) throw new Error('That rule no longer exists.');
        const numbers = await all(writer, sqlFor.selectFrom('family_rule_versions').select('version_number').where('rule_id', '=', input.ruleId));
        const versionNumber = numbers.reduce((highest, row) => Math.max(highest, row.version_number ?? 0), 0) + 1;
        const versionId = device.createId();
        await insertRow(device, writer, 'family_rule_versions', {
            id: versionId,
            rule_id: input.ruleId,
            version_number: versionNumber,
            rich_text_content: input.richTextContent,
            edit_note: blankAsNone(input.editNote),
            previous_version_id: rule.active_version_id,
            created_by: device.principal.familyMemberId,
            created_at: now,
        });
        // A file belongs to one version, which is never changed, so one kept from before is put on this one afresh.
        const kept = rule.active_version_id ? await all(writer, sqlFor.selectFrom('content_attachments').select('id').where('rule_version_id', '=', rule.active_version_id)) : [];
        const keptIds = new Set(kept.map((row) => row.id));
        for (const file of input.attachments) {
            await insertRow(device, writer, 'content_attachments', fileRow(file, 'rule_version_id', versionId, now, keptIds.has(file.id) ? device.createId() : file.id));
        }
        await updateRow(device, writer, 'family_rules', input.ruleId, { active_version_id: versionId, updated_at: now });
        return versionId;
    });
}

export async function archiveFamilyRule(ruleId: string): Promise<void> {
    const device = currentDevice();
    return mutate(device, 'archiveFamilyRule', async (writer) => {
        await updateRow(device, writer, 'family_rules', ruleId, { is_archived: true, updated_at: device.now().toISOString() });
    });
}
