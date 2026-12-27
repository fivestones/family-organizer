// components/sync/task-series/MyTaskSeriesOverview.tsx
'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronDown, ChevronRight, FastForward, Undo2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/components/ui/use-toast';
import { useCurrentMember } from '@/components/sync/session';
import { cn } from '@/lib/utils';
import {
    areTodayTasksFinished,
    countCompletedTaskDayBlocks,
    countTaskDayBlocks,
    dayName,
    isActionableTask,
    isPulledForward,
    isTaskDone,
    pullSeriesForward,
    seriesQueue,
    seriesStanding,
    tasksForDate,
    taskStatusLabel as getTaskStatusLabel,
    undoSeriesPullForward,
    useChores,
    useFamilyMembers,
    useTaskSeriesWithTasks,
    type Chore,
    type FamilyMember,
    type NextSitting,
    type ScheduleDrift,
    type SeriesStanding,
    type Task,
    type TaskSeries,
} from '@/lib/data';
import { useFamilyDay } from '@/components/sync/useFamilyDay';

type SeriesFilter = 'active_now' | 'future' | 'finished' | 'all';
type SeriesStatus = 'active_now' | 'future' | 'finished';

interface MyTaskSeriesOverviewProps {
    initialMemberId?: string | null;
}

/** A series with its tasks, whose it is, and the chore that brings it up. */
type MemberSeries = TaskSeries & { tasks: Task[]; familyMember: FamilyMember | null; scheduledActivity: Chore | null };

interface EnrichedSeries {
    raw: MemberSeries;
    status: SeriesStatus;
    totalTasks: number;
    completedTasks: number;
    taskProgress: number;
    totalBlocks: number;
    completedBlocks: number;
    blockProgress: number;
    standing: SeriesStanding | null;
    pullForwardCount: number;
    /** The sitting that may be brought forward, when the series allows it and there is one. */
    pullable: NextSitting | null;
    todayTasks: Task[];
    todayTasksFinished: boolean;
}

