import { currentDevice } from '../powersync/current';
import { askServer } from '../powersync/server';
import type { Pointer } from '../things/address';
import type { MessageFileInput, MessageImportance, MessageNotificationLevel } from './types';

// Every change to messages is the server's to make: it checks who may, writes it, and it reaches every device by
// sync. Each of these needs a connection, and fails at once without one.

const ask = <Answer>(path: string, method: 'GET' | 'POST' | 'DELETE', body?: unknown) => askServer<Answer>(currentDevice(), path, { method, ...(body === undefined ? {} : { body }) });
const at = (id: string) => encodeURIComponent(id);

/** Makes sure the family's thread and the parents' thread exist, with everyone who belongs in them. */
export function ensureStandingThreads(): Promise<{ familyThreadId: string; parentsOnlyThreadId: string }> {
    return ask('/api/messages/bootstrap', 'POST', {});
}

/** The server's clock, which says when a message may still be changed. */
export function messageServerTime(): Promise<{ serverNow: string }> {
    return ask('/api/messages/server-time', 'GET');
}

export interface SendMessageInput {
    threadId: string;
    body?: string;
    attachments?: readonly MessageFileInput[];
    replyToMessageId?: string | null;
    /** What in the app it is about. */
    about?: Pointer | null;
    importance?: MessageImportance;
    /** The same nonce sent twice is one message. */
    clientNonce?: string | null;
    clientTimestamp?: string | null;
}

export function sendMessage(input: SendMessageInput): Promise<{ messageId: string; threadId: string; createdAt: string; alreadySent: boolean }> {
    return ask('/api/messages/messages', 'POST', input);
}

export function editMessage(messageId: string, body: string): Promise<{ messageId: string }> {
    return ask(`/api/messages/messages/${at(messageId)}/edit`, 'POST', { body });
}

/** Says what a message is about, or with nothing that it is about nothing. Its author may, and a parent in the conversation. */
export function pointMessage(messageId: string, about: Pointer | null): Promise<{ messageId: string }> {
    return ask(`/api/messages/messages/${at(messageId)}/about`, 'POST', { about });
}

export function removeMessage(messageId: string, reason?: string | null): Promise<{ messageId: string }> {
    return ask(`/api/messages/messages/${at(messageId)}/remove`, 'POST', { reason: reason || null });
}

export function toggleReaction(messageId: string, emoji: string): Promise<{ active: boolean }> {
    return ask(`/api/messages/messages/${at(messageId)}/reactions`, 'POST', { emoji });
}

export function acknowledgeMessage(messageId: string, kind: 'seen' | 'acknowledged'): Promise<{ kind: 'seen' | 'acknowledged' }> {
    return ask(`/api/messages/messages/${at(messageId)}/acknowledge`, 'POST', { messageId, kind });
}

export function markThreadRead(threadId: string, lastReadMessageId: string): Promise<{ threadId: string; lastReadAt: string; lastReadMessageId: string | null }> {
    return ask(`/api/messages/threads/${at(threadId)}/read`, 'POST', { threadId, lastReadMessageId });
}

export interface ThreadPreferences {
    notificationLevel?: MessageNotificationLevel;
    isArchived?: boolean;
    isPinned?: boolean;
}

export function updateThreadPreferences(threadId: string, preferences: ThreadPreferences): Promise<{ threadId: string }> {
    return ask(`/api/messages/threads/${at(threadId)}/preferences`, 'POST', { threadId, ...preferences });
}

/** Names a group. With nothing for a name, it is called by who is in it. Anyone in it may. */
export function renameGroup(threadId: string, title: string): Promise<{ threadId: string }> {
    return ask(`/api/messages/threads/${at(threadId)}/title`, 'POST', { title });
}

/** Puts more people in a group, with everything already said in it. Anyone in it may. */
export function addToGroup(threadId: string, participantIds: readonly string[]): Promise<{ threadId: string; added: string[] }> {
    return ask(`/api/messages/threads/${at(threadId)}/members`, 'POST', { participantIds });
}

/** A parent looks into a thread they are not in, and hears of it as a watcher. */
export function watchThread(threadId: string): Promise<{ threadId: string }> {
    return ask(`/api/messages/threads/${at(threadId)}/watch`, 'POST', {});
}

export function stopWatchingThread(threadId: string): Promise<{ threadId: string }> {
    return ask(`/api/messages/threads/${at(threadId)}/watch`, 'DELETE');
}
