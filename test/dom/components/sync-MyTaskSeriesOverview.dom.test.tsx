// @vitest-environment jsdom

import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    state: { series: [] as any[], chores: [] as any[], members: [] as any[], currentUser: null as any },
    pullSeriesForward: vi.fn().mockResolvedValue('history-1'),
    undoSeriesPullForward: vi.fn().mockResolvedValue(undefined),
    toast: vi.fn(),
}));

vi.mock('@/lib/data', async () => {
    const actual = await vi.importActual<typeof import('@family-organizer/data')>('@family-organizer/data');
    const { state } = mocks;
    return {
        ...actual,
        useTaskSeriesWithTasks: () => ({ data: state.series, isLoading: false, error: undefined }),
        useChores: () => ({ data: state.chores, isLoading: false, error: undefined }),
        useFamilyMembers: () => ({ data: state.members, isLoading: false, error: undefined }),
        pullSeriesForward: (...args: any[]) => mocks.pullSeriesForward(...args),
        undoSeriesPullForward: (...args: any[]) => mocks.undoSeriesPullForward(...args),
    };
});
vi.mock('@/components/sync/useFamilyDay', () => ({ useFamilyDay: () => ({ today: '2026-03-10', isLoading: false }) }));
vi.mock('@/components/sync/session', () => ({ useCurrentMember: () => mocks.state.currentUser }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('next/link', () => ({ default: ({ children, href }: any) => <a href={href}>{children}</a> }));

import MyTaskSeriesOverview from '@/components/sync/task-series/MyTaskSeriesOverview';
import { aChore } from '../../utils/chores';
import { aSeries, aTask, dayBreak, doneTask } from '../../utils/tasks';

const DANA = { id: 'dana', name: 'Dana', role: 'parent' };
const ELI = { id: 'eli', name: 'Eli', role: 'child' };
/** A series due every day, three sittings long, with the first done today. */
const reading = (more = {}) => ({
    series: aSeries({ id: 'reading', name: 'Reading', familyMemberId: ELI.id, choreId: 'school', workAheadAllowed: true, plannedEndDate: '2026-03-12', ...more }),
    tasks: [doneTask('Page one', 0, '2026-03-10'), dayBreak('b1', 1), aTask({ id: 'Page two', sortOrder: 2 }), dayBreak('b2', 3), aTask({ id: 'Page three', sortOrder: 4 })],
});

async function open(currentUser: typeof DANA, entry = reading()) {
    mocks.state.currentUser = currentUser;
    mocks.state.series = [entry];
    render(<MyTaskSeriesOverview initialMemberId={ELI.id} />);
    await userEvent.click(screen.getByRole('heading', { name: 'Reading' }));
}

describe('a person’s task series', () => {
    beforeEach(() => {
        mocks.state.chores = [aChore({ id: 'school', title: 'School', startDate: '2026-03-01', rrule: 'FREQ=DAILY' })];
        mocks.state.members = [DANA, ELI];
    });
    afterEach(() => vi.clearAllMocks());

    it('lets a parent pull the next sitting forward once today’s is done, and take it back', async () => {
        await open(DANA);
        expect(screen.getByText('On target')).toBeInTheDocument();
        expect(screen.getByText(/Next: .*Mar.* 11/)).toBeInTheDocument();
        expect(screen.getByText(/^Want to get started on Wednesday, March 11.*’s tasks\?$/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Pull forward' }));
        expect(mocks.pullSeriesForward).toHaveBeenCalledWith('reading', { day: '2026-03-11', place: 1 }, 'school');
        await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
        expect(mocks.undoSeriesPullForward).toHaveBeenCalledWith('reading');
    });

    it('shows a kid the day, and leaves the pulling to a parent', async () => {
        await open(ELI);
        expect(screen.getByText(/^A parent can pull Wednesday, March 11.*’s tasks forward to today\.$/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Pull forward' })).toBeNull();
    });

    it('counts a sitting pulled forward today, and not one from another day', async () => {
        await open(DANA, reading({ pullForwardCount: 1, pulledForwardOn: '2026-03-10' }));
        expect(screen.getByText('1 pulled')).toBeInTheDocument();
        expect(screen.getByText('1 day ahead')).toBeInTheDocument();
        expect(screen.getByText('Page two')).toBeInTheDocument();
    });

    it('takes no notice of a count left from another day', async () => {
        await open(DANA, reading({ pullForwardCount: 1, pulledForwardOn: '2026-03-08' }));
        expect(screen.queryByText('1 pulled')).toBeNull();
        expect(screen.getByText('Page one')).toBeInTheDocument();
    });

    it('offers nothing when the series does not allow working ahead', async () => {
        await open(DANA, reading({ workAheadAllowed: false }));
        expect(screen.queryByRole('button', { name: 'Pull forward' })).toBeNull();
        expect(screen.getByText(/Work-ahead is not enabled/)).toBeInTheDocument();
    });
});