const MyTaskSeriesOverview: React.FC<MyTaskSeriesOverviewProps> = ({ initialMemberId }) => {
    const { toast } = useToast();
    const currentUser = useCurrentMember();
    const isParent = currentUser?.role === 'parent';
    const [filter, setFilter] = useState<SeriesFilter>('active_now');
    const [expandedSeriesId, setExpandedSeriesId] = useState<string | null>(null);
    const [undoState, setUndoState] = useState<{ seriesId: string; timeoutId: ReturnType<typeof setTimeout> } | null>(null);

    const selectedMemberId = initialMemberId || currentUser?.id || null;

    const seriesQuery = useTaskSeriesWithTasks();
    const choreQuery = useChores();
    const memberQuery = useFamilyMembers();
    const isLoading = seriesQuery.isLoading || choreQuery.isLoading || memberQuery.isLoading;
    const error = seriesQuery.error || choreQuery.error || memberQuery.error;

    const memberName = useMemo(() => {
        // Someone else's is headed with their name.
        if (!selectedMemberId || selectedMemberId === currentUser?.id) return null;
        const member = memberQuery.data.find((m) => m.id === selectedMemberId);
        return member?.name || null;
    }, [selectedMemberId, memberQuery.data, currentUser?.id]);

    const { today: todayKey } = useFamilyDay();
    const today = useMemo(() => new Date(`${todayKey}T00:00:00Z`), [todayKey]);

    const enrichedSeries = useMemo<EnrichedSeries[]>(() => {
        const choresById = new Map(choreQuery.data.map((chore) => [chore.id, chore]));
        const membersById = new Map(memberQuery.data.map((member) => [member.id, member]));
        const rawSeries: MemberSeries[] = seriesQuery.data.map(({ series, tasks }) => ({
            ...series,
            tasks,
            familyMember: series.familyMemberId ? membersById.get(series.familyMemberId) ?? null : null,
            scheduledActivity: series.choreId ? choresById.get(series.choreId) ?? null : null,
        }));

        return rawSeries
            .filter((s) => {
                // Only show series assigned to selected member
                const memberId = s.familyMember?.id;
                if (!memberId || memberId !== selectedMemberId) return false;
                // Only show linked/scheduled series
                return !!s.scheduledActivity;
            })
            .map((s) => {
                const tasks = s.tasks;
                const activity = s.scheduledActivity;

                const actionableTasks = tasks.filter((t) => isActionableTask(t, tasks));
                const totalTasks = actionableTasks.length;
                const completedTasks = actionableTasks.filter((t) => isTaskDone(t)).length;
                const taskProgress = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;

                const totalBlocks = countTaskDayBlocks(tasks);
                const completedBlocks = countCompletedTaskDayBlocks(tasks);
                const blockProgress = totalBlocks > 0 ? (completedBlocks / totalBlocks) * 100 : 0;

                const standing = activity ? seriesStanding(s, activity, tasks, todayKey) : null;

                // Get today's tasks for this series
                const todayTasks = activity ? tasksForDate(tasks, activity, today, seriesQueue(s, todayKey)) : [];

                const todayFinished = areTodayTasksFinished(todayTasks);

                // Determine status
                const allDone = totalTasks > 0 && completedTasks === totalTasks;
                const effectiveStartDate = s.startDate ? new Date(s.startDate) : null;
                const isFuture = effectiveStartDate && effectiveStartDate > today;
                const hasDependency = !!s.dependsOnSeriesId;

                let status: SeriesStatus = 'active_now';
                if (allDone) {
                    status = 'finished';
                } else if (isFuture || hasDependency) {
                    status = 'future';
                }

                return {
                    raw: s,
                    status,
                    totalTasks,
                    completedTasks,
                    taskProgress,
                    totalBlocks,
                    completedBlocks,
                    blockProgress,
                    standing,
                    pullForwardCount: isPulledForward(s, todayKey) ? s.pullForwardCount : 0,
                    pullable: s.workAheadAllowed ? standing?.next ?? null : null,
                    todayTasks,
                    todayTasksFinished: todayFinished,
                };
            })
            .sort((a: EnrichedSeries, b: EnrichedSeries) => {
                // Active first, then future, then finished
                const order = { active_now: 0, future: 1, finished: 2 };
                return order[a.status] - order[b.status];
            });
    }, [seriesQuery.data, choreQuery.data, memberQuery.data, selectedMemberId, today, todayKey]);

    const filteredSeries = filter === 'all' ? enrichedSeries : enrichedSeries.filter((s) => s.status === filter);

    const handlePullForward = async (item: EnrichedSeries) => {
        if (!item.pullable) return;

        await pullSeriesForward(item.raw.id, item.pullable, item.raw.scheduledActivity?.id || null);

        // Set up undo with timeout
        if (undoState?.timeoutId) clearTimeout(undoState.timeoutId);

        const timeoutId = setTimeout(() => {
            setUndoState(null);
        }, 10000);

        setUndoState({
            seriesId: item.raw.id,
            timeoutId,
        });

        toast({
            title: 'Tasks pulled forward',
            description: `Pulled forward tasks from ${dayName(item.pullable.day, 'full')}`,
        });
    };

    const handleUndo = async () => {
        if (!undoState) return;

        const series = enrichedSeries.find((s) => s.raw.id === undoState.seriesId);
        if (!series) return;

        clearTimeout(undoState.timeoutId);

        await undoSeriesPullForward(undoState.seriesId);
        setUndoState(null);

        toast({ title: 'Pull forward undone' });
    };

    const renderDriftBadge = (drift: ScheduleDrift | undefined) => {
        if (!drift || drift.status === 'on_target') {
            return <Badge className="bg-emerald-100 text-emerald-800">On target</Badge>;
        }
        if (drift.status === 'ahead') {
            return <Badge className="bg-blue-100 text-blue-800">{drift.label}</Badge>;
        }
        return <Badge className="bg-amber-100 text-amber-800">{drift.label}</Badge>;
    };

    const filterCounts = useMemo(() => ({
        active_now: enrichedSeries.filter((s) => s.status === 'active_now').length,
        future: enrichedSeries.filter((s) => s.status === 'future').length,
        finished: enrichedSeries.filter((s) => s.status === 'finished').length,
        all: enrichedSeries.length,
    }), [enrichedSeries]);

    if (isLoading) {
        return <div className="max-w-4xl mx-auto p-6 text-sm text-muted-foreground">Loading task series...</div>;
    }

    if (error) {
        return <div className="max-w-4xl mx-auto p-6 text-sm text-destructive">Could not load task series: {error.message}</div>;
    }

    return (
        <div className="max-w-4xl mx-auto p-6 space-y-6">
            <div className="flex items-center gap-4">
                <Link href={`/tasks${selectedMemberId ? `?member=${selectedMemberId}` : ''}`}>
                    <Button variant="ghost" size="sm">
                        <ArrowLeft className="h-4 w-4 mr-1" /> Tasks
                    </Button>
                </Link>
                <h1 className="text-2xl font-bold">
                    {memberName ? `${memberName}’s task series` : 'My Task Series'}
                </h1>
            </div>

            {/* Filter tabs */}
            <div className="flex flex-wrap gap-2">
                {([
                    ['active_now', 'Active Now'],
                    ['future', 'Future'],
                    ['finished', 'Finished'],
                    ['all', 'All'],
                ] as const).map(([key, label]) => (
                    <button
                        key={key}
                        onClick={() => setFilter(key)}
                        className={cn(
                            'px-3 py-1 rounded-full text-xs font-medium border transition-colors',
                            filter === key
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-foreground border-border hover:bg-accent/30'
                        )}
                    >
                        {label} ({filterCounts[key]})
                    </button>
                ))}
            </div>

            {/* Undo banner */}
            {undoState && (
                <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
                    <span className="text-sm">Tasks pulled forward.</span>
                    <Button size="sm" variant="outline" onClick={handleUndo}>
                        <Undo2 className="h-3 w-3 mr-1" /> Undo
                    </Button>
                </div>
            )}

            {/* Series list */}
            {filteredSeries.length === 0 ? (
                <div className="text-sm text-muted-foreground py-8 text-center">
                    {filter === 'active_now'
                        ? 'No active task series right now.'
                        : filter === 'future'
                          ? 'No upcoming task series.'
                          : filter === 'finished'
                            ? 'No finished task series.'
                            : 'No task series assigned to this member.'}
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredSeries.map((item) => {
                        const isExpanded = expandedSeriesId === item.raw.id;
                        const activity = item.raw.scheduledActivity;

                        return (
                            <div key={item.raw.id} className="border rounded-lg bg-card overflow-hidden">
                                {/* Card header */}
                                <div
                                    className="p-4 cursor-pointer hover:bg-accent/20 transition-colors"
                                    onClick={() => setExpandedSeriesId(isExpanded ? null : item.raw.id)}
                                >
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="flex-1 min-w-0 space-y-2">
                                            <div className="flex items-center gap-2">
                                                {isExpanded ? (
                                                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                                                ) : (
                                                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                                                )}
                                                <h2 className="text-base font-semibold truncate">
                                                    {item.raw.name || 'Untitled series'}
                                                </h2>
                                                {renderDriftBadge(item.standing?.drift)}
                                                {item.pullForwardCount > 0 && (
                                                    <Badge variant="outline" className="text-xs">
                                                        <FastForward className="h-3 w-3 mr-1" />
                                                        {item.pullForwardCount} pulled
                                                    </Badge>
                                                )}
                                            </div>

                                            {activity && (
                                                <div className="text-xs text-muted-foreground ml-6">
                                                    {activity.title}
                                                    {item.standing?.next && (
                                                        <> &middot; Next: {dayName(item.standing.next.day, 'short')}</>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <div className="w-48 shrink-0 space-y-1">
                                            <div className="flex justify-between text-xs text-muted-foreground">
                                                <span>Tasks</span>
                                                <span>{item.completedTasks}/{item.totalTasks}</span>
                                            </div>
                                            <Progress value={item.taskProgress} className="h-1.5" />
                                            <div className="flex justify-between text-xs text-muted-foreground">
                                                <span>Days</span>
                                                <span>{item.completedBlocks}/{item.totalBlocks}</span>
                                            </div>
                                            <Progress value={item.blockProgress} className="h-1.5" />
                                        </div>
                                    </div>
                                </div>

                                {/* Expanded detail */}
                                {isExpanded && (
                                    <div className="border-t px-4 py-4 space-y-4 bg-muted/30 animate-in fade-in slide-in-from-top-1 duration-150">
                                        {/* Today's tasks finished message + pull forward CTA */}
                                        {item.todayTasksFinished && item.todayTasks.length > 0 && item.pullable && (
                                            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 space-y-2">
                                                <p className="text-sm font-medium text-emerald-800">
                                                    Today&apos;s tasks are finished!
                                                </p>
                                                {/* Which sitting comes next is a parent's to say. */}
                                                <p className="text-sm text-emerald-700">
                                                    {isParent
                                                        ? `Want to get started on ${dayName(item.pullable.day, 'full')}’s tasks?`
                                                        : `A parent can pull ${dayName(item.pullable.day, 'full')}’s tasks forward to today.`}
                                                </p>
                                                {isParent && (
                                                    <Button
                                                        size="sm"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handlePullForward(item);
                                                        }}
                                                    >
                                                        <FastForward className="h-3 w-3 mr-1.5" />
                                                        Pull forward
                                                    </Button>
                                                )}
                                            </div>
                                        )}

                                        {isParent && !item.todayTasksFinished && item.todayTasks.length > 0 && item.pullable && (
                                            <p className="text-sm text-muted-foreground">
                                                {`Once today’s tasks are done, you can pull the ones for ${dayName(item.pullable.day, 'full')} forward.`}
                                            </p>
                                        )}

                                        {/* Pull forward CTA when today has no tasks but series is active */}
                                        {item.todayTasks.length === 0 && item.pullable && item.status === 'active_now' && (
                                            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
                                                <p className="text-sm text-blue-800">
                                                    No tasks scheduled today. Next tasks are on{' '}
                                                    {dayName(item.pullable.day, 'full')}.
                                                </p>
                                                {isParent && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handlePullForward(item);
                                                        }}
                                                    >
                                                        <FastForward className="h-3 w-3 mr-1.5" />
                                                        Pull forward
                                                    </Button>
                                                )}
                                            </div>
                                        )}

                                        {/* Current task-day tasks */}
                                        {item.todayTasks.length > 0 && (
                                            <div className="space-y-2">
                                                <h3 className="text-sm font-medium text-muted-foreground">Current tasks</h3>
                                                <div className="space-y-1">
                                                    {item.todayTasks.map((task) => {
                                                        const state = task.workflowState;
                                                        return (
                                                            <div
                                                                key={task.id}
                                                                className="flex items-center gap-2 rounded px-2 py-1.5 text-sm bg-background"
                                                            >
                                                                <span
                                                                    className={cn(
                                                                        'w-2 h-2 rounded-full shrink-0',
                                                                        state === 'done' && 'bg-emerald-500',
                                                                        state === 'in_progress' && 'bg-blue-500',
                                                                        state === 'blocked' && 'bg-red-500',
                                                                        state === 'skipped' && 'bg-gray-400',
                                                                        state === 'needs_review' && 'bg-amber-500',
                                                                        state === 'not_started' && 'bg-gray-300'
                                                                    )}
                                                                />
                                                                <span className={cn('flex-1', state === 'done' && 'line-through text-muted-foreground')}>
                                                                    {task.title}
                                                                </span>
                                                                <span className="text-xs text-muted-foreground">
                                                                    {getTaskStatusLabel(state)}
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* Schedule info */}
                                        <div className="grid grid-cols-2 gap-4 text-xs text-muted-foreground">
                                            {item.raw.plannedEndDate && (
                                                <div>
                                                    <span className="font-medium">Planned finish:</span>{' '}
                                                    {dayName(item.raw.plannedEndDate, 'short')}
                                                </div>
                                            )}
                                            {item.standing && (
                                                <div>
                                                    <span className="font-medium">Projected finish:</span>{' '}
                                                    {item.standing.projectedEnd ? dayName(item.standing.projectedEnd, 'short') : 'N/A'}
                                                </div>
                                            )}
                                        </div>

                                        {/* No work-ahead message */}
                                        {!item.raw.workAheadAllowed && item.todayTasksFinished && item.todayTasks.length > 0 && (
                                            <p className="text-xs text-muted-foreground italic">
                                                Work-ahead is not enabled for this series. A parent can enable it in the series editor.
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default MyTaskSeriesOverview;
