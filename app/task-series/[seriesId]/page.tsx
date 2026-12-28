'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useIsParent } from '@/components/sync/session';
import { SeriesPage } from '@/components/sync/task-series/SeriesPage';
import TaskSeriesEditor from '@/components/sync/tasks/TaskSeriesEditor';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { pointerToSeries } from '@/lib/data';

/** A series: a parent edits it here, and everyone else reads it. */
export default function TaskSeriesDetailPage() {
    const params = useParams();
    const router = useRouter();
    const isParent = useIsParent();
    const seriesId = params?.seriesId as string | undefined;

    if (!seriesId) {
        return <div className="p-4 text-sm text-red-600">Missing series id.</div>;
    }
    if (!isParent) return <SeriesPage key={seriesId} seriesId={seriesId} />;

    return (
        <div className="space-y-4 p-4">
            <div className="flex justify-end">
                <DiscussThis pointer={pointerToSeries({ id: seriesId, name: null })} />
            </div>
            <TaskSeriesEditor initialSeriesId={seriesId} onClose={() => router.push('/task-series')} />
        </div>
    );
}
