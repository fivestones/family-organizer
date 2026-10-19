// What the family posts for itself: announcements, queues of things to show in turn, and the house rules. A
// parent writes them; the dashboards show them.

/** A file on an announcement, a queue item or a version of a rule. */
export interface ContentAttachment {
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
    createdAt: string;
    updatedAt: string;
}

/** A file as it was uploaded, to be put on something. */
export interface ContentFileInput {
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

export interface Announcement {
    id: string;
    title: string;
    richTextContent: string | null;
    linkUrl: string | null;
    createdBy: string | null;
    /** When it stops showing by itself. */
    expiresAt: string | null;
    /** When it was taken down, by hand or by expiring. */
    archivedAt: string | null;
    /** Showing: not taken down. */
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    attachments: ContentAttachment[];
}

export type ContentQueueStatus = 'queued' | 'live' | 'archived';

export interface ContentQueueItem {
    id: string;
    categoryId: string;
    title: string;
    richTextContent: string | null;
    linkUrl: string | null;
    status: ContentQueueStatus;
    sortOrder: number;
    /** How long it shows; `null` for the category's own length. */
    durationMs: number | null;
    liveAt: string | null;
    liveUntil: string | null;
    archivedAt: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
    attachments: ContentAttachment[];
}

/** A queue, such as a verse or a word of the week, with its items. */
export interface ContentCategory {
    id: string;
    slug: string;
    name: string;
    /** How long an item shows when it does not say. */
    defaultDurationMs: number;
    /** Start again from the first when nothing is waiting. */
    loopWhenEmpty: boolean;
    createdAt: string;
    updatedAt: string;
    items: ContentQueueItem[];
}

/** A house rule's words at one time. Written once and kept. */
export interface FamilyRuleVersion {
    id: string;
    ruleId: string;
    versionNumber: number;
    richTextContent: string;
    editNote: string | null;
    previousVersionId: string | null;
    createdBy: string | null;
    createdAt: string;
    attachments: ContentAttachment[];
}

export interface FamilyRule {
    id: string;
    title: string;
    sortOrder: number;
    isArchived: boolean;
    /** The version it reads as now. */
    activeVersionId: string;
    createdAt: string;
    updatedAt: string;
    /** Every version, oldest first. */
    versions: FamilyRuleVersion[];
}
