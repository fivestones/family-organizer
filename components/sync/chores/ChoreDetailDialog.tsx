'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { recurrenceSummary, parseRecurrenceUiStateFromRrule } from '@/lib/recurrence';
import {
    assigneesOn,
    backOn,
    dayKey,
    dayName,
    isDone,
    isPulledForward,
    isTaskDone,
    memberPeriods,
    momentName,
    nextOccurrence as nextDueDate,
    pauseStatus,
    pointerToChore,
    seriesQueue,
    taskSeriesProgress,
    tasksForDate,
    timeOffOn,
    upForGrabsClaims,
    usePaydayVersions,
    useUnitDefinitions,
    type ChoreCompletion,
    type ChoreOnDay,
    type ChorePauseStatus,
    type DayNameLength,
    type FamilyMember,
    type SeriesWithTasks,
    type Task,
    type UnitDefinition,
} from '@/lib/data';
import { formatReward } from '@/lib/money';
import { cn } from '@/lib/utils';
import ChoreAssignmentPreviewSection from './ChoreAssignmentPreviewSection';
import TimeOff from './TimeOff';
import { useIsParent } from '../session';
import { DiscussThis } from '../things/DiscussThis';
import { useFamilyDay } from '../useFamilyDay';

interface ChoreDetailsProps {
    /** As it is on the day in view. */
    chore: ChoreOnDay;
    /** What has been done about it on the day in view. */
    completions: readonly ChoreCompletion[];
    /** The task series its turns bring up. */
    taskSeries: readonly SeriesWithTasks[];
    familyMembers: readonly FamilyMember[];
    selectedDate: Date;
    selectedMember: string;
}

interface ChoreDetailDialogProps extends Omit<ChoreDetailsProps, 'chore'> {
    chore: ChoreOnDay | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onEdit?: () => void;
    /** Starts a new chore from this one. */
    onDuplicate?: () => void;
    /** Whether it was opened as one day's chore, and not as the chore it is every time. */
    isOnDay?: boolean;
}

type TaskSeriesDetail = {
    id: string;
    name: string;
    ownerName: string | null;
    scheduledTasks: Task[];
    progress: number | null;
};

function getDateOnlyToken(value?: string | Date | null): string {
    if (!value) return '';
    if (value instanceof Date) {
        return value.toISOString().slice(0, 10);
    }

    const rawValue = String(value || '').trim();
    const hyphenMatch = rawValue.match(/^(\d{4}-\d{2}-\d{2})/);
    if (hyphenMatch) return hyphenMatch[1];

    const parsed = new Date(rawValue);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toISOString().slice(0, 10);
}

/** Short in a row, and spelled out in a sentence. */
function formatDateLabel(value: string | Date | null | undefined, length: DayNameLength = 'short'): string {
    const token = getDateOnlyToken(value);
    return token ? dayName(token, length) : 'Unknown';
}

function describeScheduleStatus({ kind, pauseState, endsFrom }: ChorePauseStatus): string {
    if (kind === 'ended') return `Ended as of ${formatDateLabel(endsFrom)}`;
    if (kind === 'ends_later') return `Scheduled to end starting ${formatDateLabel(endsFrom)}`;
    if (kind === 'pause_over') return 'Previous pause window finished';
    if (!pauseState) return 'Active';
    const { pauseStartDate, resumeOnDate } = pauseState;
    if (kind === 'paused') return resumeOnDate ? `Paused until ${formatDateLabel(resumeOnDate)}` : `Paused since ${formatDateLabel(pauseStartDate)}`;
    return resumeOnDate ? `Scheduled pause from ${formatDateLabel(pauseStartDate)} to ${formatDateLabel(resumeOnDate)}` : `Scheduled pause beginning ${formatDateLabel(pauseStartDate)}`;
}

