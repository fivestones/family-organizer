// app/sync/my-tasks/page.tsx
'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import MyTaskSeriesOverview from '@/components/sync/task-series/MyTaskSeriesOverview';

export default function MyTasksPage() {
    const searchParams = useSearchParams();

    return (
        <div className="space-y-4 p-4">
            <MyTaskSeriesOverview
                initialMemberId={searchParams!.get('member')}
            />
        </div>
    );
}
