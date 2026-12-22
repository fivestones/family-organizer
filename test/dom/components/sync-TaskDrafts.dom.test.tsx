// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRunningStep, type Task } from '@family-organizer/data';
import { SHARED } from '@family-organizer/data/session/login-rule';
import { useActingMember } from '@/components/sync/session';
import { TaskUpdatePanel } from '@/components/sync/tasks/TaskUpdatePanel';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { openSharedSession } from '@/test/utils/signed-in';

// What belongs to whoever is picked on a shared device: what they have half written about a task, and the countdown
// that keeps them picked.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [NAOMI, PATRICK, DISHES] = [1, 2, 11].map(uuid);
const DAY = '2027-03-01';

let device: TestDevice;
beforeEach(async () => {
    window.localStorage.clear();
    device = await openScreenDevice(SHARED);
    await device.receive('family_members', [[NAOMI, 'Naomi'], [PATRICK, 'Patrick']].map(([id, name], index) => ({ id, name, role: 'child', sort_order: index })));
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

describe('a task update left half written', () => {
    const task = { id: uuid(21), title: 'Chapter one', workflowState: 'in_progress', lastActiveState: 'in_progress', responseFields: [], updates: [], attachments: [] } as unknown as Task;
    /** As the task's own dialog has it: a panel for each person. */
    function Composer() {
        const who = useActingMember();
        return who ? <TaskUpdatePanel key={who.id} task={task} variant="full" canEdit onSubmit={async () => undefined} /> : <p>nobody</p>;
    }
    const note = () => screen.findByRole<HTMLTextAreaElement>('textbox');

    it('waits for the child who wrote it, and is not shown to the next', async () => {
        const { manager, SignedIn } = openSharedSession(device);
        manager.pick(NAOMI);
        render(<SignedIn><Composer /></SignedIn>);
        fireEvent.click(await screen.findByRole('button', { name: 'Add note' }));
        fireEvent.change(await note(), { target: { value: 'I read to page nine and' } });
        await waitFor(() => expect(Object.keys(window.localStorage).filter((key) => key.includes('draft'))).toHaveLength(1), { timeout: 4000 });
        act(() => manager.pick(PATRICK));
        expect(await screen.findByRole('button', { name: 'Add note' })).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
        act(() => manager.pick(NAOMI));
        expect((await note()).value).toBe('I read to page nine and');
    });
});

describe('the step someone’s countdown is on', () => {
    const run = (memberId: string, status: string) => ({ id: `${memberId}.${DAY}`, family_member_id: memberId, day: DAY, status, current_chore_id: DISHES, step_started_at: `${DAY}T08:00:00.000Z`, step_extension_secs: 0, step_extension_count: 0 });

    it('comes with how long it is meant to take, for as long as it runs, and is only theirs', async () => {
        await device.receive('chores', [{ id: DISHES, title: 'Dishes', estimated_duration_secs: 1800 }]);
        await device.receive('countdown_runs', [run(NAOMI, 'running')]);
        const { result, rerender } = renderHook(({ who }: { who: string | null }) => useRunningStep(who, DAY), { initialProps: { who: NAOMI as string | null } });
        await waitFor(() => expect(result.current).toMatchObject({ isLoading: false, data: { durationSecs: 1800, run: { familyMemberId: NAOMI, currentChoreId: DISHES } } }));

        await act(() => device.receive('countdown_runs', [run(NAOMI, 'stopped')]));
        await waitFor(() => expect(result.current.data).toBeNull());
        await act(() => device.receive('countdown_runs', [run(PATRICK, 'running')]));
        expect(result.current.data).toBeNull();
        rerender({ who: PATRICK });
        await waitFor(() => expect(result.current.data?.run.familyMemberId).toBe(PATRICK));
        rerender({ who: null });
        await waitFor(() => expect(result.current.data).toBeNull());
    });
});
