// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateTaskProgress, useTaskSeriesWithTasks } from '@family-organizer/data';
import { SHARED } from '@family-organizer/data/session/login-rule';
import { useActingMember } from '@/components/sync/session';
import { TaskUpdatePanel } from '@/components/sync/tasks/TaskUpdatePanel';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { openSharedSession } from '@/test/utils/signed-in';

// The answers a task asks for, on the task's card and in its dialog, over a real local database: they open on what was
// answered last, wait for whoever is writing them, and stay with the update they were handed in with.

vi.mock('@/components/responses/RichTextEditor', () => ({
    RichTextEditor: ({ content, onContentChange, disabled }: { content: string; onContentChange: (html: string) => void; disabled?: boolean }) => (
        <textarea aria-label="Answer" value={content} disabled={disabled} onChange={(event) => onContentChange(event.target.value)} />
    ),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [NAOMI, PATRICK, DANA, SERIES, REPORT, FOUND, NEXT_TIME, HANDED_IN, ASKED] = [1, 2, 3, 10, 11, 21, 22, 31, 32].map(uuid);
const DAY = '2027-03-01';
const at = (time: string) => `${DAY}T${time}:00.000Z`;

let device: TestDevice;
let refuses: boolean;
beforeEach(async () => {
    window.localStorage.clear();
    refuses = false;
    device = await openScreenDevice(SHARED, { now: at('12:00') });
    await device.receive('family_members', [[NAOMI, 'Naomi', 'child'], [PATRICK, 'Patrick', 'child'], [DANA, 'Dana', 'parent']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    await device.receive('task_series', [{ id: SERIES, name: 'Science', family_member_id: NAOMI, work_ahead_allowed: 1, pull_forward_count: 0, created_at: at('08:00') }]);
    await device.receive('tasks', [{ id: REPORT, task_series_id: SERIES, title: 'Lab report', sort_order: 0, is_day_break: 0, workflow_state: 'in_progress', last_active_state: 'in_progress', created_at: at('08:00') }]);
    await device.receive('task_response_fields', [[FOUND, 'What you found', 1], [NEXT_TIME, 'What to try next', 0]].map(([id, label, required], index) => ({ id, task_id: REPORT, type: 'rich_text', label, required, sort_order: index, created_at: at('08:00') })));
});
afterEach(async () => {
    cleanup();
    await device.close();
});

/** Naomi's report handed in, and a parent asking for more. */
async function changesRequested() {
    await device.receive('task_updates', [
        { id: HANDED_IN, task_id: REPORT, actor_id: NAOMI, from_state: 'in_progress', to_state: 'needs_review', is_draft: 0, scheduled_for: DAY, created_at: at('09:00') },
        { id: ASKED, task_id: REPORT, actor_id: DANA, reply_to_id: HANDED_IN, from_state: 'needs_review', to_state: 'in_progress', note: 'Say why', is_draft: 0, scheduled_for: DAY, created_at: at('10:00') },
    ]);
    await device.receive('task_response_field_values', [
        { id: uuid(41), update_id: HANDED_IN, field_id: FOUND, rich_text_content: '<p>Bricks</p>', created_at: at('09:00') },
        { id: uuid(42), update_id: HANDED_IN, field_id: NEXT_TIME, rich_text_content: '<p>A leaf</p>', created_at: at('09:00') },
    ]);
}

/** The task as the checklist has it: a card, and its dialog over it. */
function Report({ show, isParent }: { show: ReadonlyArray<'inline' | 'full'>; isParent: boolean }) {
    const who = useActingMember();
    const { data } = useTaskSeriesWithTasks();
    const task = data[0]?.tasks[0];
    if (!who || !task) return <p>nothing yet</p>;
    return (
        <>
            {show.map((variant) => (
                <section key={`${variant}-${who.id}`} aria-label={variant}>
                    <TaskUpdatePanel
                        task={task}
                        variant={variant}
                        isParentReviewer={variant === 'full' && isParent}
                        onSubmit={async ({ nextState, note, responseFieldValues, replyToUpdateId }) => {
                            // The page says that it did not work, and what was written is still there.
                            if (refuses) return false;
                            await updateTaskProgress({ taskId: task.id, nextState, day: DAY, note, affectedMemberId: NAOMI, responseValues: responseFieldValues, replyToId: replyToUpdateId });
                        }}
                    />
                </section>
            ))}
        </>
    );
}

async function open(who: string, show: ReadonlyArray<'inline' | 'full'>) {
    const { manager, SignedIn } = openSharedSession(device);
    manager.pick(who);
    const view = render(<SignedIn><Report show={show} isParent={who === DANA} /></SignedIn>);
    await screen.findByRole('region', { name: show[0] });
    return { manager, ...view };
}
const boxes = (variant = 'inline') => within(screen.getByRole('region', { name: variant })).getAllByRole<HTMLTextAreaElement>('textbox', { name: 'Answer' });
const written = (variant = 'inline') => boxes(variant).map((box) => box.value);
const write = (index: number, value: string, variant = 'inline') => act(async () => void fireEvent.change(boxes(variant)[index]!, { target: { value } }));
const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const updates = () => device.rows('SELECT id, to_state FROM task_updates ORDER BY created_at');
const answersOf = async (updateId: string) =>
    Object.fromEntries((await device.rows('SELECT field_id, rich_text_content FROM task_response_field_values WHERE update_id = ?', [updateId])).map((row) => [row.field_id, row.rich_text_content]));

describe('the answers a task asks for', () => {
    it.each(['inline', 'full'] as const)('open on what was handed in last once a parent has asked for changes (%s)', async (variant) => {
        await changesRequested();
        await open(NAOMI, [variant]);
        await waitFor(() => expect(written(variant)).toEqual(['<p>Bricks</p>', '<p>A leaf</p>']));
    });

    it('are handed in again whole, and the ones handed in before stay as they were', async () => {
        await changesRequested();
        await open(NAOMI, ['inline']);
        await waitFor(() => expect(written()[0]).toBe('<p>Bricks</p>'));
        await write(0, '<p>Bricks, because of the cell wall</p>');
        await press('Submit');
        await waitFor(async () => expect(await updates()).toHaveLength(3));
        const latest = (await updates()).find(({ id }) => id !== HANDED_IN && id !== ASKED)!;
        expect(latest.to_state).toBe('needs_review');
        expect(await answersOf(latest.id)).toEqual({ [FOUND]: '<p>Bricks, because of the cell wall</p>', [NEXT_TIME]: '<p>A leaf</p>' });
        expect(await answersOf(HANDED_IN)).toEqual({ [FOUND]: '<p>Bricks</p>', [NEXT_TIME]: '<p>A leaf</p>' });
    });

    it('stay with the save they were part of when more is written and handed in', async () => {
        await open(NAOMI, ['inline']);
        await write(0, '<p>Bri</p>');
        await press('Update');
        await waitFor(async () => expect(await updates()).toHaveLength(1));
        const [first] = await updates();
        // Once the first is back in its box from the database.
        await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
        device.setNow(at('12:05'));
        await write(1, '<p>A leaf</p>');
        await press('Update');
        await waitFor(async () => expect(await updates()).toHaveLength(2));
        // Saving the second did not take the first out of its box.
        await waitFor(() => expect(written()).toEqual(['<p>Bri</p>', '<p>A leaf</p>']));
        device.setNow(at('12:10'));
        await write(0, '<p>Bricks</p>');
        await press('Submit');
        await waitFor(async () => expect(await updates()).toHaveLength(3));
        const [, second, third] = await updates();
        expect(await answersOf(first!.id)).toEqual({ [FOUND]: '<p>Bri</p>' });
        expect(await answersOf(second!.id)).toEqual({ [NEXT_TIME]: '<p>A leaf</p>' });
        expect(await answersOf(third!.id)).toEqual({ [FOUND]: '<p>Bricks</p>', [NEXT_TIME]: '<p>A leaf</p>' });
    });

    it('are kept half written when the page is left, for whoever wrote them', async () => {
        const first = await open(NAOMI, ['inline']);
        await write(0, '<p>Half of</p>');
        first.unmount();
        const { manager } = await open(NAOMI, ['inline']);
        await waitFor(() => expect(written()[0]).toBe('<p>Half of</p>'));
        await act(async () => manager.pick(PATRICK));
        await waitFor(() => expect(written()[0]).toBe(''));
        await act(async () => manager.pick(NAOMI));
        await waitFor(() => expect(written()[0]).toBe('<p>Half of</p>'));
    });

    it('are not lost while they are being written, when something else about the task arrives', async () => {
        await changesRequested();
        await open(NAOMI, ['inline']);
        await waitFor(() => expect(written()[0]).toBe('<p>Bricks</p>'));
        await write(0, '<p>Bricks and</p>');
        await act(() => device.receive('task_updates', [{ id: uuid(33), task_id: REPORT, actor_id: DANA, from_state: 'in_progress', to_state: 'in_progress', note: 'No rush', is_draft: 0, scheduled_for: DAY, created_at: at('11:00') }]));
        await waitFor(async () => expect(await updates()).toHaveLength(3));
        await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
        expect(written()).toEqual(['<p>Bricks and</p>', '<p>A leaf</p>']);
    });

    it('are the same on the card and in the dialog over it, and are over with once they are saved', async () => {
        await open(NAOMI, ['inline', 'full']);
        await write(0, '<p>Bricks</p>');
        expect(written('full')[0]).toBe('<p>Bricks</p>');
        await write(0, '<p>Bricks, mostly</p>', 'full');
        expect(written('inline')[0]).toBe('<p>Bricks, mostly</p>');
        await press('Update');
        await waitFor(async () => expect(await updates()).toHaveLength(1));
        await waitFor(() => expect(Object.keys(window.localStorage).filter((key) => key.includes('answers'))).toEqual([]));
        expect(written('inline')[0]).toBe('<p>Bricks, mostly</p>');
    });

    it('are still there when they could not be saved', async () => {
        refuses = true;
        const { unmount } = await open(NAOMI, ['inline']);
        await write(0, '<p>Bricks</p>');
        await press('Submit');
        expect(written()[0]).toBe('<p>Bricks</p>');
        unmount();
        await open(NAOMI, ['inline']);
        await waitFor(() => expect(written()[0]).toBe('<p>Bricks</p>'));
    });

    it('are left alone by a parent’s feedback', async () => {
        await changesRequested();
        await device.receive('tasks', [{ id: REPORT, task_series_id: SERIES, title: 'Lab report', sort_order: 0, is_day_break: 0, workflow_state: 'needs_review', last_active_state: 'in_progress', created_at: at('08:00') }]);
        await open(DANA, ['full']);
        await act(async () => void fireEvent.change(await screen.findByPlaceholderText('Your feedback on this response...'), { target: { value: 'Lovely' } }));
        await press(/^Submit as/);
        await waitFor(async () => expect(await updates()).toHaveLength(3));
        expect(await device.rows('SELECT DISTINCT update_id FROM task_response_field_values')).toEqual([{ update_id: HANDED_IN }]);
    });
});
