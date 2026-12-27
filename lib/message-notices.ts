// What a device tells someone of new messages, for the website and the phone. How each shows it is its own.

/** A thread by its newest message. `title` is what the thread is called to whoever is told. */
export interface ThreadActivity {
    id: string;
    title: string;
    /** ISO 8601, or empty while there is nothing in it. */
    latestMessageAt: string;
    latestMessageAuthorId: string | null;
    latestMessagePreview: string;
    /** Something done to the thread, such as naming it, is not told of. */
    latestIsEvent?: boolean;
    /** When someone else last said something urgent in it. */
    latestUrgentAt?: string | null;
}

/** A new message kept back until `dueAt`, because of quiet hours or because its reader wants them together. */
export interface HeldNotice {
    threadId: string;
    title: string;
    body: string;
    dueAt: string;
    occurredAt: string;
}

/**
 * What has happened in `threads` since they were last looked at. `seen` holds the time of each one's newest message and
 * is brought up to date. `arrived` have a new message from someone other than `memberId`. In `takenBack` the newest was
 * removed, which is not news. A thread looked at for the first time is in neither. `isUrgent` is whether anything said
 * since was, and is not to be kept back.
 */
export function whatIsNew(seen: Record<string, string>, threads: readonly ThreadActivity[], memberId: string): { arrived: Array<ThreadActivity & { isUrgent: boolean }>; takenBack: ThreadActivity[] } {
    const arrived: Array<ThreadActivity & { isUrgent: boolean }> = [];
    const takenBack: ThreadActivity[] = [];
    for (const thread of threads) {
        const before = seen[thread.id];
        seen[thread.id] = thread.latestMessageAt;
        if (before === undefined || before === thread.latestMessageAt) continue;
        if (thread.latestMessageAt < before) takenBack.push(thread);
        else if (thread.latestMessageAuthorId !== memberId && !thread.latestIsEvent) arrived.push({ ...thread, isUrgent: Boolean(thread.latestUrgentAt) && (thread.latestUrgentAt as string) > before });
    }
    return { arrived, takenBack };
}

/** Those still to be told of once the newest messages of some threads were removed: what they said is not. */
export function stillStanding(held: readonly HeldNotice[], takenBack: readonly ThreadActivity[]): HeldNotice[] {
    const newestOf = new Map(takenBack.map(({ id, latestMessageAt }) => [id, latestMessageAt]));
    return held.filter(({ threadId, occurredAt }) => {
        const newest = newestOf.get(threadId);
        return newest === undefined || occurredAt <= newest;
    });
}

/** Several kept back, told as one. */
export function digestText(held: readonly HeldNotice[]): string {
    const titles = Array.from(new Set(held.map(({ title }) => title).filter(Boolean)));
    if (held.length === 1) return held[0]!.body || `New message in ${held[0]!.title}`;
    if (titles.length === 1) return `${held.length} new messages in ${titles[0]}`;
    return `${held.length} new messages across ${titles.length} threads: ${titles.slice(0, 3).join(', ')}`;
}
