'use client';

import { PaydaySettings } from './money/PaydaySettings';
import CountdownSettings from '@/components/CountdownSettings';
import DashboardThemeSelector from '@/components/freeform-dashboard/DashboardThemeSelector';
import { useFamilyMembers } from '@/lib/data';
import FamilyMembersList from './family/FamilyMembersList';
import { ParentOnly } from './ParentOnly';
import DashboardSettingsPanel from './settings/DashboardSettingsPanel';
import AppleCalendarSyncSettings from './settings/AppleCalendarSyncSettings';
import CurrencySettings from './settings/CurrencySettings';
import DevicesSettings from './settings/DevicesSettings';
import GradeTypeSettings from './settings/GradeTypeSettings';
import HouseholdSchedulingSettings from './settings/HouseholdSchedulingSettings';

/** Everything a parent sets up for the household, in the order the old page has it. */
export function SettingsPage() {
    const { data: familyMembers } = useFamilyMembers();

    return (
        <ParentOnly>
            <div className="container mx-auto max-w-7xl p-8" data-testid="settings">
                <h1 className="mb-8 text-3xl font-bold">Settings</h1>

                <div id="family-member-settings" className="mb-8 scroll-mt-24">
                    <FamilyMembersList alwaysEditMode />
                </div>

                                <div className="mb-8">
                    <DashboardSettingsPanel familyMembers={familyMembers} />
                </div>

                <div className="mb-8">
                    <DashboardThemeSelector />
                </div>

                <CurrencySettings />
                <PaydaySettings />

                <div className="mt-8">
                    <HouseholdSchedulingSettings />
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
                    <DevicesSettings />
                </div>
            </div>
        </ParentOnly>
    );
}
