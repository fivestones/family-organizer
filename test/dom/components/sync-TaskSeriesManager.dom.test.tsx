// @vitest-environment jsdom

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const taskSeriesManagerMocks = vi.hoisted(() => ({
    state: { series: [] as any[], chores: [] as any[], members: [] as any[], error: undefined as any },
    removeTaskSeries: vi.fn().mockResolvedValue(undefined),
    duplicateTaskSeries: vi.fn().mockResolvedValue('series-copy'),
    catchUpSeriesSchedule: vi.fn().mockResolvedValue(undefined),
    routerPush: vi.fn(),
    toast: vi.fn(),
}));

vi.mock('@/lib/data', async () => {
    const actual = await vi.importActual<typeof import('@family-organizer/data')>('@family-organizer/data');
    const { state } = taskSeriesManagerMocks;
    return {
        ...actual,
        useTaskSeriesWithTasks: () => ({ data: state.series, isLoading: false, error: state.error }),
        // The household's settings as they are before a parent has changed one: the family's day ends at three in the morning.
        useSetting: (name: keyof typeof actual.SETTING_DEFINITIONS) => ({ data: actual.SETTING_DEFINITIONS[name].decode(null), isLoading: false, error: undefined }),
        useChores: () => ({ data: state.chores, isLoading: false, error: undefined }),
        useFamilyMembers: () => ({ data: state.members, isLoading: false, error: undefined }),
        useGradeTypes: () => ({ data: [], isLoading: false, error: undefined }),
        removeTaskSeries: (...args: any[]) => taskSeriesManagerMocks.removeTaskSeries(...args),
        duplicateTaskSeries: (...args: any[]) => taskSeriesManagerMocks.duplicateTaskSeries(...args),
        catchUpSeriesSchedule: (...args: any[]) => taskSeriesManagerMocks.catchUpSeriesSchedule(...args),
    };
});

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: taskSeriesManagerMocks.routerPush,
    }),
}));

vi.mock('@/components/ui/use-toast', () => ({
    useToast: () => ({ toast: taskSeriesManagerMocks.toast }),
}));

vi.mock('@/components/ui/button', async () => {
    const React = await import('react');
    const Button = React.forwardRef<HTMLButtonElement, any>(function MockButton({ children, ...props }, ref) {
        return (
            <button ref={ref} type={props.type ?? 'button'} {...props}>
                {children}
            </button>
        );
    });
    return { Button };
});

vi.mock('@/components/ui/badge', () => ({
    Badge: ({ children, ...props }: any) => <span {...props}>{children}</span>,
}));

vi.mock('@/components/ui/progress', () => ({
    Progress: ({ value }: any) => <div data-testid="progress">{value}</div>,
}));

vi.mock('@/components/ui/checkbox', () => ({
    Checkbox: ({ checked, onCheckedChange, id, ...props }: any) => (
        <input
            id={id}
            type="checkbox"
            checked={Boolean(checked)}
            onChange={(e) => onCheckedChange?.(e.target.checked)}
            {...props}
        />
    ),
}));

vi.mock('@/components/ui/alert-dialog', async () => {
    const React = await import('react');
    const Ctx = React.createContext({ open: false, onOpenChange: (_open: boolean) => undefined });

    return {
        AlertDialog: ({ open, onOpenChange, children }: any) => (
            <Ctx.Provider value={{ open: Boolean(open), onOpenChange }}>{children}</Ctx.Provider>
        ),
        AlertDialogContent: ({ children }: any) => {
            const dialog = React.useContext(Ctx);
            return dialog.open ? <div>{children}</div> : null;
        },
        AlertDialogHeader: ({ children }: any) => <div>{children}</div>,
        AlertDialogTitle: ({ children }: any) => <h2>{children}</h2>,
        AlertDialogDescription: ({ children }: any) => <div>{children}</div>,
        AlertDialogFooter: ({ children }: any) => <div>{children}</div>,
        AlertDialogCancel: ({ children, onClick }: any) => {
            const dialog = React.useContext(Ctx);
            return (
                <button
                    type="button"
                    onClick={(event) => {
                        onClick?.(event);
                        dialog.onOpenChange?.(false);
                    }}
                >
                    {children}
                </button>
            );
        },
        AlertDialogAction: ({ children, onClick, ...props }: any) => (
            <button type="button" onClick={onClick} {...props}>
                {children}
            </button>
        ),
    };
});

