import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import type { ClientDatabase } from '../powersync/schema';
import { all, flag, fromJson, sqlFor, type Reader } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { Announcement, ContentAttachment, ContentCategory, ContentQueueItem, ContentQueueStatus, FamilyRule, FamilyRuleVersion } from './types';

// Announcements, the content queues and the house rules as a device holds them, each with its files.

type AttachmentRow = ClientDatabase['content_attachments'];
type AnnouncementRow = ClientDatabase['announcements'];
type CategoryRow = ClientDatabase['content_categories'];
type ItemRow = ClientDatabase['content_queue_items'];
type RuleRow = ClientDatabase['family_rules'];
type VersionRow = ClientDatabase['family_rule_versions'];

export function toContentAttachment(row: AttachmentRow): ContentAttachment {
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
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
    };
}

/** Files, by what they are on. */
function filesBy(rows: readonly AttachmentRow[], column: 'announcement_id' | 'queue_item_id' | 'rule_version_id'): Map<string, ContentAttachment[]> {
    const map = new Map<string, ContentAttachment[]>();
    for (const row of rows) {
        const owner = row[column];
        if (owner) map.set(owner, [...(map.get(owner) ?? []), toContentAttachment(row)]);
    }
    return map;
}

const filesOn = (reader: Reader, column: 'announcement_id' | 'queue_item_id' | 'rule_version_id') =>
    all<AttachmentRow>(reader, sqlFor.selectFrom('content_attachments').selectAll().where(column, 'is not', null).orderBy('created_at').orderBy('id'));

// ---- Announcements ----

export interface RawAnnouncements {
    announcements: AnnouncementRow[];
    files: AttachmentRow[];
}

export async function readAnnouncements(reader: Reader): Promise<RawAnnouncements> {
    return {
        announcements: await all<AnnouncementRow>(reader, sqlFor.selectFrom('announcements').selectAll().orderBy('created_at').orderBy('id')),
        files: await filesOn(reader, 'announcement_id'),
    };
}

export function toAnnouncements(raw: RawAnnouncements): Announcement[] {
    const files = filesBy(raw.files, 'announcement_id');
    return raw.announcements.map((row) => ({
        id: row.id,
        title: row.title ?? '',
        richTextContent: row.rich_text_content,
        linkUrl: row.link_url,
        createdBy: row.created_by,
        expiresAt: row.expires_at,
        archivedAt: row.archived_at,
        isActive: row.archived_at === null,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        attachments: files.get(row.id) ?? [],
    }));
}

const NO_ANNOUNCEMENTS: Announcement[] = [];

/** Live. Every announcement, showing or taken down, with its files. */
export function useAnnouncements(options?: ReadOptions): QueryResult<Announcement[]> {
    return useLiveRead(currentDevice().db, ['announcements', 'content_attachments'], readAnnouncements, toAnnouncements, NO_ANNOUNCEMENTS, [], options);
}

// ---- The content queues ----

export interface RawContentQueues {
    categories: CategoryRow[];
    items: ItemRow[];
    files: AttachmentRow[];
}

export async function readContentQueues(reader: Reader): Promise<RawContentQueues> {
    return {
        categories: await all<CategoryRow>(reader, sqlFor.selectFrom('content_categories').selectAll().orderBy('created_at').orderBy('id')),
        items: await all<ItemRow>(reader, sqlFor.selectFrom('content_queue_items').selectAll().orderBy('sort_order').orderBy('created_at').orderBy('id')),
        files: await filesOn(reader, 'queue_item_id'),
    };
}

const STATUSES: readonly ContentQueueStatus[] = ['queued', 'live', 'archived'];

export function toContentQueueItem(row: ItemRow, attachments: ContentAttachment[] = []): ContentQueueItem {
    return {
        id: row.id,
        categoryId: row.category_id ?? '',
        title: row.title ?? '',
        richTextContent: row.rich_text_content,
        linkUrl: row.link_url,
        status: STATUSES.includes(row.status as ContentQueueStatus) ? (row.status as ContentQueueStatus) : 'queued',
        sortOrder: row.sort_order ?? 0,
        durationMs: row.duration_ms,
        liveAt: row.live_at,
        liveUntil: row.live_until,
        archivedAt: row.archived_at,
        createdBy: row.created_by,
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        attachments,
    };
}

export function toContentQueues(raw: RawContentQueues): ContentCategory[] {
    const files = filesBy(raw.files, 'queue_item_id');
    const itemsOf = new Map<string, ContentQueueItem[]>();
    for (const row of raw.items) {
        if (!row.category_id) continue;
        itemsOf.set(row.category_id, [...(itemsOf.get(row.category_id) ?? []), toContentQueueItem(row, files.get(row.id) ?? [])]);
    }
    return raw.categories.map((row) => ({
        id: row.id,
        slug: row.slug ?? '',
        name: row.name ?? '',
        defaultDurationMs: row.default_duration_ms ?? 0,
        loopWhenEmpty: flag(row.loop_when_empty),
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        items: itemsOf.get(row.id) ?? [],
    }));
}

const NO_QUEUES: ContentCategory[] = [];

/** Live. Every content queue, with its items in order and their files. */
export function useContentQueues(options?: ReadOptions): QueryResult<ContentCategory[]> {
    return useLiveRead(currentDevice().db, ['content_categories', 'content_queue_items', 'content_attachments'], readContentQueues, toContentQueues, NO_QUEUES, [], options);
}

// ---- The house rules ----

export interface RawFamilyRules {
    rules: RuleRow[];
    versions: VersionRow[];
    files: AttachmentRow[];
}

export async function readFamilyRules(reader: Reader): Promise<RawFamilyRules> {
    return {
        rules: await all<RuleRow>(reader, sqlFor.selectFrom('family_rules').selectAll().orderBy('sort_order').orderBy('created_at').orderBy('id')),
        versions: await all<VersionRow>(reader, sqlFor.selectFrom('family_rule_versions').selectAll().orderBy('version_number').orderBy('id')),
        files: await filesOn(reader, 'rule_version_id'),
    };
}

export function toFamilyRules(raw: RawFamilyRules): FamilyRule[] {
    const files = filesBy(raw.files, 'rule_version_id');
    const versionsOf = new Map<string, FamilyRuleVersion[]>();
    for (const row of raw.versions) {
        if (!row.rule_id) continue;
        const version: FamilyRuleVersion = {
            id: row.id,
            ruleId: row.rule_id,
            versionNumber: row.version_number ?? 0,
            richTextContent: row.rich_text_content ?? '',
            editNote: row.edit_note,
            previousVersionId: row.previous_version_id,
            createdBy: row.created_by,
            createdAt: row.created_at ?? '',
            attachments: files.get(row.id) ?? [],
        };
        versionsOf.set(row.rule_id, [...(versionsOf.get(row.rule_id) ?? []), version]);
    }
    return raw.rules.map((row) => ({
        id: row.id,
        title: row.title ?? '',
        sortOrder: row.sort_order ?? 0,
        isArchived: flag(row.is_archived),
        activeVersionId: row.active_version_id ?? '',
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        versions: versionsOf.get(row.id) ?? [],
    }));
}

const NO_RULES: FamilyRule[] = [];

/** Live. Every house rule in the family's order, archived ones too, with every version and its files. */
export function useFamilyRules(options?: ReadOptions): QueryResult<FamilyRule[]> {
    return useLiveRead(currentDevice().db, ['family_rules', 'family_rule_versions', 'content_attachments'], readFamilyRules, toFamilyRules, NO_RULES, [], options);
}
