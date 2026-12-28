'use client';

import { useSearchParams } from 'next/navigation';
import FamilyChoreTracker from '@/components/sync/chores/ChoresTracker';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { pointerToPage } from '@/lib/data';

export default function ChoresPage() {
    const params = useSearchParams();
    return (
        <div className="min-w-0 space-y-3 p-2 sm:p-4">
            <div className="flex justify-end">
                <DiscussThis pointer={pointerToPage('chores')} />
            </div>
            <FamilyChoreTracker initialSelectedMember={params?.get("member")} initialSelectedDate={params?.get("date")} focusedChoreId={params?.get("choreId")} arrivingAt={params?.get("at")} />
        </div>
    );
}
