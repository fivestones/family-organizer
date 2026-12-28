import type { Pointer } from '@family-organizer/data/things/address';

export const MESSAGE_THREAD_TYPES = ['family', 'parents_only', 'direct', 'group'] as const;
export const MESSAGE_VISIBILITIES = ['family', 'parents_only', 'members'] as const;
export const MESSAGE_IMPORTANCE_LEVELS = ['normal', 'urgent', 'announcement', 'needs_ack'] as const;
export const MESSAGE_NOTIFICATION_LEVELS = ['all', 'mentions', 'mute', 'watch'] as const;
export const MESSAGE_MEMBER_ROLES = ['member', 'owner', 'watcher'] as const;

export type MessageThreadType = (typeof MESSAGE_THREAD_TYPES)[number];
export type MessageVisibility = (typeof MESSAGE_VISIBILITIES)[number];
export type MessageImportance = (typeof MESSAGE_IMPORTANCE_LEVELS)[number];
export type MessageNotificationLevel = (typeof MESSAGE_NOTIFICATION_LEVELS)[number];
export type MessageMemberRole = (typeof MESSAGE_MEMBER_ROLES)[number];

export type UploadedMessageAttachment = {
    id: string;
    name: string;
    url: string;
    type: string;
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
};

export type CreateThreadRequest = {
    /** `between` is whatever conversation these people already have, or a new one. */
    threadType: MessageThreadType | 'between';
    participantIds?: string[];
    title?: string;
};

export type SendMessageRequest = {
    threadId: string;
    body?: string;
    attachments?: UploadedMessageAttachment[];
    replyToMessageId?: string | null;
    /** What in the app it is about. */
    about?: Pointer | null;
    importance?: MessageImportance;
    clientNonce?: string | null;
    clientTimestamp?: string | null;
};

export type EditMessageRequest = {
    messageId: string;
    body: string;
};

export type PointMessageRequest = {
    messageId: string;
    about: Pointer | null;
};

export type ThreadPreferencesRequest = {
    threadId: string;
    notificationLevel?: MessageNotificationLevel;
    isArchived?: boolean;
    isPinned?: boolean;
};

export type ToggleReactionRequest = {
    messageId: string;
    emoji: string;
};

export type AcknowledgeMessageRequest = {
    messageId: string;
    kind: 'seen' | 'acknowledged';
};

export type MarkReadRequest = {
    threadId: string;
    lastReadMessageId: string;
};
