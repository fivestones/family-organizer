import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import { AttachmentCollection } from '@/components/attachments/AttachmentCollection';
import { AttachmentThumbnailRow } from '@/components/attachments/AttachmentThumbnail';
import { SanitizedRichText } from '@/components/responses/SanitizedRichText';
import { useCheckingOff, WHO_IS_CHECKING_OFF } from '@/components/sync/auth/CheckingOff';
import { Names } from '@/components/sync/auth/Names';
import { useSession } from '@/components/sync/session';
import { Button } from '@/components/ui/button';
import { uploadSingleFileToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';
import { cn } from '@/lib/utils';
import {
    dayName,
    isActionableTask,
    isDay,
    latestUpdate,
    momentName,
    nonDraftUpdates,
    taskStatusLabel as getTaskStatusLabel,
    type GradeType,
    type Task,
    type TaskGradeInput,
    type TaskResponseValueInput,
    type TaskRestoreTiming,
    type TaskWorkflowState,
} from '@/lib/data';
import { TaskUpdatePanel, type TaskUpdatePanelSubmission } from './TaskUpdatePanel';
import { UpdateHistory } from './UpdateHistory';

// Everything about one task: what it asks for, where it stands, what has happened, and the form that changes it. It is
// drawn in the checklist's dialog, beside a chat, and on a child's page of a series.

export interface TaskChecklistUpdateInput {
    nextState: TaskWorkflowState;
    note?: string;
    files?: File[];
    restoreTiming?: TaskRestoreTiming | null;
    responseFieldValues?: TaskResponseValueInput[];
    grade?: TaskGradeInput | null;
    replyToUpdateId?: string | null;
}

/** Answers `false` when the update was not saved. */
export type SaveTaskUpdate = (taskId: string, input: TaskChecklistUpdateInput) => Promise<boolean | void> | boolean | void;

/** Where a task was opened from, for its heading. */
export interface TaskDetailContext {
    choreTitle?: string;
    seriesName?: string;
    ownerName?: string;
    selectedDateLabel?: string;
}

export const statusToneClassName: Record<TaskWorkflowState, string> = {
    not_started: 'bg-slate-100 text-slate-700 border-slate-200',
    in_progress: 'bg-amber-100 text-amber-800 border-amber-200',
    blocked: 'bg-rose-100 text-rose-700 border-rose-200',
    skipped: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    needs_review: 'bg-violet-100 text-violet-700 border-violet-200',
    done: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

const formatDateKeyLabel = (value: string | null | undefined) => (value && isDay(value) ? dayName(value, 'short') : value || null);
const fieldLabelOf = (task: Task, fieldId: string) => task.responseFields.find((field) => field.id === fieldId)?.label || '';
const inWords = (count: number) => `${count} update${count === 1 ? '' : 's'}`;

/** What a file input of a task's answers is sent to. */
export const uploadResponseFile = (_fieldId: string, file: File) => uploadSingleFileToS3(file, 'task-response', sessionToken);

const getTaskLineage = (task: Task, allTasks: readonly Task[]) => {
    const lineage: Task[] = [];
    let parentId = task.parentId;
    let depth = 0;

    while (parentId && depth < 10) {
        const parent = allTasks.find((candidate) => candidate.id === parentId);
        if (!parent) break;
        lineage.unshift(parent);
        parentId = parent.parentId;
        depth += 1;
    }

    return lineage;
};

/** Where a task is among the others: which of how many, and in what. */
export const getTaskContextMeta = (task: Task, allTasks: readonly Task[]) => {
    const lineage = getTaskLineage(task, allTasks);
    const immediateParent = lineage[lineage.length - 1] || null;
    let subtitle: string | null = null;

    if (immediateParent) {
        const siblings = allTasks
            .filter((candidate) => candidate.parentId === immediateParent.id && !candidate.isDayBreak)
            .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0));
        const index = siblings.findIndex((candidate) => candidate.id === task.id) + 1;
        if (index > 0) {
            subtitle = `Task ${index} of ${siblings.length}`;
        }
    }

    return {
        subtitle,
        immediateParentLabel: immediateParent?.title || '',
        breadcrumbLabel: lineage.map((candidate) => candidate.title).join(' / '),
    };
};