function getRecurrenceDetails(chore: ChoreOnDay) {
    const startDateToken = getDateOnlyToken(chore.startDate);
    if (!String(chore.rrule || '').trim()) {
        return {
            summary: 'Does not repeat',
            repeatEnd: 'One-time chore',
        };
    }

    try {
        const recurrenceState = parseRecurrenceUiStateFromRrule(String(chore.rrule || ''), startDateToken);
        let repeatEnd = 'Repeats forever';
        if (recurrenceState.repeatEndMode === 'until' && recurrenceState.repeatEndUntil) {
            repeatEnd = `Ends on ${formatDateLabel(recurrenceState.repeatEndUntil)}`;
        } else if (recurrenceState.repeatEndMode === 'count') {
            repeatEnd = `${recurrenceState.repeatEndCount} total occurrences`;
        }

        return {
            summary: recurrenceSummary(recurrenceState, startDateToken),
            repeatEnd,
        };
    } catch {
        return {
            summary: 'Custom repeat rule',
            repeatEnd: 'Advanced recurrence',
        };
    }
}

function describeRotation(chore: ChoreOnDay): string {
    if (chore.isUpForGrabs) return 'First-come, first-served';
    if (chore.rotationType && chore.rotationType !== 'none') {
        return `Rotates ${String(chore.rotationType).toLowerCase()}`;
    }
    if (chore.isJoint) return 'Joint chore';
    return 'Assigned directly';
}

function describeReward(chore: ChoreOnDay, units: readonly UnitDefinition[]): string {
    if (chore.isUpForGrabs && chore.rewardType === 'fixed' && chore.rewardAmount !== null && chore.rewardCurrency) {
        return formatReward(chore.rewardAmount, chore.rewardCurrency, units);
    }

    if (Number.isFinite(chore.weight)) {
        const weight = Number(chore.weight);
        if (weight === 0) return '0 XP (excluded from allowance)';
        if (weight < 0) return `${weight} XP (penalty)`;
        return `${weight} XP`;
    }

    return 'No reward configured';
}

function formatDuration(totalSecs: number): string {
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = totalSecs % 60;
    const parts: string[] = [];
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    if (s > 0) parts.push(`${s}s`);
    return parts.join(' ') || '0s';
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="rounded-xl border border-slate-200 bg-white/90 p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            <div className="mt-3">{children}</div>
        </section>
    );
}

function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 py-2 last:border-b-0 last:pb-0 first:pt-0">
            <div className="text-sm text-slate-500">{label}</div>
            <div className="max-w-[65%] text-right text-sm font-medium text-slate-900">{value}</div>
        </div>
    );
}

