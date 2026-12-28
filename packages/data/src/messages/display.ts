import { getAttachmentKind } from '@family-organizer/shared-core';
import { addDays, dayName, monthDayName, wallClock, weekdayName, type DayNameOptions } from '../chores/family-day';
import type { Day } from '../chores/types';
import { VOICE_NAME } from './voice';
import type { Message, MessageFile, MessageImportance, MessageReplyTarget, MessageThread, MessageThreadType, ThreadMember } from './types';

// How a conversation is laid out and what is said about it, for the website and the phone. How each draws it is its own.

/** What a message can be given at a touch, as in Signal, and the fire the family had. */
export const QUICK_REACTIONS: readonly string[] = ['❤️', '👍', '👎', '😂', '😮', '😢', '🔥'];

/**
 * What else it can be given, behind the "…" after those: most of Telegram's own set, less what is not for a family, and
 * a few for a home.
 */
export const MORE_REACTIONS: readonly string[] = [
    '🥰', '😍', '🤩', '😁', '🤣', '😎', '🤗', '😇',
    '🙏', '👏', '👌', '🤝', '💪', '🫡', '🤷', '👀',
    '🎉', '🏆', '💯', '⚡', '✅', '❤️‍🔥', '💔', '🕊️',
    '🤔', '🤨', '😐', '😴', '🥱', '🤓', '✍️', '🙈',
    '😭', '😱', '🤯', '😨', '😡', '🥴', '🤪', '🤮',
    '🦄', '🐳', '👻', '🤡', '💩', '🌚', '🎂', '🍕',
];

/** What a parent can say of a message as they send it. `sent` is on the message, and `about` is what it does. */
export const MESSAGE_MARKS: ReadonlyArray<{ importance: Exclude<MessageImportance, 'normal'>; name: string; sent: string; about: string }> = [
    { importance: 'needs_ack', name: 'Ask everyone to acknowledge', sent: 'Please acknowledge', about: 'It gets an Acknowledge button, and you see who has pressed it.' },
    { importance: 'urgent', name: 'Mark as urgent', sent: 'Urgent', about: 'It says Urgent over the message, and gets through quiet hours.' },
    { importance: 'announcement', name: 'Mark as an announcement', sent: 'Announcement', about: 'It says Announcement over the message. In the family’s chat it is also kept in the history.' },
];

type Names = ReadonlyMap<string, string>;
const nameIn = (names: Names, id: string | null) => (id && names.get(id)) || 'Unknown';

// ---- A thread ----

export interface ThreadInWords {
    name: string;
    /** Who is in it, where its name does not say: empty for two people, and for a group that goes by its people. */
    people: string;
    /** The others in it, in the order they joined. */
    others: string[];
    /** A child's thread, or two others', that a parent is only looking in on. */
    isOverseen: boolean;
}

const listed = (names: readonly string[]) => names.join(', ');

/**
 * Whether a group's title is only its people's names. The server used to write them there when nobody gave it a name,
 * and it may still have someone who has since left the family.
 */
export function isCalledByItsPeople(title: string, names: readonly string[]): boolean {
    const parts = title.split(',').map((part) => part.trim().toLowerCase());
    return parts.length > 1 && names.every((name) => parts.includes(name.trim().toLowerCase()));
}

/** A thread as it is called to `me`. A group nobody named goes by the others in it. */
export function threadInWords(thread: MessageThread, names: Names, me: string): ThreadInWords {
    const everyone = thread.members.filter(({ memberRole }) => memberRole !== 'watcher').map(({ familyMemberId }) => familyMemberId);
    const others = everyone.filter((id) => id !== me);
    const called = listed(others.map((id) => nameIn(names, id)));
    const words = (name: string, people: string) => ({ name, people, others, isOverseen: thread.membership === null });
    if (thread.threadType === 'family') return words(thread.title || 'Family', 'Everyone in the family');
    if (thread.threadType === 'parents_only') return words(thread.title || 'Parents', 'Parents only');
    if (thread.threadType === 'direct') return words(called || thread.title || 'Conversation', '');
    const allNames = everyone.map((id) => nameIn(names, id));
    const isNamed = Boolean(thread.title) && !isCalledByItsPeople(thread.title as string, allNames);
    if (!isNamed) return words(called || thread.title || 'Group', '');
    return words(thread.title as string, listed([...others.map((id) => nameIn(names, id)), ...(others.length < everyone.length ? ['you'] : [])]));
}

