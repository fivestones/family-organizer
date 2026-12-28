'use client';

import { Paperclip } from 'lucide-react';
import { DiscussedCount } from '@/components/sync/things/DiscussThis';
import { placeOf } from '@/components/sync/things/places';
import { addressOf, isActionableTask, pointerToTask, taskStatusLabel, type Task } from '@/lib/data';
import { cn } from '@/lib/utils';
import { statusToneClassName } from './TaskDetails';

/** A series' tasks in their order, to read and to open. Nothing about the series can be changed here. */
export function SeriesTasks({ tasks, onOpen }: { tasks: readonly Task[]; onOpen: (task: Task) => void }) {
    if (tasks.length === 0) return <p className="py-6 text-center text-sm text-slate-500">No tasks yet.</p>;
    return (
        <ol className="space-y-1.5">
            {tasks.map((task) => {
                const indent = { marginLeft: `${Math.min(task.indentationLevel, 4) * 18}px` };
                if (task.isDayBreak) return <li key={task.id} role="separator" className="!my-3 h-px bg-slate-200" />;
                if (!isActionableTask(task, tasks)) {
                    return (
                        <li key={task.id} {...placeOf(addressOf('task', task.id))} style={indent} className="flex items-center gap-2 px-1 pt-3">
                            <button type="button" onClick={() => onOpen(task)} className="min-w-0 truncate text-left text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-sky-700 hover:underline">
                                {task.title}
                            </button>
                            <DiscussedCount pointer={pointerToTask(task)} />
                        </li>
                    );
                }
                return (
                    <li key={task.id} {...placeOf(addressOf('task', task.id))} style={indent} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 pr-3 shadow-sm transition-colors hover:border-slate-300">
                        <button type="button" onClick={() => onOpen(task)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl py-2.5 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                            <span className={cn('min-w-0 break-words text-sm font-medium text-slate-900', task.workflowState === 'done' && 'text-slate-500 line-through')}>{task.title || 'Untitled task'}</span>
                            {task.attachments.length > 0 ? <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label={`${task.attachments.length} files`} /> : null}
                            {task.workflowState === 'not_started' ? null : (
                                <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', statusToneClassName[task.workflowState])}>{taskStatusLabel(task.workflowState)}</span>
                            )}
                        </button>
                        <DiscussedCount pointer={pointerToTask(task)} />
                    </li>
                );
            })}
        </ol>
    );
}