/** What there is to say about a chore on a day. */
export function useChoreDetails({ chore, completions, taskSeries, familyMembers, selectedDate, selectedMember }: ChoreDetailsProps) {
    const { today } = useFamilyDay();
    const { data: units } = useUnitDefinitions();
    const selectedDateKey = selectedDate.toISOString().slice(0, 10);

    const {data: versions} = usePaydayVersions();
    return useMemo(() => {
        const familyMemberNamesById = new Map((familyMembers || []).map((member) => [member.id, member.name || 'Unknown member']));
        const assignedMembersForDate = assigneesOn(chore, selectedDate).map((id) => ({ id, name: familyMemberNamesById.get(id) ?? null }));
        const choreCompletions = completions.filter((completion) => completion.choreId === chore.id);
        const beaten = upForGrabsClaims(choreCompletions, [chore]).supersededCompletionIds;
        const completionsForDate = choreCompletions.filter((completion) => !beaten.has(completion.id) && isDone(completion) && completion.dateDue === selectedDateKey);
        const claimedByMemberId = completionsForDate[0]?.completedBy || null;
        const claimedByName = claimedByMemberId ? familyMemberNamesById.get(claimedByMemberId) || 'Unknown member' : null;

        const completionStatuses = assignedMembersForDate.map((member) => {
            const completion = choreCompletions.find((entry) => entry.dateDue === selectedDateKey && entry.completedBy === member.id) || null;

            return {
                member,
                completion,
                isComplete: Boolean(completion && isDone(completion) && !beaten.has(completion.id)),
            };
        });

        const completedCount = completionStatuses.filter((entry) => entry.isComplete).length;
        let statusHeadline = 'Not completed yet';
        let statusDescription = 'No one has completed this chore for the selected date.';

        if (chore.isUpForGrabs && claimedByName) {
            statusHeadline = `Claimed by ${claimedByName}`;
            statusDescription = `${claimedByName} completed this first-come chore on ${formatDateLabel(selectedDate, 'full')}.`;
            if (chore.rewardType === 'fixed' && claimedByMemberId) {
                const period = memberPeriods(claimedByMemberId, versions, [], selectedDateKey, selectedDateKey)[0];
                statusDescription += ' ' + describeReward(chore, units) + (completionsForDate[0]?.allowanceAwarded ? ' · Settled' : period ? ' · Ready ' + formatDateLabel(period.payableOn) : ' · Payday not set');
            }
        } else if (completedCount > 0 && completionStatuses.length > 0 && completedCount === completionStatuses.length) {
            statusHeadline = 'Completed for everyone assigned';
            statusDescription = `${completedCount} of ${completionStatuses.length} assigned member${completionStatuses.length === 1 ? '' : 's'} finished it.`;
        } else if (completedCount > 0) {
            statusHeadline = 'Partially completed';
            statusDescription = `${completedCount} of ${completionStatuses.length} assigned member${completionStatuses.length === 1 ? '' : 's'} finished it.`;
        } else if (assignedMembersForDate.length > 0) {
            statusDescription = `${assignedMembersForDate.length} ${assignedMembersForDate.length === 1 ? 'member is' : 'members are'} assigned on this date.`;
        }

        const latestCompletions = choreCompletions
            .filter((completion) => isDone(completion))
            .sort((left, right) => {
                const leftTime = new Date(left.completedAt || `${left.dateDue || ''}T00:00:00Z`).getTime();
                const rightTime = new Date(right.completedAt || `${right.dateDue || ''}T00:00:00Z`).getTime();
                return rightTime - leftTime;
            })
            .slice(0, 3)
            .map((completion) => {
                const memberId = completion.completedBy || null;
                return {
                    id: completion.id || `${completion.dateDue || 'completion'}-${memberId || 'unknown'}`,
                    memberName: memberId ? familyMemberNamesById.get(memberId) || 'Unknown member' : 'Unknown member',
                    dateDue: completion.dateDue || '',
                    dateCompleted: completion.completedAt || null,
                    allowanceAwarded: completion.allowanceAwarded,
                };
            });

        const recurrenceDetails = getRecurrenceDetails(chore);
        const scheduleStatus = pauseStatus(chore, dayKey(selectedDate));
        const nextOccurrence = nextDueDate(chore, selectedDate, true);
        const exdateCount = chore.exdates.length + (chore.skips?.length ?? 0);

        const taskSeriesDetails = taskSeries
            .filter(({ series }) => series.choreId === chore.id)
            .map(({ series, tasks }) => {
                const ownerId = series.familyMemberId;
                if (selectedMember !== 'All' && ownerId && ownerId !== selectedMember) {
                    return null;
                }

                const isPulledToDay = selectedDateKey === today && isPulledForward(series, today);
                if (ownerId && !isPulledToDay && !assignedMembersForDate.some((member) => member.id === ownerId)) {
                    return null;
                }

                const scheduledTasks = tasksForDate(tasks, chore, selectedDate, seriesQueue(series, today));

                return {
                    id: series.id,
                    name: String(series.name || 'Task series'),
                    ownerName: ownerId ? familyMemberNamesById.get(ownerId) || null : null,
                    scheduledTasks,
                    progress: taskSeriesProgress(scheduledTasks, tasks),
                } satisfies TaskSeriesDetail;
            })
            .filter(Boolean) as TaskSeriesDetail[];

        return {
            assignedMembersForDate,
            completionStatuses,
            completedCount,
            statusHeadline,
            statusDescription,
            latestCompletions,
            recurrenceDetails,
            scheduleStatus,
            nextOccurrence,
            exdateCount,
            taskSeriesDetails,
            claimedByName,
            buildTasksHref: `/tasks?${new URLSearchParams({
                date: selectedDateKey,
                member: selectedMember,
                choreId: chore.id,
            }).toString()}#chore-${chore.id}`,
        };
    }, [versions, chore, completions, taskSeries, familyMembers, selectedDate, selectedDateKey, selectedMember, today, units]);
}

