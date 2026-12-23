// @vitest-environment jsdom

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    routines: [] as any[],
    chores: [] as any[],
    members: [] as any[],
    saveRoutine: vi.fn(),
    removeRoutine: vi.fn(),
    toast: vi.fn(),
}));

vi.mock('@/lib/data', async () => {
    const actual = await vi.importActual<typeof import('@family-organizer/data')>('@family-organizer/data');
    const result = (data: unknown) => ({ data, isLoading: false, error: undefined });
    return {
        ...actual,
        useRoutines: () => result(mocks.routines),
        useChoresOn: () => result(mocks.chores),
        useFamilyMembers: () => result(mocks.members),
        useSetting: () => result(null),
        saveRoutine: (...args: any[]) => mocks.saveRoutine(...args),
        removeRoutine: (...args: any[]) => mocks.removeRoutine(...args),
    };
});

vi.mock('@/components/ui/use-toast', () => ({
    useToast: () => ({ toast: mocks.toast }),
}));

vi.mock('next/link', () => ({
    __esModule: true,
    default: ({ href, children, ...props }: any) => (
        <a href={typeof href === 'string' ? href : '#'} {...props}>
            {children}
        </a>
    ),
}));

vi.mock('@/components/ui/dialog', () => ({
    Dialog: ({ open, children }: any) => (open ? <div role="dialog">{children}</div> : null),
    DialogContent: ({ children }: any) => <div>{children}</div>,
    DialogHeader: ({ children }: any) => <div>{children}</div>,
    DialogTitle: ({ children }: any) => <h2>{children}</h2>,
    DialogDescription: ({ children }: any) => <p>{children}</p>,
}));

vi.mock('@/components/ui/alert-dialog', () => ({
    AlertDialog: ({ open, children }: any) => (open ? <div role="alertdialog">{children}</div> : null),
    AlertDialogContent: ({ children }: any) => <div>{children}</div>,
    AlertDialogHeader: ({ children }: any) => <div>{children}</div>,
    AlertDialogFooter: ({ children }: any) => <div>{children}</div>,
    AlertDialogTitle: ({ children }: any) => <h2>{children}</h2>,
    AlertDialogDescription: ({ children }: any) => <p>{children}</p>,
    AlertDialogCancel: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
    AlertDialogAction: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
}));

import RoutineManager from '@/components/sync/routines/RoutineManager';
import { aChore, aRoutine } from '../../utils/chores';

// The same cases as the old routine manager's, with the data layer standing in for Instant: what the screen hands
// it to save. What a save writes is tested against Postgres in test/integration/data/routines.node.test.ts.

const MEMBERS = [
    { id: 'kid-a', name: 'Alex' },
    { id: 'kid-b', name: 'Blair' },
];
const CHORES = [
    aChore({ id: 'dishes', title: 'Dishes', sortOrder: 4, estimatedDurationSecs: 600, assigneeIds: ['kid-a'] }),
    aChore({ id: 'laundry', title: 'Laundry', sortOrder: 5, assigneeIds: ['kid-b'] }),
];
const EXISTING = aRoutine({ id: 'morning', name: 'Sunrise Run', sortOrder: 0, onStepOverrun: 'advance', choreIds: ['dishes', 'laundry'] });

function lastDraft(): any {
    const calls = mocks.saveRoutine.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    return calls[calls.length - 1][0];
}

