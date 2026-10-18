'use client';

import React, { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { ParentOnly } from '@/components/sync/ParentOnly';

const TaskBinsReview = dynamic(() =>
    import('@/components/sync/task-series/TaskBinsReview').then((m) => m.TaskBinsReview),
    { ssr: false }
);

export default function TaskBinsReviewPage() {
    return (
        <ParentOnly>
            <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><div className="text-sm text-slate-500">Loading...</div></div>}>
                <TaskBinsReview />
            </Suspense>
        </ParentOnly>
    );
}
