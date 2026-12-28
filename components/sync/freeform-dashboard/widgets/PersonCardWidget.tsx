'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { User } from 'lucide-react';

import { registerFreeformWidget } from '@/lib/freeform-dashboard/freeform-widget-registry';
import type { FreeformWidgetProps } from '@/lib/freeform-dashboard/types';
import { formatDateKeyUTC } from '@family-organizer/shared-core';
import {
    assigneesOn,
    isDone,
    sortForDay,
    comingUp,
    useCalendar,
    useChoreBoard,
    useEnvelopes,
    useFamilyMembers,
    useSetting,
    useTaskSeriesWithTasks,
    useCurrencies,
    useUnitDefinitions,
    xpForDay,
} from '@/lib/data';
import { getPhotoUrl, toInitials, buildCalendarPreviews, addUtcDays, buildMemberBalanceLabel } from '@/components/sync/dashboard/dashboard-utils';
import type { DashboardFamilyMember } from '@/components/sync/dashboard/dashboard-utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import CalendarEventDetailDialog from '@/components/CalendarEventDetailDialog';
import { useWidgetScale } from '@/lib/freeform-dashboard/widget-scale';
import { buildMemberColorMap, hexToRgbaString } from '@/lib/family-member-colors';


type DetailEvent = React.ComponentProps<typeof CalendarEventDetailDialog>['event'];

type ColorAccentStyle = 'border' | 'glow' | 'combo';
const ACCENT_STYLES: ColorAccentStyle[] = ['border', 'glow', 'combo'];
const ACCENT_LABELS: Record<ColorAccentStyle, string> = { border: 'Border', glow: 'Glow', combo: 'Both' };

