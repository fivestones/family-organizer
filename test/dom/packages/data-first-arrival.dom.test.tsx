// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useFamilyMembers, useHistory, useMessageThreads, type Principal } from '@/lib/data';
import { useChoresOn } from '@family-organizer/data';
import { openScreenDevice } from '@/test/utils/screen-device';
import type { TestDevice } from '@/test/utils/device';

// A person's first minutes on a device: their database is given what every page needs, then the family's days, then its
// history. A page shows what it is about as soon as that is here, and says nothing false before.

const DANA = 'dana';
const PRINCIPAL: Principal = { type: 'parent', familyMemberId: DANA };
let dana: TestDevice;
let arrive: (part: number | 'everything') => void;

beforeEach(async () => {
    dana = await openScreenDevice(PRINCIPAL);
    const listeners = new Set<{ statusChanged?: (status: unknown) => void }>();
    let here = 0;
    const status = { connected: true, get hasSynced() { return here > 3; }, statusForPriority: (part: number) => ({ priority: part, hasSynced: here >= part }) };
    Object.defineProperty(dana.device.db, 'currentStatus', { value: status, configurable: true });
    dana.device.db.registerListener = ((listener: { statusChanged?: (status: unknown) => void }) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }) as typeof dana.device.db.registerListener;
    arrive = (part) => {
        here = part === 'everything' ? 4 : part;
        listeners.forEach((listener) => listener.statusChanged?.(status));
    };
});
afterEach(async () => {
    cleanup();
    await dana.close();
});

/** Everything each part ever said, so that something false for one frame is seen too. */
const said: Record<string, string[]> = {};
function Say({ what, isLoading, count }: { what: string; isLoading: boolean; count: number }) {
    const words = isLoading ? 'loading' : `${count} here`;
    if (said[what]?.at(-1) !== words) (said[what] ??= []).push(words);
    return <p>{`${what}: ${words}`}</p>;
}
function Page() {
    const people = useFamilyMembers();
    const threads = useMessageThreads();
    const chores = useChoresOn('2026-03-09');
    const history = useHistory({ limit: 10, newestFirst: true });
    return (
        <>
            <Say what="people" isLoading={people.isLoading} count={people.data.length} />
            <Say what="threads" isLoading={threads.isLoading} count={threads.data.length} />
            <Say what="chores" isLoading={chores.isLoading} count={chores.data.length} />
            <Say what="history" isLoading={history.isLoading} count={history.data.length} />
        </>
    );
}

describe('a database that is being filled', () => {
    it('shows each thing once it is here, without waiting for the rest or calling it empty first', async () => {
        for (const key of Object.keys(said)) delete said[key];
        render(<Page />);
        // Long enough for every read of the empty database to have come back.
        await new Promise((resolve) => setTimeout(resolve, 100));

        await dana.receive('family_members', [{ id: DANA, name: 'Dana', role: 'parent', sort_order: 0 }]);
        await dana.receive('message_threads', [{ id: 'family', thread_type: 'family', title: 'Family' }]);
        arrive(1);
        expect(await screen.findByText('people: 1 here')).toBeInTheDocument();
        expect(await screen.findByText('threads: 1 here')).toBeInTheDocument();
        expect(screen.getByText('chores: loading')).toBeInTheDocument();
        expect(screen.getByText('history: loading')).toBeInTheDocument();

        await dana.receive('chores', [{ id: 'dishes', title: 'Dishes', timing_mode: 'anytime' }]);
        arrive(2);
        await waitFor(() => expect(screen.queryByText('chores: loading')).toBeNull());
        expect(screen.getByText('history: loading')).toBeInTheDocument();

        await dana.receive('history_events', [{ id: 'one', domain: 'chores', action_type: 'chore_completed', summary: 'Dishes', occurred_at: '2026-03-09T10:00:00.000Z' }]);
        arrive('everything');
        expect(await screen.findByText('history: 1 here')).toBeInTheDocument();

        expect(said).toEqual({ people: ['loading', '1 here'], threads: ['loading', '1 here'], chores: ['loading', expect.stringMatching(/ here$/)], history: ['loading', '1 here'] });
    });
});
