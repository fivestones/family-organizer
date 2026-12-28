// @vitest-environment jsdom

import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/sync/session', () => ({ useSession: () => ({ manager: null }), useCurrentMember: () => null }));
vi.mock('@/components/sync/auth/CheckingOff', () => ({ useCheckingOff: () => ({ askToLogIn: vi.fn() }), WHO_IS_CHECKING_OFF: 'Who is checking this off?' }));
vi.mock('@/lib/powersync/session-token', () => ({ sessionToken: () => null }));

import { TaskSeriesChecklist } from '@/components/sync/tasks/TaskSeriesChecklist';
import type { Task } from '@/lib/data';

const task = (changes: Partial<Task> = {}): Task => ({
    id: 'task-1', seriesId: 'series-1', parentId: null, title: 'Read a chapter', notes: null, sortOrder: 0, indentationLevel: 0,
    isDayBreak: false, weight: null, specificTime: null, overrideWorkAhead: null, workflowState: 'not_started', lastActiveState: 'not_started',
    childTasksComplete: true, completedAt: null, completedOn: null, deferredUntil: null, notedUntil: null, isNotedIndefinitely: false,
    createdAt: '2026-03-01T00:00:00.000Z', attachments: [], responseFields: [], updates: [], ...changes,
});
const checklist = (scheduled: Task[], all: Task[]) => (
    <TaskSeriesChecklist tasks={scheduled} allTasks={all} onToggle={() => {}} isReadOnly={false} selectedMember="kid-1" showDetails={false} selectedDateKey="2026-03-02" />
);

describe('the task checklist in a chore row', () => {
    it('goes away and comes back as the tasks for the day do', () => {
        const waiting = task({ workflowState: 'needs_review' });
        const { container, rerender } = render(checklist([], [waiting]));
        expect(container).not.toBeEmptyDOMElement();

        // A parent accepts it, and nothing is left for the day.
        rerender(checklist([], [task({ workflowState: 'done' })]));
        expect(container).toBeEmptyDOMElement();

        rerender(checklist([task()], [task()]));
        expect(screen.getByText('Read a chapter')).toBeInTheDocument();
    });
});
