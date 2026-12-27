// The day's chores, as the old day list drew them, on the data layer's own chores, completions and task series.
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ChevronRight, Loader2, Trash2 } from 'lucide-react';
import { JointCheckoff } from './FamilyReview';
import ToggleableAvatar from '@/components/ui/ToggleableAvatar';
import DetailedChoreForm, { type ChoreEdits } from './DetailedChoreForm';
import { PullForward } from '@/components/sync/task-series/PullForward';
import { TaskSeriesChecklist } from '@/components/sync/tasks/TaskSeriesChecklist';
import { useToast } from '@/components/ui/use-toast';
import { uploadFilesToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import ChoreDetailDialog from './ChoreDetailDialog';
import type { CountdownSettings, SharedScheduleSettings } from '@family-organizer/shared-core';
import {
    assigneesOn,
    dayName,
    familyDay,
    hasScheduledChildren,
    hasVisibleTaskSeriesContent,
    isActionableTask,
    isDone,
    isDoneBy,
    isPulledForward,
    isSeriesActiveForDate,
    isTaskDone,
    memberPeriods,
    newId,
    occurrencesBetween,
    readChoreRemovalImpact,
    sortForDay,
    taskSeriesProgress,
    seriesQueue,
    tasksForDate,
    tasksMissingRequiredResponses,
    updateTaskProgress,
    updateTasksProgress,
    upForGrabsClaims,
    usePaydayVersions,
    type Chore,
    type ChoreCompletion,
    type ChoreOnDay,
    type ChoreRemovalImpact,
    type CountdownPlan,
    type CountdownSlot,
    type Day,
    type FamilyMember,
    type GradeType,
    type ResolvedTiming,
    type RoutineMarkerStatus,
    type ScheduleChange,
    type SeriesWithTasks,
    type Task,
    type TaskGradeInput,
    type TaskResponseValueInput,
    type TaskRestoreTiming,
    type TaskSeries,
    type TaskWorkflowState,
    type UnitDefinition,
} from '@/lib/data';
import { formatReward } from '@/lib/money';
import { useNow } from '../useNow';
import { useCheckingOff, type AskAbout } from '@/components/sync/auth/CheckingOff';
import { groupByPerson } from './by-person';
import { mostUrgent } from './countdown-pill';
import CountdownPill from './CountdownPill';
import { DeclinedCheckoff, useDeclinedChanges } from '../declined';

export const TASK_SERIES_EXPANSION_STORAGE_KEY = 'family-organizer:task-series-expansion:v1';

type TaskSeriesExpansionState = {
    byMember: Record<string, Record<string, boolean>>;
    allView: Record<string, boolean>;
};

type ChoreDeletionImpact = ChoreRemovalImpact;

/** A series as the day list handles it: who it belongs to, and its tasks. */
type SeriesRef = { id: string; ownerId: string | null };

interface ChoreListProps {
    /** The day's chores, already narrowed to the person in view. */
    chores: readonly ChoreOnDay[];
    /** What has been done about each on the day. */
    completions: readonly ChoreCompletion[];
    taskSeries: readonly SeriesWithTasks[];
    familyMembers: readonly FamilyMember[];
    selectedMember: string;
    selectedDate: Date;
    toggleChoreDone: (choreId: string, familyMemberId: string, before?:()=>Promise<void>) => Promise<void> | void;
    toggleChoreNotDone: (choreId: string, familyMemberId: string) => Promise<void> | void;
    updateChore: (choreId: string, changes: ChoreEdits, from: Day) => Promise<void> | void;
    updateChoreSchedule: (choreId: string, change: ScheduleChange) => Promise<void>;
    /** Starts a new chore from this one. */
    duplicateChore?: (chore: Chore) => void;
    deleteChore: (choreId: string) => Promise<void>;
    unitDefinitions: readonly UnitDefinition[];
    onEditTaskSeries?: (seriesId: string) => void;
    /** Who is signed in. */
    currentUser: FamilyMember | null;
    /** With nobody logged in, who is picked to check off chores on the day in view. */
    marker?: FamilyMember | null;
    /** Who is checking something off: whoever is logged in or picked, or whoever says so now. `null` if nobody does. */
    whoChecksOff: (about: AskAbout) => Promise<FamilyMember | null>;
    canEditChores: boolean;
    showChoreDescriptions: boolean;
    showTaskDetails: boolean;
    pageMode?: 'chores' | 'tasks';
    focusedChoreId?: string | null;
    gradeTypes?: readonly GradeType[];
    routineMarkerStatuses?: readonly RoutineMarkerStatus[];
    selectedDateKey?: string;
    todayDateKey?: string;
    onRoutineMarkerStart?: (markerKey: string) => void;
    onRoutineMarkerComplete?: (markerKey: string) => void;
    onRoutineMarkerClear?: (markerKey: string) => void;
    allChores?: readonly Chore[];
    scheduleSettings?: SharedScheduleSettings | null;
    countdownTimelines?: CountdownPlan | null;
    countdownSettings?: CountdownSettings | null;
    /** In the Family view, each person's jobs under their own heading. */
    groupPeople?: boolean;
    /** After a chore is recorded done together, with who it was recorded for. */
    onRecorded?: (chore: Chore, memberIds: string[]) => void;
}

const NO_GRADE_TYPES: readonly GradeType[] = [];
const NO_MARKERS: readonly RoutineMarkerStatus[] = [];

const EMPTY_TASK_SERIES_EXPANSION: TaskSeriesExpansionState = { byMember: {}, allView: {} };

const sanitizeBooleanRecord = (value: unknown): Record<string, boolean> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
};

const readTaskSeriesExpansion = (): TaskSeriesExpansionState => {
    if (typeof window === 'undefined') return EMPTY_TASK_SERIES_EXPANSION;
    try {
        const parsed = JSON.parse(window.localStorage.getItem(TASK_SERIES_EXPANSION_STORAGE_KEY) || 'null');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_TASK_SERIES_EXPANSION;

        const rawByMember = (parsed as { byMember?: unknown }).byMember;
        const byMember =
            rawByMember && typeof rawByMember === 'object' && !Array.isArray(rawByMember)
                ? Object.fromEntries(Object.entries(rawByMember).map(([memberId, values]) => [memberId, sanitizeBooleanRecord(values)]))
                : {};
        return {
            byMember,
            allView: sanitizeBooleanRecord((parsed as { allView?: unknown }).allView),
        };
    } catch {
        return EMPTY_TASK_SERIES_EXPANSION;
    }
};

const writeTaskSeriesExpansion = (value: TaskSeriesExpansionState) => {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(TASK_SERIES_EXPANSION_STORAGE_KEY, JSON.stringify(value));
    } catch {
        // Storage can be unavailable in private/locked-down browser contexts;
        // expansion still works for the current mounted view.
    }
};

