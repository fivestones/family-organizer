'use client';

import React, { useEffect, useState } from 'react';
import PersonalDashboard from '@/components/sync/dashboard/PersonalDashboard';
import FreeformDashboard from '@/components/sync/freeform-dashboard/FreeformDashboard';
import { useDashboardViewMode } from '@/lib/dashboard-view-mode';

// The old page's own component. Its file also held an overview of the family that nothing drew, which is left out.

export default function WebFamilyDashboard() {
    const [viewMode] = useDashboardViewMode();
    const [editMode, setEditMode] = useState(false);

    // Listen for edit mode toggle events from the header button
    useEffect(() => {
        const handler = () => setEditMode((prev) => !prev);
        window.addEventListener('freeform-dashboard:toggle-edit', handler);
        return () => window.removeEventListener('freeform-dashboard:toggle-edit', handler);
    }, []);

    // Reset edit mode when switching away from family view
    useEffect(() => {
        if (viewMode !== 'family') setEditMode(false);
    }, [viewMode]);

    if (viewMode === 'personal') {
        return <PersonalDashboard />;
    }

    return <FreeformDashboard editMode={editMode} />;
}