function PersonCardWidget({ config, width, height, todayUtc }: FreeformWidgetProps) {
    const memberId = config.memberId as string | undefined;
    const accentStyle = (config.colorAccent as ColorAccentStyle | undefined) ?? 'combo';

    const [detailOpen, setDetailOpen] = useState(false);
    const [detailKey, setDetailKey] = useState<string | null>(null);

    const todayKey = formatDateKeyUTC(todayUtc);
    const { data: members } = useFamilyMembers();
    const { data: board, isLoading: boardLoading } = useChoreBoard(todayKey);
    const { data: seriesWithTasks } = useTaskSeriesWithTasks();
    const { data: calendar } = useCalendar();
    const { data: envelopes } = useEnvelopes();
    const { data: scheduleSettings } = useSetting('householdSchedule');
    const { data: unitDefs } = useUnitDefinitions();
    const { main } = useCurrencies().data;

    

    const member = useMemo(
        () => members.find((m: any) => m.id === memberId),
        [members, memberId]
    );

    const colorMap = useMemo(() => buildMemberColorMap(members), [members]);
    const memberColor = memberId ? colorMap[memberId] ?? null : null;

    const stats = useMemo(() => {
        if (!member || boardLoading) return null;

        const chores = board.chores;
        const calendarItems = calendar.items;

        // Filter to chores assigned to this member today
        const memberChores: any[] = [];
        let choresRemaining = 0;
        let choresTotalToday = 0;

        for (const chore of chores) {
            if (!chore.rrule || !chore.startDate) continue;
            const isAssigned = assigneesOn(chore, todayUtc).includes(member.id);
            if (!isAssigned) continue;

            choresTotalToday++;
            const completion = board.completions.find((candidate) => candidate.choreId === chore.id && candidate.completedBy === member.id && candidate.dateDue === todayKey);
            // Skip chores that are done or explicitly marked "not done"
            if ((completion && isDone(completion)) || completion?.notDone) continue;
            choresRemaining++;
            memberChores.push(chore);
        }

        // Sort using the same logic as the chores page
        const sorted = sortForDay(memberChores, {
            date: todayUtc,
            markers: board.markers,
            chores,
            completions: board.completions,
            schedule: scheduleSettings,
        });

        // Find first incomplete chore in sorted order
        let nextChoreTitle: string | null = null;
        let nextTaskTitle: string | null = null;
        let tasksRemaining = 0;

        for (const { chore } of sorted) {
            if (!nextChoreTitle) nextChoreTitle = chore.title || 'Untitled';

            // Check for task series
            const series = seriesWithTasks.find((entry) => entry.series.choreId === chore.id);
            if (!nextTaskTitle && series) {
                const tasks = series.tasks.filter((task) => !task.isDayBreak && task.workflowState !== 'done');
                if (tasks.length > 0 && tasks[0]) {
                    nextTaskTitle = tasks[0].title || 'Task';
                    tasksRemaining = tasks.length;
                }
            }

            if (nextChoreTitle && nextTaskTitle) break;
        }

        // XP
        const xpMap = xpForDay(chores, board.completions, [member.id], todayUtc);
        const memberXp = xpMap[member.id];

        // Calendar preview — exclude family-wide events
        const memberCalendar = buildCalendarPreviews(calendarItems, todayUtc, member.id, 1, true);

        // Finance
        const memberEnvelopes = envelopes.filter((envelope) => envelope.familyMemberId === member.id);
        const balanceLabel = buildMemberBalanceLabel({ ...(member as DashboardFamilyMember), allowanceEnvelopes: memberEnvelopes }, unitDefs, main);

        return {
            choresRemaining,
            choresTotalToday,
            tasksRemaining,
            nextChoreTitle,
            nextTaskTitle,
            xpCurrent: memberXp?.current ?? 0,
            xpPossible: memberXp?.possible ?? 0,
            nextCalendarItem: memberCalendar[0] ?? null,
            balanceLabel,
        };
    }, [member, boardLoading, board, calendar.items, seriesWithTasks, envelopes, todayKey, todayUtc, scheduleSettings, unitDefs, main]);

    const detailEvent = useMemo(() => {
        if (!detailKey) return null;
        const event = comingUp(calendar.items, todayKey).find((item) => item.occurrenceKey === detailKey);
        return event ? { ...event, __masterEvent: calendar.items.find((item) => item.id === event.recurringEventId) } : null;
    }, [detailKey, calendar.items, todayKey]);

    const handleCalendarDoubleClick = useCallback((key: string) => {
        setDetailKey(key);
        setDetailOpen(true);
    }, []);

    const { s, sv } = useWidgetScale();

    if (!member) {
        return (
            <div className="flex h-full items-center justify-center" style={{ padding: s(8), fontSize: sv(12), color: 'var(--fd-ink-faint)' }}>
                {memberId ? 'Member not found' : 'No member configured'}
            </div>
        );
    }

    const avatarSize = s(32);
    const isShort = height < 260;

    const showBorder = accentStyle === 'border' || accentStyle === 'combo';
    const showGlow = accentStyle === 'glow' || accentStyle === 'combo';

    return (
        <div
            className="relative flex h-full flex-col overflow-hidden"
            style={{
                padding: s(12),
                paddingLeft: showBorder && memberColor ? s(12) + s(3) : s(12),
            }}
        >
            {/* Left border accent */}
            {showBorder && memberColor && (
                <div
                    className="absolute left-0 top-0 bottom-0"
                    style={{
                        width: s(3),
                        background: `linear-gradient(to bottom, ${memberColor}, ${hexToRgbaString(memberColor, 0.4)})`,
                        borderRadius: `${s(6)}px 0 0 ${s(6)}px`,
                    }}
                />
            )}

            {/* Top gradient glow */}
            {showGlow && memberColor && (
                <div
                    className="pointer-events-none absolute inset-x-0 top-0"
                    style={{
                        height: s(60),
                        background: `linear-gradient(to bottom, ${hexToRgbaString(memberColor, 0.15)}, transparent)`,
                        borderRadius: `${s(6)}px ${s(6)}px 0 0`,
                    }}
                />
            )}

            {/* Avatar + Name */}
            <div className="relative flex items-center" style={{ marginBottom: s(8), gap: s(8) }}>
                <Avatar style={{ width: avatarSize, height: avatarSize }}>
                    <AvatarImage src={getPhotoUrl(member)} />
                    <AvatarFallback style={{ fontSize: sv(12) }}>{toInitials(member.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold" style={{ fontSize: sv(14), color: 'var(--fd-ink)' }}>{member.name}</div>
                </div>
            </div>

            {/* Quick stats row */}
            {stats && (
                <>
                    <div className="flex flex-wrap" style={{ marginBottom: s(8), gap: `${s(4)}px ${s(12)}px`, fontSize: sv(10), color: 'var(--fd-ink-muted)' }}>
                        <span title="XP">
                            ⚡ {stats.xpCurrent}/{stats.xpPossible}
                        </span>
                        <span title="Chores remaining">
                            ✓ {stats.choresTotalToday - stats.choresRemaining}/{stats.choresTotalToday}
                        </span>
                        {stats.tasksRemaining > 0 && (
                            <span title="Tasks remaining">📋 {stats.tasksRemaining}</span>
                        )}
                        {stats.balanceLabel && (
                            <span title="Balance">💰 {stats.balanceLabel}</span>
                        )}
                    </div>

                    {/* Next chore */}
                    {stats.nextChoreTitle && !isShort && (
                        <div className="rounded-lg" style={{ marginBottom: s(6), padding: `${s(4)}px ${s(4)}px`, backgroundColor: 'var(--fd-surface-muted)' }}>
                            <div className="font-medium uppercase tracking-wider" style={{ fontSize: sv(10), color: 'var(--fd-ink-faint)' }}>Next</div>
                            <div style={{ fontSize: sv(12), lineHeight: 1.3, color: 'var(--fd-ink)' }}>{stats.nextChoreTitle}</div>
                            {stats.nextTaskTitle && (
                                <div style={{ marginTop: s(2), fontSize: sv(10), lineHeight: 1.3, color: 'var(--fd-ink-muted)' }}>→ {stats.nextTaskTitle}</div>
                            )}
                        </div>
                    )}

                    {/* Next calendar item */}
                    {stats.nextCalendarItem && !isShort && (
                        <div
                            className="cursor-pointer rounded-lg transition-colors"
                            style={{ padding: `${s(6)}px ${s(8)}px`, backgroundColor: 'var(--fd-surface-accent)' }}
                            onDoubleClick={() => handleCalendarDoubleClick(stats.nextCalendarItem!.key)}
                        >
                            <div className="truncate font-medium" style={{ fontSize: sv(12), color: 'var(--fd-accent-text)' }}>{stats.nextCalendarItem.title}</div>
                            <div style={{ fontSize: sv(10), color: 'var(--fd-accent)' }}>{stats.nextCalendarItem.relativeLabel}</div>
                            <div style={{ fontSize: sv(10), color: 'var(--fd-accent-muted)' }}>{stats.nextCalendarItem.dateLabel}</div>
                        </div>
                    )}
                </>
            )}

            <CalendarEventDetailDialog
                event={detailEvent as DetailEvent}
                open={detailOpen}
                onOpenChange={setDetailOpen}
                onEdit={() => setDetailOpen(false)}
            />
        </div>
    );
}

registerFreeformWidget({
    meta: {
        type: 'person-card',
        label: 'Person Card',
        icon: User,
        description: 'Compact card showing one family member\'s status, chores, and next items',
        minWidth: 160,
        minHeight: 200,
        defaultWidth: 180,
        defaultHeight: 220,
        allowMultiple: true,
        configFields: [
            { key: 'memberId', label: 'Family Member', type: 'family-member', required: true },
            { key: 'colorAccent', label: 'Color Accent', type: 'select', options: [
                { value: 'border', label: 'Border' },
                { value: 'glow', label: 'Glow' },
                { value: 'combo', label: 'Both' },
            ], required: false },
        ],
    },
    component: PersonCardWidget,
});

export default PersonCardWidget;
