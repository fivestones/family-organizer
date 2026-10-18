'use client';

import FamilyAllowanceView from '@/components/sync/money/FamilyAllowanceView';
import { OpenLinkedThreadButton } from '@/components/sync/messages/OpenLinkedThreadButton';

/** Money: each member's envelopes, with deposits, withdrawals, transfers and their history. */
export default function Page() {
    return (
        <div className="space-y-4 p-4">
            <div className="flex justify-end">
                <OpenLinkedThreadButton linkedDomain="finance" linkedEntityId="finance-board" title="Family Finance" />
            </div>
            <FamilyAllowanceView />
        </div>
    );
}