// +++ Accept new props passed down from ChoresTracker +++
function ChoreList({
    chores,
    completions,
    taskSeries,
    familyMembers,
    selectedMember,
    selectedDate,
    toggleChoreDone,
    toggleChoreNotDone,
    updateChore,
    updateChoreSchedule,
    duplicateChore,
    deleteChore,
    unitDefinitions,
    onEditTaskSeries,
    // +++ NEW PROPS +++
    currentUser,
    marker = null,
    whoChecksOff,
    canEditChores,
    showChoreDescriptions, // View Setting
    showTaskDetails, // View Setting
    pageMode = 'chores',
    focusedChoreId = null,
    gradeTypes = NO_GRADE_TYPES,
    routineMarkerStatuses = NO_MARKERS,
    selectedDateKey,
    todayDateKey,
    onRoutineMarkerStart,
    onRoutineMarkerComplete,
    onRoutineMarkerClear,
    allChores = chores,
    scheduleSettings = null,
    countdownTimelines = null,
    countdownSettings = null,
    groupPeople = false,
    onRecorded,
}: ChoreListProps) {
    // Which section a chore is in moves on with the clock, a minute at a time.
    const minuteNow = useNow(60_000);
    const [openDone, setOpenDone] = useState<ReadonlySet<string>>(new Set());
    const [editingChore, setEditingChore] = useState<Chore | null>(null);
    const [detailChoreId, setDetailChoreId] = useState<string | null>(null);
    const [taskSeriesExpansion, setTaskSeriesExpansion] = useState<TaskSeriesExpansionState>(EMPTY_TASK_SERIES_EXPANSION);
    const expandedTaskSeriesByMember = taskSeriesExpansion.byMember;
    const expandedTaskSeriesInAllView = taskSeriesExpansion.allView;

    // Guardrail State for Task Series
    const [pendingCompletion, setPendingCompletion] = useState<{
        choreId: string;
        memberId: string;
        incompleteTaskIds: string[];
    } | null>(null);

    // State for when chore completion is blocked by required unfilled responses
    const [responseBlockedCompletion, setResponseBlockedCompletion] = useState<{
        choreId: string;
        tasksWithUnfilledResponses: Array<{ id: string; text: string }>;
    } | null>(null);

    // +++ NEW STATE: Track chore for deletion confirmation +++
    const [choreToDelete, setChoreToDelete] = useState<string | null>(null);
    const [choreDeletionImpact, setChoreDeletionImpact] = useState<ChoreDeletionImpact | null>(null);
    const [inspectingChoreId, setInspectingChoreId] = useState<string | null>(null);
    const [isDeletingChore, setIsDeletingChore] = useState(false);

    // --- NEW: Manage expanded state for Task Series details (Show/Hide) ---
    // Key: choreId, Value: boolean (true = visible)
    // NOTE: This now serves as a LOCAL override for the global showTaskDetails setting.
    // However, since we removed the book icon, user can't toggle this manually for the whole chore anymore.
    // The requirement is: "We will remove the book icon... But we will leave in place the 'view details' link in tasks"
    // The "view details" link inside TaskSeriesChecklist handles its OWN local state.
    // So this `expandedChores` state might be redundant unless we want to keep it for some reason?
    // Actually, `TaskSeriesChecklist` takes `showDetails`. We should pass the GLOBAL setting there.
    // The `TaskSeriesChecklist` component has its own `localExpandedIds` state for individual task overrides.
    // So we don't need `expandedChores` at this level anymore.

    // const [expandedChores, setExpandedChores] = useState<Record<string, boolean>>({});

    // +++ NEW HOOK +++
    const { toast } = useToast();
    const { askToLogIn } = useCheckingOff();
    const actor = currentUser ?? marker;
    const familyMemberNamesById = React.useMemo(
        () =>
            (familyMembers || []).reduce((accumulator: Record<string, string>, member) => {
                if (member?.id && member?.name) {
                    accumulator[member.id] = member.name;
                }
                return accumulator;
            }, {}),
        [familyMembers]
    );

    useEffect(() => {
        if (!focusedChoreId) return;
        const frame = window.requestAnimationFrame(() => {
            const element = document.getElementById(`chore-${focusedChoreId}`);
            element?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        });

        return () => window.cancelAnimationFrame(frame);
    }, [focusedChoreId, chores.length]);

    const detailChore = React.useMemo(() => {
        if (!detailChoreId) return null;
        return chores.find((chore) => chore.id === detailChoreId) || null;
    }, [chores, detailChoreId]);
    // Time off entered from its own details can take a chore off this day. Its details close with it, and stay closed when
    // it comes back.
    useEffect(() => {
        if (detailChoreId && !detailChore) setDetailChoreId(null);
    }, [detailChoreId, detailChore]);

    useEffect(() => {
        setTaskSeriesExpansion(readTaskSeriesExpansion());
    }, []);

    /* const toggleChoreDetails = (choreId: string) => {
        setExpandedChores((prev) => ({
            ...prev,
            [choreId]: !prev[choreId],
        }));
    };
    */

    const safeSelectedDate =
        selectedDate instanceof Date && !isNaN(selectedDate.getTime())
            ? new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth(), selectedDate.getUTCDate()))
            : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));

    const isSameDay = (date1: Date, date2: Date) => {
        return date1.getUTCFullYear() === date2.getUTCFullYear() && date1.getUTCMonth() === date2.getUTCMonth() && date1.getUTCDate() === date2.getUTCDate();
    };

    // The family's today, from the board, which reads it by the household's day boundary and time zone.
    const today = todayDateKey || familyDay(new Date(), scheduleSettings);
    const localToday = new Date(`${today}T00:00:00Z`);
    const isToday = isSameDay(safeSelectedDate, localToday);
    const isPastDate = safeSelectedDate.getTime() < localToday.getTime();
    const canBackfillTaskProgress = isPastDate && canEditChores;
    const isTaskProgressReadOnly = isPastDate && !canEditChores;
    const canBackfillChoreCompletion = isPastDate && canEditChores;
    const isChoreCompletionReadOnly = isPastDate && !canEditChores;
    const formattedSelectedDate = selectedDateKey || safeSelectedDate.toISOString().slice(0, 10);
    const longSelectedDateLabel = dayName(formattedSelectedDate, 'full');
    const selectedDateIsToday = todayDateKey ? formattedSelectedDate === todayDateKey : isToday;

    // Each chore's task series, and whose each one is.
    const seriesByChore = React.useMemo(() => {
        const map = new Map<string, SeriesWithTasks[]>();
        for (const entry of taskSeries) {
            if (!entry.series.choreId) continue;
            const list = map.get(entry.series.choreId) ?? [];
            list.push(entry);
            map.set(entry.series.choreId, list);
        }
        return map;
    }, [taskSeries]);
    const seriesOf = (chore: Chore) => seriesByChore.get(chore.id) ?? [];
    const {data: versions} = usePaydayVersions();
    const beaten = upForGrabsClaims(completions, chores).supersededCompletionIds;
    const completionsOf = (chore: Chore) => completions.filter((completion) => completion.choreId === chore.id);

    // Whether a chore falls due on the day, by the same schedule that says whose turn it is: one decision, on the
    // day's own key.
    const shouldShowChore = (chore: Chore) => occurrencesBetween(chore, safeSelectedDate, safeSelectedDate).length > 0;

    const isSeriesPulledForwardToday = (chore: Chore, series: TaskSeries) =>
        pageMode === 'tasks' &&
        selectedDateIsToday &&
        isPulledForward(series, today) &&
        !shouldShowChore(chore);

    const filteredChores = chores.filter((chore) => {
        const occursOnSelectedDate = shouldShowChore(chore);
        if (!occursOnSelectedDate) {
            return seriesOf(chore).some(({ series }) => {
                if (!isSeriesPulledForwardToday(chore, series)) return false;
                return selectedMember === 'All' || series.familyMemberId === selectedMember;
            });
        }

        // Get the assigned members for the chore on the selected date
        const assignedMembers = assigneesOn(chore, safeSelectedDate);

        // If 'All' is selected, include the chore if anyone is assigned
        if (selectedMember === 'All') {
            return assignedMembers.length > 0; // Show if there are any assignments for this day
        } else {
            // Check if the selected member is assigned to this chore on the selected date
            return assignedMembers.some((assigneeId) => assigneeId === selectedMember);
        }
    });

    const markerStatusesByKey = React.useMemo(() => {
        const map = new Map<string, RoutineMarkerStatus>();
        (routineMarkerStatuses || []).forEach((status) => {
            if (status.day !== formattedSelectedDate) return;
            if (status.markerKey) {
                map.set(status.markerKey, status);
            }
        });
        return map;
    }, [formattedSelectedDate, routineMarkerStatuses]);
    const canEditRoutineMarkers = Boolean(canEditChores && formattedSelectedDate === todayDateKey);
    const canViewRoutineMarkers = Boolean(canEditChores);
    const routineMarkerPresets = scheduleSettings?.routineMarkers || [];

    // Build a map: markerKey → { needsStart: boolean, needsFinish: boolean, dependentChores: [...] }
    const markerDependencyMap = React.useMemo(() => {
        const map = new Map<string, { needsStart: boolean; needsFinish: boolean; dependents: Array<{ title: string; event: string }> }>();
        const choreList = allChores || chores || [];
        for (const chore of choreList) {
            const timing = chore.timing;
            if (timing.mode !== 'before_marker' && timing.mode !== 'after_marker') continue;
            if (!timing.markerKey) continue;
            const markerKey = String(timing.markerKey);
            const event = timing.event === 'started' ? 'started' : 'completed';
            const entry = map.get(markerKey) || { needsStart: false, needsFinish: false, dependents: [] };
            if (event === 'started') entry.needsStart = true;
            else entry.needsFinish = true;
            entry.dependents.push({ title: chore.title || 'Untitled', event });
            map.set(markerKey, entry);
        }
        return map;
    }, [allChores, chores]);

    // Build a lookup: choreId → CountdownSlot[] (across all people)
    const countdownSlotsByChore = React.useMemo(() => {
        const map = new Map<string, Array<{ personId: string; slot: CountdownSlot }>>();
        if (!countdownTimelines?.timelines) return map;
        for (const [personId, timeline] of Object.entries(countdownTimelines.timelines)) {
            for (const slot of timeline.slots || []) {
                const existing = map.get(slot.choreId) || [];
                existing.push({ personId, slot });
                map.set(slot.choreId, existing);
            }
        }
        return map;
    }, [countdownTimelines]);

    const isDoneFor = (chore: Chore, people: readonly string[]) => isDoneBy(chore, completions, formattedSelectedDate, people);
    const timedFilteredChores = React.useMemo(
        () =>
            sortForDay(filteredChores, {
                date: safeSelectedDate,
                markers: routineMarkerStatuses,
                chores: allChores || chores,
                completions,
                schedule: scheduleSettings,
                now: new Date(minuteNow),
            }, (chore) => isDoneFor(chore, selectedMember === 'All' ? assigneesOn(chore, safeSelectedDate) : [selectedMember])),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [allChores, chores, completions, filteredChores.map((chore) => chore.id).join(','), minuteNow, routineMarkerStatuses, safeSelectedDate.getTime(), scheduleSettings, selectedMember]
    );
    const isGrouped = groupPeople && pageMode === 'chores' && selectedMember === 'All';
    const peopleGroups = isGrouped
        ? groupByPerson(
              timedFilteredChores,
              familyMembers,
              {
                  assignees: ({ chore }) => assigneesOn(chore, safeSelectedDate),
                  isUpForGrabs: ({ chore }) => chore.isUpForGrabs,
                  isDone: ({ chore }, people) => isDoneFor(chore, people),
              },
              marker?.id
          )
        : [];

    // A declined checkoff is told on the chore's row. Under each of its people a shared chore has a row, and one of them
    // tells it: that of whoever checked it off, or else the first.
    const { refusals, wanted } = useDeclinedChanges();
    const declinedHere = refusals.filter(({ checkoff }) => checkoff?.day === formattedSelectedDate);
    const tellsDeclined = (chore: ChoreOnDay, inView: string) => {
        const declined = declinedHere.find(({ checkoff }) => checkoff!.choreId === chore.id);
        if (!declined || !isGrouped || chore.isUpForGrabs) return Boolean(declined);
        const people = assigneesOn(chore, safeSelectedDate);
        const teller = people.find((id) => id === declined.familyMemberId) ?? peopleGroups.find(({ member }) => member && people.includes(member.id))?.member?.id;
        return inView === teller;
    };
    // Someone else's claim puts the chore away under Done, so that is opened for it.
    const putAway = peopleGroups.flatMap(({ member, done }) => (done.some(({ chore }) => tellsDeclined(chore, member?.id ?? 'All')) ? [member?.id ?? 'All'] : [])).join(' ');
    useEffect(() => {
        if (putAway) setOpenDone((before) => new Set(Array.from(before).concat(putAway.split(' '))));
    }, [putAway, wanted]);

    const buildTasksHref = (choreId: string) => {
        const params = new URLSearchParams();
        params.set('date', formattedSelectedDate);
        params.set('member', selectedMember);
        params.set('choreId', choreId);
        return `/tasks?${params.toString()}#chore-${choreId}`;
    };

    const uploadProgressFiles = async (files: File[]) => uploadFilesToS3(files, newId, 'task-update', sessionToken);

    const handleEditChore = (chore: Chore) => {
        // +++ CHECK AUTH +++
        if (!canEditChores) {
            toast({ title: 'Access Denied', description: 'Only parents can edit chores.', variant: 'destructive' });
            return;
        }
        setEditingChore(chore);
    };

    const handleOpenChoreDetails = (choreId: string) => {
        setDetailChoreId(choreId);
    };

    const handleEditFromDetails = () => {
        if (!detailChore) return;
        setDetailChoreId(null);
        handleEditChore(detailChore);
    };

    const loadChoreDeletionImpact = async (choreId: string): Promise<ChoreDeletionImpact> => {
        const impact = await readChoreRemovalImpact(choreId);
        if (!impact) throw new Error('The chore could not be loaded.');
        return { ...impact, title: impact.title || chores.find((chore) => chore.id === choreId)?.title || 'this chore' };
    };

    const handleDeleteChore = async (id: string) => {
        if (!canEditChores) {
            toast({ title: 'Access Denied', description: 'Only parents can delete chores.', variant: 'destructive' });
            return;
        }
        setInspectingChoreId(id);
        try {
            const impact = await loadChoreDeletionImpact(id);
            setChoreDeletionImpact(impact);
            setChoreToDelete(id);
        } catch (error) {
            toast({
                title: 'Could not inspect chore',
                description: (error instanceof Error && error.message) || 'Deletion was not started. Please try again.',
                variant: 'destructive',
            });
        } finally {
            setInspectingChoreId(null);
        }
    };

    // +++ CONFIRM DELETE HANDLER +++
    const confirmDeleteChore = async () => {
        if (!choreToDelete || isDeletingChore) return;
        setIsDeletingChore(true);
        try {
            // Recheck immediately before deletion so a task-series link created
            // while the prompt was open fails closed instead of being detached.
            const refreshedImpact = await loadChoreDeletionImpact(choreToDelete);
            setChoreDeletionImpact(refreshedImpact);
            if (refreshedImpact.taskSeries.length > 0) return;

            await deleteChore(choreToDelete);
            setChoreToDelete(null);
            setChoreDeletionImpact(null);
        } catch (error) {
            console.error('Chore deletion did not complete', error);
        } finally {
            setIsDeletingChore(false);
        }
    };

    const handleUpdateChore = (changes: ChoreEdits, from: Day) => {
        if (editingChore?.id) {
            updateChore(editingChore.id, changes, from);
        }
        setEditingChore(null);
    };

    const handleScheduleUpdate = async (change: ScheduleChange) => {
        if (!editingChore?.id) return;
        await updateChoreSchedule(editingChore.id, change);
        setEditingChore(null);
    };

    // --- Task Series Logic Helpers ---

    const handleTaskToggle = async (taskId: string, currentStatus: boolean, allTasks: Task[], chore: Chore, series?: SeriesRef) => {
        const targetTask = allTasks.find((task) => task.id === taskId);
        if (!targetTask) return;
        const who = await whoChecksOff({ title: targetTask.title, kind: 'task', ownerId: series?.ownerId });
        if (!who) return;

        const nextState: TaskWorkflowState = currentStatus ? targetTask.lastActiveState : 'done';
        try {
            await updateTaskProgress({
                taskId,
                nextState,
                day: formattedSelectedDate,
                affectedMemberId: series?.ownerId || who.id,
                seriesId: series?.id || null,
                choreId: chore.id,
                schedule: chore,
                referenceDate: safeSelectedDate,
            });
        } catch (error) {
            toast({
                title: 'Task update failed',
                description: (error instanceof Error && error.message) || 'Please try again.',
                variant: 'destructive',
            });
        }
    };

    /** Answers whether the update was saved. */
    const handleTaskUpdate = async (
        taskId: string,
        input: {
            nextState: TaskWorkflowState;
            note?: string;
            files?: File[];
            restoreTiming?: TaskRestoreTiming | null;
            responseFieldValues?: TaskResponseValueInput[];
            grade?: TaskGradeInput | null;
            replyToUpdateId?: string | null;
        },
        allTasks: Task[],
        chore: Chore,
        series?: SeriesRef
    ) => {
        const who = await whoChecksOff({ title: allTasks.find((task) => task.id === taskId)?.title ?? 'This task', kind: 'task', ownerId: series?.ownerId });
        if (!who) return false;

        try {
            const uploadedAttachments = input.files?.length ? await uploadProgressFiles(input.files) : [];
            await updateTaskProgress({
                taskId,
                nextState: input.nextState,
                day: formattedSelectedDate,
                note: input.note,
                affectedMemberId: series?.ownerId || who.id,
                restoreTiming: input.restoreTiming || null,
                seriesId: series?.id || null,
                choreId: chore.id,
                schedule: chore,
                referenceDate: safeSelectedDate,
                attachments: uploadedAttachments,
                responseValues: input.responseFieldValues,
                grade: input.grade,
                replyToId: input.replyToUpdateId,
            });
            return true;
        } catch (error) {
            toast({
                title: 'Task update failed',
                description: (error instanceof Error && error.message) || 'Please try again.',
                variant: 'destructive',
            });
            return false;
        }
    };

    const handleTaskPreviewToggle = async (task: Task, allTasks: Task[], chore: Chore, series?: SeriesRef) => {
        await handleTaskUpdate(
            task.id,
            {
                nextState: isTaskDone(task) ? 'not_started' : 'done',
            },
            allTasks,
            chore,
            series
        );
    };

    const handleAvatarClick = async (chore: ChoreOnDay, memberId: string, visibleTasks: Task[], allTasks: Task[]) => {
        if (!(await whoChecksOff({ title: chore.title, ownerId: chore.isUpForGrabs ? null : memberId }))) return;

        // 1. Check if already done?
        const isDone_ = completionsOf(chore).some((c) => c.completedBy === memberId && c.dateDue === formattedSelectedDate && isDone(c) && !beaten.has(c.id));

        if (isDone_) {
            // Unchecking is always allowed
            toggleChoreDone(chore.id, memberId);
            return;
        }

        // 2. Check for incomplete tasks in the CURRENT visible block
        // If there are no visible tasks (e.g. standard chore), this is empty and we skip the check

        // Identify tasks that are currently visible
        const scheduledIds = new Set(visibleTasks.map((t) => t.id));

        const incompleteIds = visibleTasks
            .filter((t) => {
                if (isTaskDone(t)) return false;

                // FIX: Check if this task is a header (has visible children) using the full task list
                // If it is a header, it doesn't have a checkbox, so we ignore it for "incomplete" status
                const isHeader = hasScheduledChildren(t.id, scheduledIds, allTasks);

                return !isHeader;
            })
            .map((t) => t.id);

        // Check for tasks with required unfilled response fields — these block completion
        const tasksWithUnfilledResponses = tasksMissingRequiredResponses(visibleTasks, allTasks).map((task) => ({ id: task.id, text: task.title }));

        if (tasksWithUnfilledResponses.length > 0) {
            // Block completion entirely — required responses must be filled first
            setResponseBlockedCompletion({
                choreId: chore.id,
                tasksWithUnfilledResponses,
            });
            return;
        }

        if (incompleteIds.length > 0) {
            // Guardrail triggered!
            setPendingCompletion({
                choreId: chore.id,
                memberId: memberId,
                incompleteTaskIds: incompleteIds,
            });
        } else {
            // All good, toggle
            toggleChoreDone(chore.id, memberId);
        }
    };

    const confirmMarkAllAndComplete = async () => {
        if (!pendingCompletion) return;

        const { choreId, memberId, incompleteTaskIds } = pendingCompletion;
        const chore = chores.find((candidate) => candidate.id === choreId);
        const who = chore && (await whoChecksOff({ title: chore.title, ownerId: chore.isUpForGrabs ? null : memberId }));
        if (!chore || !who) {
            setPendingCompletion(null);
            return;
        }

        const targetSeries = seriesOf(chore).find(({ series }) => series.familyMemberId === memberId || !series.familyMemberId);
        const allTasks: Task[] = targetSeries?.tasks || [];

        // Filter out tasks that have required unfilled response fields — those cannot be bulk-completed
        const completableTaskIds = incompleteTaskIds.filter((taskId) => {
            const task = allTasks.find((t) => t.id === taskId);
            if (!task) return true;
            return task.responseFields.filter((f) => f.required).length === 0;
        });

        setPendingCompletion(null);
        await toggleChoreDone(choreId, memberId, async () => {
            await updateTasksProgress(completableTaskIds, {
                nextState: 'done',
                day: formattedSelectedDate,
                affectedMemberId: memberId || who.id,
                seriesId: targetSeries?.series.id || null,
                choreId,
                schedule: chore,
                referenceDate: safeSelectedDate,
            });
        });
    };

    // The old store kept a rotation's order as rows of their own; here it is the order of the assignees.
    const choreBeingDeleted = chores.find((chore) => chore.id === choreDeletionImpact?.choreId);
    const rotationAssignmentCount =
        choreBeingDeleted && choreBeingDeleted.rotationType !== 'none' && !choreBeingDeleted.isUpForGrabs ? choreDeletionImpact?.assigneeCount || 0 : 0;

    /** One chore's row, for everyone it is for (`All`) or as one person's. */
    const renderChore = ({ chore, timing }: { chore: ChoreOnDay; timing: ResolvedTiming }, inView: string, showSectionHeader: boolean) => {
        const slots = selectedDateIsToday ? (countdownSlotsByChore.get(chore.id) ?? []).filter(({ personId }) => inView === 'All' || personId === inView) : [];
        const slot = mostUrgent(slots.map((entry) => entry.slot), minuteNow);
        // Determine assigned members for THIS specific date
        const assignedMembers = assigneesOn(chore, safeSelectedDate).map((id) => ({ id, name: familyMemberNamesById[id] ?? null }));

        // +++ Logic for "with..." text +++
        let withOthersText: string | null = null;
        // +++ Check isJoint constraint +++
        if (inView !== 'All' && chore.isJoint) {
            const otherAssignees = assignedMembers.filter((m) => m.id !== inView);
            if (otherAssignees.length > 0) {
                const names = otherAssignees.map((m) => m.name).filter((name): name is string => Boolean(name));
                if (names.length === 1) {
                    withOthersText = `with ${names[0]}`;
                } else if (names.length === 2) {
                    withOthersText = `with ${names[0]} and ${names[1]}`;
                } else if (names.length > 2) {
                    const last = names.pop();
                    withOthersText = `with ${names.join(', ')}, and ${last}`;
                }
            }
        }

        // +++ Check if UpForGrabs and completed by someone else +++
        let upForGrabsCompletedByOther = false;
        let completerName = '';
        let completerIdActual: string | null = null; // Store ID of actual completer
        if (chore.isUpForGrabs) {
            // Find the first completion for this chore on this date
            const completionOnDate = completionsOf(chore).find((c) => c.dateDue === formattedSelectedDate && isDone(c) && !beaten.has(c.id));
            if (completionOnDate) {
                completerIdActual = completionOnDate.completedBy || null;
                if (completerIdActual) {
                    // If a completer exists, set the flag
                    upForGrabsCompletedByOther = true; // It's completed by *someone*
                    // Find completer name
                    const completer = familyMembers.find((fm) => fm.id === completerIdActual);
                    completerName = completer?.name || 'another member';
                }
            }
        }
        // For the person who did it, a claimed chore is finished, not unavailable.
        // It is only out of reach for whoever else is being viewed.
        const rewardOwner = completerIdActual || (inView === 'All' ? '' : inView);
        const fixed = chore.isUpForGrabs && chore.rewardType === 'fixed';
        const payday = fixed ? memberPeriods(rewardOwner, versions, [], formattedSelectedDate, formattedSelectedDate)[0]?.payableOn : null;
        const claimedByAnotherMember =
            upForGrabsCompletedByOther && inView !== 'All' && inView !== completerIdActual;
        // --- End Check ---

        // --- Determine visibility of details ---
        // Default behavior: Open if a specific member is selected, Closed if 'All' is selected.
        // This can be overridden by the user toggling it.
        // const isExplicitlyExpanded = expandedChores[chore.id];
        // const showDetails = isExplicitlyExpanded !== undefined ? isExplicitlyExpanded : inView !== 'All';

        // +++ UPDATE: Use Global View Setting +++
        const showDetails = showTaskDetails; // We simply pass the global boolean.
        // Individual task expansion inside the checklist is handled by `TaskSeriesChecklist`'s local state.

        const hasTaskSeries = seriesOf(chore).length > 0;

        // +++ Check for negative weight +++
        const isNegative = (chore.weight ?? 0) < 0;

        // --- COMPONENT EXTRACTION: Render Avatars ---
        const renderAvatars = () => (
            <div className="flex flex-wrap gap-3">
                {assignedMembers
                    // Filter avatars based on inView OR show all if 'All'
                    .filter((assignee) => inView === 'All' || assignee.id === inView)
                    .map((assignee) => {
                        const completion = completionsOf(chore).find((c) => c.completedBy === assignee.id && c.dateDue === formattedSelectedDate);
                        const familyMember = familyMembers.find((fm) => fm.id === assignee.id);
                        // +++ Determine if this specific avatar should be disabled +++
                        // Disabled if: It's an UpForGrabs chore completed by someone ELSE
                        const isDisabled = chore.isUpForGrabs && upForGrabsCompletedByOther && assignee.id !== completerIdActual;
                        const actualCompleterName = isDisabled ? completerName : ''; // Pass completer name only if disabling this avatar

                        // --- Task Series Calculation for this Assignee ---
                        // NOTE: When calculating "visibleTasks" for the avatar click handler,
                        // we prioritize the specific series assigned to this person if it exists.
                        let visibleTasks: Task[] = [];
                        let allTasks: Task[] = []; // Capture all tasks for relationship lookup

                        // FIX: Strict Series Ownership Check

                        // 1. Priority: Series specifically assigned to this person
                        const userSeries = seriesOf(chore).find(({ series }) => series.familyMemberId === assignee.id);

                        // 2. Secondary: Shared Series (No owner assigned at all)
                        const sharedSeries = seriesOf(chore).find(({ series }) => !series.familyMemberId);

                        // 3. Selection: Specific > Shared > None
                        const targetSeries = userSeries || sharedSeries;

                        if (targetSeries) {
                            allTasks = targetSeries.tasks;
                            visibleTasks = tasksForDate(allTasks, chore, safeSelectedDate, seriesQueue(targetSeries.series, today));
                        }

                        const taskSeriesProgressValue = taskSeriesProgress(visibleTasks, allTasks);

                        const isNotDone = completion?.notDone === true;

                        const full = familyMember?.name?.trim() || 'Loading';
                        const first = full.split(/\s+/)[0]!;
                        const twins = familyMembers.filter(m => m.name?.trim() === full);
                        const display = twins.length > 1 ? full + ' ' + (twins.findIndex(m => m.id === assignee.id) + 1)
                            : familyMembers.filter(m => m.name?.trim().split(/\s+/)[0] === first).length > 1 ? full : first;
                        const status = isDisabled ? 'claimed by '+actualCompleterName : isNotDone ? 'not done' : completion && isDone(completion) ? 'done' : 'pending';
                        return (
                            <label key={assignee.id} className="flex w-16 cursor-pointer flex-col items-center gap-2 pt-1 text-center">
                                <span className="sr-only">{twins.length > 1 ? display : full}, {chore.title}, {status}</span>
                            <ToggleableAvatar
                                name={full}
                                photoUrls={familyMember?.photoUrls ?? undefined}
                                isComplete={completion ? isDone(completion) : false}
                                isNotDone={isNotDone}
                                taskSeriesProgress={taskSeriesProgressValue}
                                // Pass down disabled state and completer info
                                isDisabled={isDisabled}
                                isReadOnly={isChoreCompletionReadOnly || !familyMember}
                                readOnlyReason="Only a parent can change chore completion on a past date."
                                completerName={actualCompleterName}
                                choreTitle={chore.title} // Pass chore title for toast
                                isNegative={isNegative} // +++ PASS NEGATIVE FLAG +++
                                onToggle={() => {
                                    // Only allow toggle if not disabled
                                    if (!isDisabled) {
                                        // Use new handler to check for incomplete tasks, passing allTasks for header detection
                                        void handleAvatarClick(chore, assignee.id, visibleTasks, allTasks);
                                    }
                                }}
                                onMarkNotDone={() => {
                                    if (!currentUser) {
                                        askToLogIn({ why: 'mark a chore not done' });
                                        return;
                                    }
                                    toggleChoreNotDone(chore.id, assignee.id);
                                }}
                            />
                            <span aria-hidden className="max-w-full break-words text-xs font-semibold leading-tight">{display}</span>
                            </label>
                        );
                    })}
            </div>
        );

        // --- COMPONENT EXTRACTION: Render Details (Title, Desc, Labels) ---
        const renderDetails = () => (
            <div className="flex-grow flex flex-col min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => handleOpenChoreDetails(chore.id)}
                        className={`w-full min-w-0 break-words text-left font-medium transition-colors hover:text-sky-700 hover:underline md:w-auto md:max-w-full md:truncate ${
                            claimedByAnotherMember ? 'text-muted-foreground line-through' : ''
                        }`}
                    >
                        {chore.title}
                    </button>
                    {/* +++ ADDED: "with..." Text +++ */}
                    {withOthersText && <span className="text-xs text-muted-foreground md:whitespace-nowrap">{withOthersText}</span>}

                    {pageMode === 'chores' && timing.mode !== 'anytime' ? (
                        <span
                            title={timing.summary}
                            className="max-w-full text-[10px] bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full md:whitespace-nowrap md:flex-shrink-0 border border-sky-200"
                        >
                            {timing.label}
                        </span>
                    ) : null}
                    <span className="text-xs text-muted-foreground">{fixed ? <strong className="text-emerald-700 dark:text-emerald-300">{formatReward(chore.rewardAmount!, chore.rewardCurrency!, unitDefinitions)}{completerIdActual && ' · Won by '+completerName}{payday ? ' · Ready '+dayName(payday, 'short') : ' · Payday not set'}{completionsOf(chore).some(c=>c.dateDue===formattedSelectedDate && beaten.has(c.id)) && ' · Earlier claim wins'}</strong> : <>XP: {chore.weight ?? 0}</>}</span>
                    {/* Countdown pills — today only: a countdown for another day means nothing. */}
                    {slot ? <CountdownPill slot={slot} /> : null}
                    {/* Under a person's name there is no Late heading, so the row says it. */}
                    {isGrouped && !slot && selectedDateIsToday && timing.sectionKey === 'late' ? (
                        <span className="text-[10px] bg-red-50 text-red-700 px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0 border border-red-200">Late</span>
                    ) : null}
                    {/* +++ ADDED: Up for Grabs Label +++ */}
                    {chore.isUpForGrabs &&
                        (upForGrabsCompletedByOther ? (
                            // Say who has it, so nobody has to tap a greyed-out avatar to find out.
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0 border border-slate-200">
                                Claimed by {completerName}
                            </span>
                        ) : (
                            <span className="text-[10px] bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0 border border-green-200">
                                Up for Grabs
                            </span>
                        ))}
                    {hasTaskSeries && pageMode === 'chores' && (
                        <Link
                            href={buildTasksHref(chore.id)}
                            className="text-[10px] bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full whitespace-nowrap hover:bg-sky-200 transition-colors"
                        >
                            Tasks
                        </Link>
                    )}
                    {/* Updated: Render Label for each Active Task Series */}
                    {pageMode === 'tasks' &&
                        seriesOf(chore).map(({ series, tasks }) => {
                        // 1. Identify Owner
                        const ownerId = series.familyMemberId;

                        // 2. Strict Display Logic
                        // If a specific member is selected in sidebar, AND this series belongs to someone else -> HIDE
                        if (inView !== 'All' && ownerId && ownerId !== inView) {
                            return null;
                        }

                        // If 'All' is selected, BUT the owner is not assigned to this chore TODAY -> HIDE
                        // (e.g. Rotation has moved to someone else)
                        if (inView === 'All' && ownerId) {
                            const isOwnerAssignedToday = assignedMembers.some((m) => m.id === ownerId);
                            if (!isOwnerAssignedToday && !isSeriesPulledForwardToday(chore, series)) return null;
                        }

                        // 3. Time Activity Check
                        const isActive = isSeriesActiveForDate(tasks, chore, safeSelectedDate, seriesQueue(series, today));

                        if (isActive) {
                            return (
                                <span
                                    key={series.id}
                                    className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full cursor-pointer hover:bg-blue-200 transition-colors whitespace-nowrap"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (onEditTaskSeries) onEditTaskSeries(series.id);
                                    }}
                                >
                                    {series.name}
                                </span>
                            );
                        }
                        return null;
                    })}
                </div>

                {/* +++ SHOW DESCRIPTION CONDITIONALLY +++ */}
                {showChoreDescriptions && chore.description && <div className="text-xs text-muted-foreground mt-0.5">{chore.description}</div>}
            </div>
        );

        // --- COMPONENT EXTRACTION: Render Buttons ---
        const renderButtons = () => !canEditChores ? null : (
            <div className="flex items-center gap-1">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${chore.title}`}
                    disabled={inspectingChoreId === chore.id}
                    onClick={() => void handleDeleteChore(chore.id)}
                    className={!canEditChores ? 'opacity-50' : ''}
                >
                    {inspectingChoreId === chore.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
            </div>
        );

        // --- COMPONENT EXTRACTION: Render Task Series ---
        const renderTaskSeries = () => {
            const renderableSeries = seriesOf(chore)
                .map(({ series, tasks: allTasks }) => {
                    const ownerId = series.familyMemberId ?? undefined;
                    const ownerName = ownerId ? familyMemberNamesById[ownerId] : undefined;

                    if (ownerId) {
                        const isOwnerAssignedToday = assignedMembers.some((m) => m.id === ownerId);
                        if (!isOwnerAssignedToday && !isSeriesPulledForwardToday(chore, series)) return null;
                    }

                    if (inView !== 'All' && ownerId && ownerId !== inView) {
                        return null;
                    }

                    const tasks = tasksForDate(allTasks, chore, safeSelectedDate, seriesQueue(series, today));
                    const hasVisibleContent = hasVisibleTaskSeriesContent(tasks, allTasks);
                    const isUpForGrabsDisabled = chore.isUpForGrabs && upForGrabsCompletedByOther && ownerId && ownerId !== completerIdActual;

                    if (!hasVisibleContent || isUpForGrabsDisabled) return null;

                    return {
                        series,
                        ownerId,
                        ownerName,
                        allTasks,
                        tasks,
                    };
                })
                .filter(Boolean) as Array<{
                series: TaskSeries;
                ownerId?: string;
                ownerName?: string;
                allTasks: Task[];
                tasks: Task[];
            }>;

            if (renderableSeries.length === 0) return null;

            return (
                <div className="flex flex-col gap-2 mt-2 w-full pl-2">
                    {renderableSeries.map(({ series, ownerId, ownerName, allTasks, tasks }) => {
                        const seriesToggleKey = `${chore.id}:${series.id}`;
                        const actionableTasks = tasks.filter((task) => isActionableTask(task, allTasks));
                        const previewTasks = actionableTasks.slice(0, 2);
                        const remainingCount = Math.max(0, actionableTasks.length - previewTasks.length);
                        const memberKey = inView === 'All' ? 'All' : inView;
                        const hasMoreThanTwoTasks = tasks.length > 2;
                        const isExpanded = !hasMoreThanTwoTasks
                            ? true
                            : inView === 'All'
                              ? (expandedTaskSeriesInAllView[seriesToggleKey] ?? false)
                              : (expandedTaskSeriesByMember[memberKey]?.[seriesToggleKey] ?? true);
                        const visibleTasks = hasMoreThanTwoTasks && !isExpanded ? tasks.slice(0, 2) : tasks;

                        const handleTaskSeriesVisibilityToggle = () => {
                            if (!hasMoreThanTwoTasks) return;
                            setTaskSeriesExpansion((previous) => {
                                const next =
                                    inView === 'All'
                                        ? {
                                              ...previous,
                                              allView: {
                                                  ...previous.allView,
                                                  [seriesToggleKey]: !isExpanded,
                                              },
                                          }
                                        : {
                                              ...previous,
                                              byMember: {
                                                  ...previous.byMember,
                                                  [memberKey]: {
                                                      ...(previous.byMember[memberKey] || {}),
                                                      [seriesToggleKey]: !isExpanded,
                                                  },
                                              },
                                          };
                                writeTaskSeriesExpansion(next);
                                return next;
                            });
                        };

                        if (pageMode === 'chores') {
                            return (
                                <div key={series.id} className="border-t pt-2 mt-1 first:border-t-0 first:mt-0">
                                    {inView === 'All' && ownerName && assignedMembers.length > 1 && (
                                        <div className="mb-1 pl-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                            {ownerName}'s Tasks
                                        </div>
                                    )}
                                    <div className="rounded-lg border border-sky-100 bg-white/80 p-2">
                                        {previewTasks.length > 0 ? (
                                            <div className="space-y-2">
                                                {previewTasks.map((task) => (
                                                    <div key={task.id} className="flex items-center gap-3">
                                                        <input
                                                            type="checkbox"
                                                            checked={isTaskDone(task)}
                                                            disabled={isTaskProgressReadOnly}
                                                            onChange={() => {
                                                                void handleTaskPreviewToggle(task, allTasks, chore, { id: series.id, ownerId: ownerId ?? null });
                                                            }}
                                                            className="h-4 w-4 rounded border border-slate-300"
                                                        />
                                                        <Link
                                                            href={buildTasksHref(chore.id)}
                                                            className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700 hover:text-sky-700 hover:underline"
                                                        >
                                                            {task.title}
                                                        </Link>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="text-xs text-muted-foreground">Open tasks for the full task-series view.</div>
                                        )}

                                        <div className="mt-3 flex items-center gap-3 text-[11px] font-medium">
                                            <Link href={buildTasksHref(chore.id)} className="text-sky-700 hover:text-sky-800 hover:underline">
                                                Open Tasks
                                            </Link>
                                            {remainingCount > 0 && (
                                                <Link href={buildTasksHref(chore.id)} className="text-sky-700 hover:text-sky-800 hover:underline">
                                                    {remainingCount}+ more
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                    {selectedDateIsToday && <PullForward series={series} tasks={allTasks} chore={chore} today={today} className="mt-2" />}
                                </div>
                            );
                        }

                        return (
                            <div key={series.id} className="border-t pt-2 mt-1 first:border-t-0 first:mt-0">
                                {inView === 'All' && ownerName && assignedMembers.length > 1 && (
                                    <div className="text-[10px] font-bold text-muted-foreground mb-1 uppercase tracking-wider pl-1">
                                        {ownerName}'s Checklist
                                    </div>
                                )}

                                {isPulledForward(series, today) && !shouldShowChore(chore) && (
                                    <div className="mb-2 flex items-center gap-1.5 rounded bg-blue-50 border border-blue-200 px-2 py-1 text-xs text-blue-700">
                                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                                        Pulled forward
                                    </div>
                                )}

                                <TaskSeriesChecklist
                                    tasks={visibleTasks}
                                    allTasks={allTasks}
                                    onToggle={(taskId, status) => handleTaskToggle(taskId, status, allTasks, chore, { id: series.id, ownerId: ownerId ?? null })}
                                    onTaskUpdate={(taskId, input) => handleTaskUpdate(taskId, input, allTasks, chore, { id: series.id, ownerId: ownerId ?? null })}
                                    canWriteTaskProgress={!!actor}
                                    onRequireTaskAuth={async (task) => (await whoChecksOff({ title: task.title, kind: 'task', ownerId })) !== null}
                                    asksWho={selectedDateIsToday}
                                    familyMemberNamesById={familyMemberNamesById}
                                    isReadOnly={isTaskProgressReadOnly}
                                    isBackfillMode={canBackfillTaskProgress}
                                    selectedMember={inView}
                                    currentMemberId={actor?.id || null}
                                    currentMemberName={actor ? familyMemberNamesById[actor.id] : undefined}
                                    showDetails={showDetails}
                                    selectedDateKey={formattedSelectedDate}
                                    detailContext={{
                                        choreTitle: chore.title,
                                        seriesName: series.name,
                                        ownerName,
                                        selectedDateLabel: dayName(formattedSelectedDate, 'short'),
                                    }}
                                    isParentReviewer={canEditChores}
                                    gradeTypes={gradeTypes}
                                />

                                {hasMoreThanTwoTasks && (
                                    <button
                                        type="button"
                                        className="mt-1 ml-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 hover:underline"
                                        onClick={handleTaskSeriesVisibilityToggle}
                                    >
                                        {isExpanded ? 'hide tasks' : 'view more'}
                                    </button>
                                )}
                                {selectedDateIsToday && <PullForward series={series} tasks={allTasks} chore={chore} today={today} className="mt-2" />}
                            </div>
                        );
                    })}
                </div>
            );
        };

        const taskSeriesContent = renderTaskSeries();
        if (pageMode === 'tasks' && !taskSeriesContent) {
            return null;
        }

        return (
            <React.Fragment key={chore.id}>
                {showSectionHeader ? (
                    <li className="mb-2 mt-5 first:mt-0">
                        <div
                            className={cn(
                                'flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em]',
                                timing.sectionKey === 'now'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : timing.sectionKey === 'upcoming'
                                    ? 'bg-sky-100 text-sky-800'
                                    : timing.sectionKey === 'done'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-200 text-slate-700'
                            )}
                        >
                            <span>{timing.sectionLabel}</span>
                        </div>
                    </li>
                ) : null}
                <li
                    // Under each of its people a shared chore has a row, and only one can have the plain id.
                    id={isGrouped ? `chore-${chore.id}-${inView}` : `chore-${chore.id}`}
                    className={cn(
                        'mb-2 flex flex-col rounded bg-gray-50 p-2',
                        focusedChoreId === chore.id && 'ring-2 ring-sky-300 ring-offset-2 ring-offset-background'
                    )}
                >
                {/* --- DESKTOP VIEW (Hidden on Mobile) --- */}
                <div className="hidden md:flex items-center">
                    <div className="mr-4 min-w-0 max-w-[55%]">{renderAvatars()}</div>
                    {renderDetails()}
                    {renderButtons()}
                </div>

                {/* --- MOBILE VIEW (Visible on Mobile) --- */}
                {inView === 'All' ? (
                    // Mobile "All" View: Card Layout
                    <div className="flex md:hidden flex-col gap-2">
                        {/* Row 1: Title/XP + Buttons */}
                        <div className="flex justify-between items-start">
                            <div className="min-w-0 flex-1 mr-2">{renderDetails()}</div>
                            {renderButtons()}
                        </div>
                        {/* Row 2: Avatars */}
                        <div className="mt-1">{renderAvatars()}</div>
                    </div>
                ) : (
                    // Mobile "Single" View: Horizontal Flex
                    <div className="flex md:hidden gap-3">
                        {/* Left: Avatar */}
                        <div className="flex-shrink-0 pt-1">{renderAvatars()}</div>
                        {/* Right: Content */}
                        <div className="flex flex-col flex-1 min-w-0">
                            <div className="flex justify-between items-start mb-1">
                                {renderDetails()}
                                {renderButtons()}
                            </div>
                        </div>
                    </div>
                )}

                {pageMode === 'chores' && tellsDeclined(chore, inView) ? (
                    <DeclinedCheckoff choreId={chore.id} day={formattedSelectedDate} className="mt-2" />
                ) : null}

                {/* --- Task Series (Shared across views, just rendered below) --- */}
                {!isGrouped && canEditChores && currentUser && chore.isJoint && !chore.isUpForGrabs && !hasTaskSeries &&
                    <JointCheckoff versions={versions} onRecorded={onRecorded} key={formattedSelectedDate} chore={chore} day={formattedSelectedDate} today={todayDateKey || formattedSelectedDate} completions={completions} family={familyMembers} recorder={currentUser.id}/>}
                {taskSeriesContent}
                </li>
            </React.Fragment>
        );
    };

    return (
        <ScrollArea className="grow min-h-0">
            {' '}
            {/* grow min-h-0 on ScrollArea: This makes the ScrollArea itself the expanding element within its direct parent (<div className="flex flex-col gap-6 grow min-h-0">). It will take up the space not used by the allowance balance section. The ScrollArea component (assuming it's from Shadcn UI or similar) internally handles overflow-y: auto;, so when its content exceeds the calculated height it receives from grow, a scrollbar will appear within the ScrollArea. */}
            {/* Added p-3 padding to ul to prevent top avatar animation from being clipped by scroll area boundary */}
            <ul className="p-3">
                {pageMode === 'chores' && isPastDate ? (
                    <li
                        className={`mb-4 rounded-2xl border px-4 py-3 shadow-sm ${
                            canBackfillChoreCompletion
                                ? 'border-amber-200 bg-amber-50/90 text-amber-950'
                                : 'border-slate-200 bg-slate-50/90 text-slate-700'
                        }`}
                    >
                        <div className="text-xs font-semibold uppercase tracking-[0.16em]">
                            {canBackfillChoreCompletion ? 'Parent backfill' : 'Past chores are read-only'}
                        </div>
                        <p className="mt-1 text-sm leading-5">
                            {canBackfillChoreCompletion
                                ? `You are editing chore completion for ${longSelectedDateLabel}. Changes are credited to the selected member and recorded as marked by you.`
                                : `You can review chore completion for ${longSelectedDateLabel}, but only a parent can change a past date.`}
                        </p>
                    </li>
                ) : null}
                {pageMode === 'chores' && canViewRoutineMarkers ? (
                    <li className="mb-4 rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
                        <div className="flex flex-col gap-3">
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Routine Markers</div>
                                    <div className="text-sm text-slate-600">Parents can mark shared household moments that unlock relative chore timing.</div>
                                </div>
                                <div className="text-xs text-slate-500">
                                    {formattedSelectedDate === todayDateKey ? 'Today' : 'Viewing a past or future date'}
                                </div>
                            </div>
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                                {routineMarkerPresets.map((marker) => {
                                    const status = markerStatusesByKey.get(marker.key);
                                    const deps = markerDependencyMap.get(marker.key);
                                    const hasSplitNeeds = deps && (deps.needsStart || deps.needsFinish);
                                    const showSplitButtons = hasSplitNeeds && deps.needsStart && deps.needsFinish;
                                    const startedLabel = status?.startedAt
                                        ? new Date(status.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                                        : null;
                                    const completedLabel = status?.completedAt
                                        ? new Date(status.completedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                                        : null;

                                    return (
                                        <div key={marker.key} className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="font-medium text-slate-900">{marker.label}</div>
                                                <div className="text-[10px] uppercase tracking-[0.16em] text-slate-500">{marker.defaultTime || '--:--'}</div>
                                            </div>
                                            <div className="mt-2 space-y-1 text-xs text-slate-600">
                                                {showSplitButtons ? (
                                                    <>
                                                        <div>Started: {startedLabel || 'Not yet'}</div>
                                                        <div>Finished: {completedLabel || 'Not yet'}</div>
                                                    </>
                                                ) : (
                                                    <div>Happened: {completedLabel || startedLabel || 'Not yet'}</div>
                                                )}
                                            </div>
                                            <div className="mt-3 flex flex-wrap gap-2">
                                                {showSplitButtons ? (
                                                    <>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={!canEditRoutineMarkers || !!startedLabel}
                                                            onClick={() => onRoutineMarkerStart?.(marker.key)}
                                                        >
                                                            {startedLabel ? `Started ${startedLabel}` : 'Mark started'}
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={!canEditRoutineMarkers || !!completedLabel}
                                                            onClick={() => onRoutineMarkerComplete?.(marker.key)}
                                                        >
                                                            {completedLabel ? `Finished ${completedLabel}` : 'Mark finished'}
                                                        </Button>
                                                    </>
                                                ) : (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={!canEditRoutineMarkers}
                                                        onClick={() => {
                                                            onRoutineMarkerStart?.(marker.key);
                                                            onRoutineMarkerComplete?.(marker.key);
                                                        }}
                                                    >
                                                        Mark happened
                                                    </Button>
                                                )}
                                                <Button type="button" size="sm" variant="ghost" disabled={!canEditRoutineMarkers} onClick={() => onRoutineMarkerClear?.(marker.key)}>
                                                    Reset
                                                </Button>
                                            </div>
                                            {deps && deps.dependents.length > 0 && (
                                                <div className="mt-2 text-[10px] text-slate-400">
                                                    {deps.dependents.map((d, i) => (
                                                        <span key={i}>
                                                            {i > 0 && ', '}
                                                            {d.title} <span className="italic">({d.event === 'started' ? 'on start' : 'on finish'})</span>
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </li>
                ) : null}
                {isGrouped
                    ? peopleGroups.map(({ member, open, done }) => {
                          const key = member?.id ?? 'All';
                          const showDone = openDone.has(key);
                          return (
                              <li key={key} className="mb-6">
                                  <section aria-labelledby={`jobs-of-${key}`}>
                                      <h3 id={`jobs-of-${key}`} className="mb-2 flex items-baseline gap-2 border-b border-slate-200 px-1 pb-1.5">
                                          <span className="text-base font-semibold text-slate-900">{member?.name ?? 'Up for grabs'}</span>
                                          <span className="sr-only">·</span>
                                          <span className="text-sm tabular-nums text-muted-foreground">
                                              {open.length ? `${open.length} of ${open.length + done.length} left` : done.length === 1 ? 'Done' : `All ${done.length} done`}
                                          </span>
                                      </h3>
                                      <ul>{open.map((entry) => renderChore(entry, key, false))}</ul>
                                      {done.length ? (
                                          <>
                                              <button
                                                  type="button"
                                                  aria-expanded={showDone}
                                                  onClick={() =>
                                                      setOpenDone((before) => {
                                                          const next = new Set(before);
                                                          if (!next.delete(key)) next.add(key);
                                                          return next;
                                                      })
                                                  }
                                                  className="mb-2 flex w-full items-center gap-1.5 rounded-lg px-2 py-2 text-left text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50"
                                              >
                                                  <ChevronRight className={cn('h-4 w-4 transition-transform', showDone && 'rotate-90')} aria-hidden />
                                                  Done ({done.length})
                                              </button>
                                              {showDone ? <ul>{done.map((entry) => renderChore(entry, key, false))}</ul> : null}
                                          </>
                                      ) : null}
                                  </section>
                              </li>
                          );
                      })
                    : timedFilteredChores.map((entry, index) =>
                          renderChore(entry, selectedMember, timedFilteredChores[index - 1]?.timing.sectionKey !== entry.timing.sectionKey)
                      )}
            </ul>
            {/* --- Modals --- */}
            <Dialog open={editingChore !== null} onOpenChange={() => setEditingChore(null)}>
                <DialogContent className="sm:max-w-[500px]">
                    {' '}
                    {/* Use width from ChoreTracker */}
                    <DialogHeader>
                        <DialogTitle>Edit Chore</DialogTitle>
                    </DialogHeader>
                    {editingChore && (
                        <DetailedChoreForm
                            familyMembers={familyMembers}
                            onUpdate={handleUpdateChore}
                            onScheduleAction={handleScheduleUpdate}
                            initialChore={editingChore}
                            initialDate={selectedDate} // Pass selectedDate
                            unitDefinitions={unitDefinitions}
                            availableChoreAnchors={allChores}
                            completions={completions}
                            scheduleSettings={scheduleSettings}
                            routineMarkerStatuses={routineMarkerStatuses}
                            countdownSettings={countdownSettings}
                        />
                    )}
                </DialogContent>
            </Dialog>
            <ChoreDetailDialog
                chore={detailChore}
                completions={completions}
                taskSeries={taskSeries}
                familyMembers={familyMembers}
                open={detailChore !== null}
                onOpenChange={(open) => {
                    if (!open) setDetailChoreId(null);
                }}
                onEdit={canEditChores ? handleEditFromDetails : undefined}
                onDuplicate={
                    canEditChores && duplicateChore && detailChore
                        ? () => {
                              setDetailChoreId(null);
                              duplicateChore(detailChore);
                          }
                        : undefined
                }
                selectedDate={safeSelectedDate}
                selectedMember={selectedMember}
            />
            <Dialog open={pendingCompletion !== null} onOpenChange={(open) => !open && setPendingCompletion(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Unfinished Tasks</DialogTitle>
                        <DialogDescription>
                            There are still unchecked tasks in this series for today. Do you want to mark them all as done and complete the chore?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setPendingCompletion(null)}>
                            Cancel
                        </Button>
                        <Button onClick={() => void confirmMarkAllAndComplete()}>Mark All Done & Complete</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {/* Response-blocked completion dialog */}
            <Dialog open={responseBlockedCompletion !== null} onOpenChange={(open) => !open && setResponseBlockedCompletion(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Required Responses Missing</DialogTitle>
                        <DialogDescription>
                            This chore cannot be marked complete because {responseBlockedCompletion?.tasksWithUnfilledResponses.length} task{(responseBlockedCompletion?.tasksWithUnfilledResponses.length || 0) !== 1 ? 's have' : ' has'} required responses that haven&apos;t been submitted yet.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 px-1">
                        {responseBlockedCompletion?.tasksWithUnfilledResponses.map((task) => (
                            <div key={task.id} className="flex items-center gap-2 rounded-lg border border-purple-100 bg-purple-50 px-3 py-2 text-sm text-purple-800">
                                <span className="font-medium">{task.text}</span>
                            </div>
                        ))}
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setResponseBlockedCompletion(null)}>
                            OK
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {/* +++ Delete Confirmation Dialog +++ */}
            <Dialog
                open={!!choreToDelete}
                onOpenChange={(open) => {
                    if (!open && !isDeletingChore) {
                        setChoreToDelete(null);
                        setChoreDeletionImpact(null);
                    }
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {choreDeletionImpact?.taskSeries.length ? 'Chore is still scheduling task series' : 'Delete Chore'}
                        </DialogTitle>
                        <DialogDescription>
                            {choreDeletionImpact?.taskSeries.length
                                ? `“${choreDeletionImpact.title}” cannot be deleted until every dependent task series is moved to another scheduled activity.`
                                : `Delete “${choreDeletionImpact?.title || 'this chore'}” and its ${choreDeletionImpact?.completionCount || 0} completion record${choreDeletionImpact?.completionCount === 1 ? '' : 's'} plus ${rotationAssignmentCount} rotation assignment${rotationAssignmentCount === 1 ? '' : 's'}? This cannot be undone.`}
                        </DialogDescription>
                    </DialogHeader>
                    {choreDeletionImpact?.taskSeries.length ? (
                        <div className="space-y-2">
                            {choreDeletionImpact.taskSeries.map((series) => (
                                <div key={series.id} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
                                    {series.name}
                                </div>
                            ))}
                        </div>
                    ) : null}
                    <DialogFooter>
                        <Button variant="outline" disabled={isDeletingChore} onClick={() => {
                            setChoreToDelete(null);
                            setChoreDeletionImpact(null);
                        }}>
                            {choreDeletionImpact?.taskSeries.length ? 'Close' : 'Cancel'}
                        </Button>
                        {choreDeletionImpact?.taskSeries.length ? (
                            <Button
                                onClick={() => {
                                    const seriesId = choreDeletionImpact.taskSeries[0]?.id;
                                    setChoreToDelete(null);
                                    setChoreDeletionImpact(null);
                                    if (seriesId) onEditTaskSeries?.(seriesId);
                                }}
                            >
                                Open task series
                            </Button>
                        ) : (
                            <Button variant="destructive" disabled={isDeletingChore} onClick={() => void confirmDeleteChore()}>
                                {isDeletingChore ? 'Deleting…' : 'Delete'}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </ScrollArea>
    );
}

export default ChoreList;
