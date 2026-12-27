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
    askWho: vi.fn(),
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
vi.mock('@/components/sync/session', () => ({ useCurrentMember: () => mocks.state.currentUser, useSession: () => ({ member: mocks.state.currentUser, marker: null }) }));
vi.mock('@/components/sync/auth/CheckingOff', () => ({ useCheckingOff: () => ({ askWho: mocks.askWho, names: new Map([['eli', 'Eli']]) }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('next/link', () => ({ default: ({ children, href }: any) => <a href={href}>{children}</a> }));

import MyTaskSeriesOverview from '@/components/sync/task-series/MyTaskSeriesOverview';
import { aChore } from '../../utils/chores';
import { aSeries, aTask, dayBreak, doneTask } from '../../utils/tasks';

const DANA = { id: 'dana', name: 'Dana', role: 'parent' };
const ELI = { id: 'eli', name: 'Eli', role: 'child' };
const FAY = { id: 'fay', name: 'Fay', role: 'child' };
/** A series due every day, three sittings long, with the first done today. */
const reading = (more = {}) => ({
    series: aSeries({ id: 'reading', name: 'Reading', familyMemberId: ELI.id, choreId: 'school', workAheadAllowed: true, plannedEndDate: '2026-03-12', ...more }),
    tasks: [doneTask('Page one', 0, '2026-03-10'), dayBreak('b1', 1), aTask({ id: 'Page two', sortOrder: 2 }), dayBreak('b2', 3), aTask({ id: 'Page three', sortOrder: 4 })],
});

async function open(currentUser: typeof DANA | null, entry = reading()) {
    mocks.state.currentUser = currentUser;
    if (currentUser) mocks.askWho.mockResolvedValue(currentUser);
    mocks.state.series = [entry];
    const shown = render(<MyTaskSeriesOverview initialMemberId={ELI.id} />);
    await userEvent.click(screen.getByRole('heading', { name: 'Reading' }));
    return shown;
}

describe('a person’s task series', () => {
    beforeEach(() => {
        mocks.state.chores = [aChore({ id: 'school', title: 'School', startDate: '2026-03-01', rrule: 'FREQ=DAILY' })];
        mocks.state.members = [DANA, ELI];
    });
    afterEach(() => vi.clearAllMocks());

    it.each([['a parent', DANA], ['the child themselves', ELI]])('lets %s do the next tasks today once today’s are done', async (_who, person) => {
        await open(person);
        expect(screen.getByText('On target')).toBeInTheDocument();
        expect(screen.getByText(/Next: .*Mar.* 11/)).toBeInTheDocument();
        expect(screen.getByText('That’s everything for today.')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Do tomorrow’s tasks today' }));
        expect(mocks.pullSeriesForward).toHaveBeenCalledWith('reading', { day: '2026-03-11', place: 1 }, 'school');
    });

    it('says when that will be to a parent, and nothing of it to a child until then', async () => {
        const unfinished = { ...reading(), tasks: reading().tasks.map((task, index) => (index === 0 ? aTask({ id: 'Page one', sortOrder: 0 }) : task)) };
        const shown = await open(DANA, unfinished);
        expect(screen.getByText('Once today’s tasks are done, tomorrow’s tasks can be done today too.')).toBeInTheDocument();
        shown.unmount();
        await open(ELI, unfinished);
        expect(screen.queryByText(/tomorrow’s tasks/)).toBeNull();
    });

    it('is nobody else’s to do, and with nobody logged in asks who it is', async () => {
        const shown = await open(FAY);
        expect(screen.queryByTestId('pull-forward-reading')).toBeNull();
        shown.unmount();

        mocks.askWho.mockResolvedValueOnce(FAY).mockResolvedValueOnce(ELI);
        await open(null);
        const button = screen.getByRole('button', { name: 'Do tomorrow’s tasks today' });
        await userEvent.click(button);
        expect(mocks.askWho).toHaveBeenCalledWith({ title: 'Reading', kind: 'series', ownerId: 'eli' });
        expect(mocks.toast).toHaveBeenCalledWith({ title: 'These are Eli’s tasks', description: 'Only they or a parent can do them early.' });
        expect(mocks.pullSeriesForward).not.toHaveBeenCalled();
        await userEvent.click(button);
        expect(mocks.pullSeriesForward).toHaveBeenCalledOnce();
    });

    it('puts them back while nobody has begun them', async () => {
        await open(ELI, reading({ pullForwardCount: 1, pulledForwardOn: '2026-03-10' }));
        expect(screen.getByText('Tomorrow’s tasks are part of today now.')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Put them back' }));
        expect(mocks.undoSeriesPullForward).toHaveBeenCalledWith('reading');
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
        expect(screen.queryByTestId('pull-forward-reading')).toBeNull();
        expect(screen.getByText(/Work-ahead is not enabled/)).toBeInTheDocument();
    });
});