/** A thread as far as who it is between goes. */
export type ThreadBetween = Pick<MessageThread, 'id' | 'threadType' | 'title' | 'latestMessageAt'> & { members: ReadonlyArray<Pick<ThreadMember, 'familyMemberId' | 'memberRole'>> };

/**
 * The conversation exactly these people have: the direct one for two, the family's for everyone in it, or else the
 * latest group of theirs that nobody has named. A named one is for something of its own. `null` where they have none yet.
 */
export function conversationBetween<Thread extends ThreadBetween>(threads: readonly Thread[], people: ReadonlySet<string>, family: Names): Thread | null {
    const isTheirs = (thread: Thread) => {
        const inIt = peopleIn(thread);
        return inIt.length === people.size && inIt.every((id) => people.has(id));
    };
    const names = Array.from(people, (id) => nameIn(family, id));
    const isUnnamed = ({ title }: Thread) => !title || isCalledByItsPeople(title, names);
    const ofKind = (type: MessageThreadType) => threads.filter((thread) => thread.threadType === type && isTheirs(thread));
    if (people.size === 2) return ofKind('direct')[0] ?? null;
    if (people.size === family.size) return ofKind('family')[0] ?? null;
    const said = ({ latestMessageAt }: Thread) => latestMessageAt ?? '';
    return ofKind('group').filter(isUnnamed).sort((left, right) => said(right).localeCompare(said(left)) || left.id.localeCompare(right.id))[0] ?? null;
}

/** Everyone in a conversation who has a part in it, and is not only looking in. */
export const peopleIn = ({ members }: Pick<ThreadBetween, 'members'>): string[] => members.filter(({ memberRole }) => memberRole !== 'watcher').map(({ familyMemberId }) => familyMemberId);

/**
 * Where a message about a thing goes, for the people it is meant for: on in the conversation the thing was last discussed
 * in, while it is still theirs, and otherwise in the one they have.
 */
export function threadFor<Thread extends ThreadBetween>(threads: readonly Thread[], people: ReadonlySet<string>, family: Names, lastIn: string | null): Thread | null {
    const last = threads.find(({ id }) => id === lastIn);
    const isStillTheirs = last && peopleIn(last).length === people.size && peopleIn(last).every((id) => people.has(id));
    return isStillTheirs ? last : conversationBetween(threads, people, family);
}

/** Who a conversation is between, for a line that says so: "You and Sam". One with a name of its own goes by it. */
export function threadPeople(thread: MessageThread, names: Names, me: string): string {
    const { name, people, others, isOverseen } = threadInWords(thread, names, me);
    if (thread.threadType === 'family') return people;
    if (thread.threadType === 'parents_only' || people) return name;
    const all = [...(isOverseen ? [] : ['You']), ...others.map((id) => nameIn(names, id))];
    return all.length > 1 ? `${listed(all.slice(0, -1))} and ${all[all.length - 1]}` : all[0] ?? name;
}

const FILE_WORDS: Partial<Record<ReturnType<typeof getAttachmentKind>, string>> = { image: '📷 Photo', video: '🎥 Video', audio: '🎤 Audio' };

/** The files of a message in a word or two. */
export function filesInWords(files: ReadonlyArray<Pick<MessageFile, 'name' | 'kind' | 'type' | 'url'>>): string {
    if (files.length === 0) return '';
    const [only, another] = files;
    if (only && !another && only.name.startsWith(VOICE_NAME)) return `🎤 ${VOICE_NAME}`;
    if (only && !another) return FILE_WORDS[getAttachmentKind(only)] ?? `📎 ${only.name || 'File'}`;
    return files.every((file) => getAttachmentKind(file) === 'image') ? `📷 ${files.length} photos` : `📎 ${files.length} files`;
}