type ChoreInDetail = ReturnType<typeof useChoreDetails>;

/** How often it is due, and what is special about it. */
export function ChoreBadges({ chore, detail: detailState }: { chore: ChoreOnDay; detail: ChoreInDetail }) {
    return (
        <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{detailState.recurrenceDetails.summary}</Badge>
            {chore.estimatedDurationSecs != null && chore.estimatedDurationSecs > 0 ? (
                <Badge className="bg-violet-100 text-violet-800">{formatDuration(chore.estimatedDurationSecs)}</Badge>
            ) : null}
            {chore.isUpForGrabs ? <Badge className="bg-emerald-100 text-emerald-800">Up for Grabs</Badge> : null}
            {chore.isJoint ? <Badge className="bg-amber-100 text-amber-800">Joint</Badge> : null}
            {chore.rotationType && chore.rotationType !== 'none' ? (
                <Badge className="bg-sky-100 text-sky-800">Rotates {String(chore.rotationType).toLowerCase()}</Badge>
            ) : null}
            {detailState.scheduleStatus.kind === 'pauses_later' || detailState.scheduleStatus.kind === 'ends_later' ? (
                <Badge className="bg-orange-100 text-orange-800">{detailState.scheduleStatus.kind === 'ends_later' ? 'End scheduled' : 'Pause scheduled'}</Badge>
            ) : null}
            {detailState.scheduleStatus.kind === 'paused' ? (
                <Badge className="bg-orange-100 text-orange-800">Paused</Badge>
            ) : null}
            {detailState.scheduleStatus.kind === 'ended' ? <Badge className="bg-rose-100 text-rose-800">Ended</Badge> : null}
            {detailState.taskSeriesDetails.length > 0 ? (
                <Badge className="bg-indigo-100 text-indigo-800">{detailState.taskSeriesDetails.length} task series</Badge>
            ) : null}
        </div>
    );
}

interface ChoreFactsProps extends Omit<ChoreDetailsProps, 'taskSeries' | 'selectedMember'> {
    detail: ChoreInDetail;
    /** In one column, for beside a conversation. */
    isNarrow?: boolean;
    /** Leaves out what is about the day: how it stands, and who has done it. */
    isEveryTime?: boolean;
}

