'use client';

import { useCallback, useMemo } from 'react';
import {
    addFamilyDashboardLayout,
    addFamilyDashboardWidget,
    removeFamilyDashboardLayout,
    removeFamilyDashboardWidget,
    updateFamilyDashboardWidgets,
    useFamilyDashboard,
} from '@/lib/data';
import type { DashboardLayoutRecord, DashboardWidgetRecord } from '@/lib/freeform-dashboard/types';

/**
 * The family dashboard's layouts and widgets from the data layer, as the dashboard draws them, with the changes
 * it makes. The old hook's, over the device's own database.
 */
export function useFamilyDashboardLayout() {
    const { data, isLoading, error } = useFamilyDashboard();

    const layouts: DashboardLayoutRecord[] = useMemo(
        () =>
            data.map((l) => ({
                id: l.id,
                breakpointKey: l.breakpointKey,
                label: l.label,
                minWidth: l.minWidth,
                maxWidth: l.maxWidth,
                isDefault: l.isDefault,
                order: l.sortOrder,
                createdAt: l.createdAt,
                updatedAt: l.updatedAt,
                widgets: l.widgets.map((w) => ({
                    id: w.id,
                    widgetType: w.widgetType,
                    x: w.x,
                    y: w.y,
                    w: w.w,
                    h: w.h,
                    z: w.z,
                    config: w.config ?? undefined,
                    createdAt: w.createdAt,
                    updatedAt: w.updatedAt,
                })),
            })),
        [data]
    );

    const addWidget = useCallback(
        (layoutId: string, widget: Omit<DashboardWidgetRecord, 'id' | 'createdAt' | 'updatedAt'>) => addFamilyDashboardWidget(layoutId, widget),
        []
    );

    const updateWidget = useCallback(
        (widgetId: string, updates: Partial<Pick<DashboardWidgetRecord, 'x' | 'y' | 'w' | 'h' | 'z' | 'config'>>) =>
            void updateFamilyDashboardWidgets([{ id: widgetId, changes: updates }]),
        []
    );

    const updateWidgets = useCallback(
        (updates: { id: string; changes: Partial<Pick<DashboardWidgetRecord, 'x' | 'y' | 'w' | 'h' | 'z'>> }[]) => void updateFamilyDashboardWidgets(updates),
        []
    );

    const removeWidget = useCallback((widgetId: string) => void removeFamilyDashboardWidget(widgetId), []);

    const bringToFront = useCallback((widgetId: string, allWidgets: DashboardWidgetRecord[]) => {
        const maxZ = Math.max(0, ...allWidgets.map((w) => w.z));
        void updateFamilyDashboardWidgets([{ id: widgetId, changes: { z: maxZ + 1 } }]);
    }, []);

    const createLayout = useCallback(
        (layout: { breakpointKey: string; label: string; minWidth: number; maxWidth: number; isDefault: boolean; order: number }) =>
            addFamilyDashboardLayout({ ...layout, sortOrder: layout.order }),
        []
    );

    const deleteLayout = useCallback((layoutId: string) => void removeFamilyDashboardLayout(layoutId), []);

    return {
        layouts,
        isLoading,
        error,
        addWidget,
        updateWidget,
        updateWidgets,
        removeWidget,
        bringToFront,
        createLayout,
        deleteLayout,
    };
}