/** The top of a task: its name, what it belongs to and where it stands. */
export function TaskDetailsHeading({ task, allTasks, detailContext, Title = 'h2' }: { task: Task; allTasks: readonly Task[]; detailContext?: TaskDetailContext; Title?: React.ElementType }) {
    const meta = getTaskContextMeta(task, allTasks);
    const historyCount = inWords(nonDraftUpdates(task).length);
    return (
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Task Details</div>
                <div className="space-y-2">
                    <Title className="text-2xl leading-tight text-slate-900">{task.title}</Title>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                        {detailContext?.choreTitle ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">Chore: {detailContext.choreTitle}</span>
                        ) : null}
                        {detailContext?.seriesName ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">Series: {detailContext.seriesName}</span>
                        ) : null}
                        {detailContext?.ownerName ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">Owner: {detailContext.ownerName}</span>
                        ) : null}
                        {detailContext?.selectedDateLabel ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">For {detailContext.selectedDateLabel}</span>
                        ) : null}
                        {meta.subtitle ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">{meta.subtitle}</span>
                        ) : null}
                        {meta.breadcrumbLabel ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1">In {meta.breadcrumbLabel}</span>
                        ) : null}
                    </div>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 xl:max-w-[320px] xl:justify-end">
                <span className={cn('rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em]', statusToneClassName[task.workflowState])}>
                    {getTaskStatusLabel(task.workflowState)}
                </span>
                <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600">
                    {historyCount}
                </span>
                {task.attachments.length > 0 ? (
                    <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600">
                        {task.attachments.length} file{task.attachments.length === 1 ? '' : 's'}
                    </span>
                ) : null}
            </div>
        </div>
    );
}

interface Props {
    task: Task;
    allTasks: Task[];
    onTaskUpdate?: SaveTaskUpdate;
    canWriteTaskProgress?: boolean;
    /** Asks who is doing a task when nobody is known to be. Answers whether someone is now. */
    onRequireTaskAuth?: (task: Task) => Promise<boolean>;
    /** Whether a name is enough to update a task, so the names are offered. Otherwise someone has to log in. */
    asksWho?: boolean;
    familyMemberNamesById?: Record<string, string>;
    isReadOnly?: boolean;
    /** The logged-in family member's ID. What is typed is theirs: with someone else here, the form starts again. */
    currentMemberId?: string | null;
    isParentReviewer?: boolean;
    gradeTypes?: readonly GradeType[];
    detailContext?: TaskDetailContext;
    /** Set when it was opened to bring the task back to work. */
    startsRestoring?: TaskRestoreTiming | null;
    /** In a column of its own, however wide the window is. */
    isNarrow?: boolean;
    /** What to do once an update is saved. */
    onSaved?: () => void;
    onSaving?: (isSaving: boolean) => void;
}