/** Everything about a chore, and how it stands on a day. */
export function ChoreFacts({ chore, completions, familyMembers, selectedDate, detail: detailState, isNarrow = false, isEveryTime = false }: ChoreFactsProps) {
    const { data: units } = useUnitDefinitions();
    const selectedDateKey = selectedDate.toISOString().slice(0, 10);
    const memberName = (id: string) => familyMembers.find((member) => member.id === id)?.name || 'Unknown member';
    const allAssigneeNames = chore.assigneeIds.map(memberName);
    // A rotation runs through its assignees in their order.
    const rotationOrder = chore.rotationType !== 'none' && !chore.isUpForGrabs ? chore.assigneeIds.map(memberName) : [];

    const away = chore.assigneeIds.flatMap((id) => {
        const off = timeOffOn(chore, id, selectedDateKey);
        const back = off && backOn(off, selectedDateKey);
        return off ? [back ? `${memberName(id)} until ${dayName(back, 'short', { today: selectedDateKey })}` : memberName(id)] : [];
    });

    return (
        <>
            {isEveryTime ? null : (
                <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 shadow-sm">
                    <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Selected Date</div>
                    <div className={cn('mt-2 flex flex-col gap-3', !isNarrow && 'md:flex-row md:items-end md:justify-between')}>
                        <div>
                            <div className="text-lg font-semibold text-slate-950">{detailState.statusHeadline}</div>
                            <p className="mt-1 text-sm text-slate-600">{detailState.statusDescription}</p>
                        </div>
                        <div className="text-sm text-slate-500">{formatDateLabel(selectedDate, 'full')}</div>
                    </div>
                    <div className={cn('mt-4 grid gap-3', isNarrow ? 'grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-4')}>
                        <div className="rounded-xl border border-white bg-white p-3">
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assigned today</div>
                            <div className="mt-2 text-sm font-medium text-slate-900">
                                {detailState.assignedMembersForDate.length > 0
                                    ? detailState.assignedMembersForDate.map((member) => member.name || 'Unknown member').join(', ')
                                    : 'No one assigned'}
                            </div>
                        </div>
                        <div className="rounded-xl border border-white bg-white p-3">
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Completion</div>
                            <div className="mt-2 text-sm font-medium text-slate-900">
                                {detailState.completedCount} / {Math.max(detailState.completionStatuses.length, detailState.assignedMembersForDate.length, 1)} complete
                            </div>
                        </div>
                        <div className="rounded-xl border border-white bg-white p-3">
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Next due</div>
                            <div className="mt-2 text-sm font-medium text-slate-900">
                                {detailState.nextOccurrence ? formatDateLabel(detailState.nextOccurrence) : 'No future occurrence'}
                            </div>
                        </div>
                        <div className="rounded-xl border border-white bg-white p-3">
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Reward</div>
                            <div className="mt-2 text-sm font-medium text-slate-900">{describeReward(chore, units)}</div>
                        </div>
                    </div>
                </section>
            )}

            <div className={cn('grid gap-4', !isNarrow && 'md:grid-cols-[1.25fr,0.95fr]')}>
                <div className="min-w-0 space-y-4">
                    {chore.description ? (
                        <Section title="Description">
                            <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{chore.description}</p>
                        </Section>
                    ) : null}

                    {isEveryTime ? null : (
                        <Section title="Completion Status">
                            <div className="space-y-3">
                                {detailState.completionStatuses.length > 0 ? (
                                    detailState.completionStatuses.map(({ member, completion, isComplete }) => (
                                        <div key={member.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="text-sm font-medium text-slate-900">{member.name || 'Unknown member'}</div>
                                                <Badge className={isComplete ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}>
                                                    {isComplete ? 'Done' : 'Not done'}
                                                </Badge>
                                            </div>
                                            {completion?.completedAt ? (
                                                <div className="mt-2 text-xs text-slate-500">Completed {momentName(completion.completedAt, 'short')}{completion.markedBy && <> · Recorded by {familyMembers.find(m => m.id === completion.markedBy)?.name || "another member"} for {member.name}</>}</div>
                                            ) : null}
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-sm text-slate-600">No assignees are active for this date.</p>
                                )}
                                {chore.isUpForGrabs && detailState.claimedByName ? (
                                    <p className="text-xs text-slate-500">
                                        This was claimed first by {detailState.claimedByName}. Other assignees are blocked once it is completed.
                                    </p>
                                ) : null}
                            </div>
                        </Section>
                    )}

                    {detailState.taskSeriesDetails.length > 0 ? (
                        <Section title="Task Series">
                            <div className="space-y-3">
                                {detailState.taskSeriesDetails.map((series) => {
                                    const completedTasks = series.scheduledTasks.filter((task) => isTaskDone(task)).length;
                                    return (
                                        <div key={series.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                                <div>
                                                    <div className="text-sm font-semibold text-slate-900">{series.name}</div>
                                                    <div className="mt-1 text-xs text-slate-500">
                                                        {series.ownerName ? `${series.ownerName}'s series` : 'Shared series'}
                                                    </div>
                                                </div>
                                                <div className="text-xs font-medium text-slate-600">
                                                    {series.progress != null
                                                        ? `${completedTasks}/${series.scheduledTasks.length} tasks done`
                                                        : series.scheduledTasks.length > 0
                                                          ? `${series.scheduledTasks.length} scheduled`
                                                          : 'No tasks scheduled'}
                                                </div>
                                            </div>

                                            {series.scheduledTasks.length > 0 ? (
                                                <div className="mt-3 space-y-2">
                                                    {series.scheduledTasks.map((task) => (
                                                        <div key={task.id} className="rounded-lg border border-white bg-white px-3 py-2">
                                                            <div className="flex items-start justify-between gap-3">
                                                                <div className="min-w-0 flex-1">
                                                                    <div className={`text-sm font-medium ${isTaskDone(task) ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                                                                        {task.title}
                                                                    </div>
                                                                    {(task.notes || (task.attachments || []).length > 0) && (
                                                                        <div className="mt-1 text-xs text-slate-500">
                                                                            {task.notes ? 'Has notes' : null}
                                                                            {task.notes && (task.attachments || []).length > 0 ? ' • ' : null}
                                                                            {(task.attachments || []).length > 0
                                                                                ? `${(task.attachments || []).length} attachment${
                                                                                      (task.attachments || []).length === 1 ? '' : 's'
                                                                                  }`
                                                                                : null}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <Badge className={isTaskDone(task) ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}>
                                                                    {isTaskDone(task) ? 'Done' : 'Open'}
                                                                </Badge>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="mt-3 text-sm text-slate-600">No scheduled tasks are active for this date.</p>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </Section>
                    ) : null}

                    <ChoreAssignmentPreviewSection
                        chore={chore}
                        completions={completions}
                        familyMembers={familyMembers}
                        anchorDate={selectedDate}
                        description="Scroll through the schedule to see assignments and completion status across past and future dates."
                    />

                    {!isEveryTime && detailState.latestCompletions.length > 0 ? (
                        <Section title="Recent Activity">
                            <div className="space-y-3">
                                {detailState.latestCompletions.map((completion) => (
                                    <div key={completion.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                        <div>
                                            <div className="text-sm font-medium text-slate-900">{completion.memberName}</div>
                                            <div className="mt-1 text-xs text-slate-500">
                                                Due {formatDateLabel(completion.dateDue)}
                                                {completion.dateCompleted ? ` • completed ${momentName(completion.dateCompleted, 'short')}` : ''}
                                            </div>
                                        </div>
                                        <Badge className={completion.allowanceAwarded ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700'}>
                                            {completion.allowanceAwarded ? 'Allowance awarded' : 'Pending allowance'}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        </Section>
                    ) : null}
                </div>

                <div className="space-y-4">
                    <Section title="Schedule">
                        {chore.estimatedDurationSecs != null && chore.estimatedDurationSecs > 0 ? (
                            <MetaRow label="Estimated duration" value={formatDuration(chore.estimatedDurationSecs)} />
                        ) : null}
                        <MetaRow label="Starts" value={formatDateLabel(chore.startDate)} />
                        <MetaRow label="Repeats" value={detailState.recurrenceDetails.summary} />
                        <MetaRow label="Repeat end" value={detailState.recurrenceDetails.repeatEnd} />
                        <MetaRow label="Schedule status" value={describeScheduleStatus(detailState.scheduleStatus)} />
                        <MetaRow label="Next occurrence" value={detailState.nextOccurrence ? formatDateLabel(detailState.nextOccurrence) : 'No future occurrence'} />
                        <MetaRow label="Skipped dates" value={detailState.exdateCount > 0 ? detailState.exdateCount : 'None'} />
                    </Section>

                    <Section title="Assignment">
                        <MetaRow label="All assignees" value={allAssigneeNames.length > 0 ? allAssigneeNames.join(', ') : 'None'} />
                        {isEveryTime ? null : (
                            <MetaRow
                                label="Today"
                                value={
                                    detailState.assignedMembersForDate.length > 0
                                        ? detailState.assignedMembersForDate.map((member) => member.name || 'Unknown member').join(', ')
                                        : 'None'
                                }
                            />
                        )}
                        <MetaRow label="Assignment mode" value={describeRotation(chore)} />
                        <MetaRow label="Joint work" value={chore.isJoint ? 'Yes' : 'No'} />
                        {rotationOrder.length > 0 ? <MetaRow label="Rotation order" value={rotationOrder.join(' -> ')} /> : null}
                        {away.length > 0 ? <MetaRow label="Away" value={away.join(', ')} /> : null}
                    </Section>

                    <Section title="Reward">
                        <MetaRow label="Display" value={describeReward(chore, units)} />
                        <MetaRow
                            label="Reward model"
                            value={chore.isUpForGrabs && chore.rewardType === 'fixed' ? 'Fixed allowance amount' : 'Weight based'}
                        />
                        <MetaRow
                            label="Weight notes"
                            value={
                                Number.isFinite(chore.weight)
                                    ? Number(chore.weight) === 0
                                        ? 'Zero-weight chores do not affect allowance.'
                                        : Number(chore.weight) < 0
                                          ? 'Negative weight works like a penalty.'
                                          : 'Positive weight contributes toward allowance and XP.'
                                    : 'No weight note'
                            }
                        />
                    </Section>
                </div>
            </div>
        </>
    );
}

export default function ChoreDetailDialog({ chore, ...props }: ChoreDetailDialogProps) {
    return chore ? <OpenChoreDetails chore={chore} {...props} /> : null;
}

function OpenChoreDetails({ open, onOpenChange, onEdit, onDuplicate, isOnDay = true, ...props }: ChoreDetailDialogProps & ChoreDetailsProps) {
    const { chore, selectedDate } = props;
    const isParent = useIsParent();
    const detailState = useChoreDetails(props);
    const selectedDateKey = selectedDate.toISOString().slice(0, 10);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[860px]">
                <DialogHeader className="pr-10">
                    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                        <div className="space-y-3">
                            <div>
                                <DialogTitle className="text-2xl font-semibold text-slate-950">{chore.title || 'Untitled chore'}</DialogTitle>
                                <DialogDescription className="mt-2 text-sm text-slate-600">
                                    {detailState.assignedMembersForDate.length > 0
                                        ? `Due on ${formatDateLabel(selectedDate, 'full')} for ${detailState.assignedMembersForDate
                                              .map((member) => member.name || 'Unknown member')
                                              .join(', ')}.`
                                        : `Viewing details for ${formatDateLabel(selectedDate, 'full')}.`}
                                </DialogDescription>
                            </div>
                            <ChoreBadges chore={chore} detail={detailState} />
                        </div>

                        <div className="flex shrink-0 flex-wrap gap-2">
                            {detailState.taskSeriesDetails.length > 0 ? (
                                <Link href={detailState.buildTasksHref}>
                                    <Button variant="outline">Open Tasks</Button>
                                </Link>
                            ) : null}
                            <DiscussThis pointer={pointerToChore(chore, isOnDay ? selectedDateKey : null)} size="default" />
                            <TimeOff day={selectedDateKey} choreId={chore.id}/>
                            {isParent && onDuplicate && <Button type="button" variant="outline" onClick={onDuplicate}>Duplicate</Button>}
                            {isParent && onEdit && <Button type="button" onClick={onEdit}>Edit Chore</Button>}
                        </div>
                    </div>
                </DialogHeader>

                <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
                    <ChoreFacts {...props} detail={detailState} />
                </div>
            </DialogContent>
        </Dialog>
    );
}