/** The newest message of a thread in a line, with who said it where that is not plain. */
export function threadPreview(thread: MessageThread, names: Names, me: string): string {
    const said = thread.latestMessagePreview;
    if (!said) return 'No messages yet';
    // The server says only what the one file is called.
    const file = said.startsWith('Attachment: ') ? said.slice('Attachment: '.length) : null;
    const text = file === null ? said : filesInWords([{ name: file, kind: null, type: '', url: file }]);
    const from = thread.latestMessageAuthorId;
    if (!from) return text;
    if (thread.latestIsEvent) return `${from === me ? 'You' : nameIn(names, from)} ${text}`;
    if (from === me) return `You: ${text}`;
    return thread.threadType === 'direct' && thread.membership ? text : `${nameIn(names, from)}: ${text}`;
}

export interface ArrangedThreads {
    pinned: MessageThread[];
    chats: MessageThread[];
    /** Those a parent is not in and can look in on. */
    overseen: MessageThread[];
    archived: MessageThread[];
}

/**
 * The threads as a list shows them, the newest said first. An archived one with something unread in it is back among
 * the others. `search` keeps those with it in their name, their people or their newest message.
 */
export function arrangeThreads(
    threads: readonly MessageThread[],
    { names, me, unread, search = '' }: { names: Names; me: string; unread: ReadonlyMap<string, number>; search?: string }
): ArrangedThreads {
    const wanted = search.trim().toLowerCase();
    const isWanted = (thread: MessageThread) => {
        const { name } = threadInWords(thread, names, me);
        const people = thread.members.map(({ familyMemberId }) => nameIn(names, familyMemberId));
        return [name, ...people, thread.latestMessagePreview ?? ''].some((words) => words.toLowerCase().includes(wanted));
    };
    const newest = ({ latestMessageAt, createdAt }: MessageThread) => Date.parse(latestMessageAt ?? createdAt) || 0;
    const shown = (wanted ? threads.filter(isWanted) : [...threads]).sort((left, right) => newest(right) - newest(left));
    const arranged: ArrangedThreads = { pinned: [], chats: [], overseen: [], archived: [] };
    for (const thread of shown) {
        const { membership } = thread;
        if (!membership) arranged.overseen.push(thread);
        else if (membership.isArchived && !unread.get(thread.id)) arranged.archived.push(thread);
        else (membership.pinnedAt ? arranged.pinned : arranged.chats).push(thread);
    }
    return arranged;
}

// ---- When ----

const MINUTE = 60_000;
const timeOfDay = (date: Date, locale?: string) => date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });

/** When a message was sent, beside others of the same day: "Now", "5m", and then the time. */
export function messageTime(sentAt: string, now: number, locale?: string): string {
    const date = new Date(sentAt);
    const age = now - date.getTime();
    if (Number.isNaN(age)) return '';
    if (age < MINUTE) return 'Now';
    return age < 60 * MINUTE ? `${Math.floor(age / MINUTE)}m` : timeOfDay(date, locale);
}