/** Everything below the heading. Keyed by its task, so that what is typed about one never goes to another. */
export function TaskDetails({
    task,
    allTasks,
    onTaskUpdate,
    canWriteTaskProgress = true,
    onRequireTaskAuth,
    asksWho = false,
    familyMemberNamesById,
    isReadOnly = false,
    currentMemberId,
    isParentReviewer = false,
    gradeTypes,
    detailContext,
    startsRestoring = null,
    isNarrow = false,
    onSaved,
    onSaving,
}: Props) {
    const checkingOff = useCheckingOff();
    const { manager } = useSession();
    const [files, setFiles] = useState<File[]>([]);
    const [restoreTiming, setRestoreTiming] = useState<TaskRestoreTiming | null>(startsRestoring);

    const meta = useMemo(() => getTaskContextMeta(task, allTasks), [task, allTasks]);
    const isActionable = isActionableTask(task, allTasks);
    const canRestore = task.workflowState === 'blocked' || task.workflowState === 'skipped' || task.workflowState === 'needs_review';
    const latest = latestUpdate(task);
    const latestBy = latest?.actorId ? familyMemberNamesById?.[latest.actorId] ?? null : null;
    const latestAt = momentName(latest?.createdAt, 'short');
    const scheduledFor = formatDateKeyLabel(latest?.scheduledFor || task.completedOn);
    const deferredUntil = formatDateKeyLabel(task.deferredUntil);
    const completedOn = formatDateKeyLabel(task.completedOn);
    const stateLabel = getTaskStatusLabel(task.workflowState);
    const history = nonDraftUpdates(task);
    const historyCount = inWords(history.length);
    const hasReference = Boolean(task.notes?.trim()) || task.attachments.length > 0 || Boolean(task.specificTime);
    const whyNot = !isActionable
        ? 'This is a parent/header task. Update the child tasks below it instead.'
        : isReadOnly
          ? 'This date is read-only, so progress updates are disabled here.'
          : !canWriteTaskProgress
            ? asksWho
                ? 'Say who is doing this to save updates, notes, or evidence.'
                : 'Log in to save updates, notes, or evidence.'
            : !onTaskUpdate
              ? 'Task updates are unavailable in this view.'
              : null;

    useEffect(() => {
        if (!canRestore) setRestoreTiming(null);
    }, [canRestore]);

    const addFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
        const added = Array.from(event.target.files || []);
        setFiles((now) => [...now, ...added]);
        event.target.value = '';
    };

    const save = useCallback(
        async (submission: TaskUpdatePanelSubmission) => {
            onSaving?.(true);
            try {
                const saved = await onTaskUpdate?.(task.id, {
                    nextState: submission.nextState,
                    note: submission.note,
                    responseFieldValues: submission.responseFieldValues,
                    grade: submission.grade,
                    files,
                    restoreTiming,
                    replyToUpdateId: submission.replyToUpdateId,
                });
                if (saved === false) return false;
                setFiles([]);
                setRestoreTiming(null);
                onSaved?.();
                return undefined;
            } finally {
                onSaving?.(false);
            }
        },
        [files, onSaved, onSaving, onTaskUpdate, restoreTiming, task.id]
    );

    return (
        <>
            <div className={cn('grid gap-5', !isNarrow && 'xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]')}>
                <div className="space-y-5">
                    <section className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">Overview</h3>
                            {latestAt ? (
                                <span className="text-xs text-slate-500">Latest update {latestAt}</span>
                            ) : (
                                <span className="text-xs text-slate-500">No progress updates yet</span>
                            )}
                        </div>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Current State</div>
                                <div className="mt-2 text-sm font-medium text-slate-900">{stateLabel}</div>
                                {latestBy ? <div className="mt-1 text-xs text-slate-500">Latest by {latestBy}</div> : null}
                            </div>
                            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Schedule</div>
                                <div className="mt-2 text-sm font-medium text-slate-900">
                                    {scheduledFor || detailContext?.selectedDateLabel || 'Active now'}
                                </div>
                                {deferredUntil ? (
                                    <div className="mt-1 text-xs text-slate-500">Deferred until {deferredUntil}</div>
                                ) : completedOn ? (
                                    <div className="mt-1 text-xs text-slate-500">Completed on {completedOn}</div>
                                ) : null}
                            </div>
                            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Timing</div>
                                <div className="mt-2 text-sm font-medium text-slate-900">{task.specificTime || 'No specific time'}</div>
                                {task.overrideWorkAhead ? (
                                    <div className="mt-1 text-xs text-slate-500">Work-ahead override enabled</div>
                                ) : null}
                            </div>
                            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Structure</div>
                                <div className="mt-2 text-sm font-medium text-slate-900">
                                    {meta.breadcrumbLabel ? `In ${meta.breadcrumbLabel}` : 'Top-level task'}
                                </div>
                                {meta.subtitle ? <div className="mt-1 text-xs text-slate-500">{meta.subtitle}</div> : null}
                            </div>
                        </div>
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">Reference Details</h3>
                            <span className="text-xs text-slate-500">
                                {hasReference ? 'Instructions and supporting files' : 'No saved instructions yet'}
                            </span>
                        </div>
                        {hasReference ? (
                            <div className="mt-4 space-y-4">
                                {task.notes?.trim() ? (
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Notes</div>
                                        <div className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-sm text-slate-700">
                                            {task.notes}
                                        </div>
                                    </div>
                                ) : null}
                                {task.attachments.length > 0 ? (
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Attachments</div>
                                        <div className="mt-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                                            <AttachmentCollection attachments={task.attachments} variant="compact" />
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        ) : (
                            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-sm text-slate-500">
                                This task does not have saved notes or reference files yet.
                            </div>
                        )}
                    </section>

                    {latest ? (
                        <section className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-semibold text-slate-900">Latest Activity</h3>
                                <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                                    {latestBy ? <span>by {latestBy}</span> : null}
                                    {latestAt ? <span>{latestAt}</span> : null}
                                </div>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                <span
                                    className={cn(
                                        'rounded-full border px-2 py-0.5 font-semibold',
                                        statusToneClassName[task.workflowState]
                                    )}
                                >
                                    {getTaskStatusLabel(task.workflowState)}
                                </span>
                            </div>
                            {latest.note ? (
                                <div className="mt-3 whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-sm text-slate-700">
                                    {latest.note}
                                </div>
                            ) : null}
                            {/* Response field values from the latest update */}
                            {latest.responseValues && latest.responseValues.length > 0 && (
                                <div className="mt-3 space-y-1.5">
                                    {latest.responseValues.map((rfv, i) => {
                                        const fieldLabel = fieldLabelOf(task, rfv.fieldId);
                                        const isGenericLabel = fieldLabel.toLowerCase().replace(/[\s_-]+/g, '') === 'richtext';
                                        return (
                                            <div key={rfv.id || i} className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                                                {fieldLabel && !isGenericLabel ? (
                                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{fieldLabel}</div>
                                                ) : null}
                                                {rfv.richTextContent && rfv.richTextContent !== '<p></p>' ? (
                                                    <SanitizedRichText
                                                        className="prose prose-sm mt-1 max-w-none text-sm text-slate-700"
                                                        html={rfv.richTextContent}
                                                    />
                                                ) : null}
                                                {rfv.fileUrl ? (
                                                    <div className="mt-1.5">
                                                        <AttachmentCollection
                                                            attachments={[{
                                                                id: rfv.id || `rfv-${i}`,
                                                                name: rfv.fileName || 'File',
                                                                type: rfv.fileType || '',
                                                                url: rfv.fileUrl,
                                                            }]}
                                                            variant="compact"
                                                        />
                                                    </div>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {latest.attachments?.length ? (
                                <div className="mt-3">
                                    <AttachmentThumbnailRow
                                        attachments={latest.attachments.map((a) => ({
                                            id: a.id || '',
                                            name: a.name || '',
                                            type: a.type || '',
                                            url: a.url || '',
                                            thumbnailUrl: a.thumbnailUrl || null,
                                            durationSec: a.durationSec || null,
                                            waveformPeaks: a.waveformPeaks || null,
                                        }))}
                                        size={44}
                                    />
                                </div>
                            ) : null}
                        </section>
                    ) : null}
                </div>

                <div className={cn('space-y-5', !isNarrow && 'xl:sticky xl:top-0')}>
                    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900">Update</h3>
                                <p className="mt-1 text-xs text-slate-500">
                                    {task.responseFields?.length
                                        ? 'Respond, set status, and add notes in one step.'
                                        : 'Capture progress, blockers, or review notes.'}
                                </p>
                            </div>
                        </div>

                        {whyNot ? (
                            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-sm text-slate-600">
                                <p>{whyNot}</p>
                                {!canWriteTaskProgress && !isReadOnly && isActionable ? (
                                    asksWho ? (
                                        // In place, not in a popover: a tap outside the dialog this may be in closes it.
                                        <div className="mt-3">
                                            <Names label={WHO_IS_CHECKING_OFF} members={checkingOff.members} names={checkingOff.names} picked={null} onPick={(member) => manager.pick(member.id)} />
                                        </div>
                                    ) : (
                                        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void onRequireTaskAuth?.(task)}>
                                            Log in to update
                                        </Button>
                                    )
                                ) : null}
                            </div>
                        ) : (
                            <div className="mt-4">
                                <TaskUpdatePanel
                                    key={currentMemberId}
                                    task={task}
                                    variant="full"
                                    canEdit={canWriteTaskProgress}
                                    disabled={isReadOnly}
                                    isParentReviewer={isParentReviewer}
                                    ownerName={detailContext?.ownerName}
                                    gradeTypes={gradeTypes}
                                    onFileUpload={uploadResponseFile}
                                    onSubmit={save}
                                >
                                    {/* Restore With Context — shown inside the panel for blocked/skipped/needs_review tasks */}
                                    {canRestore && task.lastActiveState ? (
                                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                                            <div className="text-sm font-medium text-amber-900">Restore With Context</div>
                                            <p className="mt-1 text-xs text-amber-800">
                                                Bring this task back to active work and include notes or files as part of the restore event.
                                            </p>
                                            <div className="mt-3 flex flex-wrap gap-2">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => setRestoreTiming('now')}
                                                >
                                                    Restore now
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => setRestoreTiming('next_scheduled')}
                                                >
                                                    Restore next scheduled day
                                                </Button>
                                            </div>
                                            {restoreTiming ? (
                                                <div className="mt-3 space-y-2">
                                                    <label className="text-sm font-medium text-slate-700">Restore timing</label>
                                                    <select
                                                        value={restoreTiming}
                                                        onChange={(event) => setRestoreTiming(event.target.value as TaskRestoreTiming)}
                                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                                    >
                                                        <option value="now">Return now</option>
                                                        <option value="next_scheduled">Return on the next scheduled day</option>
                                                    </select>
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}

                                    {/* Evidence / file uploads */}
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-3">
                                            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Evidence</div>
                                            <label className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100">
                                                <Upload className="h-3.5 w-3.5" />
                                                Add files
                                                <input type="file" multiple className="hidden" onChange={addFiles} />
                                            </label>
                                        </div>
                                        {files.length > 0 ? (
                                            <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
                                                {files.map((file, index) => (
                                                    <div key={`${file.name}-${index}`} className="flex items-center justify-between gap-3 text-sm text-slate-700">
                                                        <span className="truncate">{file.name}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setFiles((now) => now.filter((_, each) => each !== index))}
                                                            className="text-xs font-medium text-rose-600"
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                                                Add photos, documents, voice notes, or video for this update.
                                            </div>
                                        )}
                                    </div>
                                </TaskUpdatePanel>
                            </div>
                        )}
                    </section>
                </div>
            </div>

            <section className="mt-5 rounded-2xl border border-slate-200 bg-white/90 shadow-sm">
                <div className="border-b border-slate-200 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-semibold text-slate-900">History</h3>
                            <p className="mt-1 text-xs text-slate-500">Every saved task update, restore, note, and evidence file appears here.</p>
                        </div>
                        <span className="text-xs text-slate-500">{historyCount}</span>
                    </div>
                </div>
                <div className="max-h-[320px] space-y-3 overflow-y-auto p-4">
                    {history.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-500">
                            No progress updates yet.
                        </div>
                    ) : (
                        <UpdateHistory updates={task.updates || []} />
                    )}
                </div>
            </section>
        </>
    );
}
