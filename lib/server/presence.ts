import 'server-only';

// Who has a message thread open, and who is writing in it. PowerSync has nothing like Instant's rooms, so this is
// a map in the server's memory: a device says it is in a thread every second while the thread is on screen,
// and hears back who else is. Nothing here is kept: someone not heard from for a while has gone. It is right for
// one app instance, which is what this deployment runs (docs/powersync-migration.md, "Presence and typing").

export interface ThreadPeer {
    familyMemberId: string;
    name: string;
    avatarUrl: string;
    /** Writing a message right now. */
    composing: boolean;
}

interface Seen extends ThreadPeer {
    seenAtMs: number;
}

/** How long someone counts as there after they were last heard from. Devices say so every second. */
export const PRESENCE_TTL_MS = 5_000;

const rooms = new Map<string, Map<string, Seen>>();

function prune(threadId: string, nowMs: number): Map<string, Seen> | null {
    const room = rooms.get(threadId);
    if (!room) return null;
    for (const [memberId, seen] of Array.from(room)) if (nowMs - seen.seenAtMs > PRESENCE_TTL_MS) room.delete(memberId);
    if (room.size === 0) {
        rooms.delete(threadId);
        return null;
    }
    return room;
}

/** Someone is in a thread, writing or not. Answers with everyone else who is. */
export function heartbeat(threadId: string, peer: ThreadPeer, nowMs: number = Date.now()): ThreadPeer[] {
    const room = prune(threadId, nowMs) ?? new Map<string, Seen>();
    room.set(peer.familyMemberId, { ...peer, seenAtMs: nowMs });
    rooms.set(threadId, room);
    return Array.from(room.values())
        .filter((seen) => seen.familyMemberId !== peer.familyMemberId)
        .map(({ seenAtMs: _seenAtMs, ...rest }) => rest);
}

/** Someone has left a thread. */
export function leave(threadId: string, familyMemberId: string): void {
    const room = rooms.get(threadId);
    if (!room) return;
    room.delete(familyMemberId);
    if (room.size === 0) rooms.delete(threadId);
}

/** For tests: forgets everyone. */
export function __resetPresenceForTests(): void {
    rooms.clear();
}