function typeStep(title: string, minutes = '') {
    fireEvent.change(screen.getByLabelText('New step name'), { target: { value: title } });
    if (minutes) fireEvent.change(screen.getByLabelText('New step minutes'), { target: { value: minutes } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
}

describe('RoutineManager', () => {
    beforeEach(() => {
        mocks.routines = [];
        mocks.chores = CHORES;
        mocks.members = MEMBERS;
        mocks.saveRoutine.mockReset().mockResolvedValue({ routineId: 'new-routine', createdChoreIds: [] });
        mocks.removeRoutine.mockReset().mockResolvedValue(undefined);
        mocks.toast.mockClear();
    });

    it('invites a first routine when there are none', () => {
        render(<RoutineManager />);
        expect(screen.getByText('No routines yet')).toBeInTheDocument();
    });

    it('creates a routine from typed steps, with the chores created for it', async () => {
        render(<RoutineManager />);
        fireEvent.click(screen.getAllByRole('button', { name: 'New routine' })[0]);

        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sunrise Run' } });
        // It asks who first, and starts with nobody. A step typed before anyone is chosen waits for them.
        const who = within(screen.getByRole('group', { name: 'Who the new steps are for' }));
        for (const person of who.getAllByRole('button')) expect(person).toHaveAttribute('aria-pressed', 'false');
        typeStep('Brush teeth', '2');
        expect(screen.getByRole('alert')).toHaveTextContent('Choose who the new steps are for first');
        expect(screen.queryByTestId('routine-step')).not.toBeInTheDocument();

        fireEvent.click(who.getByRole('button', { name: 'Alex' }));
        fireEvent.click(who.getByRole('button', { name: 'Blair' }));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        typeStep('Take vitamins');
        fireEvent.click(screen.getByRole('button', { name: 'Weekdays' }));
        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));

        await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
        expect(lastDraft()).toEqual({
            id: null,
            name: 'Sunrise Run',
            onStepOverrun: 'wait',
            steps: [
                { choreId: null, title: 'Brush teeth', durationMins: 2, hideFromDayList: true },
                { choreId: null, title: 'Take vitamins', durationMins: null, hideFromDayList: true },
            ],
            newStepAssigneeIds: ['kid-a', 'kid-b'],
            newStepRrule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            newStepTiming: { mode: 'anytime' },
        });
        expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Routine created' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('gives the new steps a time of day, from the household’s named windows', async () => {
        render(<RoutineManager />);
        fireEvent.click(screen.getAllByRole('button', { name: 'New routine' })[0]);
        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sunrise Run' } });
        fireEvent.click(within(screen.getByRole('group', { name: 'Who the new steps are for' })).getByRole('button', { name: 'Alex' }));
        typeStep('Brush teeth');

        const time = within(screen.getByRole('group', { name: 'Time of day for the new steps' }));
        expect(time.getAllByRole('button').map((button) => button.textContent)).toEqual([
            'Anytime', 'Middle of the night', 'Early morning', 'Morning', 'Mid-day', 'Afternoon', 'Evening', 'Night',
        ]);
        expect(time.getByRole('button', { pressed: true })).toHaveTextContent('Anytime');
        expect(screen.queryByText(/The countdown can start these steps sooner/)).not.toBeInTheDocument();

        fireEvent.click(time.getByRole('button', { name: 'Morning' }));
        expect(time.getByRole('button', { pressed: true })).toHaveTextContent('Morning');
        expect(screen.getByText(/^7:00 AM to 11:00 AM\. The countdown can start these steps sooner/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));
        await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
        expect(lastDraft().newStepTiming).toEqual({ mode: 'named_window', windowKey: 'morning' });
    });

    it('creates a routine by pointing at existing chores, leaving them in the day list', async () => {
        render(<RoutineManager />);
        fireEvent.click(screen.getAllByRole('button', { name: 'New routine' })[0]);
        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'After School' } });

        fireEvent.click(screen.getByRole('button', { name: 'Add a chore you already have' }));
        fireEvent.change(screen.getByLabelText('Search chores'), { target: { value: 'laun' } });
        expect(screen.queryByRole('button', { name: /Dishes/ })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Laundry/ }));
        fireEvent.change(screen.getByLabelText('Search chores'), { target: { value: '' } });
        fireEvent.click(screen.getByRole('button', { name: /Dishes/ }));

        // Pointing at chores needs nobody chosen: each has its own people.
        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));

        await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
        expect(lastDraft().steps).toEqual([
            { choreId: 'laundry', title: 'Laundry', durationMins: null, hideFromDayList: false },
            { choreId: 'dishes', title: 'Dishes', durationMins: null, hideFromDayList: false },
        ]);
    });

    it('can fold an existing chore into the routine’s row', async () => {
        render(<RoutineManager />);
        fireEvent.click(screen.getAllByRole('button', { name: 'New routine' })[0]);
        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'After School' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add a chore you already have' }));
        fireEvent.click(screen.getByRole('button', { name: /Dishes/ }));

        const visibility = screen.getByRole('switch', { name: 'Show Dishes in the day list' });
        expect(visibility).toHaveAttribute('aria-checked', 'true');
        fireEvent.click(visibility);
        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));

        await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
        expect(lastDraft().steps).toEqual([{ choreId: 'dishes', title: 'Dishes', durationMins: null, hideFromDayList: true }]);
    });

    it('says what is wrong instead of saving an incomplete routine', () => {
        render(<RoutineManager />);
        fireEvent.click(screen.getAllByRole('button', { name: 'New routine' })[0]);
        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Give the routine a name.');

        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Morning' } });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Create routine' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Add at least one step.');
        expect(mocks.saveRoutine).not.toHaveBeenCalled();
    });

    describe('with an existing routine', () => {
        beforeEach(() => {
            mocks.routines = [EXISTING];
        });

        it('lists it with its steps, people, length and overrun policy', () => {
            render(<RoutineManager />);
            const card = screen.getByTestId('routine-card');
            expect(within(card).getByRole('heading', { name: 'Sunrise Run' })).toBeInTheDocument();
            expect(within(card).getByText('2 steps · 10 min · Alex, Blair')).toBeInTheDocument();
            expect(within(card).getByText('Moves on at zero')).toBeInTheDocument();
        });

        it('reorders steps and changes the overrun policy', async () => {
            render(<RoutineManager />);
            fireEvent.click(screen.getByRole('button', { name: 'Edit Sunrise Run' }));

            const steps = () => screen.getAllByTestId('routine-step').map((step) => step.textContent);
            expect(steps()[0]).toContain('Dishes');
            fireEvent.click(screen.getByRole('button', { name: 'Move Dishes down' }));
            expect(steps()[0]).toContain('Laundry');

            fireEvent.click(screen.getByRole('radio', { name: /Wait for Done/ }));
            fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

            await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
            expect(lastDraft()).toMatchObject({ id: 'morning', onStepOverrun: 'wait' });
            expect(lastDraft().steps.map((step: any) => step.choreId)).toEqual(['laundry', 'dishes']);
        });

        it('removes a step without deleting its chore', async () => {
            render(<RoutineManager />);
            fireEvent.click(screen.getByRole('button', { name: 'Edit Sunrise Run' }));
            fireEvent.click(screen.getByRole('button', { name: 'Remove Laundry' }));
            fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

            await waitFor(() => expect(mocks.saveRoutine).toHaveBeenCalledTimes(1));
            expect(lastDraft().steps.map((step: any) => step.choreId)).toEqual(['dishes']);
        });

        it('deletes the routine after confirming, and keeps its chores', async () => {
            render(<RoutineManager />);
            fireEvent.click(screen.getByRole('button', { name: 'Delete Sunrise Run' }));
            expect(screen.getByRole('alertdialog')).toHaveTextContent('its chores stay');
            fireEvent.click(screen.getByRole('button', { name: 'Delete routine' }));

            await waitFor(() => expect(mocks.removeRoutine).toHaveBeenCalledWith('morning'));
        });
    });
});
