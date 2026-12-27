import { getThreadDisplayName, getThreadMembersSummary, getThreadPreviewText, getThreadTypeLabel, isParentOverseeingThread } from '../../../../lib/message-thread-display';
import { memberName } from '../names';

// What the Messages tab says of a thread and of a message, from what the device holds.

/** How much a message matters, by its writer. Only a parent chooses one. */
export const IMPORTANCE = [
  { key: 'normal', label: 'Normal' },
  { key: 'urgent', label: 'Urgent', tone: 'danger' },
  { key: 'announcement', label: 'Announcement', tone: 'warning' },
  { key: 'needs_ack', label: 'Needs ack', tone: 'success' },
];
export const REACTIONS = ['👍', '❤️', '😂', '🔥'];

export const namesOf = (family) => new Map(family.map(({ id }) => [id, memberName(family, id)]));

/** A thread as it is shown to `member`. */
export function describeThread(thread, names, member) {
  const readAt = thread.membership?.lastReadAt || '';
  return {
    thread,
    name: getThreadDisplayName(thread, names, member.id),
    people: getThreadMembersSummary(thread, names, member.id),
    preview: getThreadPreviewText(thread),
    kind: getThreadTypeLabel(thread),
    isOverseen: isParentOverseeingThread(thread, member.role),
    isPinned: Boolean(thread.membership?.pinnedAt),
    // A thread someone only looks in on has nothing of theirs to read.
    isUnread: Boolean(thread.membership && thread.latestMessageAt && thread.latestMessageAt > readAt),
  };
}

/**
 * The threads to list, pinned ones first and then the latest. A parent's device holds the whole family's: those they are
 * not in are listed only while they are `overseeing`.
 */
export function listThreads(threads, { names, member, overseeing, search }) {
  const query = search.trim().toLowerCase();
  return threads
    .filter(({ membership }) => (membership ? !membership.isArchived : overseeing && member.role === 'parent'))
    .map((thread) => describeThread(thread, names, member))
    .filter(({ thread, name }) => {
      if (!query) return true;
      const people = thread.members.map(({ familyMemberId }) => names.get(familyMemberId) || '');
      return [name, thread.title || '', thread.latestMessagePreview || '', ...people].join(' ').toLowerCase().includes(query);
    })
    .sort((left, right) => right.isPinned - left.isPinned || (right.thread.latestMessageAt || '').localeCompare(left.thread.latestMessageAt || ''));
}

/** A message in a line or two, for another that answers it. */
export function replyPreview(message) {
  if (message.deletedAt) return message.removedReason || 'Original message removed';
  const { attachments } = message;
  if (message.body.trim()) return message.body.trim();
  if (attachments.length === 1) return `Attachment: ${attachments[0].name || 'Attachment'}`;
  return attachments.length > 1 ? `${attachments.length} attachments` : 'Message';
}

export function typingLine(typing) {
  if (typing.length === 0) return '';
  if (typing.length === 1) return `${typing[0].name} is typing…`;
  return `${typing[0].name} and ${typing.length === 2 ? typing[1].name : `${typing.length - 1} others`} are typing…`;
}

/** Who has said they saw a message that asks for it. */
export const acknowledgedBy = (message) => message.acknowledgements.filter(({ kind }) => kind === 'acknowledged').map(({ familyMemberId }) => familyMemberId);
