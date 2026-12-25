// @vitest-environment jsdom

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const taskBinsMocks = vi.hoisted(() => ({
    view: null as string | null,
    series: [] as any[],
    updateTaskProgress: vi.fn().mockResolvedValue(undefined),
    noteTask: vi.fn().mockResolvedValue(undefined),
    clearTaskNote: vi.fn().mockResolvedValue(undefined),
    routerPush: vi.fn(),
}));

vi.mock('@/lib/data', async () => {
    const actual = await vi.importActual<typeof import('@family-organizer/data')>('@family-organizer/data');
    const result = (data: unknown) => ({ data, isLoading: false, error: undefined });
    return {
        ...actual,
        useTaskSeriesWithTasks: () => result(taskBinsMocks.series),
        // The household's settings as they are before a parent has changed one: the family's day ends at three in the morning.
        useSetting: (name: keyof typeof actual.SETTING_DEFINITIONS) => ({ data: actual.SETTING_DEFINITIONS[name].decode(null), isLoading: false, error: undefined }),
        useChores: () => result([]),
        useFamilyMembers: () => result([
            { id: 'parent-1', name: 'Parent', role: 'parent', sortOrder: 0 },
            { id: 'kid-1', name: 'Kid One', role: 'child', sortOrder: 1 },
        ]),
        useGradeTypes: () => result([]),
        updateTaskProgress: (...args: any[]) => taskBinsMocks.updateTaskProgress(...args),
        noteTask: (...args: any[]) => taskBinsMocks.noteTask(...args),
        clearTaskNote: (...args: any[]) => taskBinsMocks.clearTaskNote(...args),
    };
});

vi.mock('@/components/sync/session', () => ({
    useCurrentMember: () => ({ id: 'parent-1', name: 'Parent', role: 'parent' }),
    useActingMember: () => ({ id: 'parent-1', name: 'Parent', role: 'parent' }),
}));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: taskBinsMocks.routerPush }),
    useSearchParams: () => ({ get: (key: string) => (key === 'seriesId' ? 'series-1' : key === 'view' ? taskBinsMocks.view : null) }),
}));

vi.mock('@/components/ui/use-toast', () => ({
    useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/components/ui/button', async () => {
    const React = await import('react');
    const Button = React.forwardRef<HTMLButtonElement, any>(function MockButton(
        { children, variant: _variant, size: _size, className, ...props },
        ref
    ) {
        return (
            <button ref={ref} type={props.type ?? 'button'} className={className} {...props}>
                {children}
            </button>
        );
    });
    return { Button };
});

vi.mock('@/components/ui/select', () => ({
    Select: ({ children }: any) => <div>{children}</div>,
    SelectContent: ({ children }: any) => <div>{children}</div>,
    SelectItem: ({ children }: any) => <div>{children}</div>,
    SelectTrigger: ({ children }: any) => <div>{children}</div>,
    SelectValue: () => <span />,
}));

vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }: any) => <div>{children}</div>,
    DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
    DropdownMenuItem: ({ children }: any) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }: any) => <>{children}</>,
}));

vi.mock('@/components/ui/popover', () => ({
    Popover: ({ children }: any) => <div>{children}</div>,
    PopoverContent: ({ children }: any) => <div>{children}</div>,
    PopoverTrigger: ({ children }: any) => <>{children}</>,
}));

vi.mock('@/components/ui/calendar', () => ({ Calendar: () => <div /> }));

vi.mock('@/components/sync/tasks/TaskUpdatePanel', () => ({
    TaskUpdatePanel: ({ task }: any) => <div data-testid="task-update-panel">{task.id}</div>,
}));

vi.mock('@/components/sync/tasks/UpdateHistory', () => ({
    UpdateHistory: ({ updates }: any) => <div data-testid="update-history">{updates.length}</div>,
}));

vi.mock('@/components/attachments/AttachmentThumbnail', () => ({
    AttachmentThumbnailRow: () => <div data-testid="attachment-row" />,
}));

import { TaskBinsReview } from '@/components/sync/task-series/TaskBinsReview';
import { aSeries, aTask, anUpdate } from '../../utils/tasks';

// The review bins over the data layer's own series and tasks. What a review writes is tested against Postgres.

const series = (workflowState: 'in_progress' | 'needs_review') => [
    {
        series: aSeries({ id: 'series-1', name: 'Series One', familyMemberId: 'kid-1' }),
        tasks: [
            aTask({
                id: 'task-1',
                sortOrder: 0,
                title: 'Review task',
                workflowState,
                responseFields: [{ id: 'field-1', taskId: 'task-1', type: 'rich_text', label: 'Answer', description: null, weight: 0, required: true, sortOrder: 0 }],
                updates: [anUpdate({ taskId: 'task-1', fromState: 'not_started', toState: workflowState, note: 'Started', actorId: 'kid-1', affectedPersonId: 'kid-1' })],
            }),
        ],
    },
];

describe('TaskBinsReview', () => {
    beforeEach(() => {
        taskBinsMocks.view = null;
        taskBinsMocks.updateTaskProgress.mockClear();
    });

    it('lists a task with its series and who last moved it, and opens its panel and history', async () => {
        taskBinsMocks.series = series('in_progress');
        const user = userEvent.setup();
        render(<TaskBinsReview />);

        const card = screen.getByRole('button', { name: /review task/i });
        expect(card).toHaveTextContent('Series One');
        expect(card).toHaveTextContent('by Kid One');
        expect(card).toHaveTextContent('Started');

        await user.click(card);
        await waitFor(() => expect(screen.getByTestId('task-update-panel')).toHaveTextContent('task-1'));
        expect(screen.getByTestId('update-history')).toHaveTextContent('1');
    });

    it('approves a hand-in in one tap, for the series’ owner', async () => {
        taskBinsMocks.series = series('needs_review');
        taskBinsMocks.view = 'review';
        const user = userEvent.setup();
        render(<TaskBinsReview />);

        await user.click(screen.getByRole('button', { name: 'Approve' }));
        await waitFor(() => expect(taskBinsMocks.updateTaskProgress).toHaveBeenCalledTimes(1));
        expect(taskBinsMocks.updateTaskProgress).toHaveBeenCalledWith(
            expect.objectContaining({ taskId: 'task-1', nextState: 'done', affectedMemberId: 'kid-1', seriesId: 'series-1', grade: null })
        );
    });
});
