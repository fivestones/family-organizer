import { mainFirst } from '@family-organizer/data/finance/currencies';
import { formatBalances, type UnitDefinition } from '@/lib/money-format';
import { filterActiveAllowanceEnvelopes } from '@/lib/allowance-envelopes';
import { localDateToUTC } from '@family-organizer/shared-core';
import { addDays, comingUp, dateToDay, dayName, daySpanName, momentDayName, momentName, wallClock, weekdayName, type CalendarItem, type Day } from '@/lib/data';

export type EnvelopeLike = {
    archivedAt?: string | null;
    balances?: Record<string, number> | null;
};

export type DashboardFamilyMember = {
    id: string;
    name: string;
    role?: string | null;
    photoUrls?: { ['64']?: string; ['320']?: string; ['1200']?: string } | null;
    allowanceEnvelopes?: EnvelopeLike[] | null;
};

export type DashboardChoreCompletion = {
    id: string;
    completed?: boolean;
    dateDue?: string | null;
    dateCompleted?: string | null;
    completedBy?: { id?: string } | Array<{ id?: string }> | null;
};

export type DashboardCalendarItem = {
    id: string;
    title: string;
    description?: string | null;
    startDate: string;
    endDate: string;
    isAllDay: boolean;
    pertainsTo?: Array<{ id?: string | null }> | null;
};

export type CalendarPreview = {
    /** Names this one date of the event. */
    key: string;
    title: string;
    description?: string | null;
    startsAt: Date;
    endsAt: Date;
    isAllDay: boolean;
    timeLabel: string;
    relativeLabel: string;
    dateLabel: string;
    isFamilyWide: boolean;
};

export function addUtcDays(date: Date, deltaDays: number): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + deltaDays));
}

export function dayDiff(fromDate: Date, toDate: Date): number {
    return Math.round((toDate.getTime() - fromDate.getTime()) / 86400000);
}

export function toInitials(name?: string | null): string {
    const words = String(name || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (words.length === 0) return '?';

    return words
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() || '')
        .join('');
}

export function firstRef<T>(value?: T | T[] | null): T | null {
    if (!value) return null;
    return Array.isArray(value) ? value[0] || null : value;
}

export function completionMemberId(completion?: DashboardChoreCompletion | null): string | null {
    if (!completion?.completedBy) return null;
    const completedBy = Array.isArray(completion.completedBy) ? completion.completedBy[0] : completion.completedBy;
    return completedBy?.id || null;
}

export function normalizeEnvelopeBalances(envelope: EnvelopeLike): Record<string, number> {
    if (envelope?.balances && typeof envelope.balances === 'object' && !Array.isArray(envelope.balances)) {
        return Object.fromEntries(
            Object.entries(envelope.balances)
                .map(([currencyCode, amount]) => [currencyCode.toUpperCase(), Number(amount) || 0])
                .filter(([, amount]) => amount !== 0)
        );
    }

    return {};
}

/** What a member holds in all, as one line, their family's main currency first. */
export function buildMemberBalanceLabel(member: DashboardFamilyMember, unitDefinitions: UnitDefinition[], mainCurrency: string): string {
    return formatBalances(buildMemberTotalBalances(member, mainCurrency), unitDefinitions);
}

/** What a member holds in all, by currency, their family's main currency first. */
export function buildMemberTotalBalances(member: DashboardFamilyMember, mainCurrency: string): Record<string, number> {
    const totals = filterActiveAllowanceEnvelopes(member.allowanceEnvelopes).reduce<Record<string, number>>((acc, envelope) => {
        const normalized = normalizeEnvelopeBalances(envelope);
        Object.entries(normalized).forEach(([currencyCode, amount]) => {
            acc[currencyCode] = (acc[currencyCode] || 0) + amount;
        });
        return acc;
    }, {});
    return mainFirst(totals, mainCurrency);
}

export function buildDueLabel(dueDate: Date, todayUtc: Date): string {
    const diff = dayDiff(todayUtc, dueDate);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff < 0) return `${Math.abs(diff)}d overdue`;
    return `In ${diff}d`;
}