// Counting the messages about a series is its own part of the app.
vi.mock('@/components/sync/things/DiscussThis', () => ({ DiscussedCount: () => null }));
vi.mock('lucide-react', () => ({
    Trash2: () => <span>Trash2</span>,
}));

import TaskSeriesManager from '@/components/sync/task-series/TaskSeriesManager';
import { aChore } from '../../utils/chores';
import type { Task } from '@family-organizer/data';
import { aSeries, aTask } from '../../utils/tasks';

// The same cases as the old task-series manager's, over the data layer's own series, tasks, chores and people.
// What removing, copying and catching up write is tested against Postgres in test/integration/data/.

interface SeriesFixture {
    id: string;
    name?: string;
    description?: string | null;
    updatedAt?: string;
    startDate?: string | null;
    plannedEndDate?: string | null;
    dependsOnSeriesId?: string | null;
    member?: { id: string; name: string } | null;
    chore?: { id: string; title: string; startDate: string; rrule?: string | null } | null;
    tasks?: Array<Partial<Task> & { id: string }>;
}

function renderManagerWithSeries(fixtures: SeriesFixture[]) {
    const { state } = taskSeriesManagerMocks;
    state.series = fixtures.map((fixture) => ({
        series: aSeries({
            id: fixture.id,
            name: fixture.name ?? 'Series 1',
            description: fixture.description ?? '',
            updatedAt: fixture.updatedAt ?? '2026-04-10T00:00:00Z',
            startDate: fixture.startDate ?? null,
            plannedEndDate: fixture.plannedEndDate ?? null,
            dependsOnSeriesId: fixture.dependsOnSeriesId ?? null,
            familyMemberId: fixture.member?.id ?? null,
            choreId: fixture.chore?.id ?? null,
        }),
        tasks: (fixture.tasks ?? []).map((task, index) => aTask({ sortOrder: index, seriesId: fixture.id, ...task })),
    }));
    state.chores = fixtures.flatMap((fixture) =>
        fixture.chore ? [aChore({ id: fixture.chore.id, title: fixture.chore.title, startDate: fixture.chore.startDate, rrule: fixture.chore.rrule ?? null })] : []
    );
    state.members = fixtures.flatMap((fixture) => (fixture.member ? [{ ...fixture.member, role: 'child', sortOrder: 0 }] : []));
    return render(<TaskSeriesManager />);
}

