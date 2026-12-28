'use client';

import FamilyAllowanceView from '@/components/sync/money/FamilyAllowanceView';
import { DiscussThis } from '@/components/sync/things/DiscussThis';
import { pointerToPage } from '@/lib/data';

/** Money: each member's envelopes, with deposits, withdrawals, transfers and their history. */
export default function Page() {
    return (
        <div className="space-y-4 p-4">
            <div className="flex justify-end">
                <DiscussThis pointer={pointerToPage('money')} />
            </div>
            <FamilyAllowanceView />
        </div>
    );
}
