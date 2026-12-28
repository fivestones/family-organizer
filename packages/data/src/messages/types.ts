// Message threads and their messages as a device holds them. Every one is written by the server, which decides
// who is in a thread; a device reads them and asks the server for changes.

import type { Pointer } from '../things/address';

export type MessageThreadType = 'family' | 'parents_only' | 'direct' | 'group';
export type MessageImportance = 'normal' | 'urgent' | 'announcement' | 'needs_ack';
export type MessageNotificationLevel = 'all' | 'mentions' | 'mute' | 'watch';
export type MessageMemberRole = 'member' | 'owner' | 'watcher';

/** Someone's place in a thread, with how they want to hear of it. */
export interface ThreadMember {
    threadId: string;
    familyMemberId: string;
    memberRole: MessageMemberRole;
    notificationLevel: MessageNotificationLevel;
    isArchived: boolean;
    /** ISO 8601, when they pinned it; `null` when it is not pinned. */
    pinnedAt: string | null;
    joinedAt: string | null;
    lastReadAt: string | null;
    lastReadMessageId: string | null;
}

export interface MessageThread {
    id: string;
    threadType: MessageThreadType;
    visibility: string | null;
    threadKey: string | null;
    title: string | null;
    isClosed: boolean;
    createdBy: string | null;
    latestMessageAt: string | null;
    latestMessageAuthorId: string | null;
    latestMessagePreview: string | null;
    /** Whether the newest is something done to it, such as naming it, and not something said. */
    latestIsEvent: boolean;
    /** When someone else last said something urgent in it. */
    latestUrgentAt: string | null;
    createdAt: string;
    updatedAt: string;
    /** Everyone in it. */
    members: ThreadMember[];
    /** The signed-in person's own place in it; `null` for a parent only looking in. */
    membership: ThreadMember | null;
}

export interface MessageFile {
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

export interface MessageReaction {
    familyMemberId: string;
    emoji: string;
    createdAt: string;
}

export interface MessageAcknowledgement {
    familyMemberId: string;
    kind: 'seen' | 'acknowledged';
    createdAt: string;
}

export interface Message {
    id: string;
    threadId: string;
    authorId: string | null;
    body: string;
    importance: MessageImportance;
    isSystem: boolean;
    replyToId: string | null;
    clientNonce: string | null;
    createdAt: string;
    updatedAt: string | null;
    editedAt: string | null;
    /** Until when its author may change it. */
    editableUntil: string | null;
    /** When it was taken down, and why; its body is gone. */
    deletedAt: string | null;
    removedBy: string | null;
    removedReason: string | null;
    /** What in the app it is about. */
    about: Pointer | null;
    attachments: MessageFile[];
    reactions: MessageReaction[];
    acknowledgements: MessageAcknowledgement[];
    /** The message it answers, when that is still there, however far back. */
    replyTo: MessageReplyTarget | null;
}

/** A message as another answers it. */
export type MessageReplyTarget = Omit<Message, 'replyTo'>;

/** A file put up for a message, as the server takes it. */
export interface MessageFileInput {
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
}