/** When something was last said in a thread, as short as it can be: the time today, the weekday this week, and then the date. */
export function threadTime(at: string | null, now: number, { today, locale }: DayNameOptions = {}): string {
    if (!at) return '';
    const date = new Date(at);
    const day = dayOf(date);
    const thisDay = today ?? dayOf(new Date(now));
    if (day >= thisDay) return messageTime(at, now, locale);
    if (day > addDays(thisDay, -7)) return weekdayName(day, 'short', locale);
    return day.slice(0, 4) === thisDay.slice(0, 4) ? monthDayName(day, locale) : date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

const two = (value: number) => String(value).padStart(2, '0');
const dayOf = (date: Date): Day => wallClock(date).day;

function dayInThread(day: Day, options: DayNameOptions & { today: Day }): string {
    if (day === options.today) return 'Today';
    return day === addDays(options.today, -1) ? 'Yesterday' : dayName(day, 'short', options);
}

// ---- The messages ----

export type ConversationRow<Said extends Message = Message> =
    | { type: 'day'; key: string; name: string }
    /** `isFirst` and `isLast` are of a run by one person with little time between: the first says whose it is, and the last when. */
    | { type: 'message'; key: string; message: Said; isFirst: boolean; isLast: boolean }
    /** Something done to the thread, such as naming it. */
    | { type: 'event'; key: string; message: Said };

/** Said by the same person within this long, two messages stand together. */
const TOGETHER_MS = 3 * MINUTE;

/** A thread's messages, oldest first, with the days between them. `today` is on this device's clock, as the times are. */
export function conversationRows<Said extends Message>(messages: readonly Said[], options: DayNameOptions & { today: Day }): Array<ConversationRow<Said>> {
    const rows: Array<ConversationRow<Said>> = [];
    messages.forEach((message, index) => {
        const day = dayOf(new Date(message.createdAt));
        const standsWith = (other: Said | undefined) =>
            other !== undefined &&
            !other.isSystem &&
            other.threadId === message.threadId &&
            other.authorId === message.authorId &&
            dayOf(new Date(other.createdAt)) === day &&
            Math.abs(Date.parse(other.createdAt) - Date.parse(message.createdAt)) < TOGETHER_MS;
        const [before, after] = [messages[index - 1], messages[index + 1]];
        if (!before || dayOf(new Date(before.createdAt)) !== day) rows.push({ type: 'day', key: day, name: dayInThread(day, options) });
        if (message.isSystem) rows.push({ type: 'event', key: message.id, message });
        else rows.push({ type: 'message', key: message.id, message, isFirst: !standsWith(before), isLast: !standsWith(after) });
    });
    return rows;
}

/** The messages that say what they are about. Those that follow one another about the same thing on the same day share the first one's label. */
export function labeledMessages(messages: readonly Message[]): ReadonlySet<string> {
    const labeled = new Set<string>();
    let before: Message | undefined;
    for (const message of messages) {
        if (message.isSystem) continue;
        const goesOn = before?.about?.address === message.about?.address && before !== undefined && dayOf(new Date(before.createdAt)) === dayOf(new Date(message.createdAt));
        if (message.about && !goesOn) labeled.add(message.id);
        before = message;
    }
    return labeled;
}

/** What a thing's own list of messages has besides those a conversation has. */
export type ThingRow<Said extends Message = Message> =
    | ConversationRow<Said>
    /** From here on, the messages are between other people: "You and Sam". */
    | { type: 'people'; key: string; threadId: string }
    /** Messages about nothing, written between two about this. */
    | { type: 'between'; key: string; threadId: string; count: number; after: string; before: string };

/** What has been said about a thing, from every conversation, oldest first. */
export function thingRows<Said extends Message & { between?: { count: number; after: string } | null }>(messages: readonly Said[], options: DayNameOptions & { today: Day }): Array<ThingRow<Said>> {
    let threadId: string | null = null;
    return conversationRows(messages, options).flatMap((row): Array<ThingRow<Said>> => {
        if (row.type === 'day') return [row];
        const { id, between, createdAt } = row.message;
        const rows: Array<ThingRow<Said>> = [];
        if (row.message.threadId !== threadId) rows.push({ type: 'people', key: `people-${id}`, threadId: row.message.threadId });
        if (between) rows.push({ type: 'between', key: `between-${id}`, threadId: row.message.threadId, ...between, before: createdAt });
        threadId = row.message.threadId;
        return [...rows, row];
    });
}

/** The others in the family, those `me` has talked with most lately first. */
export function talkedWithLately(threads: readonly ThreadBetween[], me: string, family: readonly string[]): string[] {
    const latest = new Map<string, string>();
    for (const thread of threads) {
        const people = peopleIn(thread);
        if (thread.threadType === 'family' || !people.includes(me)) continue;
        for (const id of people) if ((latest.get(id) ?? '') < (thread.latestMessageAt ?? '')) latest.set(id, thread.latestMessageAt ?? '');
    }
    return family.filter((id) => id !== me).sort((left, right) => (latest.get(right) ?? '').localeCompare(latest.get(left) ?? ''));
}

/** A message in a line or two, for another that answers it. */
export function answeredInWords(message: MessageReplyTarget): string {
    if (message.deletedAt) return 'This message was deleted.';
    return message.body.trim() || filesInWords(message.attachments) || 'Message';
}

/** What stands in place of a message that was taken back. */
export function deletedInWords(message: MessageReplyTarget, names: Names, me: string): string {
    const { authorId, removedBy } = message;
    if (removedBy === me) return authorId === me ? 'You deleted this message.' : `You deleted ${nameIn(names, authorId)}’s message.`;
    return removedBy && removedBy !== authorId ? `${nameIn(names, removedBy)} deleted this message.` : 'This message was deleted.';
}

export interface ReactionCount {
    emoji: string;
    by: string[];
    isMine: boolean;
}

/** What a message has been given, the most given first. */
export function reactionsOn(message: MessageReplyTarget, me: string): ReactionCount[] {
    const counts = new Map<string, string[]>();
    for (const { emoji, familyMemberId } of message.reactions) counts.set(emoji, [...(counts.get(emoji) ?? []), familyMemberId]);
    return Array.from(counts).map(([emoji, by]) => ({ emoji, by, isMine: by.includes(me) })).sort((left, right) => right.by.length - left.by.length);
}

export interface Received {
    /** The others in the thread who have had it open since, and those who have not. */
    read: string[];
    unread: string[];
    /** Those asked to acknowledge it who have, and those who have not. Both empty where nobody is asked. */
    acknowledged: string[];
    awaited: string[];
}

/** Who has seen a message. A parent only looking in on its thread is in none of these, and one who joined to watch is not asked. */
export function receivedBy(message: MessageReplyTarget, thread: MessageThread): Received {
    const others = thread.members.filter(({ familyMemberId }) => familyMemberId !== message.authorId);
    const sent = Date.parse(message.createdAt);
    const hasRead = ({ lastReadAt }: { lastReadAt: string | null }) => lastReadAt !== null && Date.parse(lastReadAt) >= sent;
    const idsOf = (members: typeof others) => members.map(({ familyMemberId }) => familyMemberId);
    const asked = message.importance === 'needs_ack' && !message.deletedAt;
    const said = new Set(message.acknowledgements.filter(({ kind }) => kind === 'acknowledged').map(({ familyMemberId }) => familyMemberId));
    return {
        read: idsOf(others.filter(hasRead)),
        unread: idsOf(others.filter((member) => !hasRead(member))),
        acknowledged: asked ? idsOf(others.filter(({ familyMemberId }) => said.has(familyMemberId))) : [],
        awaited: asked ? idsOf(others.filter(({ familyMemberId, memberRole }) => !said.has(familyMemberId) && memberRole !== 'watcher')) : [],
    };
}

/** "Dana is typing…", or nothing while nobody is. */
export function typingInWords(typing: ReadonlyArray<{ name: string }>): string {
    const [first, second, ...more] = typing;
    if (!first) return '';
    if (!second) return `${first.name} is typing…`;
    return `${first.name} and ${more.length === 0 ? second.name : `${more.length + 1} others`} are typing…`;
}

export interface TextPart {
    text: string;
    /** Where it leads, for an address of a page. */
    href?: string;
}

/** What a message says, with the addresses in it apart, so that they can be opened. */
export function textParts(body: string): TextPart[] {
    const parts: TextPart[] = [];
    const address = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
    let from = 0;
    for (let found = address.exec(body); found; found = address.exec(body)) {
        // What ends the sentence is not part of the address.
        const text = found[0].replace(/[.,!?;:'")\]]+$/, '');
        if (found.index > from) parts.push({ text: body.slice(from, found.index) });
        parts.push({ text, href: /^www\./i.test(text) ? `https://${text}` : text });
        from = found.index + text.length;
    }
    if (from < body.length) parts.push({ text: body.slice(from) });
    return parts;
}

// ---- A recording ----

/** A recording's loudness from beginning to end in `count` steps, from 0 to 1. One that came without says nothing, and is even. */
export function loudness(peaks: readonly number[] | null, count: number): number[] {
    if (!peaks || peaks.length === 0) return Array.from({ length: count }, () => 0.35);
    const most = Math.max(...peaks.map(Math.abs)) || 1;
    return Array.from({ length: count }, (_, index) => {
        const from = Math.floor((index * peaks.length) / count);
        const step = peaks.slice(from, Math.max(from + 1, Math.floor(((index + 1) * peaks.length) / count)));
        return Math.max(...step.map(Math.abs)) / most;
    });
}

/** How long something plays for: "0:07". */
export function playingTime(seconds: number | null | undefined): string {
    const whole = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds as number)) : 0;
    return `${Math.floor(whole / 60)}:${two(whole % 60)}`;
}

/** "1.4 MB", or nothing where it is not known. */
export function fileSize(bytes: number | null): string {
    if (bytes === null || !Number.isFinite(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