describe('TaskSeriesManager', () => {
    beforeEach(() => {
        taskSeriesManagerMocks.state.series = [];
        taskSeriesManagerMocks.state.chores = [];
        taskSeriesManagerMocks.state.members = [];
        taskSeriesManagerMocks.state.error = undefined;
        taskSeriesManagerMocks.removeTaskSeries.mockReset().mockResolvedValue(undefined);
        taskSeriesManagerMocks.duplicateTaskSeries.mockReset().mockResolvedValue('series-copy');
        taskSeriesManagerMocks.catchUpSeriesSchedule.mockReset().mockResolvedValue(undefined);
        taskSeriesManagerMocks.routerPush.mockClear();
        taskSeriesManagerMocks.toast.mockClear();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('computes statuses and filters series by status', async () => {
        renderManagerWithSeries([
            { id: 'draft', name: 'Draft Series' },
            {
                id: 'pending',
                name: 'Pending Series',
                member: { id: 'kid-a', name: 'Alex' },
                chore: { id: 'chore-pending', title: 'Pending Chore', startDate: '2099-04-20' },
                tasks: [{ id: 't-pending' }],
            },
            {
                id: 'progress',
                name: 'In Progress Series',
                member: { id: 'kid-b', name: 'Blair' },
                chore: { id: 'chore-progress', title: 'Progress Chore', startDate: '2000-04-01' },
                tasks: [{ id: 't-progress' }],
            },
            {
                id: 'archived',
                name: 'Archived Series',
                member: { id: 'kid-c', name: 'Casey' },
                chore: { id: 'chore-archived', title: 'Archived Chore', startDate: '2000-04-01' },
                tasks: [{ id: 't-archived', workflowState: 'done' }],
            },
        ]);

        expect(screen.getByText('Draft Series')).toBeInTheDocument();
        expect(screen.getByText('Pending Series')).toBeInTheDocument();
        expect(screen.getByText('In Progress Series')).toBeInTheDocument();
        expect(screen.getByText('Archived Series')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Pending' }));
        expect(screen.getByText('Pending Series')).toBeInTheDocument();
        expect(screen.queryByText('Draft Series')).not.toBeInTheDocument();
        expect(screen.queryByText('In Progress Series')).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'In Progress' }));
        expect(screen.getByText('In Progress Series')).toBeInTheDocument();
        expect(screen.queryByText('Pending Series')).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Archived' }));
        expect(screen.getByText('Archived Series')).toBeInTheDocument();
        expect(screen.queryByText('Draft Series')).not.toBeInTheDocument();
    });

    it('treats cyclic series dependencies as non-blocking without recursing forever', () => {
        renderManagerWithSeries([
            { id: 'cycle-a', name: 'Cycle A', dependsOnSeriesId: 'cycle-b', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-a', title: 'A', startDate: '2000-04-01' }, tasks: [{ id: 'task-a' }] },
            { id: 'cycle-b', name: 'Cycle B', dependsOnSeriesId: 'cycle-a', member: { id: 'kid-b', name: 'Blair' }, chore: { id: 'chore-b', title: 'B', startDate: '2000-04-01' }, tasks: [{ id: 'task-b' }] },
        ]);

        expect(screen.getByRole('heading', { name: 'Cycle A' }).parentElement).toHaveTextContent('In Progress');
        expect(screen.getByRole('heading', { name: 'Cycle B' }).parentElement).toHaveTextContent('In Progress');
    });

    it('moves on when the family’s day does, at three in the morning, without a reload', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 3, 11, 2, 59, 30));

        renderManagerWithSeries([
            { id: 'midnight-series', name: 'Starts Tomorrow', startDate: '2026-04-11', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-a', title: 'A', startDate: '2000-04-01' }, tasks: [{ id: 'task-a' }] },
        ]);

        expect(screen.getByRole('heading', { name: 'Starts Tomorrow' }).parentElement).toHaveTextContent('Pending');

        act(() => {
            vi.advanceTimersByTime(60_000);
        });

        expect(screen.getByRole('heading', { name: 'Starts Tomorrow' }).parentElement).toHaveTextContent('In Progress');
    });

    it('reports a failed catch-up without showing false success', async () => {
        const user = userEvent.setup();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        taskSeriesManagerMocks.catchUpSeriesSchedule.mockRejectedValueOnce(new Error('network unavailable'));

        renderManagerWithSeries([
            {
                id: 'behind-series',
                name: 'Behind Series',
                plannedEndDate: '2020-01-01',
                member: { id: 'kid-a', name: 'Alex' },
                chore: { id: 'chore-a', title: 'A', startDate: '2000-04-01', rrule: 'FREQ=DAILY' },
                tasks: [{ id: 'task-a' }, { id: 'break-a', isDayBreak: true }, { id: 'task-b' }],
            },
        ]);

        await user.click(screen.getByRole('button', { name: /catch up/i }));

        await waitFor(() => {
            expect(taskSeriesManagerMocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not catch up schedule', variant: 'destructive' }));
        });
        expect(taskSeriesManagerMocks.catchUpSeriesSchedule).toHaveBeenCalledWith('behind-series', expect.objectContaining({ currentDayBreakCount: 2, choreId: 'chore-a' }));
        expect(taskSeriesManagerMocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Schedule caught up' }));
        consoleError.mockRestore();
    });

    it('sorts by when each series was last changed, newest first', () => {
        renderManagerWithSeries([
            { id: 'older', name: 'Older Series', updatedAt: '2026-04-01T00:00:00Z' },
            { id: 'newer', name: 'Newer Series', updatedAt: '2026-04-20T00:00:00Z' },
            { id: 'undated', name: 'Undated Series', updatedAt: '' },
        ]);

        const headings = screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent);
        expect(headings).toEqual(['Newer Series', 'Older Series', 'Undated Series']);
    });

    it('renders read errors instead of the empty state', () => {
        taskSeriesManagerMocks.state.error = new Error('The device database could not be read');
        render(<TaskSeriesManager />);

        expect(screen.getByText(/could not load task series/i)).toBeInTheDocument();
        expect(screen.getByText(/could not be read/i)).toBeInTheDocument();
        expect(screen.queryByText(/no task series yet/i)).not.toBeInTheDocument();
    });

    it('supports shift-select and bulk deletes the selected series', async () => {
        const user = userEvent.setup();
        renderManagerWithSeries([
            { id: 's1', name: 'Series One', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-1', title: 'C1', startDate: '2000-04-01' }, tasks: [{ id: 't1a' }, { id: 't1b' }] },
            { id: 's2', name: 'Series Two', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-2', title: 'C2', startDate: '2000-04-01' }, tasks: [{ id: 't2a' }] },
            { id: 's3', name: 'Series Three', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-3', title: 'C3', startDate: '2000-04-01' }, tasks: [{ id: 't3a' }, { id: 't3b' }] },
        ]);

        const checkboxes = screen.getAllByRole('checkbox');
        expect(checkboxes).toHaveLength(4); // select-all + 3 rows

        await user.click(checkboxes[1]!);
        fireEvent.click(checkboxes[3]!, { shiftKey: true });

        expect(screen.getByText(/3 selected/i)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /delete$/i }));
        expect(screen.getByRole('heading', { name: /are you sure/i })).toBeInTheDocument();
        expect(screen.getByText(/permanently delete 3 task series/i)).toBeInTheDocument();

        const dialogDeleteButtons = screen.getAllByRole('button', { name: /^delete$/i });
        await user.click(dialogDeleteButtons[dialogDeleteButtons.length - 1]!);

        await waitFor(() => expect(taskSeriesManagerMocks.removeTaskSeries).toHaveBeenCalledTimes(1));
        expect(taskSeriesManagerMocks.removeTaskSeries).toHaveBeenCalledWith(['s1', 's2', 's3']);
        expect(taskSeriesManagerMocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Deleted', description: expect.stringMatching(/3 task series/i) }));
    });

    it('closes and resets a cancelled single-series delete prompt', async () => {
        const user = userEvent.setup();
        renderManagerWithSeries([
            { id: 's1', name: 'First Series' },
            { id: 's2', name: 'Second Series' },
        ]);

        const deleteButtons = screen.getAllByRole('button', { name: /^Delete ./ });
        await user.click(deleteButtons[0]!);
        expect(screen.getByText(/permanently delete "first series"/i)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /cancel/i }));
        expect(screen.queryByRole('heading', { name: /are you sure/i })).not.toBeInTheDocument();
        expect(taskSeriesManagerMocks.removeTaskSeries).not.toHaveBeenCalled();

        await user.click(deleteButtons[1]!);
        expect(screen.getByText(/permanently delete "second series"/i)).toBeInTheDocument();
    });

    it('duplicates a series and opens the copy', async () => {
        const user = userEvent.setup();
        renderManagerWithSeries([
            { id: 'series-original', name: 'Evening Practice', description: 'Daily checklist', member: { id: 'kid-a', name: 'Alex' }, chore: { id: 'chore-1', title: 'Practice', startDate: '2000-04-01' }, tasks: [{ id: 'task-a' }] },
        ]);

        await user.click(screen.getByRole('button', { name: /duplicate/i }));

        await waitFor(() => expect(taskSeriesManagerMocks.duplicateTaskSeries).toHaveBeenCalledWith('series-original'));
        expect(taskSeriesManagerMocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Task series duplicated' }));
        expect(taskSeriesManagerMocks.routerPush).toHaveBeenCalledWith('/task-series/series-copy');
    });
});
