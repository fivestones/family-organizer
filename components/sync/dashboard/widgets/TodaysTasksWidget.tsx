'use client';

import React, { useMemo } from 'react';
import { ListTodo } from 'lucide-react';
import { assigneesOn, dateToDay, hasScheduledChildren, isPulledForward, seriesQueue, tasksForDate, useChores, useTaskSeriesWithTasks } from '@/lib/data';
import type { WidgetProps } from './types';
import { registerWidget } from './widget-store';
import WidgetShell from './WidgetShell';

type PersonalTaskGroup = {
    seriesId: string;
    seriesName: string;
    choreTitle: string;
    tasks: Array<{
        id: string;
        text: string;
        workflowState: string;
        isCompleted: boolean;
    }>;
};

const STATUS_TONE: Record<string, string> = {
    not_started: 'bg-slate-100 text-slate-700',
    in_progress: 'bg-amber-100 text-amber-800',
    blocked: 'bg-rose-100 text-rose-700',
    skipped: 'bg-zinc-100 text-zinc-600',
    needs_review: 'bg-violet-100 text-violet-700',
    done: 'bg-emerald-100 text-emerald-700',
};

function TodaysTasksWidget({ memberId, todayUtc }: WidgetProps) {
    const { data: chores } = useChores();
    const { data: seriesWithTasks } = useTaskSeriesWithTasks();

    const taskGroups = useMemo(() => {
        const groups: PersonalTaskGroup[] = [];
        const today = dateToDay(todayUtc);

        chores.forEach((chore) => {
            const isTheirTurn = assigneesOn(chore, todayUtc).includes(memberId);

            seriesWithTasks.filter((entry) => entry.series.choreId === chore.id).forEach(({ series, tasks }) => {
                const allTasks = [...tasks].sort((a, b) => a.sortOrder - b.sortOrder);
                if (!allTasks.length) return;

                const ownerId = series.familyMemberId;
                if (ownerId && ownerId !== memberId) return;
                // A sitting pulled forward to today shows whether or not the chore is due.
                if (!isTheirTurn && !(ownerId && isPulledForward(series, today))) return;

                const scheduledTasks = tasksForDate(allTasks, chore, todayUtc, seriesQueue(series, today));
                if (!scheduledTasks.length) return;

                const scheduledIds = new Set(scheduledTasks.map((t) => t.id));
                const actionableTasks = scheduledTasks.filter(
                    (t) => !hasScheduledChildren(t.id, scheduledIds, allTasks)
                );
                if (!actionableTasks.length) return;

                groups.push({
                    seriesId: series.id,
                    seriesName: series.name || 'Task series',
                    choreTitle: chore.title || 'Untitled chore',
                    tasks: actionableTasks.map((t) => ({
                        id: t.id,
                        text: t.title || '',
                        workflowState: t.workflowState,
                        isCompleted: t.workflowState === 'done',
                    })),
                });
            });
        });

        return groups;
    }, [chores, seriesWithTasks, memberId, todayUtc]);

    if (taskGroups.length === 0) return null;

    return (
        <WidgetShell meta={TODAYS_TASKS_META}>
            <div className="max-h-[400px] space-y-3 overflow-y-auto">
                {taskGroups.map((group) => (
                    <div key={group.seriesId} className="rounded-lg border border-slate-200 p-3">
                        <p className="text-xs font-semibold text-slate-900">{group.seriesName}</p>
                        <p className="text-[10px] text-slate-500">{group.choreTitle}</p>

                        <ul className="mt-2 space-y-1">
                            {group.tasks.map((task) => (
                                <li
                                    key={task.id}
                                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                                        task.isCompleted ? 'text-slate-400 line-through' : 'text-slate-800'
                                    }`}
                                >
                                    <span
                                        className={`inline-flex shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                                            STATUS_TONE[task.workflowState] || STATUS_TONE.not_started
                                        }`}
                                    >
                                        {task.workflowState.replace('_', ' ')}
                                    </span>
                                    <span className="truncate">{task.text}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </WidgetShell>
    );
}

const TODAYS_TASKS_META = {
    id: 'todays-tasks',
    label: "Today's Tasks",
    icon: ListTodo,
    defaultSize: { colSpan: 1 as const },
    defaultEnabled: true,
    defaultOrder: 2,
    description: 'Task series rolling queue for today',
};

registerWidget({ meta: TODAYS_TASKS_META, component: TodaysTasksWidget });
