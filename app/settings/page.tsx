'use client';

import React, { useMemo } from 'react';
import AppleCalendarSyncSettings from '@/components/AppleCalendarSyncSettings';
import CountdownSettings from '@/components/CountdownSettings';
import CurrencySettings from '@/components/CurrencySettings';
import DashboardSettingsPanel from '@/components/DashboardSettingsPanel';
import DashboardThemeSelector from '@/components/freeform-dashboard/DashboardThemeSelector';
import GradeTypeSettings from '@/components/GradeTypeSettings';
import HouseholdSchedulingSettings from '@/components/HouseholdSchedulingSettings';
import FamilyMembersList from '@/components/FamilyMembersList';
import { ParentGate } from '@/components/auth/ParentGate';
import { DevicesSettings } from '@/components/devices/DevicesSettings';
import { db } from '@/lib/db';
import { getCachedMemberToken } from '@/lib/instant-principal-storage';

export default function SettingsPage() {
    const { data } = db.useQuery({
        familyMembers: {
            $: { order: { order: 'asc' } },
        },
    });

    const familyMembers = useMemo(() => (data?.familyMembers as any[]) || [], [data?.familyMembers]);

    return (
        <ParentGate>
            <div className="container mx-auto max-w-7xl p-8">
                <h1 className="text-3xl font-bold mb-8">Settings</h1>

                <div id="family-member-settings" className="mb-8 scroll-mt-24">
                    <FamilyMembersList
                        familyMembers={familyMembers}
                        db={db}
                        alwaysEditMode
                    />
                </div>

                <div className="mb-8">
                    <DashboardSettingsPanel familyMembers={familyMembers} />
                </div>

                <div className="mb-8">
                    <DashboardThemeSelector />
                </div>

                <CurrencySettings />

                <div className="mt-8">
                    <HouseholdSchedulingSettings db={db} />
                </div>

                <div className="mt-8">
                    <CountdownSettings />
                </div>

                <div className="mt-8">
                    <GradeTypeSettings />
                </div>

                <div className="mt-8">
                    <AppleCalendarSyncSettings />
                </div>

                <div className="mt-8">
                    <DevicesSettings
                        headers={() => ({ 'x-instant-auth-token': getCachedMemberToken() ?? '' })}
                        nameOf={(id) => familyMembers.find((member) => member.id === id)?.name}
                    />
                </div>
            </div>
        </ParentGate>
    );
}
