// components/sync/chores/ChoresTracker.tsx
'use client';

import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
    ChevronLeft,
    ChevronRight,
    PlusCircle,
    SlidersHorizontal,
    Menu,
    Calendar as CalendarIcon,
    MoreHorizontal,
    CheckSquare,
    ListTodo,
    CreditCard,
    Settings,
    Users,
    GitBranch,
    LayoutList,
} from 'lucide-react';
import FamilyMembersList from '@/components/sync/family/FamilyMembersList';
import { DayInHeading } from '../DayInHeading';
import ChoreList from './ChoreList';
import AllChoresInventory from './AllChoresInventory';
import SequenceTimeline from './SequenceTimeline';
import DetailedChoreForm, { type ChoreEdits } from './DetailedChoreForm';
import DateCarousel from '@/components/sync/DateCarousel';
import { useDeviceFlag } from '@/components/sync/useDeviceFlag';
import { useFamilyDay, useShownDay } from '@/components/sync/useFamilyDay';
import { useToast } from '@/components/ui/use-toast';
import TaskSeriesEditor from '@/components/sync/tasks/TaskSeriesEditor';
import { startingPoint } from './duplicate';
import { FamilyReview } from './FamilyReview';
import RoutineDayRows from './RoutineDayRows';
import NobodyToday from './NobodyToday';
import NotToday from './NotToday';
import SkippedToday from './SkippedToday';
import { useCurrentMember, useIsParent, useSession } from '@/components/sync/session';
import { useCheckingOff, type AskAbout } from '@/components/sync/auth/CheckingOff';
import { CheckingOffStrip } from '@/components/sync/auth/CheckingOffStrip';
import { useDeclinedChanges } from '@/components/sync/declined';
import { RestrictedButton } from '@/components/ui/RestrictedButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import {
    addChore as saveNewChore,
    addDays,
    assigneesOn,
    changeChoreSchedule,
    choreOn,
    choresInRoutines,
    clearRoutineMarker,
    completeChore,
    countdownChoresOn,
    dayName,
    daySpanName,
    dayToDate,
    dayToShow,
    isDay,
    isDone,
    isHiddenFromDayList,
    isPulledForward,
    mainFirst,
    markRoutineMarker,
    memberPeriods,
    membersOnLogin,
    planCountdowns,
    pointerToChore,
    readAddress,
    removeChore,
    reopenChore,
    setChoreSortOrders,
    settledOn,
    sortForDay,
    summarizeRoutinesForDay,
    toggleChoreNotDone as saveNotDone,
    updateChore as saveChore,
    updateFamilyMember,
    useChoreBoard,
    useCurrencies,
    useEnvelopes,
    useFamilyMembers,
    useGradeTypes,
    usePaydayVersions,
    useSetting,
    useTaskSeriesWithTasks,
    useUnitDefinitions,
    type Chore,
    type ChoreDetails,
    type CountdownPlan,
    type FamilyMember,
    type NewChore,
    type PersonCountdownTimeline,
    type ScheduleChange,
} from '@/lib/data';

interface ChoresTrackerProps {
    pageMode?: 'chores' | 'tasks';
    viewScope?: 'daily' | 'all';
    initialSelectedMember?: string | null;
    initialSelectedDate?: string | null;
    focusedChoreId?: string | null;
    /** The address of a chore someone followed a link to. */
    arrivingAt?: string | null;
}

