'use client';

import React, { useMemo } from 'react';
import { Activity } from 'lucide-react';
import { assigneesOn, isDone, useCalendar, useChoreBoard, useMessageThreads } from '@/lib/data';
import { registerFreeformWidget } from '@/lib/freeform-dashboard/freeform-widget-registry';
import type { FreeformWidgetProps } from '@/lib/freeform-dashboard/types';
import { formatDateKeyUTC } from '@family-organizer/shared-core';
import { addUtcDays } from '@/components/sync/dashboard/dashboard-utils';
import { useWidgetScale } from '@/lib/freeform-dashboard/widget-scale';

function PulseStatsBarWidget({ width, height, todayUtc }: FreeformWidgetProps) {
    const todayKey = formatDateKeyUTC(todayUtc);
    const { data: board } = useChoreBoard(todayKey);
    const { data: calendar } = useCalendar();
    const { data: threads } = useMessageThreads();

    const stats = useMemo(() => {
        const chores = board.chores;
        const calendarItems = calendar.items;

        let totalChores = 0;
        let completedChores = 0;
        let tasksInProgress = 0;

        for (const chore of chores) {
            if (!chore.rrule || !chore.startDate) continue;
            const assigned = assigneesOn(chore, todayUtc);
            if (assigned.length > 0) {
                totalChores++;
                const done = board.completions.some((completion) => completion.choreId === chore.id && completion.dateDue === todayKey && isDone(completion));
                if (done) completedChores++;
            }
        }

        // Calendar events today
        const todayEnd = addUtcDays(todayUtc, 1);
        const eventsToday = calendarItems.filter((item) => {
            const start = new Date(item.startDate);
            return start >= todayUtc && start < todayEnd;
        }).length;

        // Unread messages (simplified: count threads with recent messages)
        const unreadThreads = threads.filter((t) => t.threadKey === 'family' && t.latestMessageAt).length;

        return {
            totalChores,
            completedChores,
            tasksInProgress,
            eventsToday,
            unreadThreads,
        };
    }, [board, calendar.items, threads, todayKey, todayUtc]);

    const { s, sv } = useWidgetScale();

    return (
        <div className="flex h-full items-center" style={{ gap: s(16), paddingLeft: s(16), paddingRight: s(16), fontSize: sv(14), color: 'var(--fd-ink-muted)' }}>
            <span className="font-medium" style={{ color: 'var(--fd-ink)' }}>
                {stats.completedChores}/{stats.totalChores} chores done
            </span>
            <span style={{ color: 'var(--fd-line)' }}>·</span>
            <span>{stats.eventsToday} events today</span>
            {width > s(500) && (
                <>
                    <span style={{ color: 'var(--fd-line)' }}>·</span>
                    <span>{stats.unreadThreads > 0 ? `${stats.unreadThreads} unread` : 'No unread messages'}</span>
                </>
            )}
        </div>
    );
}

registerFreeformWidget({
    meta: {
        type: 'pulse-stats-bar',
        label: 'Pulse Stats',
        icon: Activity,
        description: 'Quick summary of today\'s activity across the family',
        minWidth: 400,
        minHeight: 48,
        defaultWidth: 800,
        defaultHeight: 48,
        allowMultiple: false,
    },
    component: PulseStatsBarWidget,
});

export default PulseStatsBarWidget;
