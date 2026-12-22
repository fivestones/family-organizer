'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, MessageSquarePlus, Search, Shield, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/components/ui/use-toast';
import { AttachmentCollection } from '@/components/attachments/AttachmentCollection';
import { useCurrentMember } from '@/components/sync/session';
import {
    acknowledgeMessage,
    editMessage,
    ensureStandingThreads,
    markThreadRead,
    messageServerTime,
    newId,
    openThread,
    removeMessage,
    sendMessage,
    stopWatchingThread,
    toggleReaction,
    updateFamilyMember,
    updateThreadPreferences,
    useFamilyMembers,
    useMessageThreads,
    useThreadMessages,
    useThreadPresence,
    watchThread,
    type Message,
    type MessageNotificationLevel,
    type MessageReplyTarget,
    type MessageThread,
    type ThreadMember,
} from '@/lib/data';
import { uploadFilesToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';
import { createMessageServerTimeAnchor, getMessageServerNowMs, getMonotonicNowMs, type MessageServerTimeAnchor } from '@/lib/message-server-time';
import { getThreadDisplayName, getThreadMembersSummary, getThreadPreviewText, getThreadTypeLabel, isParentOverseeingThread } from '@/lib/message-thread-display';
import { cn } from '@/lib/utils';

type ThreadRecord = MessageThread;

/** A message, or one shown while it is on its way to the server. */
type MessageRecord = Message & { _optimistic?: boolean };

type ReplyPreviewVariant = 'composer' | 'bubble-own' | 'bubble-other';
const MESSAGE_PAGE_SIZE = 100;

function formatMessageTime(value?: string | null) {
    if (!value) return '';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function getAuthorName(message: Pick<MessageReplyTarget, 'authorId'>, familyMemberNamesById: Map<string, string>) {
    if (message.authorId) {
        return familyMemberNamesById.get(message.authorId) || 'Unknown';
    }
    return 'Unknown';
}

function getReplyToMessage(replyTo: MessageRecord['replyTo']) {
    return replyTo || null;
}

function getReplyPreviewText(message: MessageReplyTarget) {
    if (message.deletedAt) {
        return message.removedReason || 'Original message removed';
    }
    const body = String(message.body || '').trim();
    if (body) return body;
    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    if (attachments.length === 1) {
        return `Attachment: ${attachments[0]?.name || 'Attachment'}`;
    }
    if (attachments.length > 1) {
        return `${attachments.length} attachments`;
    }
    return 'Message';
}

function ReplyPreviewCard({
    message,
    familyMemberNamesById,
    label,
    variant,
    onClear,
}: {
    message: MessageReplyTarget;
    familyMemberNamesById: Map<string, string>;
    label: string;
    variant: ReplyPreviewVariant;
    onClear?: (() => void) | null;
}) {
    const isComposer = variant === 'composer';
    const isOwn = variant === 'bubble-own';

    return (
        <div
            className={cn(
                'min-w-0 rounded-2xl border px-3 py-2',
                isComposer
                    ? 'flex items-start justify-between gap-3 border-slate-200 bg-white'
                    : isOwn
                    ? 'border-white/20 bg-white/10'
                    : 'border-slate-200 bg-slate-50'
            )}
        >
            <div className="min-w-0 flex-1">
                <div
                    className={cn(
                        'text-[11px] font-semibold uppercase tracking-[0.14em]',
                        isComposer ? 'text-sky-700' : isOwn ? 'text-sky-100' : 'text-sky-700'
                    )}
                >
                    {label}{' '}
                    <span
                        className={cn(
                            'normal-case tracking-normal',
                            isComposer ? 'text-slate-900' : isOwn ? 'text-white' : 'text-slate-900'
                        )}
                    >
                        {getAuthorName(message, familyMemberNamesById)}
                    </span>
                </div>
                <div
                    className={cn(
                        'mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm leading-5',
                        isComposer ? 'text-slate-600' : isOwn ? 'text-sky-50' : 'text-slate-600'
                    )}
                >
                    {getReplyPreviewText(message)}
                </div>
            </div>
            {onClear ? (
                <button
                    type="button"
                    className="shrink-0 text-xs font-semibold text-slate-500 hover:text-slate-700"
                    onClick={onClear}
                >
                    Clear
                </button>
            ) : null}
        </div>
    );
}

function isThreadUnread(thread: ThreadRecord) {
    const latest = thread.latestMessageAt ? new Date(thread.latestMessageAt).getTime() : 0;
    const readAt = thread.membership?.lastReadAt ? new Date(thread.membership.lastReadAt).getTime() : 0;
    return latest > readAt;
}

function sortThreads(threads: ThreadRecord[]) {
    return threads.slice().sort((left, right) => {
        const leftPinned = left.membership?.pinnedAt ? 1 : 0;
        const rightPinned = right.membership?.pinnedAt ? 1 : 0;
        if (leftPinned !== rightPinned) return rightPinned - leftPinned;
        const leftTime = left.latestMessageAt ? new Date(left.latestMessageAt).getTime() : 0;
        const rightTime = right.latestMessageAt ? new Date(right.latestMessageAt).getTime() : 0;
        return rightTime - leftTime;
    });
}

/** A thread the server has just made, shown until it arrives by sync. */
function arrivingThread(threadId: string, threadType: MessageThread['threadType'], title: string | null, memberIds: string[]): ThreadRecord {
    const now = new Date().toISOString();
    const members: ThreadMember[] = memberIds.map((familyMemberId) => ({
        threadId,
        familyMemberId,
        memberRole: 'member',
        notificationLevel: 'all',
        isArchived: false,
        pinnedAt: null,
        joinedAt: now,
        lastReadAt: null,
        lastReadMessageId: null,
    }));
    return {
        id: threadId,
        threadType,
        visibility: null,
        threadKey: null,
        title,
        linkedDomain: null,
        linkedEntityId: null,
        isClosed: false,
        createdBy: memberIds[0] ?? null,
        latestMessageAt: null,
        latestMessageAuthorId: null,
        latestMessagePreview: null,
        createdAt: now,
        updatedAt: now,
        members,
        membership: members[0] ?? null,
    };
}

/** A half-written message is its writer's. On a shared device it waits for them, and the next child does not see it. */
function draftKeyOf(threadId: string | null, writerId: string | undefined) {
    return threadId && writerId ? `family-organizer.message-draft:${writerId}:${threadId}` : '';
}

export default function FamilyMessagesPage() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const currentUser = useCurrentMember();
    const [threadSearch, setThreadSearch] = useState('');
    const [messageSearch, setMessageSearch] = useState('');
    const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
    const [composerBody, setComposerBody] = useState('');
    const [composerImportance, setComposerImportance] = useState<'normal' | 'urgent' | 'announcement' | 'needs_ack'>('normal');
    const [pendingFiles, setPendingFiles] = useState<File[]>([]);
    const [isSending, setIsSending] = useState(false);
    const [replyToMessageId, setReplyToMessageId] = useState<string | null>(null);
    const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
    const [editingBody, setEditingBody] = useState('');
    const [isOverseeMode, setIsOverseeMode] = useState(false);
    const [creationMode, setCreationMode] = useState<'direct' | 'group' | null>(null);
    const [newThreadTitle, setNewThreadTitle] = useState('');
    const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
    const [isCreatingThread, setIsCreatingThread] = useState(false);
    const [browserNotificationPermission, setBrowserNotificationPermission] = useState<string>('default');
    const initialThreadId = searchParams!.get('threadId');
    const hasAppliedInitialThread = useRef(false);
    const searchParamString = searchParams!.toString();
    const [showNotificationPrefs, setShowNotificationPrefs] = useState(false);
    const [optimisticThreadsById, setOptimisticThreadsById] = useState<Record<string, ThreadRecord>>({});
    const [optimisticMessages, setOptimisticMessages] = useState<MessageRecord[]>([]);
    const [messageQueryLimit, setMessageQueryLimit] = useState(MESSAGE_PAGE_SIZE);
    const [relativeNowMs, setRelativeNowMs] = useState(() => getMonotonicNowMs());
    const [serverNowAnchor, setServerNowAnchor] = useState<MessageServerTimeAnchor | null>(null);

    const threadsQuery = useMessageThreads({ enabled: Boolean(currentUser) });
    const messagesQuery = useThreadMessages(currentUser ? selectedThreadId : null, messageQueryLimit);

    const familyMembersQuery = useFamilyMembers({ enabled: Boolean(currentUser) });

    const familyMembers = familyMembersQuery.data;
    const familyMemberNamesById = useMemo(
        () => new Map(familyMembers.map((member) => [member.id, member.name || 'Unknown'])),
        [familyMembers]
    );

    const threads = useMemo(() => {
        const threadsById = new Map<string, ThreadRecord>();

        // A parent's device holds every thread; the rest of the family's, only theirs. Each has the person's own place in it.
        for (const thread of threadsQuery.data) {
            if (!thread?.id) continue;
            threadsById.set(thread.id, thread);
        }

        for (const thread of Object.values(optimisticThreadsById)) {
            if (!thread?.id || threadsById.has(thread.id)) continue;
            threadsById.set(thread.id, thread);
        }

        return sortThreads(Array.from(threadsById.values())).filter((thread) => {
            if (thread.membership?.isArchived) return false;
            if (currentUser?.role === 'parent' && !isOverseeMode && !thread.membership && !optimisticThreadsById[thread.id]) {
                return false;
            }
            const query = threadSearch.trim().toLowerCase();
            if (!query) return true;
            const haystack = [
                thread.title || '',
                thread.latestMessagePreview || '',
                ...(thread.members || []).map((membership) => familyMemberNamesById.get(membership.familyMemberId) || ''),
            ]
                .join(' ')
                .toLowerCase();
            return haystack.includes(query);
        });
    }, [currentUser?.role, familyMemberNamesById, isOverseeMode, optimisticThreadsById, threadSearch, threadsQuery.data]);

    const selectedThread = useMemo(
        () => threads.find((thread) => thread.id === selectedThreadId) || null,
        [selectedThreadId, threads]
    );

    const messages = useMemo(() => {
        const serverMessages = (messagesQuery.data as MessageRecord[]).filter((message) => {
            const query = messageSearch.trim().toLowerCase();
            if (!query) return true;
            return `${message.body || ''} ${getAuthorName(message, familyMemberNamesById)}`.toLowerCase().includes(query);
        });
        const serverMessageIds = new Set(serverMessages.map((m) => m.id));
        const pendingOptimistic = optimisticMessages.filter(
            (m) => m.threadId === selectedThreadId && !serverMessageIds.has(m.id)
        );
        return [...serverMessages, ...pendingOptimistic];
    }, [familyMemberNamesById, messageSearch, messagesQuery.data, optimisticMessages, selectedThreadId]);

    const selectedThreadMembership = selectedThread?.membership || null;
    const canComposeInThread = Boolean(
        currentUser &&
            selectedThread &&
            (selectedThreadMembership || !(currentUser.role === 'parent' && isOverseeMode))
    );
    const threadPresence = useThreadPresence(selectedThreadId, currentUser?.photoUrls?.['64'] || currentUser?.photoUrls?.['320'] || '');
    const typingPeers = threadPresence.typing;
    const presentPeers = threadPresence.peers;
    const replyTarget = useMemo(
        () => messages.find((message) => message.id === replyToMessageId) || null,
        [messages, replyToMessageId]
    );
    const activeMessagesError = selectedThreadId ? messagesQuery.error : null;
    const loadedServerMessageCount = messagesQuery.data.length;
    const canLoadOlderMessages = loadedServerMessageCount >= messageQueryLimit;
    const referenceNowMs = useMemo(
        () => getMessageServerNowMs(serverNowAnchor, relativeNowMs),
        [relativeNowMs, serverNowAnchor]
    );

    useEffect(() => {
        setMessageQueryLimit(MESSAGE_PAGE_SIZE);
    }, [selectedThreadId]);

    useEffect(() => {
        void ensureStandingThreads().catch((error) => {
            console.error('Unable to bootstrap messages', error);
        });
    }, []);

    useEffect(() => {
        const intervalId = window.setInterval(() => {
            setRelativeNowMs(getMonotonicNowMs());
        }, 15_000);

        return () => {
            window.clearInterval(intervalId);
        };
    }, []);

    useEffect(() => {
        if (!currentUser?.id) {
            setServerNowAnchor(null);
            return;
        }

        let cancelled = false;

        const syncServerNow = async () => {
            try {
                const response = await messageServerTime();
                const nextAnchor = createMessageServerTimeAnchor(response?.serverNow);
                if (!cancelled && nextAnchor) {
                    setServerNowAnchor(nextAnchor);
                }
            } catch (error) {
                console.error('Unable to sync message server time', error);
            }
        };

        void syncServerNow();
        const intervalId = window.setInterval(() => {
            void syncServerNow();
        }, 5 * 60 * 1000);

        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [currentUser?.id]);

    useEffect(() => {
        if (threadsQuery.error) {
            console.error('[messages] threads read error', threadsQuery.error);
        }
    }, [threadsQuery.error]);

    useEffect(() => {
        if (messagesQuery.error) {
            console.error('[messages] messages read error', messagesQuery.error, { selectedThreadId });
        }
    }, [messagesQuery.error, selectedThreadId]);

    useEffect(() => {
        if (typeof window === 'undefined' || !('Notification' in window)) return;
        setBrowserNotificationPermission(window.Notification.permission);
    }, []);

    useEffect(() => {
        if (!hasAppliedInitialThread.current && initialThreadId && threads.some((thread) => thread.id === initialThreadId)) {
            hasAppliedInitialThread.current = true;
            setSelectedThreadId(initialThreadId);
            return;
        }

        if (!selectedThreadId && threads.length > 0) {
            setSelectedThreadId(threads[0].id);
        }
    }, [initialThreadId, selectedThreadId, threads]);

    useEffect(() => {
        if (!selectedThreadId) return;
        const params = new URLSearchParams(searchParamString);
        params.set('threadId', selectedThreadId);
        router.replace(`/messages?${params.toString()}`, { scroll: false });
    }, [router, searchParamString, selectedThreadId]);

    useEffect(() => {
        const draftKey = draftKeyOf(selectedThreadId, currentUser?.id);
        if (!draftKey) {
            setComposerBody('');
            return;
        }
        const stored = window.localStorage.getItem(draftKey);
        setComposerBody(stored || '');
        setPendingFiles([]);
        setReplyToMessageId(null);
        setEditingMessageId(null);
        setEditingBody('');
        setComposerImportance('normal');
    }, [currentUser?.id, selectedThreadId]);

    useEffect(() => {
        const draftKey = draftKeyOf(selectedThreadId, currentUser?.id);
        if (!draftKey) return;
        if (!composerBody.trim()) {
            window.localStorage.removeItem(draftKey);
            return;
        }
        window.localStorage.setItem(draftKey, composerBody);
    }, [composerBody, currentUser?.id, selectedThreadId]);

    const latestRealMessageId = useMemo(() => {
        const realMessages = messagesQuery.data;
        return realMessages.length > 0 ? realMessages[realMessages.length - 1]?.id : null;
    }, [messagesQuery.data]);

    useEffect(() => {
        if (!selectedThreadId || !latestRealMessageId || !selectedThreadMembership) return;
        void markThreadRead(selectedThreadId, latestRealMessageId).catch((error) => {
            console.error('Unable to mark thread as read', error);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- Only fire when the latest message or thread changes, not when membership updates from markRead
    }, [latestRealMessageId, selectedThreadId]);

    const availableParticipants = useMemo(
        () => familyMembers.filter((member) => member.id !== currentUser?.id),
        [currentUser?.id, familyMembers]
    );

    const sendCurrentMessage = async () => {
        if (!currentUser || !selectedThreadId) return;
        if (!canComposeInThread) return;
        if (!composerBody.trim() && pendingFiles.length === 0) return;

        const messageBody = composerBody;
        const messageImportance = composerImportance;
        const messageReplyToId = replyToMessageId;
        const messageReplyTarget = replyTarget;
        const messageFiles = pendingFiles;
        const clientTimestamp = new Date().toISOString();
        const optimisticId = newId();

        // Optimistic update: show the message immediately
        if (messageBody.trim()) {
            const optimistic: MessageRecord = {
                id: optimisticId,
                threadId: selectedThreadId,
                body: messageBody,
                authorId: currentUser.id,
                createdAt: clientTimestamp,
                updatedAt: clientTimestamp,
                importance: messageImportance,
                isSystem: false,
                deletedAt: null,
                editedAt: null,
                editableUntil: null,
                clientNonce: null,
                removedBy: null,
                removedReason: null,
                replyToId: messageReplyToId || null,
                replyTo: messageReplyTarget ? { ...messageReplyTarget } : null,
                attachments: [],
                reactions: [],
                acknowledgements: [],
                _optimistic: true,
            };
            setOptimisticMessages((prev) => [...prev, optimistic]);
        }

        // Clear composer immediately
        setComposerBody('');
        setPendingFiles([]);
        setReplyToMessageId(null);
        setComposerImportance('normal');
        threadPresence.setComposing(false);
        window.localStorage.removeItem(draftKeyOf(selectedThreadId, currentUser?.id));

        setIsSending(true);
        try {
            const attachments = messageFiles.length ? await uploadFilesToS3(messageFiles, newId, 'general', sessionToken) : [];
            const result = await sendMessage({
                threadId: selectedThreadId,
                body: messageBody,
                attachments,
                replyToMessageId: messageReplyToId,
                importance: messageImportance,
                clientNonce: `${currentUser.id}:${Date.now()}`,
                clientTimestamp,
            });
            console.info('[messages] sendMessage result', result);
            // Remove the optimistic message (server message will arrive via live query)
            setOptimisticMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        } catch (error: any) {
            // Remove optimistic message on failure
            setOptimisticMessages((prev) => prev.filter((m) => m.id !== optimisticId));
            toast({
                title: 'Message failed',
                description: error?.message || 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setIsSending(false);
        }
    };

    const saveNotificationPrefs = async (patch: Parameters<typeof updateFamilyMember>[1]) => {
        if (!currentUser?.id) return;
        try {
            await updateFamilyMember(currentUser.id, patch);
        } catch (error: any) {
            toast({
                title: 'Unable to save notification preferences',
                description: error?.message || 'Please try again.',
                variant: 'destructive',
            });
        }
    };

    const handleCreateThread = async () => {
        if (!currentUser || !creationMode) return;
        setIsCreatingThread(true);
        try {
            const participantIds = creationMode === 'direct' ? selectedParticipantIds.slice(0, 1) : selectedParticipantIds;
            const threadId = await openThread({
                threadType: creationMode,
                participantIds,
                title: creationMode === 'group' ? newThreadTitle : undefined,
            });
            console.info('[messages] createThread result', threadId);
            if (threadId) {
                // Shown at once; the thread itself arrives by sync a moment later.
                setOptimisticThreadsById((current) => ({
                    ...current,
                    [threadId]: arrivingThread(threadId, creationMode, creationMode === 'group' ? newThreadTitle : null, [currentUser.id, ...participantIds]),
                }));
                setSelectedThreadId(threadId);
            }
            setCreationMode(null);
            setNewThreadTitle('');
            setSelectedParticipantIds([]);
        } catch (error: any) {
            toast({
                title: 'Unable to create thread',
                description: error?.message || 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setIsCreatingThread(false);
        }
    };

    const openCanonicalThread = async (threadType: 'family' | 'parents_only') => {
        try {
            const threadId = await openThread({
                threadType,
            });
            console.info('[messages] openCanonicalThread result', threadId);
            if (threadId) {
                setOptimisticThreadsById((current) => ({
                    ...current,
                    [threadId]: arrivingThread(threadId, threadType, null, []),
                }));
                setSelectedThreadId(threadId);
            }
        } catch (error: any) {
            toast({
                title: `Unable to open ${threadType === 'family' ? 'family' : 'parents'} thread`,
                description: error?.message || 'Please try again.',
                variant: 'destructive',
            });
        }
    };

    const activeMessagesLoading = selectedThreadId ? messagesQuery.isLoading : false;

    useEffect(() => {
        console.info('[messages] state snapshot', {
            currentUserId: currentUser?.id || null,
            heldThreadCount: threadsQuery.data.length,
            renderedThreadCount: threads.length,
            selectedThreadId,
            messageCount: messagesQuery.data.length,
            activeMessagesLoading,
        });
    }, [activeMessagesLoading, currentUser?.id, messagesQuery.data, selectedThreadId, threads.length, threadsQuery.data]);

    return (
        <div className="h-full bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.12),_transparent_35%),linear-gradient(180deg,_#f8fbff_0%,_#eef5fb_100%)]">
            <div className="mx-auto flex h-full max-w-[1440px] gap-6 p-6">
                <aside className="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-[32px] border border-slate-200/80 bg-white/90 shadow-[0_24px_60px_rgba(15,23,42,0.08)] backdrop-blur">
                    <div className="border-b border-slate-200 p-5">
                        <div className="space-y-4">
                            <div>
                                <h1 className="text-2xl font-bold text-slate-950">Messages</h1>
                                <p className="mt-1 text-sm text-slate-500">Family, DMs, groups, and oversight in one inbox.</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {typeof window !== 'undefined' && 'Notification' in window && browserNotificationPermission !== 'granted' ? (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={async () => {
                                            const result = await window.Notification.requestPermission();
                                            setBrowserNotificationPermission(result);
                                        }}
                                    >
                                        Alerts
                                    </Button>
                                ) : null}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setShowNotificationPrefs((value) => !value)}
                                >
                                    Notify
                                </Button>
                                {currentUser?.role === 'parent' ? (
                                    <Button
                                        type="button"
                                        variant={isOverseeMode ? 'default' : 'outline'}
                                        size="sm"
                                        onClick={() => setIsOverseeMode((value) => !value)}
                                    >
                                        <Shield className="mr-2 h-4 w-4" />
                                        {isOverseeMode ? 'Oversee' : 'Inbox'}
                                    </Button>
                                ) : null}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    onClick={() => setCreationMode('direct')}
                                    aria-label="Start a conversation"
                                >
                                    <MessageSquarePlus className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>
                        <div className="mt-4 flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-2">
                            <Search className="h-4 w-4 text-slate-400" />
                            <Input
                                value={threadSearch}
                                onChange={(event) => setThreadSearch(event.target.value)}
                                placeholder="Search threads, names, or previews"
                                className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
                            />
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2">
                            <Button type="button" variant="outline" size="sm" onClick={() => void openCanonicalThread('family')}>
                                Family
                            </Button>
                            {currentUser?.role === 'parent' ? (
                                <Button type="button" variant="outline" size="sm" onClick={() => void openCanonicalThread('parents_only')}>
                                    Parents
                                </Button>
                            ) : null}
                            <Button type="button" variant="outline" size="sm" onClick={() => setCreationMode('group')}>
                                <Users className="mr-2 h-4 w-4" />
                                Group
                            </Button>
                        </div>
                        {showNotificationPrefs && currentUser ? (
                            <div className="mt-4 rounded-[24px] border border-slate-200 bg-slate-50 p-4">
                                <div className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Notification preferences</div>
                                <div className="mt-3 grid gap-3">
                                    <label className="flex items-center justify-between gap-3 text-sm text-slate-700">
                                        <span>Quiet hours</span>
                                        <input
                                            type="checkbox"
                                            checked={Boolean(currentUser.messageQuietHoursEnabled)}
                                            onChange={(event) => {
                                                void saveNotificationPrefs({
                                                    messageQuietHoursEnabled: event.target.checked,
                                                });
                                            }}
                                        />
                                    </label>
                                    <div className="grid grid-cols-2 gap-3">
                                        <label className="text-xs text-slate-500">
                                            Start
                                            <input
                                                type="time"
                                                value={currentUser.messageQuietHoursStart || '22:00'}
                                                onChange={(event) => {
                                                    void saveNotificationPrefs({
                                                        messageQuietHoursStart: event.target.value,
                                                    });
                                                }}
                                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                                            />
                                        </label>
                                        <label className="text-xs text-slate-500">
                                            End
                                            <input
                                                type="time"
                                                value={currentUser.messageQuietHoursEnd || '07:00'}
                                                onChange={(event) => {
                                                    void saveNotificationPrefs({
                                                        messageQuietHoursEnd: event.target.value,
                                                    });
                                                }}
                                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                                            />
                                        </label>
                                    </div>
                                    <label className="text-xs text-slate-500">
                                        Delivery
                                        <select
                                            value={currentUser.messageDigestMode || 'immediate'}
                                            onChange={(event) => {
                                                void saveNotificationPrefs({
                                                    messageDigestMode: event.target.value as 'immediate' | 'digest',
                                                });
                                            }}
                                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                                        >
                                            <option value="immediate">Immediate</option>
                                            <option value="digest">Digest</option>
                                        </select>
                                    </label>
                                    <label className="text-xs text-slate-500">
                                        Digest every (minutes)
                                        <input
                                            type="number"
                                            min={5}
                                            max={240}
                                            value={currentUser.messageDigestWindowMinutes ?? 30}
                                            onChange={(event) => {
                                                void saveNotificationPrefs({
                                                    messageDigestWindowMinutes: Number(event.target.value || 30),
                                                });
                                            }}
                                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                                        />
                                    </label>
                                </div>
                            </div>
                        ) : null}
                    </div>

                    {creationMode ? (
                        <div className="border-b border-slate-200 bg-slate-50/70 p-4">
                            <div className="space-y-3">
                                <div className="text-sm font-semibold text-slate-900">
                                    {creationMode === 'direct' ? 'Start a direct message' : 'Create a group thread'}
                                </div>
                                {creationMode === 'group' ? (
                                    <Input
                                        value={newThreadTitle}
                                        onChange={(event) => setNewThreadTitle(event.target.value)}
                                        placeholder="Group title"
                                    />
                                ) : null}
                                <div className="max-h-40 space-y-2 overflow-auto rounded-2xl border border-slate-200 bg-white p-3">
                                    {availableParticipants.map((member) => {
                                        const checked = selectedParticipantIds.includes(member.id);
                                        return (
                                            <label key={member.id} className="flex items-center gap-3 text-sm text-slate-700">
                                                <input
                                                    type={creationMode === 'direct' ? 'radio' : 'checkbox'}
                                                    name="message-thread-member"
                                                    checked={checked}
                                                    onChange={() => {
                                                        if (creationMode === 'direct') {
                                                            setSelectedParticipantIds([member.id]);
                                                            return;
                                                        }
                                                        setSelectedParticipantIds((current) =>
                                                            current.includes(member.id)
                                                                ? current.filter((entry) => entry !== member.id)
                                                                : [...current, member.id]
                                                        );
                                                    }}
                                                />
                                                <span>{member.name}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                                <div className="flex gap-2">
                                    <Button type="button" variant="ghost" size="sm" onClick={() => {
                                        setCreationMode(null);
                                        setNewThreadTitle('');
                                        setSelectedParticipantIds([]);
                                    }}>
                                        Cancel
                                    </Button>
                                    <Button type="button" size="sm" onClick={handleCreateThread} disabled={isCreatingThread || selectedParticipantIds.length === 0}>
                                        {isCreatingThread ? 'Creating...' : 'Create'}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : null}

                    <ScrollArea className="min-h-0 flex-1">
                        <div className="space-y-2 p-3">
                            {threads.map((thread) => (
                                (() => {
                                    const displayName = getThreadDisplayName(thread, familyMemberNamesById, currentUser?.id || '');
                                    const memberSummary = getThreadMembersSummary(thread, familyMemberNamesById, currentUser?.id || '');
                                    const previewText = getThreadPreviewText(thread);
                                    const isOverseen = isParentOverseeingThread(thread, currentUser?.role);
                                    return (
                                        <button
                                            key={thread.id}
                                            type="button"
                                            onClick={() => setSelectedThreadId(thread.id)}
                                            className={cn(
                                                'w-full overflow-hidden rounded-[24px] border px-4 py-3 text-left transition-all',
                                                selectedThreadId === thread.id
                                                    ? isOverseen
                                                        ? 'border-violet-300 bg-[linear-gradient(180deg,_rgba(245,243,255,1)_0%,_rgba(239,246,255,1)_100%)] shadow-sm'
                                                        : 'border-sky-300 bg-sky-50 shadow-sm'
                                                    : isOverseen
                                                    ? 'border-violet-200 bg-violet-50/40 hover:border-violet-300 hover:bg-violet-50/70'
                                                    : 'border-transparent bg-white hover:border-slate-200 hover:bg-slate-50'
                                            )}
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate text-sm font-semibold text-slate-900">{displayName}</div>
                                                    {memberSummary ? (
                                                        <div className="mt-1 truncate text-[11px] font-medium text-slate-500">{memberSummary}</div>
                                                    ) : null}
                                                    <div className="mt-1 line-clamp-2 break-words text-xs leading-5 text-slate-500">
                                                        {previewText}
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 self-start pl-2">
                                                    {isOverseen ? (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                                                            <Shield className="h-3 w-3" />
                                                            Oversee
                                                        </span>
                                                    ) : null}
                                                    {thread.membership?.pinnedAt ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">Pinned</span> : null}
                                                    {isThreadUnread(thread) ? <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white">Unread</span> : null}
                                                </div>
                                            </div>
                                            <div className="mt-3 flex min-w-0 items-center gap-2 text-[11px] text-slate-400">
                                                <span className="min-w-0 truncate">{getThreadTypeLabel(thread)}</span>
                                                <span className="ml-auto shrink-0">{formatMessageTime(thread.latestMessageAt)}</span>
                                            </div>
                                        </button>
                                    );
                                })()
                            ))}

                            {!threads.length ? (
                                <div className="rounded-[24px] border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                                    No visible threads yet.
                                </div>
                            ) : null}
                        </div>
                    </ScrollArea>
                </aside>

                <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[36px] border border-slate-200/80 bg-white shadow-[0_32px_80px_rgba(15,23,42,0.10)]">
                    {selectedThread ? (
                        <>
                            {(() => {
                                const selectedThreadDisplayName = getThreadDisplayName(selectedThread, familyMemberNamesById, currentUser?.id || '');
                                const selectedThreadMemberSummary = getThreadMembersSummary(selectedThread, familyMemberNamesById, currentUser?.id || '');
                                const selectedThreadIsOverseen = isParentOverseeingThread(selectedThread, currentUser?.role);
                                return (
                            <div className="border-b border-slate-200 px-6 py-5">
                                <div className="flex flex-wrap items-start justify-between gap-4">
                                    <div>
                                        <div className="text-sm font-semibold uppercase tracking-[0.22em] text-sky-700">{getThreadTypeLabel(selectedThread)}</div>
                                        <h2 className="mt-1 text-3xl font-bold text-slate-950">{selectedThreadDisplayName}</h2>
                                        {selectedThreadMemberSummary ? (
                                            <p className="mt-2 max-w-3xl text-sm text-slate-500">{selectedThreadMemberSummary}</p>
                                        ) : null}
                                        {selectedThreadIsOverseen ? (
                                            <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700">
                                                <Shield className="h-3.5 w-3.5" />
                                                Viewing as parent oversight
                                            </div>
                                        ) : null}
                                        {selectedThreadIsOverseen ? (
                                            <p className="mt-2 max-w-3xl text-sm text-violet-700">
                                                You can inspect this conversation as a parent even though you are not a participant.
                                            </p>
                                        ) : null}
                                        {presentPeers.length > 0 ? (
                                            <p className="mt-2 text-xs font-medium uppercase tracking-[0.18em] text-emerald-700">
                                                Online now: {presentPeers.map((peer) => peer.name || 'Unknown').join(', ')}
                                            </p>
                                        ) : null}
                                        {typingPeers.length > 0 ? (
                                            <p className="mt-2 text-sm text-sky-700">
                                                {typingPeers.length === 1
                                                    ? `${typingPeers[0].name} is typing...`
                                                    : `${typingPeers[0].name} and ${typingPeers.length - 1} others are typing...`}
                                            </p>
                                        ) : null}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {currentUser?.role === 'parent' && isOverseeMode && !selectedThreadMembership ? (
                                            <Button type="button" variant="outline" onClick={async () => {
                                                try {
                                                    await watchThread(selectedThread.id);
                                                    toast({ title: 'Thread joined', description: 'You are now watching this thread.' });
                                                } catch (error: any) {
                                                    toast({ title: 'Unable to join thread', description: error?.message || 'Please try again.', variant: 'destructive' });
                                                }
                                            }}>
                                                Join Thread
                                            </Button>
                                        ) : null}
                                        {selectedThreadMembership?.memberRole === 'watcher' ? (
                                            <Button type="button" variant="outline" onClick={async () => {
                                                try {
                                                    await stopWatchingThread(selectedThread.id);
                                                    toast({ title: 'Left thread', description: 'Watcher mode has been removed.' });
                                                } catch (error: any) {
                                                    toast({ title: 'Unable to leave watch mode', description: error?.message || 'Please try again.', variant: 'destructive' });
                                                }
                                            }}>
                                                Leave Watch
                                            </Button>
                                        ) : null}
                                        {selectedThreadMembership ? (
                                            <>
                                                <Button type="button" variant="outline" onClick={() => {
                                                    void updateThreadPreferences(selectedThread.id, {
                                                        isPinned: !selectedThreadMembership.pinnedAt,
                                                    }).catch((error) => {
                                                        toast({ title: 'Unable to update thread', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                    });
                                                }}>
                                                    {selectedThreadMembership.pinnedAt ? 'Unpin' : 'Pin'}
                                                </Button>
                                                <Button type="button" variant="outline" onClick={() => {
                                                    void updateThreadPreferences(selectedThread.id, {
                                                        isArchived: true,
                                                    }).catch((error) => {
                                                        toast({ title: 'Unable to archive thread', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                    });
                                                }}>
                                                    Archive
                                                </Button>
                                            </>
                                        ) : null}
                                    </div>
                                </div>

                                {selectedThreadMembership ? (
                                    <div className="mt-4 flex flex-wrap items-center gap-3">
                                        <label className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">Notifications</label>
                                        <select
                                            value={selectedThreadMembership.notificationLevel || 'all'}
                                            onChange={(event) => {
                                                void updateThreadPreferences(selectedThread.id, {
                                                    notificationLevel: event.target.value as MessageNotificationLevel,
                                                }).catch((error) => {
                                                    toast({ title: 'Unable to update notifications', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                });
                                            }}
                                            className="rounded-full border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                                        >
                                            <option value="all">All</option>
                                            <option value="mentions">Mentions</option>
                                            <option value="watch">Watch</option>
                                            <option value="mute">Mute</option>
                                        </select>
                                        <div className="ml-auto flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-2">
                                            <Search className="h-4 w-4 text-slate-400" />
                                            <input
                                                value={messageSearch}
                                                onChange={(event) => setMessageSearch(event.target.value)}
                                                placeholder="Search in this thread"
                                                className="bg-transparent text-sm outline-none"
                                            />
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                                );
                            })()}

                            <ScrollArea className="min-h-0 flex-1 bg-[linear-gradient(180deg,_rgba(240,249,255,0.45)_0%,_rgba(255,255,255,1)_28%)]">
                                <div className="space-y-4 px-6 py-6">
                                    {activeMessagesError ? (
                                        <div className="rounded-3xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                                            Could not load this thread&apos;s messages: {activeMessagesError.message || 'Unknown query error'}
                                        </div>
                                    ) : null}
                                    {activeMessagesLoading ? (
                                        <div className="flex items-center gap-3 rounded-3xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-sm">
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                            Loading conversation...
                                        </div>
                                    ) : null}

                                    {!activeMessagesLoading && canLoadOlderMessages ? (
                                        <div className="flex justify-center">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                onClick={() => setMessageQueryLimit((current) => current + MESSAGE_PAGE_SIZE)}
                                            >
                                                Load older messages
                                            </Button>
                                        </div>
                                    ) : null}

                                    {messages.map((message) => {
                                        const isOwnMessage = currentUser?.id && message.authorId === currentUser.id;
                                        const isOptimistic = message._optimistic === true;
                                        const editableUntil = message.editableUntil ? new Date(message.editableUntil).getTime() : 0;
                                        const canEdit = !isOptimistic && isOwnMessage && referenceNowMs < editableUntil && !message.deletedAt;
                                        const canDelete = !isOptimistic && ((isOwnMessage && referenceNowMs < editableUntil) || currentUser?.role === 'parent');
                                        const isEditing = editingMessageId === message.id;
                                        const replyTo = getReplyToMessage(message.replyTo);
                                        return (
                                            <div key={message.id} className={cn('flex', isOwnMessage ? 'justify-end' : 'justify-start', isOptimistic && 'opacity-60')}>
                                                <div
                                                    className={cn(
                                                        'max-w-[78%] rounded-[28px] border px-4 py-3 shadow-sm',
                                                        isOwnMessage
                                                            ? 'border-sky-500 bg-sky-600 text-white'
                                                            : 'border-slate-200 bg-white text-slate-900'
                                                    )}
                                                >
                                                    <div className={cn('mb-1 flex flex-wrap items-center gap-2 text-xs', isOwnMessage ? 'text-sky-100' : 'text-slate-500')}>
                                                        <span className="font-semibold">{getAuthorName(message, familyMemberNamesById)}</span>
                                                        <span>{formatMessageTime(message.createdAt)}</span>
                                                        {message.editedAt ? <span>edited</span> : null}
                                                        {message.importance === 'urgent' ? <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-700">urgent</span> : null}
                                                        {message.importance === 'announcement' ? <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-700">announcement</span> : null}
                                                    </div>

                                                    {replyTo ? (
                                                        <div className="mb-3">
                                                            <ReplyPreviewCard
                                                                message={replyTo}
                                                                familyMemberNamesById={familyMemberNamesById}
                                                                label="Reply to"
                                                                variant={isOwnMessage ? 'bubble-own' : 'bubble-other'}
                                                            />
                                                        </div>
                                                    ) : null}

                                                    {isEditing ? (
                                                        <div className="space-y-2">
                                                            <textarea
                                                                value={editingBody}
                                                                onChange={(event) => setEditingBody(event.target.value)}
                                                                rows={4}
                                                                className="w-full rounded-2xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                                                            />
                                                            <div className="flex justify-end gap-2">
                                                                <Button type="button" variant="outline" size="sm" onClick={() => {
                                                                    setEditingMessageId(null);
                                                                    setEditingBody('');
                                                                }}>
                                                                    Cancel
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    onClick={async () => {
                                                                        try {
                                                                            await editMessage(message.id, editingBody);
                                                                            setEditingMessageId(null);
                                                                            setEditingBody('');
                                                                        } catch (error: any) {
                                                                            toast({ title: 'Unable to edit message', description: error?.message || 'Please try again.', variant: 'destructive' });
                                                                        }
                                                                    }}
                                                                >
                                                                    Save
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    ) : message.deletedAt ? (
                                                        <div className={cn('rounded-2xl px-3 py-2 text-sm italic', isOwnMessage ? 'bg-white/10 text-sky-100' : 'bg-slate-50 text-slate-500')}>
                                                            {message.removedReason || 'Message removed'}
                                                        </div>
                                                    ) : (
                                                        <>
                                                            {message.body ? <div className="whitespace-pre-wrap text-sm leading-6">{message.body}</div> : null}
                                                            {message.attachments?.length ? (
                                                                <AttachmentCollection
                                                                    attachments={message.attachments}
                                                                    className="mt-3"
                                                                    variant={isOwnMessage ? 'bubble-own' : 'bubble-other'}
                                                                />
                                                            ) : null}
                                                        </>
                                                    )}

                                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                                        {['👍', '❤️', '😂', '🔥'].map((emoji) => {
                                                            const count = (message.reactions || []).filter((reaction) => reaction.emoji === emoji).length;
                                                            const isActive = (message.reactions || []).some(
                                                                (reaction) => reaction.emoji === emoji && reaction.familyMemberId === currentUser?.id
                                                            );
                                                            return (
                                                                <button
                                                                    key={`${message.id}-${emoji}`}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        void toggleReaction(message.id, emoji).catch((error) => {
                                                                            toast({ title: 'Unable to react', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                                        });
                                                                    }}
                                                                    className={cn(
                                                                        'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                                                                        isOwnMessage
                                                                            ? isActive
                                                                                ? 'border-white/30 bg-white/20 text-white'
                                                                                : 'border-white/20 bg-white/10 text-sky-50'
                                                                            : isActive
                                                                            ? 'border-sky-300 bg-sky-50 text-sky-700'
                                                                            : 'border-slate-200 bg-slate-50 text-slate-600'
                                                                    )}
                                                                >
                                                                    {emoji} {count > 0 ? count : ''}
                                                                </button>
                                                            );
                                                        })}

                                                        {message.importance === 'needs_ack' ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    void acknowledgeMessage(message.id, 'acknowledged').catch((error) => {
                                                                        toast({ title: 'Unable to acknowledge message', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                                    });
                                                                }}
                                                                className={cn(
                                                                    'rounded-full border px-2.5 py-1 text-xs font-medium',
                                                                    isOwnMessage ? 'border-white/20 bg-white/10 text-sky-50' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                                )}
                                                            >
                                                                {message.acknowledgements?.length ? `${message.acknowledgements.length} acknowledged` : 'Acknowledge'}
                                                            </button>
                                                        ) : null}

                                                        <div className="ml-auto flex flex-wrap gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => setReplyToMessageId(message.id)}
                                                                className={cn('text-xs font-semibold', isOwnMessage ? 'text-sky-100 hover:text-white' : 'text-slate-500 hover:text-slate-700')}
                                                            >
                                                                Reply
                                                            </button>
                                                            {canEdit ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingMessageId(message.id);
                                                                        setEditingBody(message.body || '');
                                                                    }}
                                                                    className={cn('text-xs font-semibold', isOwnMessage ? 'text-sky-100 hover:text-white' : 'text-slate-500 hover:text-slate-700')}
                                                                >
                                                                    Edit
                                                                </button>
                                                            ) : null}
                                                            {canDelete ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        void removeMessage(message.id).catch((error) => {
                                                                            toast({ title: 'Unable to remove message', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                                                                        });
                                                                    }}
                                                                    className={cn('text-xs font-semibold', isOwnMessage ? 'text-sky-100 hover:text-white' : 'text-slate-500 hover:text-slate-700')}
                                                                >
                                                                    Remove
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {!activeMessagesLoading && messages.length === 0 ? (
                                        <div className="rounded-[28px] border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
                                            No messages in this thread yet.
                                        </div>
                                    ) : null}
                                </div>
                            </ScrollArea>

                            <div className="border-t border-slate-200 bg-slate-50/80 p-5">
                                {!canComposeInThread ? (
                                    <div className="rounded-3xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                        Join this thread to reply or add a watch membership from oversee mode.
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        {replyTarget ? (
                                            <ReplyPreviewCard
                                                message={replyTarget}
                                                familyMemberNamesById={familyMemberNamesById}
                                                label="Replying to"
                                                variant="composer"
                                                onClear={() => setReplyToMessageId(null)}
                                            />
                                        ) : null}

                                        <textarea
                                            value={composerBody}
                                            onChange={(event) => setComposerBody(event.target.value)}
                                            onBlur={() => threadPresence.setComposing(false)}
                                            onKeyDown={() => threadPresence.setComposing(true)}
                                            rows={4}
                                            placeholder="Write a message..."
                                            className="w-full rounded-[24px] border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-sky-400"
                                        />

                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            {currentUser?.role === 'parent' ? (
                                                <select
                                                    value={composerImportance}
                                                    onChange={(event) => setComposerImportance(event.target.value as typeof composerImportance)}
                                                    className="rounded-full border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm"
                                                >
                                                    <option value="normal">Normal</option>
                                                    <option value="urgent">Urgent</option>
                                                    <option value="announcement">Announcement</option>
                                                    <option value="needs_ack">Needs Ack</option>
                                                </select>
                                            ) : null}
                                            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm">
                                                <span>Add files</span>
                                                <input
                                                    type="file"
                                                    multiple
                                                    className="hidden"
                                                    onChange={(event) => {
                                                        const files = Array.from(event.target.files || []);
                                                        setPendingFiles((current) => [...current, ...files]);
                                                        event.target.value = '';
                                                    }}
                                                    disabled={isSending}
                                                />
                                            </label>
                                            <Button type="button" onClick={sendCurrentMessage} disabled={isSending || (!composerBody.trim() && pendingFiles.length === 0)}>
                                                {isSending ? 'Sending...' : 'Send message'}
                                            </Button>
                                        </div>

                                        {pendingFiles.length > 0 ? (
                                            <div className="flex flex-wrap gap-2">
                                                {pendingFiles.map((file, index) => (
                                                    <button
                                                        key={`${file.name}-${index}`}
                                                        type="button"
                                                        onClick={() => setPendingFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}
                                                        className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700"
                                                    >
                                                        {file.name} x
                                                    </button>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                )}
                            </div>
                        </>
                    ) : (
                        <div className="flex h-full items-center justify-center px-8 text-center text-slate-500">
                            Select a thread to start messaging.
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