function ChoresTracker({
    pageMode = 'chores',
    viewScope = 'daily',
    initialSelectedMember = null,
    initialSelectedDate = null,
    focusedChoreId = null,
    arrivingAt = null,
}: ChoresTrackerProps) {
    const currentUser = useCurrentMember();
    const isParentMode = useIsParent();
    const { marker } = useSession();
    const { askWho, askToLogIn, names } = useCheckingOff();
    const defaultMember = pageMode === 'chores' && !isParentMode ? currentUser?.id : null;
    const [undo,setUndo] = useState<{id:string;at:string;choreId:string;memberId:string;day:string;by:string} | null>(null);
    React.useEffect(()=>{
        if (!undo) return;
        const timer = window.setTimeout(()=>setUndo(null),12000);
        return ()=>window.clearTimeout(timer);
    },[undo]);
    const [selectedMember, setSelectedMember] = useState<string>(viewScope === 'all' ? 'All' : initialSelectedMember || defaultMember || 'All');
    const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
    const [allChoresSubView, setAllChoresSubView] = useState<'inventory' | 'sequence'>('inventory');
    const [nowMs, setNowMs] = useState(Date.now());
    // --- Remove state for simple add form ---
    // const [newChoreTitle, setNewChoreTitle] = useState<string>('');
    // const [newChoreAssignee, setNewChoreAssignee] = useState<string>('');
    const [isDetailedChoreModalOpen, setIsDetailedChoreModalOpen] = useState(false);
    const [editingTaskSeriesId, setEditingTaskSeriesId] = useState<string | null>(null);
    // The family's today, by its own day boundary and time zone, and the day on the screen: today, until someone
    // picks another day from the strip or arrives with one in the address.
    const familyDayState = useFamilyDay();
    const todayDateKey = familyDayState.today;
    const initialDay = initialSelectedDate && isDay(initialSelectedDate) ? initialSelectedDate : null;
    const [shownDay, chooseDay] = useShownDay(todayDateKey, viewScope === 'all' ? null : initialDay);
    // +++ MOBILE STATE +++
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isMobileDateVisible, setIsMobileDateVisible] = useState(false);

    const { toast } = useToast();

    // Who is signed in, and whether a parent is.


    React.useEffect(() => {
        if (viewScope === 'all') {
            setSelectedMember('All');
            return;
        }
        if (initialSelectedMember) {
            setSelectedMember(initialSelectedMember);
        }
    }, [initialSelectedMember, viewScope]);

    // A day given in the address is chosen as it arrives, as following a link to another day does.
    const chooseDayRef = React.useRef(chooseDay);
    chooseDayRef.current = chooseDay;
    React.useEffect(() => {
        if (viewScope !== 'all' && initialDay) chooseDayRef.current(initialDay);
    }, [initialDay, viewScope]);

    // Everything below works from this one day key. The list of every chore is always as of today.
    const selectedDateKey = viewScope === 'all' ? todayDateKey : shownDay;
    const selectedDate = useMemo(() => dayToDate(selectedDateKey), [selectedDateKey]);

    // Everything the day is drawn from, at one moment each.
    const membersResult = useFamilyMembers();
    const envelopesResult = useEnvelopes();
    const boardResult = useChoreBoard(selectedDateKey);
    const taskSeriesResult = useTaskSeriesWithTasks();
    const gradeTypesResult = useGradeTypes({ enabled: pageMode === 'tasks' });
    const countdownSetting = useSetting('countdown');
    const unitsResult = useUnitDefinitions();
    const { main: mainCurrency } = useCurrencies().data;
    // The day is drawn against the family's own day boundary, so it waits for the settings as it always has.
    const isLoading =
        membersResult.isLoading || boardResult.isLoading || taskSeriesResult.isLoading || familyDayState.isLoading || countdownSetting.isLoading || unitsResult.isLoading;
    const error =
        membersResult.error || envelopesResult.error || boardResult.error || taskSeriesResult.error || familyDayState.error || countdownSetting.error || unitsResult.error;

    // --- Derived Data ---
    const familyMembers = membersResult.data;
    const chores = boardResult.data.chores;
    const completions = boardResult.data.completions;
    const routines = boardResult.data.routines;
    const routineMarkerStatuses = boardResult.data.markers;
    const taskSeries = taskSeriesResult.data;
    const unitDefinitions = unitsResult.data;
    const gradeTypes = gradeTypesResult.data;
    const allEnvelopes = envelopesResult.data;
    const scheduleSettings = familyDayState.schedule;
    const countdownSettings = countdownSetting.data;

    // Someone asked for the chore whose checkoff was declined: its day, and whoever is in view if it is theirs too.
    const { wanted, found } = useDeclinedChanges();
    React.useEffect(() => {
        if (!wanted?.checkoff || isLoading || pageMode !== 'chores' || viewScope === 'all') return;
        const { choreId, day } = wanted.checkoff;
        const chore = chores.find((candidate) => candidate.id === choreId);
        const people = chore ? assigneesOn(chore, dayToDate(day)) : [];
        setSelectedMember((current) => [current, wanted.familyMemberId].find((id) => id === 'All' || (id && people.includes(id))) ?? 'All');
        chooseDayRef.current(day);
        found();
    }, [chores, found, isLoading, pageMode, viewScope, wanted]);

    // Someone followed a link to a chore: its day, and whoever is in view if it is theirs too. What has it put away, a
    // routine or a list of what is done, opens for it. Once only, since they may go on to another day.
    const [arrivedAt, setArrivedAt] = useState<string | null>(null);
    const arrival = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (!arrivingAt || arrival.current === arrivingAt || isLoading) return;
        arrival.current = arrivingAt;
        const read = readAddress(arrivingAt);
        const chore = read && ['chore', 'chore_on'].includes(read.kind) ? chores.find(({ id }) => id === read.id) : undefined;
        if (!read || !chore) return;
        const day = read.day ?? dayToShow(chore, todayDateKey);
        const people = assigneesOn(chore, dayToDate(day));
        setSelectedMember((current) => (current === 'All' || people.includes(current) ? current : 'All'));
        chooseDayRef.current(day);
        setArrivedAt(chore.id);
    }, [arrivingAt, chores, isLoading, todayDateKey]);

    // --- Compute Balances (existing logic) ---
    const membersBalances = useMemo(() => {
        const balances: { [memberId: string]: { [currency: string]: number } } = {};
        familyMembers.forEach((member) => {
            const memberId = member.id;
            balances[memberId] = {}; // Initialize balance object for member
            allEnvelopes
                .filter((envelope) => envelope.familyMemberId === memberId)
                .forEach((envelope) => {
                    Object.entries(envelope.balances).forEach(([currency, amount]) => {
                        const upperCaseCurrency = currency.toUpperCase();
                        balances[memberId][upperCaseCurrency] = (balances[memberId][upperCaseCurrency] || 0) + amount;
                    });
                });
            balances[memberId] = mainFirst(balances[memberId], mainCurrency);
        });
        return balances;
    }, [familyMembers, allEnvelopes, mainCurrency]);

    // --- Countdown engine ---
    const countdownTimelines: CountdownPlan | null = useMemo(() => {
        if (chores.length === 0) return null;
        try {
            // The day's timed chores. One up for grabs that someone has won is only the winner's.
            const choreInputs = countdownChoresOn(chores, completions, selectedDate).filter((chore) => chore.timing.mode !== 'anytime');

            if (choreInputs.length === 0) return null;

            return planCountdowns({
                chores: choreInputs,
                markers: routineMarkerStatuses,
                allChores: chores,
                completions,
                countdownSettings,
                schedule: scheduleSettings,
                now: new Date(),
                date: selectedDate,
            });
        } catch (err) {
            console.error('Countdown engine error:', err);
            return null;
        }
    }, [chores, completions, selectedDate, routineMarkerStatuses, countdownSettings, scheduleSettings]);

    // --- Tick for sequence view ---
    React.useEffect(() => {
        if (allChoresSubView !== 'sequence') return;
        const interval = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(interval);
    }, [allChoresSubView]);

    // --- Data for SequenceTimeline ---
    const sequencePeople = useMemo(() => {
        if (!countdownTimelines?.timelines) return [];
        return Object.entries(countdownTimelines.timelines)
            .filter(([, t]) => (t as PersonCountdownTimeline).slots.length > 0)
            .map(([personId, timeline]) => {
                const member = familyMembers.find((m) => m.id === personId);
                return {
                    personId,
                    name: member?.name || 'Unknown',
                    timeline: timeline as PersonCountdownTimeline,
                };
            })
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [countdownTimelines, familyMembers]);

    const sequenceFamilyMembers = useMemo(
        () => familyMembers.map((m) => ({ id: m.id, name: m.name, color: m.color })),
        [familyMembers],
    );

    const sequenceChoresRaw = useMemo(
        () => chores.map((c) => ({ id: c.id, sortOrder: c.sortOrder, timing: c.timing })),
        [chores],
    );

    const handleSequenceReorder = React.useCallback(async (updates: Record<string, number>) => {
        try {
            await setChoreSortOrders(updates);
        } catch (err) {
            console.error('Failed to reorder chores:', err);
        }
    }, []);

    const markRoutineMarkerStarted = async (markerKey: string) => {
        if (!isParentMode) {
            toast({ title: 'Access Denied', description: 'Only parents can update routine markers.', variant: 'destructive' });
            return;
        }

        try {
            await markRoutineMarker(selectedDateKey, markerKey, 'started');

            toast({
                title: 'Marker started',
                description: `${markerKey[0]?.toUpperCase() || ''}${markerKey.slice(1)} was marked as started.`,
            });
        } catch (error) {
            console.error('Error updating routine marker status:', error);
            toast({ title: 'Error', description: (error instanceof Error && error.message) || 'Failed to update routine marker status.', variant: 'destructive' });
        }
    };

    const markRoutineMarkerFinished = async (markerKey: string) => {
        if (!isParentMode) {
            toast({ title: 'Access Denied', description: 'Only parents can update routine markers.', variant: 'destructive' });
            return;
        }

        try {
            await markRoutineMarker(selectedDateKey, markerKey, 'finished');

            toast({
                title: 'Marker finished',
                description: `${markerKey[0]?.toUpperCase() || ''}${markerKey.slice(1)} was marked as finished.`,
            });
        } catch (error) {
            console.error('Error updating routine marker status:', error);
            toast({ title: 'Error', description: (error instanceof Error && error.message) || 'Failed to update routine marker status.', variant: 'destructive' });
        }
    };

    const clearRoutineMarkerStatus = async (markerKey: string) => {
        if (!isParentMode) return;
        if (!routineMarkerStatuses.some((status) => status.markerKey === markerKey && status.day === selectedDateKey)) return;

        try {
            await clearRoutineMarker(selectedDateKey, markerKey);

            toast({
                title: 'Marker cleared',
                description: `${markerKey[0]?.toUpperCase() || ''}${markerKey.slice(1)} was reset for ${dayName(selectedDateKey, 'full', { today: todayDateKey })}.`,
            });
        } catch (error) {
            console.error('Error clearing routine marker status:', error);
            toast({
                title: 'Error',
                description: (error instanceof Error && error.message) || 'Failed to clear routine marker status.',
                variant: 'destructive',
            });
        }
    };

    // The chore a new one is being started from, while the add dialog is open on a copy.
    const [template, setTemplate] = useState<ChoreDetails | null>(null);
    const duplicateChore = (chore: Chore) => {
        setTemplate(startingPoint(chore, todayDateKey));
        setIsDetailedChoreModalOpen(true);
    };

    const addChore = async (choreData: NewChore) => {
        setIsDetailedChoreModalOpen(false);
        try {
            await saveNewChore(choreData);
        } catch (err) {
            console.error('Error adding chore:', err);
            toast({ title: 'Error', description: (err instanceof Error && err.message) || 'Failed to add chore.', variant: 'destructive' });
        }
    };

    /**
     * Who is checking something off on the day in view. Today's chores need only a name. Any other day's need whoever it
     * is to log in.
     */
    const whoChecksOff = async (about: AskAbout): Promise<FamilyMember | null> => {
        if (currentUser || selectedDateKey === todayDateKey) return askWho(about);
        askToLogIn({ why: `check off ${about.kind === 'task' ? 'tasks' : 'chores'} for another day` });
        return null;
    };

    const isDoneBy = (choreId: string, familyMemberId: string, dateKey: string) =>
        completions.some((completion) => completion.choreId === choreId && completion.completedBy === familyMemberId && completion.dateDue === dateKey && isDone(completion));

    // A change to a day that has been paid waits for the next payday, and says so where it is made.
    const [paidDay, setPaidDay] = useState<{ day: string; outcome: 'paid' | 'skipped' } | null>(null);
    const noticePaidDay = async (job: Chore, memberIds: readonly string[]) => {
        const chore = choreOn(job, selectedDateKey);
        // Asked for now, not kept from before: just after the day changes, what was kept is still the last day's.
        const settled = await settledOn(selectedDateKey).catch(() => null);
        if (!settled) return;
        const outcomes = memberIds.map((memberId) => settled.get(memberId));
        const outcome = outcomes.includes('paid') ? 'paid' : outcomes.includes('skipped') ? 'skipped' : null;
        const counts = Boolean(chore.weight) || chore.rewardType === 'fixed';
        setPaidDay(outcome && counts ? { day: selectedDateKey, outcome } : null);
    };

    const { data: paydayVersions } = usePaydayVersions();
    const [early, setEarly] = useState<{ choreId:string; memberId:string; day:string; before?:()=>Promise<void> } | null>(null);
    const earlyChore = chores.find(c=>c.id===early?.choreId);
    const earlyMember = familyMembers.find(m=>m.id===early?.memberId);
    const earlyPeriod = early ? memberPeriods(early.memberId,paydayVersions,[],early.day,early.day)[0] : null;
    const dueLabel = early ? dayName(early.day, 'full', { today: todayDateKey }) : '';
    const toggleChoreDone = async (choreId: string, familyMemberId: string, before?:()=>Promise<void>, confirmedDay?:string) => {
        const chore = chores.find((c) => c.id === choreId);
        const formattedDate = selectedDateKey;

        if (!chore) {
            console.error('Chore not found:', choreId);
            toast({
                title: 'Error',
                description: 'Could not find the chore.',
                variant: 'destructive',
            });
            return;
        }

        try {
            const done = isDoneBy(choreId,familyMemberId,formattedDate);
            if (!familyMembers.some(m=>m.id===familyMemberId)) throw new Error('Check who is signed in and try again.');
            const who = await whoChecksOff({ title: chore.title, ownerId: chore.isUpForGrabs ? null : familyMemberId });
            if (!who) return;
            if (confirmedDay && (formattedDate !== confirmedDay || done || formattedDate <= todayDateKey || !assigneesOn(chore, selectedDate).includes(familyMemberId))) {
                throw new Error('The assignment or day changed. Check the latest entry.');
            }
            if (!done && formattedDate > todayDateKey && !confirmedDay) {
                setEarly({choreId, memberId:familyMemberId, day:formattedDate, before});
                return;
            }
            if (chore.isUpForGrabs && !done && completions.some(c=>c.choreId===choreId && c.dateDue===formattedDate && isDone(c))) throw new Error('Someone has already claimed this job.');
            if (!done && before) await before();
            const input = { choreId, memberId: familyMemberId, day: formattedDate, markedBy: who.id, earlyFor:confirmedDay };
            const change = done ? await reopenChore(input) : await completeChore(input);

            if (change.status === 'claimed') {
                const completer = familyMembers.find((fm) => fm.id === change.claimedBy);
                toast({
                    title: 'Chore Already Completed',
                    description: `${chore.title} was already completed by ${completer?.name || 'another member'} on ${formattedDate}.`,
                });
                return;
            }
            if (change.status === 'unchanged') return;
            setUndo(null);
            void noticePaidDay(chore, [familyMemberId]);
            if (change.status === 'completed' && change.recordedAt && who.id !== familyMemberId) {
                setUndo({id:change.completionId, at:change.recordedAt, choreId, memberId:familyMemberId, day:formattedDate, by:who.id});
                return;
            }

            toast(
                change.status === 'reopened'
                    ? { title: 'Chore Updated', description: 'Marked as not done.' }
                    : { title: 'Chore Marked Done' }
            );
        } catch (err) {
            console.error('Error toggling chore completion:', err);
            toast({
                title: 'Error',
                description: `Failed to update chore status: ${err instanceof Error ? err.message : String(err)}`,
                variant: 'destructive',
            });
        }
    };

    // The sequence view only ever completes; it goes through the same path as the day list.
    const markSequenceChoreDone = async (choreId:string, personId:string) => {
        if (!isDoneBy(choreId,personId,selectedDateKey)) await toggleChoreDone(choreId,personId);
    };

    // Toggle "not done" status on a chore completion for a given family member
    const toggleChoreNotDone = async (choreId: string, familyMemberId: string) => {
        const chore = chores.find((c) => c.id === choreId);
        const formattedDate = selectedDateKey;

        if (!chore) {
            console.error('Chore not found:', choreId);
            toast({ title: 'Error', description: 'Could not find the chore.', variant: 'destructive' });
            return;
        }

        try {
            const result = await saveNotDone({ choreId, memberId: familyMemberId, day: formattedDate });
            toast(
                result.status === 'reverted'
                    ? { title: 'Reverted to Pending', description: `${chore.title} is back to pending.` }
                    : { title: 'Marked Not Done', description: `${chore.title} marked as not done.` }
            );
        } catch (err) {
            console.error('Error toggling not-done status:', err);
            toast({ title: 'Error', description: `Failed to update chore status: ${err instanceof Error ? err.message : String(err)}`, variant: 'destructive' });
        }
    };

    const updateChore = async (choreId: string, changes: ChoreEdits, from: string) => {
        try {
            if (!chores.some((c) => c.id === choreId)) throw new Error('Original chore data not found for update.');
            await saveChore(choreId, changes, from);

            toast({
                title: 'Success',
                description: 'Chore updated successfully.',
            });
        } catch (error) {
            console.error('Error updating chore:', error);
            toast({
                title: 'Error Updating Chore',
                description: (error instanceof Error && error.message) || 'Failed to update chore. Please try again.',
                variant: 'destructive',
            });
        }
    };

    const updateChoreSchedule = async (choreId: string, change: ScheduleChange) => {
        try {
            await changeChoreSchedule(choreId, change, todayDateKey);

            toast({
                title: 'Schedule updated',
                description: 'The chore schedule was updated successfully.',
            });
        } catch (error) {
            console.error('Error updating chore schedule:', error);
            toast({
                title: 'Error Updating Schedule',
                description: (error instanceof Error && error.message) || 'Failed to update the chore schedule. Please try again.',
                variant: 'destructive',
            });
            throw error;
        }
    };

    const deleteChore = async (choreId: string) => {
        try {
            await removeChore(choreId);
            toast({ title: 'Chore Deleted' });
        } catch (err) {
            console.error('Error deleting chore:', err);
            toast({
                title: 'Error',
                description: 'Failed to delete chore.',
                variant: 'destructive',
            });
            throw err;
        }
    };

    const seriesForChore = useMemo(() => {
        const map = new Map<string, typeof taskSeries>();
        for (const entry of taskSeries) {
            if (!entry.series.choreId) continue;
            map.set(entry.series.choreId, [...(map.get(entry.series.choreId) ?? []), entry]);
        }
        return map;
    }, [taskSeries]);
    const inRoutines = useMemo(() => choresInRoutines(routines), [routines]);

    const filteredChores = useMemo(() => {
        const visible = chores.filter((chore) => {
            // Ensure chore is valid before processing
            if (!chore || !chore.id) {
                console.warn('Skipping invalid chore object:', chore);
                return false;
            }
            const choreSeries = seriesForChore.get(chore.id) ?? [];
            if (pageMode === 'tasks' && choreSeries.length === 0) {
                return false;
            }
            // A step folded into its routine is shown by the routine's row, not by itself.
            if (pageMode === 'chores' && isHiddenFromDayList(chore, inRoutines)) {
                return false;
            }

            // In tasks mode, also include chores with active pull-forwards for the selected member
            if (pageMode === 'tasks' && selectedDateKey === todayDateKey) {
                const hasActivePullForward = choreSeries.some(({ series }) => {
                    if (!isPulledForward(series, todayDateKey)) return false;
                    return selectedMember === 'All' || series.familyMemberId === selectedMember;
                });
                if (hasActivePullForward) return true;
            }

            const assignedMembers = assigneesOn(chore, selectedDate);
            if (selectedMember === 'All') {
                // Show if anyone is assigned on this date
                return assignedMembers.length > 0;
            } else {
                // Show if the selected member is assigned on this date
                return assignedMembers.some((assigneeId) => assigneeId === selectedMember);
            }
        });

        return sortForDay(visible, {
            date: selectedDate,
            markers: routineMarkerStatuses,
            chores,
            completions,
            schedule: scheduleSettings,
        }).map((entry) => entry.chore);
    }, [chores, completions, inRoutines, pageMode, routineMarkerStatuses, scheduleSettings, selectedDate, selectedDateKey, selectedMember, seriesForChore, todayDateKey]);

    // One collapsed row per routine with steps due in view, carrying its own XP so
    // the totals still visibly add up when its steps are folded away.
    const routineRows = useMemo(
        () => (pageMode === 'chores' ? summarizeRoutinesForDay(routines, chores, completions, familyMembers, selectedDate, selectedMember) : []),
        [chores, completions, routines, familyMembers, pageMode, selectedDate, selectedMember]
    );

    // Someone left off the login screen, such as a baby, is listed only on a day they have a chore.
    const listedMembers = useMemo(() => {
        const listed = new Set(membersOnLogin(familyMembers).map((member) => member.id));
        for (const chore of chores) for (const id of assigneesOn(chore, selectedDate)) listed.add(id);
        return listed.add(selectedMember);
    }, [chores, familyMembers, selectedDate, selectedMember]);

    // +++ Logic for Add Button +++
    const isParent = isParentMode;
    const canAddChore = isParent;
    const pageTitle = pageMode === 'tasks' ? 'Tasks' : 'Chores';
    const whose = selectedMember === 'All' ? 'Everybody’s' : `${names.get(selectedMember) ?? 'Selected member'}’s`;
    const pageHeading =
        viewScope === 'all' && pageMode === 'chores' ? (
            'All Chores'
        ) : pageMode === 'chores' ? (
            // Whose day, and which.
            <>
                {whose} chores for <DayInHeading day={selectedDateKey} today={todayDateKey} />
            </>
        ) : (
            `${whose} tasks`
        );
    const pageSubheading =
        viewScope === 'all' && pageMode === 'chores' ? (
            <>
                All family members as of <DayInHeading day={selectedDateKey} today={todayDateKey} />
            </>
        ) : null;
    const tasksHistoryHref = (() => {
        const params = new URLSearchParams();
        params.set('domain', 'tasks');
        if (selectedMember !== 'All') {
            params.set('member', selectedMember);
        }
        return `/history?${params.toString()}`;
    })();

    // +++ Persistence for View Settings +++
    // We assume 'currentUser' is available and synced with familyMembers in the DB.
    // If not authenticated, default to false.
    const loggedInMember = familyMembers.find((m) => m.id === currentUser?.id);

    // +++ FIX: Default Settings Logic +++
    // If viewing a specific person (not 'All'), default to TRUE (Show everything).
    // If viewing 'All', default to FALSE (Hide details to reduce clutter).
    // This applies if the user is Logged Out OR if they haven't explicitly set a preference (value is null/undefined).
    const defaultViewSetting = selectedMember !== 'All';

    const showChoreDescriptions = loggedInMember?.viewShowChoreDescriptions ?? defaultViewSetting;
    const showTaskDetails = loggedInMember?.viewShowTaskDetails ?? defaultViewSetting;

    const [groupPeople, setGroupPeople] = useDeviceFlag('family-organizer:chores-by-person:v1');

    const toggleViewSetting = (setting: 'viewShowChoreDescriptions' | 'viewShowTaskDetails', value: boolean) => {
        if (!loggedInMember) return;
        void updateFamilyMember(loggedInMember.id, { [setting]: value });
    };

    if (isLoading || (currentUser && !loggedInMember && !error)) return <div>Loading...</div>;
    if (error) return <div>Error: {error.message}</div>;

    return (
        <div className="mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col md:flex-row md:px-4">
            <Dialog open={!!early} onOpenChange={open=>{if(!open)setEarly(null)}}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Mark ahead of schedule?</DialogTitle>
                        <DialogDescription>{earlyChore?.title || 'Unavailable chore'} · {earlyMember?.name || 'Unavailable member'} · Due {dueLabel}</DialogDescription>
                    </DialogHeader>
                    {currentUser?.id !== earlyMember?.id && <p className="text-sm">Recorded by {currentUser?.name} for {earlyMember?.name}</p>}
                    <p className="rounded-lg bg-muted p-3 text-sm">Credit goes to {earlyPeriod ? 'the allowance period ' + daySpanName(earlyPeriod.periodStart, earlyPeriod.periodEnd, 'full', { today: todayDateKey }) : dueLabel+'. No payday covers this date yet'}.</p>
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="outline" onClick={()=>setEarly(null)}>Cancel</Button>
                        <Button disabled={!early || !earlyMember || !earlyChore} onClick={()=>{
                            if (!early) return;
                            setEarly(null);
                            void toggleChoreDone(early.choreId,early.memberId,early.before,early.day);
                        }}>Mark early for {dueLabel}</Button>
                    </div>
                </DialogContent>
            </Dialog>
            {/* Left Sidebar (Desktop Only) */}
            {viewScope === 'daily' ? (
                <div className="hidden md:flex md:w-[clamp(260px,24vw,360px)] md:flex-shrink-0 md:py-4">
                    <div className="w-full h-full min-h-0 rounded-lg border bg-card p-4 shadow-sm">
                        <FamilyMembersList
                            selectedMember={selectedMember}
                            setSelectedMember={setSelectedMember as (id: string | null) => void}
                            showBalances={true} // Enable balance display
                            membersBalances={membersBalances}
                            unitDefinitions={unitDefinitions}
                            day={selectedDateKey}
                            only={listedMembers}
                        />
                    </div>
                </div>
            ) : null}

            {/* Mobile Menu Modal (New Layout) */}
            <Dialog open={viewScope === 'daily' && isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
                <DialogContent
                    className={cn(
                        'fixed z-50 flex flex-col gap-4 bg-background shadow-lg transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left',
                        'w-screen h-[100dvh] max-w-none m-0 rounded-none border-0 top-0 left-0 translate-x-0 translate-y-0',
                        'pt-12 pb-6 px-4'
                    )}
                >
                    {/* Header Removed (Menu title) */}

                    {/* 1. Top Buttons Grid */}
                    <div className="grid grid-cols-4 gap-3 mb-2 shrink-0">
                        {/* Chores Button */}
                        <Link href="/chores" onClick={() => setIsMobileMenuOpen(false)}>
                            <Button variant="outline" className="w-full flex flex-col h-auto py-3 gap-1 hover:bg-accent/50">
                                <CheckSquare className="h-6 w-6 text-primary" />
                                <span className="text-xs font-medium">Chores</span>
                            </Button>
                        </Link>

                        {/* Tasks Button */}
                        <Link href="/tasks" onClick={() => setIsMobileMenuOpen(false)}>
                            <Button variant="outline" className="w-full flex flex-col h-auto py-3 gap-1 hover:bg-accent/50">
                                <ListTodo className="h-6 w-6 text-blue-600" />
                                <span className="text-xs font-medium">Tasks</span>
                            </Button>
                        </Link>

                        {/* Calendar Button */}
                        <Link href="/calendar" onClick={() => setIsMobileMenuOpen(false)}>
                            <Button variant="outline" className="w-full flex flex-col h-auto py-3 gap-1 hover:bg-accent/50">
                                <CalendarIcon className="h-6 w-6 text-blue-500" />
                                <span className="text-xs font-medium">Calendar</span>
                            </Button>
                        </Link>

                        {/* More Button (Dropdown) */}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" className="w-full flex flex-col h-auto py-3 gap-1 hover:bg-accent/50">
                                    <MoreHorizontal className="h-6 w-6 text-muted-foreground" />
                                    <span className="text-xs font-medium">More</span>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56" sideOffset={8}>
                                <Link href="/task-series" onClick={() => setIsMobileMenuOpen(false)}>
                                    <DropdownMenuItem className="cursor-pointer gap-2">
                                        <ListTodo className="h-4 w-4" /> Task Series
                                    </DropdownMenuItem>
                                </Link>
                                <Link href="/familyMemberDetail" onClick={() => setIsMobileMenuOpen(false)}>
                                    <DropdownMenuItem className="cursor-pointer gap-2">
                                        <CreditCard className="h-4 w-4" /> Manage Finances
                                    </DropdownMenuItem>
                                </Link>
                                <Link href="/allowance-distribution" onClick={() => setIsMobileMenuOpen(false)}>
                                    <DropdownMenuItem className="cursor-pointer gap-2">
                                        <Users className="h-4 w-4" /> Allowance Dist.
                                    </DropdownMenuItem>
                                </Link>
                                <Link href="/settings" onClick={() => setIsMobileMenuOpen(false)}>
                                    <DropdownMenuItem className="cursor-pointer gap-2">
                                        <Settings className="h-4 w-4" /> Settings
                                    </DropdownMenuItem>
                                </Link>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>

                    {viewScope === 'daily' ? (
                        <div className="flex-grow flex flex-col min-h-0 bg-gray-50/50 rounded-xl border p-2 overflow-hidden">
                            <div className="flex-grow overflow-y-auto">
                                <FamilyMembersList
                                    selectedMember={selectedMember}
                                    setSelectedMember={(id) => {
                                        setSelectedMember(id!);
                                        setIsMobileMenuOpen(false);
                                    }}
                                    showBalances={true}
                                    membersBalances={membersBalances}
                                    unitDefinitions={unitDefinitions}
                                    day={selectedDateKey}
                                    only={listedMembers}
                                />
                            </div>
                        </div>
                    ) : null}
                </DialogContent>
            </Dialog>

            {/* Right content area */}
            <div className="w-full min-w-0 md:flex-1 px-1 py-3 lg:p-4 flex flex-col h-full min-h-0 space-y-4">
                {viewScope==='daily' && pageMode==='chores' && <CheckingOffStrip>
                    {currentUser && <Button variant="outline" size="sm" onClick={()=>setSelectedMember(selectedMember==='All'?currentUser.id:'All')}>{selectedMember==='All' ? 'My chores' : 'Family'}</Button>}
                </CheckingOffStrip>}
                {isParent && pageMode === 'chores' && viewScope === 'daily' && <NobodyToday chores={chores} day={selectedDateKey} today={todayDateKey} />}
                {pageMode === 'chores' && viewScope === 'daily' && (
                    <SkippedToday key={`skipped:${selectedDateKey}`} chores={chores} completions={completions} family={familyMembers} day={selectedDateKey} today={todayDateKey} memberId={selectedMember} />
                )}
                {isParent && pageMode==='chores' && viewScope==='daily' && selectedMember==='All' &&
                    <FamilyReview key={selectedDateKey} day={selectedDateKey} chores={chores} completions={completions} family={familyMembers}/>}
                {undo && <div role="status" className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
                    Recorded for {familyMembers.find(m=>m.id===undo.memberId)?.name} · {chores.find(c=>c.id===undo.choreId)?.title}
                    <Button size="sm" variant="outline" onClick={async()=>{
                        const { id, at, by, ...entry } = undo;
                        try {
                            const chore = chores.find(c=>c.id===entry.choreId);
                            const who = await whoChecksOff({ title: chore?.title ?? 'This chore', ownerId: chore?.isUpForGrabs ? null : entry.memberId });
                            if (!who) return;
                            setUndo(null);
                            // Someone else picked since then takes it back as they would any other checkoff.
                            await reopenChore({...entry, markedBy:who.id, ...(who.id===by && {undo:{id,at}})});
                        }
                        catch(err) { toast({title:'Could not undo', description: err instanceof Error ? err.message : 'Check the latest entry.', variant:'destructive'}); }
                    }}>Undo</Button>
                </div>}
                {paidDay?.day === selectedDateKey && (
                    <div role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
                        {paidDay.outcome === 'paid'
                            ? `${dayName(selectedDateKey, 'full', { today: todayDateKey })} is already paid. This will show as a correction at the next payday.`
                            : `The allowance for ${dayName(selectedDateKey, 'full', { today: todayDateKey })} was skipped. This will only be paid if a parent opens that period again.`}
                    </div>
                )}
                {/* +++ UPDATED LAYOUT: Top Bar Container +++ */}
                <div className="flex items-center justify-between gap-2 md:gap-4 flex-shrink-0 flex-wrap">
                    {/* 1. Header Title & Add Chore Button Column */}
                    <div className="flex items-center gap-3">
                        {/* Mobile Menu Button */}
                        {viewScope === 'daily' ? (
                            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Family and pages" onClick={() => setIsMobileMenuOpen(true)}>
                                <Menu className="h-5 w-5" />
                            </Button>
                        ) : null}

                        <div className="flex flex-col gap-2">
                            <h2 className="text-lg md:text-xl font-bold leading-tight">{pageHeading}</h2>
                            {pageSubheading ? <p className="text-sm text-muted-foreground">{pageSubheading}</p> : null}

                            <div className="flex flex-wrap items-center gap-2">
                                <Dialog
                                    open={isDetailedChoreModalOpen}
                                    onOpenChange={(open) => {
                                        setIsDetailedChoreModalOpen(open);
                                        if (open) setTemplate(null);
                                    }}
                                >
                                    {/* +++ Use RestrictedButton Trigger Logic +++ */}
                                    {canAddChore ? (
                                        <DialogTrigger asChild>
                                            <Button variant="default" size="sm">
                                                <PlusCircle className="mr-2 h-4 w-4" /> Add Chore
                                            </Button>
                                        </DialogTrigger>
                                    ) : null}
                                    <DialogContent className="sm:max-w-[500px]">
                                        {' '}
                                        {/* Adjust width as needed */}
                                        <DialogHeader>
                                            <DialogTitle>{template ? `New chore from ${template.title}` : 'Add New Chore'}</DialogTitle>
                                        </DialogHeader>
                                        
                                        <DetailedChoreForm
                                            familyMembers={familyMembers}
                                            onAdd={(chore) => void addChore(chore)}
                                            template={template}
                                            initialDate={selectedDate} // Pass the selected date
                                            unitDefinitions={unitDefinitions} // Pass definitions
                                            availableChoreAnchors={chores}
                                            completions={completions}
                                            scheduleSettings={scheduleSettings}
                                            routineMarkerStatuses={routineMarkerStatuses}
                                            countdownSettings={countdownSettings}
                                        />
                                    </DialogContent>
                                </Dialog>

                                {isParent && pageMode === 'chores' && viewScope === 'daily' ? (
                                    <NotToday chores={chores} completions={completions} routines={routines} family={familyMembers} day={selectedDateKey} today={todayDateKey} />
                                ) : null}
                                {pageMode === 'chores' && viewScope === 'daily' ? (
                                    <Link href="/chores/all">
                                        <Button variant="outline" size="sm">
                                            View all chores
                                        </Button>
                                    </Link>
                                ) : null}

                                {pageMode === 'chores' && viewScope === 'all' ? (
                                    <>
                                        <div className="flex rounded-lg border border-slate-200 p-0.5">
                                            <button
                                                type="button"
                                                onClick={() => setAllChoresSubView('inventory')}
                                                className={cn(
                                                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all',
                                                    allChoresSubView === 'inventory'
                                                        ? 'bg-slate-900 text-white shadow-sm'
                                                        : 'text-slate-500 hover:text-slate-700',
                                                )}
                                            >
                                                <LayoutList className="h-3.5 w-3.5" />
                                                List
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setAllChoresSubView('sequence')}
                                                className={cn(
                                                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all',
                                                    allChoresSubView === 'sequence'
                                                        ? 'bg-slate-900 text-white shadow-sm'
                                                        : 'text-slate-500 hover:text-slate-700',
                                                )}
                                            >
                                                <GitBranch className="h-3.5 w-3.5" />
                                                Sequence
                                            </button>
                                        </div>
                                        <Link href="/chores">
                                            <Button variant="outline" size="sm">
                                                Back to day view
                                            </Button>
                                        </Link>
                                    </>
                                ) : null}

                                {pageMode === 'tasks' ? (
                                    <Link href={`/my-tasks${selectedMember !== 'All' ? `?member=${selectedMember}` : ''}`}>
                                        <Button variant="outline" size="sm">
                                            <ListTodo className="mr-2 h-4 w-4" /> My Task Series
                                        </Button>
                                    </Link>
                                ) : null}

                                {pageMode === 'tasks' && isParent ? (
                                    <>
                                        <Link href="/task-series">
                                            <Button variant="outline" size="sm">
                                                <ListTodo className="mr-2 h-4 w-4" /> Manage Series
                                            </Button>
                                        </Link>
                                        <Link href={tasksHistoryHref}>
                                            <Button variant="outline" size="sm">
                                                <ListTodo className="mr-2 h-4 w-4" /> View History
                                            </Button>
                                        </Link>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </div>

                    {/* 2. DateCarousel (Centered and Flexible) */}
                    {/* Desktop: Visible / Mobile: Controlled by toggle, below the row that steps through the days */}
                    {viewScope === 'daily' ? (
                        <div
                            id="day-strip"
                            className={cn(
                                'order-last w-full min-w-0 justify-center md:order-none md:flex md:w-auto md:flex-grow',
                                isMobileDateVisible ? 'flex' : 'hidden'
                            )}
                        >
                            <DateCarousel day={selectedDateKey} today={todayDateKey} onSelect={chooseDay} />
                        </div>
                    ) : (
                        <div className="hidden md:block flex-grow" />
                    )}

                    {/* 3. Settings & Mobile Calendar Toggle (Right side) */}
                    <div className={cn('flex items-center gap-2 md:w-auto md:flex-shrink-0', viewScope === 'daily' && 'w-full')}>
                        {/* Mobile: the day before and after, always at hand */}
                        {viewScope === 'daily' ? (
                            <>
                                <div className="flex min-w-0 flex-1 items-center gap-1 md:hidden">
                                    <Button variant="outline" size="icon" className="shrink-0" aria-label="Previous day" onClick={() => chooseDay(addDays(selectedDateKey, -1))}>
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <span aria-live="polite" data-testid="shown-day" className="min-w-0 flex-1 text-center text-sm font-semibold">
                                        {dayName(selectedDateKey, 'short', { today: todayDateKey })}
                                    </span>
                                    <Button variant="outline" size="icon" className="shrink-0" aria-label="Next day" onClick={() => chooseDay(addDays(selectedDateKey, 1))}>
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </div>

                                {/* Mobile Date Toggle */}
                                <Button
                                    variant={isMobileDateVisible ? 'secondary' : 'outline'}
                                    size="icon"
                                    className="shrink-0 md:hidden"
                                    aria-label="Choose a day"
                                    aria-expanded={isMobileDateVisible}
                                    aria-controls="day-strip"
                                    onClick={() => setIsMobileDateVisible(!isMobileDateVisible)}
                                >
                                    <CalendarIcon className="h-4 w-4" />
                                </Button>

                                <Popover>
                                    <PopoverTrigger asChild>
                                        <Button variant="outline" size="icon" className="shrink-0" aria-label="View options">
                                            <SlidersHorizontal className="h-4 w-4" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-60" align="end">
                                        <div className="grid gap-4">
                                            <div className="space-y-2">
                                                <h4 className="font-medium leading-none">View Options</h4>
                                                <p className="text-sm text-muted-foreground">Customize your chore list view.</p>
                                            </div>
                                            <div className="grid gap-2">
                                                <div className="flex items-center justify-between">
                                                    <Label htmlFor="show-descriptions">Chore Descriptions</Label>
                                                    <Switch
                                                        id="show-descriptions"
                                                        checked={showChoreDescriptions}
                                                        onCheckedChange={(val) => toggleViewSetting('viewShowChoreDescriptions', val)}
                                                        disabled={!loggedInMember}
                                                    />
                                                </div>
                                                <div className="flex items-center justify-between">
                                                    <Label htmlFor="show-details">Show Task Details</Label>
                                                    <Switch
                                                        id="show-details"
                                                        checked={showTaskDetails}
                                                        onCheckedChange={(val) => toggleViewSetting('viewShowTaskDetails', val)}
                                                        disabled={!loggedInMember}
                                                    />
                                                </div>
                                                {pageMode === 'chores' ? (
                                                    <div className="flex items-center justify-between gap-3">
                                                        <div>
                                                            <Label htmlFor="group-by-person">Group by person</Label>
                                                            <p className="text-xs text-muted-foreground">In the Family view, on this device</p>
                                                        </div>
                                                        <Switch id="group-by-person" checked={groupPeople} onCheckedChange={setGroupPeople} />
                                                    </div>
                                                ) : null}
                                            </div>
                                        </div>
                                    </PopoverContent>
                                </Popover>
                            </>
                        ) : null}
                    </div>
                </div>
                {/* Chores List Area */}
                {viewScope === 'all' && pageMode === 'chores' ? (
                    allChoresSubView === 'sequence' && countdownTimelines && sequencePeople.length > 0 ? (
                        <SequenceTimeline
                            className="shrink-0"
                            output={countdownTimelines}
                            people={sequencePeople}
                            familyMembers={sequenceFamilyMembers}
                            choresRaw={sequenceChoresRaw}
                            nowMs={nowMs}
                            onMarkDone={markSequenceChoreDone}
                            onReorder={handleSequenceReorder}
                        />
                    ) : allChoresSubView === 'sequence' ? (
                        <div className="flex h-40 items-center justify-center rounded-2xl border border-dashed border-slate-200 text-slate-400">
                            No timed chores with sequence data available for this date
                        </div>
                    ) : (
                        <AllChoresInventory
                            chores={chores}
                            completions={completions}
                            taskSeries={taskSeries}
                            familyMembers={familyMembers}
                            referenceDate={selectedDate}
                            updateChore={updateChore}
                            updateChoreSchedule={updateChoreSchedule}
                            duplicateChore={duplicateChore}
                            unitDefinitions={unitDefinitions}
                            canEditChores={isParent}
                            allChores={chores}
                            scheduleSettings={scheduleSettings}
                        />
                    )
                ) : viewMode === 'list' ? (
                    <div className="flex flex-col gap-4 grow min-h-0">
                        {' '}
                        {/* grow min-h-0 */}
                        {/* Engine warnings */}
                        {countdownTimelines && (() => {
                            const warnings: Array<{ key: string; memberName: string; message: string; severity: string }> = [];
                            for (const [pid, tl] of Object.entries(countdownTimelines.timelines)) {
                                const t = tl as PersonCountdownTimeline;
                                for (const w of t.warnings) {
                                    const member = familyMembers.find((m) => m.id === pid);
                                    warnings.push({ key: `${pid}:${w.message}`, memberName: member?.name || 'Unknown', message: w.message, severity: w.severity });
                                }
                            }
                            if (warnings.length === 0) return null;
                            return (
                                <div className="space-y-1.5">
                                    {warnings.map(w => (
                                        <div key={w.key} className={cn(
                                            'rounded-lg border px-3 py-1.5 text-xs flex items-center gap-2',
                                            w.severity === 'error' ? 'border-red-200 bg-red-50 text-red-700' :
                                            w.severity === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-700' :
                                            'border-blue-200 bg-blue-50 text-blue-700',
                                        )}>
                                            <span className="font-medium">{w.memberName}:</span> {w.message}
                                        </div>
                                    ))}
                                </div>
                            );
                        })()}
                        <RoutineDayRows
                            routines={routineRows}
                            day={selectedDateKey}
                            arrivedAt={arrivedAt}
                            pointerOf={(choreId) => {
                                const chore = chores.find(({ id }) => id === choreId);
                                return chore ? pointerToChore(chore, selectedDateKey) : null;
                            }}
                            canRun={selectedDateKey === todayDateKey}
                            showMembers={selectedMember === 'All'}
                            // Today is anyone's to check off; another day's steps are a parent's to backfill.
                            onToggleStep={
                                isParent || selectedDateKey >= todayDateKey
                                    ? (choreId, memberId) => void toggleChoreDone(choreId, memberId)
                                    : undefined
                            }
                        />
                        {/* Removed simple Add Chore form */}
                        <div className="flex flex-col gap-6 grow min-h-0">
                            {' '}
                            {/* grow min-h-0 */}
                            <ChoreList
                                chores={filteredChores}
                                completions={completions}
                                taskSeries={taskSeries}
                                familyMembers={familyMembers}
                                selectedMember={selectedMember}
                                selectedDate={selectedDate} // Pass selectedDate
                                toggleChoreDone={toggleChoreDone}
                                toggleChoreNotDone={toggleChoreNotDone}
                                updateChore={updateChore}
                                updateChoreSchedule={updateChoreSchedule}
                                duplicateChore={duplicateChore}
                                deleteChore={deleteChore}
                                // Pass props needed for DetailedChoreForm within ChoreList's Dialog
                                unitDefinitions={unitDefinitions}
                                onEditTaskSeries={(seriesId: string) => setEditingTaskSeriesId(seriesId)}
                                // +++ NEW PROPS +++
                                currentUser={currentUser}
                                marker={selectedDateKey === todayDateKey ? marker : null}
                                whoChecksOff={whoChecksOff}
                                canEditChores={isParent} // Only parents can edit/delete
                                showChoreDescriptions={showChoreDescriptions}
                                showTaskDetails={showTaskDetails}
                                pageMode={pageMode}
                                focusedChoreId={focusedChoreId}
                                arrivedAt={arrivedAt}
                                gradeTypes={gradeTypes}
                                routineMarkerStatuses={routineMarkerStatuses}
                                selectedDateKey={selectedDateKey}
                                todayDateKey={todayDateKey}
                                onRoutineMarkerStart={(markerKey: string) => markRoutineMarkerStarted(markerKey)}
                                onRoutineMarkerComplete={(markerKey: string) => markRoutineMarkerFinished(markerKey)}
                                onRoutineMarkerClear={clearRoutineMarkerStatus}
                                allChores={chores}
                                scheduleSettings={scheduleSettings}
                                countdownTimelines={countdownTimelines}
                                countdownSettings={countdownSettings}
                                groupPeople={groupPeople}
                                onRecorded={(chore, memberIds) => void noticePaidDay(chore, memberIds)}
                            />
                            {/* Optional: Add back allowance balance display if needed */}
                            {/* {selectedMember !== 'All' && ( ... allowance display ... )} */}
                        </div>
                    </div>
                ) : (
                    <div className="flex-grow">Calendar View (Not implemented)</div>
                )}
            </div>

            {/* Task Series Editor Modal */}
            <Dialog open={!!editingTaskSeriesId} onOpenChange={(open) => !open && setEditingTaskSeriesId(null)}>
                <DialogContent className="w-[90vw] max-w-[1400px] h-[85vh] overflow-y-auto p-0">
                    {editingTaskSeriesId && (
                        <TaskSeriesEditor
                            initialSeriesId={editingTaskSeriesId}
                            onClose={() => setEditingTaskSeriesId(null)}
                            className="w-full max-w-none" // <--- FIX: Force full width inside modal
                        />
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}

// Removed AddChoreForm (using DetailedChoreForm in Dialog)
// Removed CalendarView placeholder

export default ChoresTracker;
