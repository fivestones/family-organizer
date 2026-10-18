// app/sync/task-series/page.tsx
'use client';

import React from 'react';
import TaskSeriesManager from '@/components/sync/task-series/TaskSeriesManager';
import { ParentOnly } from '@/components/sync/ParentOnly';

export default function TaskSeriesPage() {
    return (
        <ParentOnly>
            <TaskSeriesManager />
        </ParentOnly>
    );
}
