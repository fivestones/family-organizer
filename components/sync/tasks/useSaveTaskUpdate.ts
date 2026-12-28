'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { newId, updateTaskProgress, type TaskProgressInput } from '@/lib/data';
import { uploadFilesToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';
import type { TaskChecklistUpdateInput } from './TaskDetails';

/** Which day an update to a task is for, whose it is, and what brings the task up. */
export type TaskUpdateContext = Pick<TaskProgressInput, 'day' | 'affectedMemberId' | 'seriesId' | 'choreId' | 'schedule' | 'referenceDate'>;

/** Saves what someone put in a task's form, with its files. Says so when it cannot, and answers whether it was saved. */
export function useSaveTaskUpdate() {
    const { toast } = useToast();
    return useCallback(
        async (taskId: string, input: TaskChecklistUpdateInput, context: TaskUpdateContext): Promise<boolean> => {
            try {
                const attachments = input.files?.length ? await uploadFilesToS3(input.files, newId, 'task-update', sessionToken) : [];
                await updateTaskProgress({
                    ...context,
                    taskId,
                    nextState: input.nextState,
                    note: input.note,
                    restoreTiming: input.restoreTiming || null,
                    attachments,
                    responseValues: input.responseFieldValues,
                    grade: input.grade,
                    replyToId: input.replyToUpdateId,
                });
                return true;
            } catch (error) {
                toast({ title: 'Task update failed', description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });
                return false;
            }
        },
        [toast]
    );
}
