'use client';

import { useMemo } from 'react';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { useActingMember, useIsParent } from '@/components/sync/session';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { dayName, dayToDate, useChores, useFamilyMembers, useGradeTypes, useTaskSeriesWithTasks, type Chore, type SeriesWithTasks } from '@/lib/data';
import { LATE } from '../Waiting';
import { TaskLookupProvider } from './lookup';
import { TaskDetails, TaskDetailsHeading, type SaveTaskUpdate } from './TaskDetails';
import { useSaveTaskUpdate } from './useSaveTaskUpdate';

/** A series with its tasks, the chore that brings them up, and whose it is. `null` for one that is not here, or not yet. */
export function useSeries(find: (entry: SeriesWithTasks) => boolean, deps: readonly unknown[]) {
    const { data: entries, isLoading } = useTaskSeriesWithTasks();
    const { data: chores } = useChores();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what it looks for, not the function it looks with
    const entry = useMemo(() => entries.find(find) ?? null, [entries, ...deps]);
    const chore: Chore | null = (entry?.series.choreId && chores.find(({ id }) => id === entry.series.choreId)) || null;
    return { entry, chore, isLoading };
}

/**
 * A task by itself, away from the chore that brings it up: beside a chat, or on the page of its series. What is changed
 * here is for today, as it is from today's chores.
 */
export function TaskView({ taskId, hasHeading = false }: { taskId: string; hasHeading?: boolean }) {
    const { entry, chore, isLoading } = useSeries(({ tasks }) => tasks.some(({ id }) => id === taskId), [taskId]);
    const { data: members } = useFamilyMembers();
    const { data: gradeTypes } = useGradeTypes();
    const { today } = useFamilyDay();
    const { askWho } = useCheckingOff();
    const isParent = useIsParent();
    const who = useActingMember();
    const save = useSaveTaskUpdate();
    const names = useMemo(() => Object.fromEntries(members.map(({ id, name }) => [id, name])), [members]);

    const task = entry?.tasks.find(({ id }) => id === taskId);
    if (!entry || !task) return isLoading ? <p className={LATE}>Loading…</p> : null;
    const { series, tasks } = entry;
    const ownerId = series.familyMemberId;
    const detailContext = {
        choreTitle: chore?.title,
        seriesName: series.name,
        ownerName: ownerId ? names[ownerId] : undefined,
        selectedDateLabel: dayName(today, 'short'),
    };
    const update: SaveTaskUpdate = async (id, input) => {
        const by = await askWho({ title: task.title, kind: 'task', ownerId });
        if (!by) return false;
        return save(id, input, { day: today, affectedMemberId: ownerId || by.id, seriesId: series.id, choreId: chore?.id ?? null, schedule: chore, referenceDate: dayToDate(today) });
    };

    return (
        <TaskLookupProvider memberNames={names} gradeTypes={gradeTypes} tasks={tasks}>
            {hasHeading ? (
                <div className="mb-5">
                    <TaskDetailsHeading task={task} allTasks={tasks} detailContext={detailContext} />
                </div>
            ) : null}
            <TaskDetails
                key={task.id}
                task={task}
                allTasks={tasks}
                onTaskUpdate={update}
                canWriteTaskProgress={who !== null}
                onRequireTaskAuth={async () => (await askWho({ title: task.title, kind: 'task', ownerId })) !== null}
                asksWho
                familyMemberNamesById={names}
                currentMemberId={who?.id ?? null}
                isParentReviewer={isParent}
                gradeTypes={gradeTypes}
                detailContext={detailContext}
                isNarrow
            />
        </TaskLookupProvider>
    );
}
