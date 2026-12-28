'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import FamilyChoreTracker from '@/components/sync/chores/ChoresTracker';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { pointerToPage } from '@/lib/data';

export default function TasksPage() {
    const searchParams = useSearchParams();

    return (
        <div className="space-y-4 p-4">
            <div className="flex justify-end">
                <DiscussThis pointer={pointerToPage('tasks')} />
            </div>
            <FamilyChoreTracker
                pageMode="tasks"
                initialSelectedMember={searchParams!.get('member')}
                initialSelectedDate={searchParams!.get('date')}
                focusedChoreId={searchParams!.get('choreId')}
            />
        </div>
    );
}
