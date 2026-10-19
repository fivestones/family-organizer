import { beforeEach, describe, expect, it } from 'vitest';
import { __resetPresenceForTests, heartbeat, leave, PRESENCE_TTL_MS } from '@/lib/server/presence';

// Who has a thread open is kept in the server's memory, from what each device says every few seconds.

const peer = (familyMemberId: string, composing = false) => ({ familyMemberId, name: familyMemberId.toUpperCase(), avatarUrl: '', composing });

beforeEach(() => __resetPresenceForTests());

describe('presence in a thread', () => {
    it('answers each person with everyone else there, writing or not', () => {
        expect(heartbeat('t1', peer('a'), 0)).toEqual([]);
        expect(heartbeat('t1', peer('b', true), 1_000)).toEqual([peer('a')]);
        expect(heartbeat('t1', peer('a'), 2_000)).toEqual([peer('b', true)]);
        expect(heartbeat('t2', peer('c'), 2_000)).toEqual([]);
    });

    it('takes the latest of what someone says, so writing stops when they say it has', () => {
        heartbeat('t1', peer('a', true), 0);
        heartbeat('t1', peer('a', false), 500);
        expect(heartbeat('t1', peer('b'), 1_000)).toEqual([peer('a')]);
    });

    it('forgets someone not heard from for a while, and someone who leaves at once', () => {
        heartbeat('t1', peer('a'), 0);
        heartbeat('t1', peer('b'), 0);
        expect(heartbeat('t1', peer('c'), PRESENCE_TTL_MS)).toEqual([peer('a'), peer('b')]);
        heartbeat('t1', peer('b'), PRESENCE_TTL_MS);
        expect(heartbeat('t1', peer('c'), PRESENCE_TTL_MS + 1)).toEqual([peer('b')]);
        leave('t1', 'b');
        expect(heartbeat('t1', peer('c'), PRESENCE_TTL_MS + 2)).toEqual([]);
        leave('nowhere', 'c');
    });
});