/** When an event is, with its first and last days: an all-day event's own dates, or those a timed one has on this device's clock. */
export function buildCalendarLabel(item: DashboardCalendarItem): { startsAt: Date; endsAt: Date; day: Day; lastDay: Day; label: string } {
    const startsAt = item.isAllDay ? localDateToUTC(new Date(`${item.startDate}T00:00:00`)) : new Date(item.startDate);
    const endsAtRaw = item.isAllDay ? localDateToUTC(new Date(`${item.endDate}T00:00:00`)) : new Date(item.endDate);

    if (item.isAllDay) {
        const day = dateToDay(startsAt);
        const lastDay = dateToDay(addUtcDays(endsAtRaw, -1));
        return { startsAt, endsAt: endsAtRaw, day, lastDay, label: `${daySpanName(day, lastDay, 'short')} · All day` };
    }

    return { startsAt, endsAt: endsAtRaw, day: wallClock(startsAt).day, lastDay: wallClock(endsAtRaw).day, label: momentName(startsAt, 'short') };
}

export function getPhotoUrl(member: DashboardFamilyMember): string | undefined {
    const key = member.photoUrls?.['320'] || member.photoUrls?.['1200'] || member.photoUrls?.['64'] || undefined;
    if (!key) return undefined;
    return `/files/${encodeURIComponent(key)}`;
}

export function buildRelativeTimeLabel(startsAt: Date, isAllDay: boolean): { relativeLabel: string; dateLabel: string } {
    const now = new Date();
    const diffMs = startsAt.getTime() - now.getTime();
    const diffMinutes = Math.round(diffMs / 60000);

    // An event that lasts all day starts at UTC midnight, which is the evening before on a clock west of there.
    const day = isAllDay ? dateToDay(startsAt) : wallClock(startsAt).day;
    const today = wallClock(now).day;
    const dateLabel = dayName(day, 'short', { today });

    const timeStr = isAllDay
        ? ''
        : startsAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

    if (day === today) {
        if (isAllDay) return { relativeLabel: 'today \u00b7 all day', dateLabel };
        if (diffMinutes > 0 && diffMinutes <= 60) {
            return { relativeLabel: `in ${diffMinutes} minute${diffMinutes !== 1 ? 's' : ''}, at ${timeStr}`, dateLabel };
        }
        return { relativeLabel: `today at ${timeStr}`, dateLabel };
    }

    if (day === addDays(today, 1)) {
        if (isAllDay) return { relativeLabel: 'tomorrow \u00b7 all day', dateLabel };
        return { relativeLabel: `tomorrow at ${timeStr}`, dateLabel };
    }

    const weekday = weekdayName(day, 'full');
    if (isAllDay) return { relativeLabel: `${weekday} \u00b7 all day`, dateLabel };
    return { relativeLabel: `${weekday} at ${timeStr}`, dateLabel };
}

/** What is coming up on the calendar from a day on, with each date a repeating event has. */
export function buildCalendarPreviews(
    calendarItems: readonly CalendarItem[],
    todayUtc: Date,
    memberId?: string | null,
    maxItems = 8,
    excludeFamilyWide = false
): CalendarPreview[] {
    return comingUp(calendarItems, dateToDay(todayUtc))
        .map((item) => {
            const { startsAt, endsAt, label } = buildCalendarLabel(item);
            const memberIds = (item.pertainsTo || []).map((m) => m.id).filter(Boolean);
            const isFamilyWide = memberIds.length === 0;

            if (excludeFamilyWide && isFamilyWide) return null;

            const pertainsToMember = !memberId || isFamilyWide || memberIds.includes(memberId);
            if (!pertainsToMember) return null;

            const { relativeLabel, dateLabel } = buildRelativeTimeLabel(startsAt, item.isAllDay);

            return {
                key: item.occurrenceKey,
                title: item.title,
                description: item.description || null,
                startsAt,
                endsAt,
                isAllDay: item.isAllDay,
                timeLabel: label,
                relativeLabel,
                dateLabel,
                isFamilyWide,
            } satisfies CalendarPreview;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .slice(0, maxItems);
}

export function formatTimeAgo(timestamp: string | number | null | undefined): string {
    if (!timestamp) return '';
    const date = typeof timestamp === 'number' ? new Date(timestamp) : new Date(timestamp);
    const now = Date.now();
    const diffMs = now - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return momentDayName(date, 'short');
}
