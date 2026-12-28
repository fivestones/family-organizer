'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useCurrentMember } from '@/components/sync/session';
import { SeriesTasks } from '@/components/sync/tasks/SeriesTasks';
import { useSeries } from '@/components/sync/tasks/TaskView';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { placeOf } from '@/components/sync/things/places';
import { showThing } from '@/components/sync/things/store';
import { LATE } from '@/components/sync/Waiting';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { addressOf, isActionableTask, isTaskDone, pointerToSeries, pointerToTask, useFamilyMembers } from '@/lib/data';

/** A whole series to read, for whoever cannot edit it. Each task opens with everything about it. */
export function SeriesPage({ seriesId }: { seriesId: string }) {
    const me = useCurrentMember();
    const { data: members } = useFamilyMembers();
    const { entry, chore, isLoading } = useSeries(({ series }) => series.id === seriesId, [seriesId]);
    if (!entry) return <p className={`mx-auto max-w-3xl p-6 text-sm text-muted-foreground ${isLoading ? LATE : ''}`}>{isLoading ? 'Loading the series…' : 'This series is not here any more.'}</p>;

    const { series, tasks } = entry;
    const toDo = tasks.filter((task) => isActionableTask(task, tasks));
    const done = toDo.filter(isTaskDone).length;
    const owner = members.find(({ id }) => id === series.familyMemberId);
    return (
        <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
            <Button asChild variant="ghost" size="sm" className="-ml-3">
                <Link href={owner ? `/my-tasks?member=${owner.id}` : '/my-tasks'}>
                    <ArrowLeft className="mr-1 h-4 w-4" />
                    {!owner || owner.id === me?.id ? 'My Task Series' : `${owner.name}’s task series`}
                </Link>
            </Button>
            <header {...placeOf(addressOf('series', series.id))} className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-sky-50 p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="break-words text-2xl font-bold text-slate-900">{series.name || 'Untitled series'}</h1>
                        <p className="mt-1 text-sm text-slate-500">{[owner?.name, chore?.title].filter(Boolean).join(' · ')}</p>
                    </div>
                    <DiscussThis pointer={pointerToSeries(series)} />
                </div>
                {series.description ? <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{series.description}</p> : null}
                {toDo.length > 0 ? (
                    <div className="mt-4 space-y-1.5">
                        <div className="flex justify-between text-xs text-slate-500">
                            <span>Tasks</span>
                            <span className="tabular-nums">
                                {done}/{toDo.length}
                            </span>
                        </div>
                        <Progress value={(done / toDo.length) * 100} className="h-1.5" />
                    </div>
                ) : null}
            </header>
            <SeriesTasks tasks={tasks} onOpen={(task) => showThing(pointerToTask(task))} />
        </div>
    );
}
