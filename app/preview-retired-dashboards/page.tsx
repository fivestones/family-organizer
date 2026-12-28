'use client';

// The two dashboards Home stopped drawing, kept to borrow from later. Nothing links here; it is reached by its
// address alone.

import React, { useState } from 'react';
import FamilyOverviewDashboard from '@/components/sync/retired-dashboards/FamilyOverviewDashboard';
import PersonalWidgetDashboard from '@/components/sync/retired-dashboards/PersonalWidgetDashboard';

type View = 'family-overview' | 'personal-widgets';

export default function RetiredDashboardsPage() {
    const [view, setView] = useState<View>('family-overview');
    const [showAllWidgets, setShowAllWidgets] = useState(true);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
                <strong>Retired dashboards</strong>
                <button type="button" onClick={() => setView('family-overview')} className={`rounded-full border px-3 py-1 ${view === 'family-overview' ? 'border-amber-700 bg-amber-200' : 'border-amber-300 bg-white'}`}>
                    Family overview (the family dashboard, 16–26 March)
                </button>
                <button type="button" onClick={() => setView('personal-widgets')} className={`rounded-full border px-3 py-1 ${view === 'personal-widgets' ? 'border-amber-700 bg-amber-200' : 'border-amber-300 bg-white'}`}>
                    Personal widget dashboard (17–22 March)
                </button>
                {view === 'personal-widgets' ? (
                    <label className="ml-2 inline-flex items-center gap-1">
                        <input type="checkbox" checked={showAllWidgets} onChange={(event) => setShowAllWidgets(event.target.checked)} />
                        Show all nine widgets (unchecked: as each person&apos;s Settings panel says)
                    </label>
                ) : null}
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
                {view === 'family-overview' ? (
                    <FamilyOverviewDashboard />
                ) : (
                    <PersonalWidgetDashboard onSwitchToFamily={() => setView('family-overview')} showAllWidgets={showAllWidgets} />
                )}
            </div>
        </div>
    );
}
