import { Activity, Calendar, CalendarDays, CheckCircle2, ListTodo, MessageCircle, Wallet2, Zap } from 'lucide-react';
import type { WidgetMeta } from '@/components/dashboard/widgets/types';

// The widgets a person's own dashboard can be arranged with, as the Settings panel lists them. In the old app
// each registered itself from its own file beside a component that no screen draws; only what the panel reads is
// kept here, in the order they registered.

const PERSONAL_DASHBOARD_WIDGETS: readonly WidgetMeta[] = [
    { id: 'xp-bar', label: 'Daily XP', icon: Zap, defaultSize: { colSpan: 1 }, defaultEnabled: false, defaultOrder: 0, description: 'Daily XP progress bar' },
    { id: 'todays-chores', label: "Today's Chores", icon: CheckCircle2, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 1, description: 'Assigned and up-for-grabs chores for today' },
    { id: 'todays-tasks', label: "Today's Tasks", icon: ListTodo, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 2, description: 'Task series rolling queue for today' },
    { id: 'calendar-events', label: 'Calendar', icon: CalendarDays, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 3, description: 'Upcoming calendar events for you and the family' },
    { id: 'mini-calendar', label: 'Calendar', icon: Calendar, defaultSize: { colSpan: 2 }, defaultEnabled: true, defaultOrder: 4, description: 'Mini monthly calendar view' },
    { id: 'unread-messages', label: 'Unread Messages', icon: MessageCircle, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 5, description: 'Unread message thread previews' },
    { id: 'balances', label: 'Balances', icon: Wallet2, defaultSize: { colSpan: 1 }, defaultEnabled: false, defaultOrder: 6, description: 'Multi-currency envelope balance totals' },
    { id: 'upcoming-chores', label: 'Upcoming Chores', icon: CalendarDays, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 7, description: 'Chores due in the next few days (collapsible)' },
    { id: 'recent-activity', label: 'Recent Activity', icon: Activity, defaultSize: { colSpan: 1 }, defaultEnabled: true, defaultOrder: 8, description: "Today's chore completions" },
];

export function getAllWidgets(): Array<{ meta: WidgetMeta }> {
    return PERSONAL_DASHBOARD_WIDGETS.map((meta) => ({ meta }));
}

export function getDefaultWidgetOrder(): string[] {
    return PERSONAL_DASHBOARD_WIDGETS.filter((meta) => meta.defaultEnabled)
        .sort((a, b) => a.defaultOrder - b.defaultOrder)
        .map((meta) => meta.id);
}

export function getDefaultDisabledWidgets(): string[] {
    return PERSONAL_DASHBOARD_WIDGETS.filter((meta) => !meta.defaultEnabled).map((meta) => meta.id);
}
