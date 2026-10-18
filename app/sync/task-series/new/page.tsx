// app/sync/task-series/new/page.tsx
'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import TaskSeriesEditor from '@/components/sync/tasks/TaskSeriesEditor';
import { ParentOnly } from '@/components/sync/ParentOnly';

export default function NewTaskSeriesPage() {
    const router = useRouter();

    return (
        <ParentOnly>
            <TaskSeriesEditor
                initialSeriesId={null} // tells editor: "this is a new series"
                onClose={() => router.push('/task-series')}
            />
        </ParentOnly>
    );
}
