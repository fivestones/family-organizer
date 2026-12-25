'use client';

import React, { useMemo, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import { useCurrentMember } from '@/components/sync/session';
import {
    ClipboardCheck,
    AlertCircle,
    ArrowLeft,
    Bell,
    BellOff,
    CalendarClock,
    Check,
    ChevronDown,
    ChevronUp,
    Eye,
    Filter,
    SortAsc,
} from 'lucide-react';
import {
    addDays,
    buildTaskBinEntries,
    clearTaskNote,
    groupByAttention,
    momentDayName,
    noteTask,
    reviewQueue as getReviewQueue,
    sortTaskBinEntries,
    taskStatusLabel as getTaskStatusLabel,
    updateTaskProgress,
    useChores,
    useFamilyMembers,
    useGradeTypes,
    useTaskSeriesWithTasks,
    type GradeType,
    type Task,
    type TaskBinEntry,
    type TaskBinFilters,
    type TaskBinSort,
    type TaskBinSource,
    type TaskLatenessInfo,
    type TaskWorkflowState,
} from '@/lib/data';
import { TaskUpdatePanel, type TaskUpdatePanelSubmission } from '@/components/sync/tasks/TaskUpdatePanel';
import { getDefaultGradeType, getQuickGradeOptions, type QuickGradeOption } from '@/lib/grade-utils';
import { UpdateHistory } from '@/components/sync/tasks/UpdateHistory';
import { TaskLookupProvider, useTaskLookup } from '@/components/sync/tasks/lookup';
import { AttachmentThumbnailRow } from '@/components/attachments/AttachmentThumbnail';
import { getLocalDateKey } from '@family-organizer/shared-core';
import { useFamilyDay } from '@/components/sync/useFamilyDay';

// ---------------------------------------------------------------------------
// Status styles
// ---------------------------------------------------------------------------

const statusToneClassName: Record<TaskWorkflowState, string> = {
    not_started: 'bg-slate-100 text-slate-700 border-slate-200',
    in_progress: 'bg-amber-100 text-amber-800 border-amber-200',
    blocked: 'bg-rose-100 text-rose-700 border-rose-200',
    skipped: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    needs_review: 'bg-violet-100 text-violet-700 border-violet-200',
    done: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

const statusCountColors: Record<TaskWorkflowState, string> = {
    needs_review: 'bg-violet-600 text-white',
    blocked: 'bg-rose-600 text-white',
    in_progress: 'bg-amber-500 text-white',
    not_started: 'bg-slate-400 text-white',
    skipped: 'bg-zinc-400 text-white',
    done: 'bg-emerald-500 text-white',
};

// ---------------------------------------------------------------------------
// Timestamp formatting
// ---------------------------------------------------------------------------

function formatTimestamp(value: number | string | Date | null | undefined): string {
    if (!value) return '';
    const date = typeof value === 'number' ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return momentDayName(date, 'short');
}

const TaskLatenessBadge: React.FC<{ lateness: TaskLatenessInfo }> = ({ lateness }) => (
    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
        {lateness.label}
    </span>
);

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const TaskBinsReview: React.FC = () => {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const currentUser = useCurrentMember();

    // Initialize filters from URL search params (e.g. ?seriesId=abc)
    const initialSeriesId = searchParams!.get('seriesId');
    const { today } = useFamilyDay();
    const [filters, setFilters] = useState<TaskBinFilters>(() => ({
        status: 'all',
        showNoted: false,
        ...(initialSeriesId ? { taskSeriesId: initialSeriesId } : {}),
    }));
    const [sort, setSort] = useState<TaskBinSort>('status');
    const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
    const [showFilters, setShowFilters] = useState(!!initialSeriesId);
    const [view, setView] = useState<'review' | 'attention' | 'all'>(
        searchParams!.get('view') === 'review' ? 'review' : initialSeriesId ? 'all' : 'attention'
    );

    // ---- Queries ----
    const seriesQuery = useTaskSeriesWithTasks();
    const choreQuery = useChores();
    const memberQuery = useFamilyMembers();
    const gradeTypeQuery = useGradeTypes();
    const isLoading = seriesQuery.isLoading || choreQuery.isLoading || memberQuery.isLoading || gradeTypeQuery.isLoading;

    const familyMembers = memberQuery.data;
    const allSeries = useMemo(() => seriesQuery.data.map(({ series }) => series), [seriesQuery.data]);
    const gradeTypes = gradeTypeQuery.data;
    const tasks = useMemo(() => seriesQuery.data.flatMap((entry) => entry.tasks), [seriesQuery.data]);
    const memberNames = useMemo(() => Object.fromEntries(familyMembers.map((member) => [member.id, member.name])), [familyMembers]);
    // Each series with the days its chore falls on, which is what says whether a task is late.
    const sources: TaskBinSource[] = useMemo(() => {
        const choresById = new Map(choreQuery.data.map((chore) => [chore.id, chore]));
        return seriesQuery.data.map(({ series, tasks: seriesTasks }) => ({
            series: {
                id: series.id,
                name: series.name,
                startDate: series.startDate,
                familyMemberId: series.familyMemberId,
                chore: series.choreId ? choresById.get(series.choreId) ?? null : null,
            },
            tasks: seriesTasks,
        }));
    }, [seriesQuery.data, choreQuery.data]);

    // ---- Build entries ----
    // In "All Tasks" view, always include noted tasks regardless of the filter toggle.
    const effectiveFilters = useMemo(
        () => (view === 'attention' ? filters : { ...filters, showNoted: true }),
        [filters, view]
    );
    const entries = useMemo(
        () => buildTaskBinEntries(sources, effectiveFilters, today),
        [sources, effectiveFilters, today]
    );
    const sorted = useMemo(() => sortTaskBinEntries(entries, sort), [entries, sort]);
    const { needsAttention, all } = useMemo(() => groupByAttention(sorted), [sorted]);
    // The review queue ignores the status filter: it is its own status, and it
    // should say how much is waiting whichever view is open.
    const reviewQueue = useMemo(
        () => getReviewQueue(buildTaskBinEntries(sources, { ...filters, status: 'all', showNoted: true }, today)),
        [sources, filters, today]
    );

    const visibleEntries = view === 'review' ? reviewQueue : view === 'attention' ? needsAttention : all;
    const quickGradeType = useMemo(() => getDefaultGradeType([...gradeTypes]), [gradeTypes]);
    const quickGradeOptions = useMemo(() => getQuickGradeOptions(quickGradeType), [quickGradeType]);

    // ---- Status counts for badges ----
    const statusCounts = useMemo(() => {
        const counts: Partial<Record<TaskWorkflowState, number>> = {};
        for (const entry of entries) {
            const state = entry.task.workflowState;
            counts[state] = (counts[state] || 0) + 1;
        }
        return counts;
    }, [entries]);

    // ---- Handlers ----
    const handleStatusFilter = (status: TaskWorkflowState | 'all') => {
        setFilters((prev) => ({ ...prev, status }));
    };

    const handleUpdateTask = useCallback(
        async (taskId: string, submission: TaskUpdatePanelSubmission) => {
            if (!currentUser?.id) return;

            // Determine the affected person from the task's series owner
            const source = sources.find((entry) => entry.tasks.some((t) => t.id === taskId));
            const affectedId = source?.series.familyMemberId || currentUser.id;

            await updateTaskProgress({
                taskId,
                nextState: submission.nextState,
                day: today,
                note: submission.note,
                affectedMemberId: affectedId,
                responseValues: submission.responseFieldValues,
                grade: submission.grade,
                replyToId: submission.replyToUpdateId,
                seriesId: source?.series.id || null,
                choreId: allSeries.find((series) => series.id === source?.series.id)?.choreId || null,
                schedule: source?.series.chore ?? null,
                referenceDate: new Date(),
            });
            toast({
                title: 'Task updated',
                description: `Moved to ${getTaskStatusLabel(submission.nextState)}`,
            });
        },
        [currentUser, sources, allSeries, today, toast]
    );

    const handleNote = useCallback(
        async (taskId: string, mode: 'indefinite' | 'date' | 'clear', untilDate?: string) => {
            if (mode === 'clear') {
                await clearTaskNote(taskId);
            } else {
                await noteTask(taskId, mode === 'indefinite' ? 'indefinitely' : { day: untilDate ?? today });
            }
            toast({
                title: mode === 'clear' ? 'Note cleared' : 'Task noted',
                description:
                    mode === 'clear'
                        ? 'Task will appear in needs attention again.'
                        : mode === 'indefinite'
                          ? 'Hidden from needs attention indefinitely.'
                          : `Hidden until ${untilDate}.`,
            });
        },
        [today, toast]
    );

    // ---- Render ----

    if (isLoading) {
        return (
            <div className="flex min-h-[50vh] items-center justify-center">
                <div className="text-sm text-slate-500">Loading tasks...</div>
            </div>
        );
    }

    return (
        <TaskLookupProvider memberNames={memberNames} gradeTypes={gradeTypes} tasks={tasks}>
        <div className="mx-auto max-w-4xl px-4 py-6">
            {/* Header */}
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => router.push('/task-series')}
                        className="gap-1.5"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Back
                    </Button>
                    <div>
                        <h1 className="text-xl font-bold text-slate-900">Task Bins</h1>
                        <p className="text-sm text-slate-500">
                            Review and manage task progress across all series
                        </p>
                    </div>
                </div>

                {/* View tabs */}
                <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                    <button
                        type="button"
                        onClick={() => setView('review')}
                        className={cn(
                            'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                            view === 'review'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-500 hover:text-slate-700'
                        )}
                    >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        To Review
                        {reviewQueue.length > 0 && (
                            <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {reviewQueue.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setView('attention')}
                        className={cn(
                            'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                            view === 'attention'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-500 hover:text-slate-700'
                        )}
                    >
                        <AlertCircle className="h-3.5 w-3.5" />
                        Needs Attention
                        {needsAttention.length > 0 && (
                            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {needsAttention.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setView('all')}
                        className={cn(
                            'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                            view === 'all'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-500 hover:text-slate-700'
                        )}
                    >
                        <Eye className="h-3.5 w-3.5" />
                        All Tasks
                        <span className="rounded-full bg-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {all.length}
                        </span>
                    </button>
                </div>
            </div>

            {/* Filters bar */}
            <div className="mb-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowFilters(!showFilters)}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                    >
                        <Filter className="h-3.5 w-3.5" />
                        Filters
                        {showFilters ? (
                            <ChevronUp className="h-3 w-3" />
                        ) : (
                            <ChevronDown className="h-3 w-3" />
                        )}
                    </button>

                    {/* Status quick filters */}
                    <div className="flex flex-wrap gap-1.5">
                        <button
                            type="button"
                            onClick={() => handleStatusFilter('all')}
                            className={cn(
                                'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                filters.status === 'all'
                                    ? 'border-slate-400 bg-slate-200 text-slate-800'
                                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            )}
                        >
                            All
                        </button>
                        {(['needs_review', 'blocked', 'in_progress', 'not_started', 'skipped', 'done'] as TaskWorkflowState[]).map(
                            (state) => (
                                <button
                                    key={state}
                                    type="button"
                                    onClick={() => handleStatusFilter(state)}
                                    className={cn(
                                        'flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                        filters.status === state
                                            ? statusToneClassName[state]
                                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                                    )}
                                >
                                    {getTaskStatusLabel(state)}
                                    {(statusCounts[state] || 0) > 0 && (
                                        <span
                                            className={cn(
                                                'rounded-full px-1.5 text-[9px] font-bold',
                                                filters.status === state
                                                    ? 'bg-white/30'
                                                    : statusCountColors[state]
                                            )}
                                        >
                                            {statusCounts[state]}
                                        </span>
                                    )}
                                </button>
                            )
                        )}
                    </div>

                    {/* Sort */}
                    <Select value={sort} onValueChange={(v) => setSort(v as TaskBinSort)}>
                        <SelectTrigger className="h-7 w-[130px] text-xs">
                            <SortAsc className="mr-1 h-3 w-3" />
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="status">By Status</SelectItem>
                            <SelectItem value="newest">Newest First</SelectItem>
                            <SelectItem value="oldest">Oldest First</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                {/* Expanded filter row */}
                {showFilters && (
                    <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="space-y-1">
                            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Family Member
                            </label>
                            <Select
                                value={filters.familyMemberId || 'all'}
                                onValueChange={(v) =>
                                    setFilters((prev) => ({ ...prev, familyMemberId: v }))
                                }
                            >
                                <SelectTrigger className="h-8 w-[180px] text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All Members</SelectItem>
                                    {familyMembers.map((m) => (
                                        <SelectItem key={m.id} value={m.id}>
                                            {m.name || 'Unnamed'}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Task Series
                            </label>
                            <Select
                                value={filters.taskSeriesId || 'all'}
                                onValueChange={(v) =>
                                    setFilters((prev) => ({ ...prev, taskSeriesId: v }))
                                }
                            >
                                <SelectTrigger className="h-8 w-[200px] text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All Series</SelectItem>
                                    {allSeries.map((s) => (
                                        <SelectItem key={s.id} value={s.id}>
                                            {s.name || 'Untitled'}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* "Show noted" is only relevant in the Needs Attention view —
                            the All Tasks view shows everything regardless of noted status. */}
                        {view === 'attention' && (
                            <div className="flex items-end">
                                <label className="flex items-center gap-2 text-xs text-slate-600">
                                    <input
                                        type="checkbox"
                                        checked={filters.showNoted || false}
                                        onChange={(e) =>
                                            setFilters((prev) => ({
                                                ...prev,
                                                showNoted: e.target.checked,
                                            }))
                                        }
                                        className="rounded border-slate-300"
                                    />
                                    Show noted tasks
                                </label>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Task list */}
            {visibleEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-6 py-16 text-center">
                    <div className="rounded-full bg-emerald-100 p-3">
                        <Check className="h-6 w-6 text-emerald-600" />
                    </div>
                    <h3 className="mt-4 text-sm font-semibold text-slate-700">
                        {view === 'review'
                            ? 'Nothing is waiting for you'
                            : view === 'attention'
                              ? 'Nothing needs attention'
                              : 'No tasks match filters'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                        {view === 'review'
                            ? 'Work handed in for review shows up here, across every series.'
                            : view === 'attention'
                              ? 'All tasks are on track. Switch to "All Tasks" to see everything.'
                              : 'Try adjusting your filters to see more tasks.'}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {visibleEntries.map((entry) => {
                        // Resolve the owner name from the task series' family member
                        const ownerId = entry.series.familyMemberId;
                        const ownerMember = ownerId
                            ? familyMembers.find((m) => m.id === ownerId)
                            : null;
                        const resolvedOwnerName = ownerMember?.name || null;

                        return (
                            <TaskBinCard
                                key={entry.task.id}
                                entry={entry}
                                isExpanded={expandedTaskId === entry.task.id}
                                onToggleExpand={() =>
                                    setExpandedTaskId(
                                        expandedTaskId === entry.task.id ? null : entry.task.id
                                    )
                                }
                                gradeTypes={gradeTypes}
                                ownerName={resolvedOwnerName}
                                onUpdate={(submission) =>
                                    handleUpdateTask(entry.task.id, submission)
                                }
                                onNote={handleNote}
                                quickReview={
                                    view === 'review'
                                        ? {
                                              gradeOptions: quickGradeOptions,
                                              onApprove: (option) =>
                                                  handleUpdateTask(entry.task.id, {
                                                      nextState: 'done',
                                                      responseFieldValues: [],
                                                      grade:
                                                          option && quickGradeType
                                                              ? {
                                                                    numericValue: option.numericValue,
                                                                    displayValue: option.label,
                                                                    gradeTypeId: quickGradeType.id,
                                                                    isProvisional: false,
                                                                }
                                                              : null,
                                                  }),
                                          }
                                        : undefined
                                }
                            />
                        );
                    })}
                </div>
            )}
        </div>
        </TaskLookupProvider>
    );
};

// ---------------------------------------------------------------------------
// TaskBinCard
// ---------------------------------------------------------------------------

interface TaskBinCardProps {
    entry: TaskBinEntry;
    isExpanded: boolean;
    onToggleExpand: () => void;
    gradeTypes: readonly GradeType[];
    /** Resolved name of the child/family member who owns the task series. */
    ownerName: string | null;
    onUpdate: (submission: TaskUpdatePanelSubmission) => Promise<void>;
    onNote: (taskId: string, mode: 'indefinite' | 'date' | 'clear', untilDate?: string) => Promise<void>;
    /** One-tap approval, shown on the card itself in the review queue. */
    quickReview?: {
        gradeOptions: QuickGradeOption[];
        onApprove: (grade?: QuickGradeOption) => Promise<void>;
    };
}

const TaskBinCard: React.FC<TaskBinCardProps> = ({
    entry,
    isExpanded,
    onToggleExpand,
    gradeTypes,
    ownerName,
    onUpdate,
    onNote,
    quickReview,
}) => {
    const [isApproving, setIsApproving] = useState(false);
    const approve = async (grade?: QuickGradeOption) => {
        if (!quickReview || isApproving) return;
        setIsApproving(true);
        try {
            await quickReview.onApprove(grade);
        } finally {
            setIsApproving(false);
        }
    };
    const lookup = useTaskLookup();
    const { task, latestUpdate, seriesName, isNoted, lateness } = entry;
    const currentState = task.workflowState;
    const actorName = latestUpdate ? lookup.memberName(latestUpdate.actorId) : null;
    const affectedName = latestUpdate ? lookup.memberName(latestUpdate.affectedPersonId) : null;
    const timestamp = latestUpdate?.createdAt ? formatTimestamp(latestUpdate.createdAt) : null;
    const hasGrade = latestUpdate?.gradeDisplayValue != null;

    return (
        <div
            className={cn(
                'overflow-hidden rounded-xl border bg-white shadow-sm transition-shadow hover:shadow-md',
                isNoted ? 'border-slate-200 opacity-75' : 'border-slate-200'
            )}
        >
            {/* Card header */}
            <button
                type="button"
                onClick={onToggleExpand}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
            >
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={cn(
                                'rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                                statusToneClassName[currentState]
                            )}
                        >
                            {getTaskStatusLabel(currentState)}
                        </span>
                        <span className="text-sm font-medium text-slate-900">
                            {task.title}
                        </span>
                        {isNoted && (
                            <span className="flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                <BellOff className="h-3 w-3" />
                                Noted
                            </span>
                        )}
                        {hasGrade && (
                            <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                                {latestUpdate?.gradeDisplayValue}
                            </span>
                        )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        {seriesName && <span>{seriesName}</span>}
                        {actorName && <span>by {actorName}</span>}
                        {affectedName && actorName !== affectedName && (
                            <span>for {affectedName}</span>
                        )}
                        {timestamp && <span>{timestamp}</span>}
                    </div>
                    {latestUpdate?.note && (
                        <div className="mt-1.5 line-clamp-2 text-xs text-slate-600">
                            {latestUpdate.note}
                        </div>
                    )}
                    {latestUpdate?.attachments && latestUpdate.attachments.length > 0 && (
                        <div className="mt-1.5">
                            <AttachmentThumbnailRow
                                attachments={latestUpdate.attachments.map((a) => ({
                                    id: a.id || '',
                                    name: a.name || '',
                                    type: a.type || '',
                                    url: a.url || '',
                                    thumbnailUrl: a.thumbnailUrl || null,
                                    durationSec: a.durationSec || null,
                                    waveformPeaks: a.waveformPeaks || null,
                                }))}
                                size={32}
                                maxVisible={3}
                            />
                        </div>
                    )}
                </div>
                <div className="flex-shrink-0 pt-1">
                    {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                </div>
            </button>

            {/* One tap to approve, with or without a grade. Anything more goes through the panel below. */}
            {quickReview && (
                <div
                    className="flex flex-wrap items-center gap-2 border-t border-violet-100 bg-violet-50/50 px-4 py-2.5"
                    data-testid={`quick-review-${task.id}`}
                >
                    <Button
                        size="sm"
                        disabled={isApproving}
                        onClick={() => approve()}
                        className="h-8 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        Approve
                    </Button>
                    {quickReview.gradeOptions.length > 0 && (
                        <>
                            <span className="text-[11px] text-slate-500">or approve with</span>
                            {quickReview.gradeOptions.map((option) => (
                                <button
                                    key={option.label}
                                    type="button"
                                    disabled={isApproving}
                                    onClick={() => approve(option)}
                                    aria-label={`Approve ${task.title} with ${option.label}`}
                                    className="h-8 min-w-8 rounded-full border border-violet-200 bg-white px-2.5 text-xs font-semibold text-violet-700 transition-colors hover:border-violet-400 hover:bg-violet-100 disabled:opacity-50"
                                >
                                    {option.label}
                                </button>
                            ))}
                        </>
                    )}
                    {ownerName && <span className="ml-auto text-[11px] text-slate-500">{ownerName}</span>}
                </div>
            )}

            {/* Expanded detail panel */}
            {isExpanded && (
                <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-4">
                    <div className="space-y-5">
                        {/* Noted actions — only for overdue tasks or already-noted tasks */}
                        {(entry.isOverdue || isNoted) && (
                            <div className="flex flex-wrap items-center gap-2">
                                {lateness && <TaskLatenessBadge lateness={lateness} />}
                                {isNoted ? (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => onNote(task.id, 'clear')}
                                        className="gap-1.5 text-xs"
                                    >
                                        <Bell className="h-3.5 w-3.5" />
                                        Un-note
                                    </Button>
                                ) : lateness ? (
                                    <NotedSplitButton
                                        onNote={(mode, untilDate) => onNote(task.id, mode, untilDate)}
                                    />
                                ) : null}
                                {!lateness && isNoted ? (
                                    <span className="text-xs text-slate-500">
                                        This task was previously noted.
                                    </span>
                                ) : null}
                            </div>
                        )}

                        {/* Update panel */}
                        <TaskBinExpandedDetails
                            task={task}
                            gradeTypes={gradeTypes}
                            ownerName={ownerName}
                            onUpdate={onUpdate}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

const TaskBinExpandedDetails: React.FC<{
    task: Task;
    gradeTypes: readonly GradeType[];
    ownerName: string | null;
    onUpdate: (submission: TaskUpdatePanelSubmission) => Promise<void>;
}> = ({ task, gradeTypes, ownerName, onUpdate }) => {
    return (
        <>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
                <TaskUpdatePanel
                    task={task}
                    variant="full"
                    canEdit={true}
                    gradeTypes={gradeTypes}
                    isParentReviewer={true}
                    ownerName={ownerName}
                    onSubmit={onUpdate}
                />
            </div>

            {task.updates && task.updates.length > 0 ? (
                <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">History</div>
                    <UpdateHistory updates={task.updates} limit={5} />
                </div>
            ) : null}
        </>
    );
};

// ---------------------------------------------------------------------------
// NotedSplitButton
// ---------------------------------------------------------------------------

interface NotedSplitButtonProps {
    onNote: (mode: 'indefinite' | 'date', untilDate?: string) => void;
}

const NotedSplitButton: React.FC<NotedSplitButtonProps> = ({ onNote }) => {
    const { today } = useFamilyDay();
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);

    const handleDefaultNote = () => {
        // "Noted" = note until next day
        onNote('date', addDays(today, 1));
    };

    const handleDateSelect = (date: Date | undefined) => {
        if (!date) return;
        setSelectedDate(date);
        onNote('date', getLocalDateKey(date));
        setShowDatePicker(false);
    };

    return (
        <div className="flex">
            {/* Main button */}
            <Button
                variant="outline"
                size="sm"
                onClick={handleDefaultNote}
                className="gap-1.5 rounded-r-none border-r-0 text-xs"
            >
                <BellOff className="h-3.5 w-3.5" />
                Noted
            </Button>

            {/* Dropdown trigger */}
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="outline"
                        size="sm"
                        className="rounded-l-none border-l border-l-slate-200 px-1.5"
                        aria-label="More ways to note this"
                    >
                        <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => onNote('indefinite')}>
                        <BellOff className="mr-2 h-3.5 w-3.5" />
                        Note indefinitely
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        onSelect={(e) => {
                            e.preventDefault();
                            setShowDatePicker(true);
                        }}
                    >
                        <CalendarClock className="mr-2 h-3.5 w-3.5" />
                        Note until date...
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            {/* Date picker popover */}
            <Popover open={showDatePicker} onOpenChange={setShowDatePicker}>
                <PopoverTrigger asChild>
                    <span />
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="end">
                    <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={handleDateSelect}
                        disabled={(date) => getLocalDateKey(date) < today}
                        initialFocus
                    />
                </PopoverContent>
            </Popover>
        </div>
    );
};
