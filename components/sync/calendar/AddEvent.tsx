'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { format, addHours, addDays, parse, parseISO } from 'date-fns';
import { useSession } from '@/components/sync/session';
import {
    addDays as addDaysTo,
    dayName,
    daysBetween,
    eventAdded,
    eventDeleted,
    eventSaved,
    isDay,
    keepingNepali,
    keepsOtherwise,
    keepsToOf,
    nepaliStartAs,
    nextExample,
    type KeepsTo,
    readTyped,
    repeatsInWords,
    scopesOf,
    useCalendarTags,
    useFamilyMembers,
    wallClock,
    withTimesMoved,
    type CalendarEdit,
    type CalendarItem as StoredCalendarItem,
    type CalendarItemFields,
    type CalendarItemStatus,
    type DateScope,
    type DayRun,
    type Repeats,
    typedExample,
    type TypedPart,
} from '@/lib/data';
import {
    dedupeCalendarTagRecords,
    normalizeCalendarTagKey,
    normalizeCalendarTagName,
    sortCalendarTagRecords,
    splitCalendarTagDraft,
} from '@/lib/calendar-tags';
import { KeepsToChoice, NepaliStartDate } from './NepaliDateFields';
import { TypedEventField } from './TypedEventField';
import { useDateScope } from './useDateScope';

interface FamilyMember {
    id: string;
    name?: string | null;
}

interface CalendarTag {
    id?: string;
    name: string;
    normalizedName?: string;
}

interface CalendarItem {
    id: string;
    title: string;
    description?: string | null;
    startDate: string;
    endDate: string;
    isAllDay: boolean;
    pertainsTo?: FamilyMember[];
    tags?: CalendarTag[];
    alarms?: CalendarAlarm[] | null;
    createdAt?: string;
    dtStamp?: string;
    eventType?: string;
    exdates?: string[];
    lastModified?: string;
    location?: string;
    recurrenceId?: string;
    recurrenceIdRange?: string;
    recurrenceLines?: string[];
    recurringEventId?: string;
    rdates?: string[];
    rrule?: string;
    sequence?: number;
    status?: string;
    timeZone?: string;
    transparency?: string;
    travelDurationAfterMinutes?: number;
    travelDurationBeforeMinutes?: number;
    uid?: string;
    updatedAt?: string;
    visibility?: string;
    [key: string]: any;
}

interface CalendarAlarm {
    action?: string;
    triggerAt?: string;
    triggerOffsetMinutesBeforeStart?: number;
    triggerOffsetSeconds?: number;
    triggerType?: string;
    repeatCount?: number;
    repeatDurationMinutes?: number;
    repeatUntilAcknowledged?: boolean;
    [key: string]: any;
}

export interface CalendarDraftSelection {
    start: Date;
    end: Date;
    isAllDay: boolean;
}

interface AddEventFormProps {
    selectedDate: Date | null;
    selectedEvent: CalendarItem | null;
    initialDraft?: CalendarDraftSelection | null;
    /** Every event there is, as it is stored. */
    storedItems: readonly StoredCalendarItem[];
    onClose: () => void;
    defaultStartTime?: string;
    /** Does what the form comes to, and shows it at once. */
    onMake: (edit: CalendarEdit) => Promise<void>;
    /** Which calendars the page is showing. */
    showsGregorian?: boolean;
    showsNepali?: boolean;
}

// RENAMED: Changed from FormData to EventFormData to avoid conflict with built-in Browser FormData
interface EventFormData {
    id: string;
    title: string;
    description: string;
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
    isAllDay: boolean;
    /** Which of its dates it keeps to, should they come to differ. */
    keeps: KeepsTo;
    status: string;
    location: string;
    timeZone: string;
    rrule: string;
    rdatesCsv: string;
    exdatesCsv: string;
    recurrenceId: string;
    recurringEventId: string;
    recurrenceIdRange: string;
    travelDurationBeforeMinutes: string;
    travelDurationAfterMinutes: string;
    alarmEnabled: boolean;
    alarmAction: string;
    alarmTriggerMode: string;
    alarmTriggerMinutesBefore: string;
    alarmTriggerAt: string;
    alarmRepeatCount: string;
    alarmRepeatDurationMinutes: string;
    alarmRepeatUntilAcknowledged: boolean;
}

function buildCreateDraftSourceKey(selectedDate: Date | null, initialDraft: CalendarDraftSelection | null) {
    if (initialDraft?.start && initialDraft?.end) {
        return `draft:${initialDraft.start.toISOString()}:${initialDraft.end.toISOString()}:${initialDraft.isAllDay ? 'all-day' : 'timed'}`;
    }
    if (selectedDate) {
        return `date:${selectedDate.toISOString()}`;
    }
    return 'create:none';
}

function buildCreateEventFormData(
    selectedDate: Date | null,
    initialDraft: CalendarDraftSelection | null,
    defaultStartTime: string,
    keeps: KeepsTo
): EventFormData {
    const draftStart = initialDraft?.start ?? selectedDate ?? new Date();
    const isDraftAllDay = initialDraft ? Boolean(initialDraft.isAllDay) : true;
    const draftEnd = initialDraft?.end ?? (isDraftAllDay ? addDays(startOfDayDate(draftStart), 1) : addHours(draftStart, 1));
    const formattedDate = format(draftStart, 'yyyy-MM-dd');
    const startDateTime = isDraftAllDay ? parse(defaultStartTime, 'HH:mm', draftStart) : draftStart;
    const endDateTime = isDraftAllDay ? addHours(parse(defaultStartTime, 'HH:mm', draftStart), 1) : draftEnd;
    const formattedEndDate = isDraftAllDay ? format(addDays(draftEnd, -1), 'yyyy-MM-dd') : format(draftEnd, 'yyyy-MM-dd');

    return {
        id: '',
        title: '',
        description: '',
        startDate: formattedDate,
        endDate: formattedEndDate,
        startTime: format(startDateTime, 'HH:mm'),
        endTime: format(endDateTime, 'HH:mm'),
        isAllDay: isDraftAllDay,
        keeps,
        status: DEFAULT_EVENT_STATUS,
        location: '',
        timeZone: getLocalTimeZone(),
        rrule: '',
        rdatesCsv: '',
        exdatesCsv: '',
        recurrenceId: '',
        recurringEventId: '',
        recurrenceIdRange: '',
        travelDurationBeforeMinutes: '',
        travelDurationAfterMinutes: '',
        alarmEnabled: false,
        alarmAction: DEFAULT_ALARM_ACTION,
        alarmTriggerMode: DEFAULT_ALARM_TRIGGER_MODE,
        alarmTriggerMinutesBefore: '15',
        alarmTriggerAt: '',
        alarmRepeatCount: '',
        alarmRepeatDurationMinutes: '',
        alarmRepeatUntilAcknowledged: false,
    };
}

const DEFAULT_EVENT_STATUS = 'confirmed';
const DEFAULT_ALARM_ACTION = 'display';
const DEFAULT_ALARM_TRIGGER_MODE = 'relative';

const MEMBER_GRID_MAX_HEIGHT_PX = 176; // Tailwind max-h-44
const MEMBER_GRID_GAP_PX = 8; // Tailwind gap-2
const MEMBER_GRID_ROW_HEIGHT_PX = 40;
const MEMBER_GRID_CHROME_WIDTH_PX = 56; // checkbox + internal padding + spacing
const MEMBER_GRID_TEXT_FONT = "500 14px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial";

type RepeatMode = 'never' | 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly' | 'custom' | 'rrule';
type CustomUnit = 'day' | 'week' | 'month' | 'year';
type MonthPatternMode = 'days' | 'week';
type RepeatEndMode = 'forever' | 'until' | 'count';
type WeekdayToken = 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'DAY' | 'WEEKDAY' | 'WEEKEND';
type RecurrenceExceptionMode = 'date' | 'range';
interface RecurrenceExceptionRow {
    rowId: string;
    mode: RecurrenceExceptionMode;
    date: string;
    rangeStart: string;
    rangeEnd: string;
}

interface StoredRecurrenceExceptionRow {
    mode: RecurrenceExceptionMode;
    date: string;
    rangeStart: string;
    rangeEnd: string;
}

interface RecurrenceUiState {
    mode: RepeatMode;
    customInterval: number;
    customUnit: CustomUnit;
    customWeekDays: string[];
    customMonthMode: MonthPatternMode;
    customMonthDays: number[];
    customMonthOrdinal: number;
    customMonthWeekday: WeekdayToken;
    customYearMonths: number[];
    customYearUseWeekday: boolean;
    customYearOrdinal: number;
    customYearWeekday: WeekdayToken;
    repeatEndMode: RepeatEndMode;
    repeatEndUntil: string;
    repeatEndCount: number;
    advancedRrule: string;
    customExpanded: boolean;
    unsupportedRrule: boolean;
}

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const WEEKDAY_CHIPS = [
    { code: 'SU', label: 'Sunday' },
    { code: 'MO', label: 'Monday' },
    { code: 'TU', label: 'Tuesday' },
    { code: 'WE', label: 'Wednesday' },
    { code: 'TH', label: 'Thursday' },
    { code: 'FR', label: 'Friday' },
    { code: 'SA', label: 'Saturday' },
] as const;
const WEEKDAY_GROUP_LABELS: Record<WeekdayToken, string> = {
    SU: 'Sunday',
    MO: 'Monday',
    TU: 'Tuesday',
    WE: 'Wednesday',
    TH: 'Thursday',
    FR: 'Friday',
    SA: 'Saturday',
    DAY: 'Day',
    WEEKDAY: 'Weekday',
    WEEKEND: 'Weekend Day',
};
const MONTH_OPTIONS = [
    { value: 1, label: 'January' },
    { value: 2, label: 'February' },
    { value: 3, label: 'March' },
    { value: 4, label: 'April' },
    { value: 5, label: 'May' },
    { value: 6, label: 'June' },
    { value: 7, label: 'July' },
    { value: 8, label: 'August' },
    { value: 9, label: 'September' },
    { value: 10, label: 'October' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
] as const;
const MONTH_DAY_CHOICES = [...Array.from({ length: 31 }, (_value, index) => index + 1), -1];
const SUPPORTED_RRULE_KEYS = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'COUNT', 'UNTIL', 'BYSETPOS']);

function clampRecurrenceNumber(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, Math.trunc(value)));
}

function humanJoin(items: string[]): string {
    if (items.length === 0) return '';
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function weekdayCodeFromDate(startDateValue: string) {
    const parsed = parseISO(`${startDateValue || format(new Date(), 'yyyy-MM-dd')}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return 'SU';
    return WEEKDAY_CODES[parsed.getDay()] || 'SU';
}

function dayOfMonthFromDate(startDateValue: string) {
    const parsed = parseISO(`${startDateValue || format(new Date(), 'yyyy-MM-dd')}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return 1;
    return parsed.getDate();
}

function monthOfDate(startDateValue: string) {
    const parsed = parseISO(`${startDateValue || format(new Date(), 'yyyy-MM-dd')}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return 1;
    return parsed.getMonth() + 1;
}

function ordinalSuffix(value: number): string {
    const absolute = Math.abs(value);
    const mod100 = absolute % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
    const mod10 = absolute % 10;
    if (mod10 === 1) return `${value}st`;
    if (mod10 === 2) return `${value}nd`;
    if (mod10 === 3) return `${value}rd`;
    return `${value}th`;
}

function ordinalLabel(value: number): string {
    if (value === -1) return 'last';
    return ordinalSuffix(value);
}

function singularOrPlural(unit: CustomUnit, count: number): string {
    const singular = unit;
    const plural = `${unit}s`;
    return count === 1 ? singular : plural;
}

function weekdayTokenLabel(token: WeekdayToken): string {
    return WEEKDAY_GROUP_LABELS[token] || token;
}

function sortWeekdayCodes(codes: string[]): string[] {
    const order = new Map<string, number>(WEEKDAY_CODES.map((code, index) => [code, index]));
    return Array.from(new Set(codes.filter((code) => WEEKDAY_CODES.includes(code as any)))).sort((left, right) => {
        return (order.get(left) ?? 999) - (order.get(right) ?? 999);
    });
}

function sortMonthDays(dayValues: number[]): number[] {
    const unique = Array.from(
        new Set(dayValues.map((entry) => Math.trunc(entry)).filter((entry) => entry === -1 || (entry >= 1 && entry <= 31)))
    );
    return unique.sort((left, right) => {
        if (left === -1) return 1;
        if (right === -1) return -1;
        return left - right;
    });
}

function sortMonthNumbers(monthValues: number[]): number[] {
    return Array.from(
        new Set(
            monthValues
                .map((entry) => Math.trunc(entry))
                .filter((entry) => Number.isFinite(entry) && entry >= 1 && entry <= 12)
        )
    ).sort((left, right) => left - right);
}

function shouldUseWeekdaysLabel(weekdays: string[]): boolean {
    return sameSet(weekdays, ['MO', 'TU', 'WE', 'TH', 'FR']);
}

function shouldUseWeekendsLabel(weekdays: string[]): boolean {
    return sameSet(weekdays, ['SU', 'SA']);
}

function weekdayTokenToByday(token: WeekdayToken): string[] {
    if (token === 'DAY') return [...WEEKDAY_CODES];
    if (token === 'WEEKDAY') return ['MO', 'TU', 'WE', 'TH', 'FR'];
    if (token === 'WEEKEND') return ['SU', 'SA'];
    return [token];
}

function splitRruleParts(rrule: string): Record<string, string> | null {
    const normalized = normalizeRrule(rrule);
    const raw = normalized.replace(/^RRULE:/i, '');
    if (!raw.trim()) return {};
    const result: Record<string, string> = {};
    const parts = raw.split(';').filter(Boolean);
    for (const part of parts) {
        const [rawKey, ...rawValueParts] = part.split('=');
        const key = String(rawKey || '').trim().toUpperCase();
        const value = rawValueParts.join('=').trim();
        if (!key || !value) return null;
        result[key] = value;
    }
    return result;
}

function parseIntList(value: string | undefined): number[] {
    if (!value) return [];
    return value
        .split(',')
        .map((item) => Number(item.trim()))
        .filter((numberValue) => Number.isFinite(numberValue))
        .map((numberValue) => Math.trunc(numberValue));
}

function parseBydayToken(token: string): { ordinal: number | null; day: string } | null {
    const match = token.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i);
    if (!match) return null;
    const rawOrdinal = match[1];
    const day = match[2].toUpperCase();
    if (!rawOrdinal) return { ordinal: null, day };
    const parsedOrdinal = Number(rawOrdinal);
    if (!Number.isFinite(parsedOrdinal)) return null;
    return { ordinal: Math.trunc(parsedOrdinal), day };
}

function sameSet(left: string[], right: string[]): boolean {
    if (left.length !== right.length) return false;
    const leftSorted = [...left].sort();
    const rightSorted = [...right].sort();
    return leftSorted.every((entry, index) => entry === rightSorted[index]);
}

function parseUntilToInputValue(value: string | undefined): string {
    if (!value) return '';
    const cleaned = value.replace(/[^0-9]/g, '');
    if (cleaned.length < 8) return '';
    const year = cleaned.slice(0, 4);
    const month = cleaned.slice(4, 6);
    const day = cleaned.slice(6, 8);
    if (!year || !month || !day) return '';
    return `${year}-${month}-${day}`;
}

function buildUntilToken(untilDate: string): string {
    const datePart = String(untilDate || '').replace(/-/g, '');
    return /^\d{8}$/.test(datePart) ? datePart : '';
}

function getDefaultRecurrenceUiState(startDateValue: string): RecurrenceUiState {
    return {
        mode: 'never',
        customInterval: 1,
        customUnit: 'day',
        customWeekDays: [weekdayCodeFromDate(startDateValue)],
        customMonthMode: 'days',
        customMonthDays: [dayOfMonthFromDate(startDateValue)],
        customMonthOrdinal: 1,
        customMonthWeekday: weekdayCodeFromDate(startDateValue) as WeekdayToken,
        customYearMonths: [monthOfDate(startDateValue)],
        customYearUseWeekday: false,
        customYearOrdinal: 1,
        customYearWeekday: weekdayCodeFromDate(startDateValue) as WeekdayToken,
        repeatEndMode: 'forever',
        repeatEndUntil: '',
        repeatEndCount: 1,
        advancedRrule: '',
        customExpanded: true,
        unsupportedRrule: false,
    };
}

function decodeWeekPattern(bydayValues: string[], bysetposValue?: number): { ordinal: number; token: WeekdayToken } | null {
    const parsed = bydayValues.map((entry) => parseBydayToken(entry)).filter(Boolean) as Array<{ ordinal: number | null; day: string }>;
    if (parsed.length === 0) return null;

    if (bysetposValue != null) {
        const ordinal = Math.trunc(bysetposValue);
        if (![1, 2, 3, 4, 5, -1].includes(ordinal)) return null;
        const plainDays = parsed.filter((entry) => entry.ordinal == null).map((entry) => entry.day);
        if (plainDays.length !== parsed.length) return null;
        if (sameSet(plainDays, ['MO', 'TU', 'WE', 'TH', 'FR'])) {
            return { ordinal, token: 'WEEKDAY' };
        }
        if (sameSet(plainDays, ['SU', 'SA'])) {
            return { ordinal, token: 'WEEKEND' };
        }
        if (sameSet(plainDays, [...WEEKDAY_CODES])) {
            return { ordinal, token: 'DAY' };
        }
        if (plainDays.length === 1 && WEEKDAY_CODES.includes(plainDays[0] as any)) {
            return { ordinal, token: plainDays[0] as WeekdayToken };
        }
        return null;
    }

    if (parsed.length === 1 && parsed[0].ordinal != null && [1, 2, 3, 4, 5, -1].includes(parsed[0].ordinal)) {
        return { ordinal: parsed[0].ordinal, token: parsed[0].day as WeekdayToken };
    }

    return null;
}

function parseRecurrenceUiStateFromRrule(rrule: string | undefined, startDateValue: string): RecurrenceUiState {
    const base = getDefaultRecurrenceUiState(startDateValue);
    if (!rrule || !rrule.trim()) return base;

    const normalized = normalizeRrule(rrule);
    const parts = splitRruleParts(normalized);
    if (!parts) {
        return { ...base, mode: 'rrule', advancedRrule: normalized, unsupportedRrule: true };
    }

    const keys = Object.keys(parts);
    if (keys.some((key) => !SUPPORTED_RRULE_KEYS.has(key))) {
        const maybeEnd = { ...base };
        if (parts.COUNT) {
            maybeEnd.repeatEndMode = 'count';
            maybeEnd.repeatEndCount = clampRecurrenceNumber(Number(parts.COUNT), 1, 1000);
        } else if (parts.UNTIL) {
            maybeEnd.repeatEndMode = 'until';
            maybeEnd.repeatEndUntil = parseUntilToInputValue(parts.UNTIL);
        }
        return { ...maybeEnd, mode: 'rrule', advancedRrule: normalized, unsupportedRrule: true };
    }

    const next = { ...base, advancedRrule: normalized };
    if (parts.COUNT) {
        next.repeatEndMode = 'count';
        next.repeatEndCount = clampRecurrenceNumber(Number(parts.COUNT), 1, 1000);
    } else if (parts.UNTIL) {
        next.repeatEndMode = 'until';
        next.repeatEndUntil = parseUntilToInputValue(parts.UNTIL);
    }

    const freq = String(parts.FREQ || '').toUpperCase();
    if (!freq) {
        return { ...next, mode: 'rrule', unsupportedRrule: true };
    }

    const interval = clampRecurrenceNumber(Number(parts.INTERVAL || 1), 1, 1000);
    const bydayValues = String(parts.BYDAY || '')
        .split(',')
        .map((entry) => entry.trim().toUpperCase())
        .filter(Boolean);
    const bymonthdayValues = parseIntList(parts.BYMONTHDAY);
    const bymonthValues = parseIntList(parts.BYMONTH).filter((entry) => entry >= 1 && entry <= 12);
    const bysetposValue = parts.BYSETPOS ? Number(parts.BYSETPOS) : undefined;

    if (
        freq === 'DAILY' &&
        interval === 1 &&
        bydayValues.length === 0 &&
        bymonthdayValues.length === 0 &&
        bymonthValues.length === 0 &&
        bysetposValue == null
    ) {
        return { ...next, mode: 'daily' };
    }

    if (
        freq === 'WEEKLY' &&
        bymonthdayValues.length === 0 &&
        bymonthValues.length === 0 &&
        bysetposValue == null &&
        bydayValues.every((entry) => WEEKDAY_CODES.includes(entry as any))
    ) {
        if (interval === 1) {
            return { ...next, mode: 'weekly', customWeekDays: sortWeekdayCodes(bydayValues.length > 0 ? bydayValues : next.customWeekDays) };
        }
        if (interval === 2) {
            return { ...next, mode: 'biweekly', customWeekDays: sortWeekdayCodes(bydayValues.length > 0 ? bydayValues : next.customWeekDays) };
        }
    }

    if (
        freq === 'MONTHLY' &&
        interval === 1 &&
        bydayValues.length === 0 &&
        bymonthdayValues.length === 0 &&
        bymonthValues.length === 0 &&
        bysetposValue == null
    ) {
        return { ...next, mode: 'monthly' };
    }

    if (
        freq === 'YEARLY' &&
        interval === 1 &&
        bydayValues.length === 0 &&
        bymonthdayValues.length === 0 &&
        bymonthValues.length === 0 &&
        bysetposValue == null
    ) {
        return { ...next, mode: 'yearly' };
    }

    const asCustom = { ...next, mode: 'custom' as const, customInterval: interval, customExpanded: true };
    if (freq === 'DAILY') {
        // "Every 3 days, but not on Saturday" is more than its fields can say.
        const isPlain = bydayValues.length === 0 && bymonthdayValues.length === 0 && bymonthValues.length === 0 && bysetposValue == null;
        return isPlain ? { ...asCustom, customUnit: 'day' } : { ...next, mode: 'rrule', unsupportedRrule: true };
    }

    if (freq === 'WEEKLY') {
        if (bymonthdayValues.length > 0 || bymonthValues.length > 0 || bysetposValue != null) {
            return { ...next, mode: 'rrule', unsupportedRrule: true };
        }
        if (bydayValues.some((entry) => !WEEKDAY_CODES.includes(entry as any))) {
            return { ...next, mode: 'rrule', unsupportedRrule: true };
        }
        return { ...asCustom, customUnit: 'week', customWeekDays: sortWeekdayCodes(bydayValues.length > 0 ? bydayValues : asCustom.customWeekDays) };
    }

    if (freq === 'MONTHLY') {
        if (bymonthValues.length > 0) return { ...next, mode: 'rrule', unsupportedRrule: true };

        if (bymonthdayValues.length > 0) {
            const validDays = bymonthdayValues.filter((value) => value === -1 || (value >= 1 && value <= 31));
            if (validDays.length === 0) return { ...next, mode: 'rrule', unsupportedRrule: true };
            return {
                ...asCustom,
                customUnit: 'month',
                customMonthMode: 'days',
                customMonthDays: sortMonthDays(validDays),
            };
        }

        if (bydayValues.length > 0) {
            const pattern = decodeWeekPattern(bydayValues, Number.isFinite(bysetposValue as number) ? (bysetposValue as number) : undefined);
            if (!pattern) return { ...next, mode: 'rrule', unsupportedRrule: true };
            return {
                ...asCustom,
                customUnit: 'month',
                customMonthMode: 'week',
                customMonthOrdinal: pattern.ordinal,
                customMonthWeekday: pattern.token,
            };
        }

        return { ...asCustom, customUnit: 'month' };
    }

    if (freq === 'YEARLY') {
        const monthlySelection = sortMonthNumbers(bymonthValues);
        const yearState = {
            ...asCustom,
            customUnit: 'year' as const,
            customYearMonths: monthlySelection.length > 0 ? monthlySelection : [monthOfDate(startDateValue)],
        };

        if (bydayValues.length === 0 && bymonthdayValues.length === 0 && bysetposValue == null) {
            return yearState;
        }

        if (bymonthdayValues.length === 1 && bydayValues.length === 0 && bysetposValue == null) {
            const monthDay = bymonthdayValues[0];
            if (monthDay === -1 || (monthDay >= 1 && monthDay <= 5)) {
                return {
                    ...yearState,
                    customYearUseWeekday: true,
                    customYearWeekday: 'DAY',
                    customYearOrdinal: monthDay,
                };
            }
        }

        const pattern = decodeWeekPattern(bydayValues, Number.isFinite(bysetposValue as number) ? (bysetposValue as number) : undefined);
        if (!pattern) {
            return { ...next, mode: 'rrule', unsupportedRrule: true };
        }

        return {
            ...yearState,
            customYearUseWeekday: true,
            customYearWeekday: pattern.token,
            customYearOrdinal: pattern.ordinal,
        };
    }

    return { ...next, mode: 'rrule', unsupportedRrule: true };
}

function serializeRecurrenceToRrule(state: RecurrenceUiState, startDateValue: string): string {
    const startWeekday = weekdayCodeFromDate(startDateValue);
    const startMonthDay = dayOfMonthFromDate(startDateValue);

    if (state.mode === 'never') return '';

    const applyRepeatEnd = (baseRrule: string): string => {
        const normalized = normalizeRrule(baseRrule);
        if (!normalized) return '';
        const parts = normalized.replace(/^RRULE:/i, '').split(';').filter(Boolean);
        const noEndParts = parts.filter((entry) => !entry.toUpperCase().startsWith('COUNT=') && !entry.toUpperCase().startsWith('UNTIL='));
        if (state.repeatEndMode === 'count') {
            noEndParts.push(`COUNT=${clampRecurrenceNumber(state.repeatEndCount, 1, 1000)}`);
        } else if (state.repeatEndMode === 'until') {
            const untilToken = buildUntilToken(state.repeatEndUntil);
            if (untilToken) {
                noEndParts.push(`UNTIL=${untilToken}`);
            }
        }
        return noEndParts.length > 0 ? `RRULE:${noEndParts.join(';')}` : '';
    };

    if (state.mode === 'rrule') {
        return applyRepeatEnd(state.advancedRrule);
    }

    let freq = '';
    let interval = 1;
    let byday: string[] = [];
    let bymonthday: number[] = [];
    let bymonth: number[] = [];
    let bysetpos: number | undefined;

    if (state.mode === 'daily') {
        freq = 'DAILY';
    } else if (state.mode === 'weekly') {
        freq = 'WEEKLY';
        byday = sortWeekdayCodes(state.customWeekDays.length > 0 ? state.customWeekDays : [startWeekday]);
    } else if (state.mode === 'biweekly') {
        freq = 'WEEKLY';
        interval = 2;
        byday = sortWeekdayCodes(state.customWeekDays.length > 0 ? state.customWeekDays : [startWeekday]);
    } else if (state.mode === 'monthly') {
        freq = 'MONTHLY';
    } else if (state.mode === 'yearly') {
        freq = 'YEARLY';
    } else if (state.mode === 'custom') {
        interval = clampRecurrenceNumber(state.customInterval, 1, 1000);
        if (state.customUnit === 'day') {
            freq = 'DAILY';
        } else if (state.customUnit === 'week') {
            freq = 'WEEKLY';
            byday = sortWeekdayCodes(state.customWeekDays.length > 0 ? state.customWeekDays : [startWeekday]);
        } else if (state.customUnit === 'month') {
            freq = 'MONTHLY';
            if (state.customMonthMode === 'days') {
                const days = state.customMonthDays.length > 0 ? state.customMonthDays : [startMonthDay];
                bymonthday = sortMonthDays(days);
            } else {
                const ordinal = [1, 2, 3, 4, 5, -1].includes(state.customMonthOrdinal) ? state.customMonthOrdinal : 1;
                if (state.customMonthWeekday === 'DAY') {
                    bymonthday = [ordinal === -1 ? -1 : ordinal];
                } else if (state.customMonthWeekday === 'WEEKDAY' || state.customMonthWeekday === 'WEEKEND') {
                    byday = weekdayTokenToByday(state.customMonthWeekday);
                    bysetpos = ordinal;
                } else {
                    byday = [`${ordinal === -1 ? '-1' : String(ordinal)}${state.customMonthWeekday}`];
                }
            }
        } else {
            freq = 'YEARLY';
            const yearMonths = sortMonthNumbers(state.customYearMonths);
            if (!(yearMonths.length === 1 && yearMonths[0] === monthOfDate(startDateValue))) {
                bymonth = yearMonths;
            }
            if (state.customYearUseWeekday) {
                const ordinal = [1, 2, 3, 4, 5, -1].includes(state.customYearOrdinal) ? state.customYearOrdinal : 1;
                if (state.customYearWeekday === 'DAY') {
                    bymonthday = [ordinal === -1 ? -1 : ordinal];
                } else if (state.customYearWeekday === 'WEEKDAY' || state.customYearWeekday === 'WEEKEND') {
                    byday = weekdayTokenToByday(state.customYearWeekday);
                    bysetpos = ordinal;
                } else {
                    byday = [`${ordinal === -1 ? '-1' : String(ordinal)}${state.customYearWeekday}`];
                }
            }
        }
    }

    if (!freq) return '';

    const parts: string[] = [`FREQ=${freq}`];
    if (interval > 1) {
        parts.push(`INTERVAL=${interval}`);
    }
    if (bymonth.length > 0) {
        parts.push(`BYMONTH=${bymonth.join(',')}`);
    }
    if (bymonthday.length > 0) {
        parts.push(`BYMONTHDAY=${bymonthday.join(',')}`);
    }
    if (byday.length > 0) {
        parts.push(`BYDAY=${byday.join(',')}`);
    }
    if (bysetpos != null) {
        parts.push(`BYSETPOS=${bysetpos}`);
    }

    return applyRepeatEnd(`RRULE:${parts.join(';')}`);
}

function recurrenceSummary(state: RecurrenceUiState, startDateValue: string): string {
    if (state.mode === 'never') return 'Never';
    if (state.mode === 'daily') return 'Every day';
    if (state.mode === 'monthly') return 'Every month';
    if (state.mode === 'yearly') return 'Every year';
    if (state.mode === 'rrule') return state.unsupportedRrule ? 'Custom RRULE string (advanced)' : 'Custom RRULE string';

    if (state.mode === 'weekly' || state.mode === 'biweekly') {
        const base = state.mode === 'weekly' ? 'Every week' : 'Every 2 weeks';
        const selectedDays = sortWeekdayCodes(state.customWeekDays.length > 0 ? state.customWeekDays : [weekdayCodeFromDate(startDateValue)]);
        if (shouldUseWeekdaysLabel(selectedDays)) {
            return `${base} on weekdays`;
        }
        if (shouldUseWeekendsLabel(selectedDays)) {
            return `${base} on weekends`;
        }
        const labels = selectedDays.map((entry) => weekdayTokenLabel(entry as WeekdayToken));
        return `${base} on ${humanJoin(labels)}`;
    }

    const interval = clampRecurrenceNumber(state.customInterval, 1, 1000);
    const base = interval === 1 ? `Every ${singularOrPlural(state.customUnit, 1)}` : `Every ${interval} ${singularOrPlural(state.customUnit, interval)}`;

    if (state.customUnit === 'day') return base;

    if (state.customUnit === 'week') {
        const selectedDays = sortWeekdayCodes(state.customWeekDays.length > 0 ? state.customWeekDays : [weekdayCodeFromDate(startDateValue)]);
        if (shouldUseWeekdaysLabel(selectedDays)) {
            return `${base} on weekdays`;
        }
        if (shouldUseWeekendsLabel(selectedDays)) {
            return `${base} on weekends`;
        }
        const labels = selectedDays.map((entry) => weekdayTokenLabel(entry as WeekdayToken));
        return `${base} on ${humanJoin(labels)}`;
    }

    if (state.customUnit === 'month') {
        if (state.customMonthMode === 'days') {
            const selectedDays = sortMonthDays(state.customMonthDays.length > 0 ? state.customMonthDays : [dayOfMonthFromDate(startDateValue)]);
            const dayLabels = selectedDays.map((entry) => (entry === -1 ? 'last day' : ordinalSuffix(entry)));
            return `${base} on the ${humanJoin(dayLabels)}`;
        }

        const ordinal = ordinalLabel(state.customMonthOrdinal);
        const weekday = state.customMonthWeekday;
        if (weekday === 'DAY') return `${base} on the ${ordinal} day of the month`;
        if (weekday === 'WEEKDAY') return `${base} on the ${ordinal} weekday of the month`;
        if (weekday === 'WEEKEND') return `${base} on the ${ordinal} weekend day of the month`;
        return `${base} on the ${ordinal} ${weekdayTokenLabel(weekday)} of the month`;
    }

    const startMonth = monthOfDate(startDateValue);
    const sortedMonths = sortMonthNumbers(state.customYearMonths);
    const includeMonthPhrase = !(sortedMonths.length === 1 && sortedMonths[0] === startMonth);
    const months = sortedMonths
        .map((monthNumber) => MONTH_OPTIONS.find((month) => month.value === monthNumber)?.label)
        .filter(Boolean) as string[];

    if (!state.customYearUseWeekday) {
        if (!includeMonthPhrase || months.length === 0) return base;
        return `${base} in ${humanJoin(months)}`;
    }

    const ordinal = ordinalLabel(state.customYearOrdinal);
    const weekday = state.customYearWeekday;
    if (!includeMonthPhrase || months.length === 0) {
        if (weekday === 'DAY') return `${base} on the ${ordinal} day`;
        if (weekday === 'WEEKDAY') return `${base} on the ${ordinal} weekday`;
        if (weekday === 'WEEKEND') return `${base} on the ${ordinal} weekend day`;
        return `${base} on the ${ordinal} ${weekdayTokenLabel(weekday)}`;
    }

    if (weekday === 'DAY') return `${base} on the ${ordinal} day of ${humanJoin(months)}`;
    if (weekday === 'WEEKDAY') return `${base} on the ${ordinal} weekday of ${humanJoin(months)}`;
    if (weekday === 'WEEKEND') return `${base} on the ${ordinal} weekend day of ${humanJoin(months)}`;
    return `${base} on the ${ordinal} ${weekdayTokenLabel(weekday)} of ${humanJoin(months)}`;
}

function getLocalTimeZone(): string {
    try {
        const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return resolved || 'UTC';
    } catch {
        return 'UTC';
    }
}

function isValidTimeZone(value: string) {
    try {
        Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
        return true;
    } catch {
        return false;
    }
}

function resolveTimeZone(value: string | null | undefined) {
    const trimmed = String(value || '').trim();
    if (trimmed && isValidTimeZone(trimmed)) {
        return trimmed;
    }
    return getLocalTimeZone();
}

function getDateTimePartsInTimeZone(value: Date, timeZone: string) {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(value);
    const getPart = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value || 0);

    return {
        year: getPart('year'),
        month: getPart('month'),
        day: getPart('day'),
        hour: getPart('hour'),
        minute: getPart('minute'),
        second: getPart('second'),
    };
}

function formatDateInputInTimeZone(value: Date, timeZone: string) {
    const parts = getDateTimePartsInTimeZone(value, timeZone);
    return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function formatTimeInputInTimeZone(value: Date, timeZone: string) {
    const parts = getDateTimePartsInTimeZone(value, timeZone);
    return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function formatHumanDateInTimeZone(value: Date, timeZone: string) {
    return dayName(formatDateInputInTimeZone(value, timeZone), 'full');
}

function formatClockInTimeZone(value: Date, timeZone: string) {
    return new Intl.DateTimeFormat(undefined, {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
    })
        .format(value)
        .replace(/\s?(AM|PM)$/i, (match) => match.toLowerCase());
}

function getTimeZoneShortLabel(value: Date, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'short',
    }).formatToParts(value);
    return parts.find((part) => part.type === 'timeZoneName')?.value || timeZone;
}

function formatTimeRangeInTimeZone(start: Date, end: Date, timeZone: string, includeZoneLabel = false) {
    const timeRange = `from ${formatClockInTimeZone(start, timeZone)} to ${formatClockInTimeZone(end, timeZone)}`;
    if (!includeZoneLabel) {
        return timeRange;
    }
    return `${timeRange} (${getTimeZoneShortLabel(start, timeZone)})`;
}

function parseZonedDateTime(dateValue: string, timeValue: string, timeZone: string): Date | null {
    if (!dateValue || !timeValue) return null;
    const [year, month, day] = dateValue.split('-').map(Number);
    const [hour, minute] = timeValue.split(':').map(Number);
    if (
        !Number.isFinite(year) ||
        !Number.isFinite(month) ||
        !Number.isFinite(day) ||
        !Number.isFinite(hour) ||
        !Number.isFinite(minute)
    ) {
        return null;
    }

    let guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    for (let index = 0; index < 4; index += 1) {
        const parts = getDateTimePartsInTimeZone(guess, timeZone);
        const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
        const actualUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
        const diffMs = desiredUtc - actualUtc;
        if (diffMs === 0) {
            return guess;
        }
        guess = new Date(guess.getTime() + diffMs);
    }

    return guess;
}

function summarizeRecurrenceForEvent(summary: string, mode: RepeatMode) {
    if (mode === 'never') return 'Does not repeat';
    if (mode === 'daily') return 'Repeats daily';
    if (mode === 'weekly') return 'Repeats weekly';
    if (mode === 'biweekly') return 'Repeats every 2 weeks';
    if (mode === 'monthly') return 'Repeats monthly';
    if (mode === 'yearly') return 'Repeats yearly';
    return `Repeats: ${summary}`;
}

function summarizeAlert(formData: EventFormData) {
    if (!formData.alarmEnabled) return 'No alerts';
    if (formData.alarmTriggerMode === 'relative') {
        const minutes = Number(formData.alarmTriggerMinutesBefore || 0);
        if (Number.isFinite(minutes) && minutes > 0) {
            return `Alert ${minutes} minute${minutes === 1 ? '' : 's'} before start`;
        }
        return 'Alert at start time';
    }
    return formData.alarmTriggerAt ? 'Alert at a specific date and time' : 'Alert enabled';
}

function startOfDayDate(value: Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function normalizeRrule(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) return '';
    return trimmed.toUpperCase().startsWith('RRULE:') ? trimmed : `RRULE:${trimmed}`;
}

function parseCsvList(value: string): string[] {
    return value
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}

function parseExdateTokenToDateOnly(token: string): string | null {
    const trimmed = token.trim();
    if (!trimmed) return null;

    const hyphenDateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (hyphenDateMatch) {
        const parsed = parseISO(`${hyphenDateMatch[1]}T00:00:00`);
        return Number.isNaN(parsed.getTime()) ? null : hyphenDateMatch[1];
    }

    const compactMatch = trimmed.match(/^(\d{4})(\d{2})(\d{2})/);
    if (compactMatch) {
        const normalized = `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
        const parsed = parseISO(`${normalized}T00:00:00`);
        return Number.isNaN(parsed.getTime()) ? null : normalized;
    }

    const parsed = parseISO(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return format(parsed, 'yyyy-MM-dd');
}

function collectRecurrenceLineTokens(lines: unknown, prefix: 'RDATE' | 'EXDATE'): string[] {
    if (!Array.isArray(lines)) return [];
    const results: string[] = [];

    for (const line of lines) {
        if (typeof line !== 'string') continue;
        const trimmed = line.trim();
        if (!trimmed.toUpperCase().startsWith(prefix)) continue;
        const splitIndex = trimmed.indexOf(':');
        if (splitIndex < 0) continue;
        results.push(...parseCsvList(trimmed.slice(splitIndex + 1)));
    }

    return results;
}

function normalizeDateOnlyList(values: string[]): string[] {
    return Array.from(
        new Set(
            values
                .map((entry) => parseExdateTokenToDateOnly(entry))
                .filter(Boolean) as string[]
        )
    ).sort((left, right) => left.localeCompare(right));
}

function buildDateListFromRows(rows: RecurrenceExceptionRow[]): string[] {
    const collected: string[] = [];

    for (const row of rows) {
        if (row.mode === 'date') {
            const normalized = parseExdateTokenToDateOnly(row.date);
            if (normalized) {
                collected.push(normalized);
            }
            continue;
        }

        const start = parseExdateTokenToDateOnly(row.rangeStart);
        const end = parseExdateTokenToDateOnly(row.rangeEnd);
        if (!start || !end) continue;

        const startDate = parseISO(`${start}T00:00:00`);
        const endDate = parseISO(`${end}T00:00:00`);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) continue;

        const rangeStart = startDate.getTime() <= endDate.getTime() ? startDate : endDate;
        const rangeEnd = startDate.getTime() <= endDate.getTime() ? endDate : startDate;
        let cursor = rangeStart;

        while (cursor.getTime() <= rangeEnd.getTime()) {
            collected.push(format(cursor, 'yyyy-MM-dd'));
            cursor = addDays(cursor, 1);
        }
    }

    return normalizeDateOnlyList(collected);
}

function normalizeStoredRecurrenceExceptionRows(value: unknown): StoredRecurrenceExceptionRow[] {
    if (!Array.isArray(value)) return [];

    const rows: StoredRecurrenceExceptionRow[] = [];
    for (const row of value) {
        if (!row || typeof row !== 'object') continue;
        const source = row as Record<string, unknown>;
        const mode = String(source.mode || '').toLowerCase();

        if (mode === 'range') {
            const start = parseExdateTokenToDateOnly(String(source.rangeStart || source.start || ''));
            const end = parseExdateTokenToDateOnly(String(source.rangeEnd || source.end || ''));
            if (!start || !end) continue;
            const [rangeStart, rangeEnd] = start.localeCompare(end) <= 0 ? [start, end] : [end, start];
            rows.push({
                mode: 'range',
                date: rangeStart,
                rangeStart,
                rangeEnd,
            });
            continue;
        }

        const date = parseExdateTokenToDateOnly(String(source.date || source.rangeStart || source.start || ''));
        if (!date) continue;
        rows.push({
            mode: 'date',
            date,
            rangeStart: date,
            rangeEnd: date,
        });
    }

    return rows;
}

/** The days a list in the form names: one, or a run of them. Rows still missing a date are left out. */
function dayRunsOf(rows: RecurrenceExceptionRow[]): DayRun[] {
    return rows.flatMap(({ mode, date, rangeStart, rangeEnd }) => {
        const [first, last] = mode === 'date' ? [date, date] : [rangeStart || rangeEnd, rangeEnd || rangeStart].sort();
        return isDay(first) && isDay(last) ? [{ mode, first, last }] : [];
    });
}

/** The rule these settings make, or `null` for never. */
const ruleOf = (state: RecurrenceUiState, startDate: string) => serializeRecurrenceToRrule(state, startDate).replace(/^RRULE:/i, '') || null;

const isClock = (time: string) => /^\d{2}:\d{2}$/.test(time);
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The repeat settings after the event's day changed: those that said only what day it was on say the new one. */
function followStart(state: RecurrenceUiState, from: string, to: string): RecurrenceUiState {
    if (from === to || !isDay(from) || !isDay(to)) return state;
    const [before, after] = [getDefaultRecurrenceUiState(from), getDefaultRecurrenceUiState(to)];
    const next: RecurrenceUiState = { ...state };
    const follow = <Key extends keyof RecurrenceUiState>(key: Key) => {
        if (JSON.stringify(state[key]) === JSON.stringify(before[key])) next[key] = after[key];
    };
    follow('customWeekDays');
    follow('customMonthDays');
    follow('customMonthWeekday');
    follow('customYearMonths');
    follow('customYearWeekday');
    return next;
}

function parseOptionalInt(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return undefined;
    return Math.trunc(parsed);
}

function toDatetimeLocalValue(value?: string): string {
    if (!value) return '';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '';
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    const hour = String(parsed.getHours()).padStart(2, '0');
    const minute = String(parsed.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hour}:${minute}`;
}

function deriveAlarmDefaults(selectedEvent: CalendarItem | null) {
    const firstAlarm = Array.isArray(selectedEvent?.alarms) ? selectedEvent?.alarms?.[0] : null;
    if (!firstAlarm) {
        return {
            alarmEnabled: false,
            alarmAction: DEFAULT_ALARM_ACTION,
            alarmTriggerMode: DEFAULT_ALARM_TRIGGER_MODE,
            alarmTriggerMinutesBefore: '15',
            alarmTriggerAt: '',
            alarmRepeatCount: '',
            alarmRepeatDurationMinutes: '',
            alarmRepeatUntilAcknowledged: false,
        };
    }

    const normalizedAction = String(firstAlarm.action || DEFAULT_ALARM_ACTION).toLowerCase();
    const triggerOffsetMinutes =
        typeof firstAlarm.triggerOffsetMinutesBeforeStart === 'number'
            ? firstAlarm.triggerOffsetMinutesBeforeStart
            : typeof firstAlarm.triggerOffsetSeconds === 'number'
              ? Math.round(firstAlarm.triggerOffsetSeconds / 60)
              : 15;
    const absoluteTrigger = firstAlarm.triggerAt ? toDatetimeLocalValue(firstAlarm.triggerAt) : '';
    const triggerMode = firstAlarm.triggerAt || String(firstAlarm.triggerType || '').toLowerCase() === 'absolute' ? 'absolute' : 'relative';
    const repeatUntilAcknowledged = Boolean(firstAlarm.repeatUntilAcknowledged);

    return {
        alarmEnabled: true,
        alarmAction: repeatUntilAcknowledged
            ? 'audioUntilAck'
            : normalizedAction === 'audio'
              ? 'audio'
              : normalizedAction === 'display'
                ? 'display'
                : normalizedAction,
        alarmTriggerMode: triggerMode,
        alarmTriggerMinutesBefore: String(Math.max(0, triggerOffsetMinutes)),
        alarmTriggerAt: absoluteTrigger,
        alarmRepeatCount: firstAlarm.repeatCount != null ? String(firstAlarm.repeatCount) : '',
        alarmRepeatDurationMinutes: firstAlarm.repeatDurationMinutes != null ? String(firstAlarm.repeatDurationMinutes) : '',
        alarmRepeatUntilAcknowledged: repeatUntilAcknowledged,
    };
}

const ALARM_FIELDS = [
    'alarmEnabled',
    'alarmAction',
    'alarmTriggerMode',
    'alarmTriggerMinutesBefore',
    'alarmTriggerAt',
    'alarmRepeatCount',
    'alarmRepeatDurationMinutes',
    'alarmRepeatUntilAcknowledged',
] as const satisfies ReadonlyArray<keyof EventFormData>;

interface LoadedEvent {
    formData: EventFormData;
    recurrenceUi: RecurrenceUiState;
    takenOut: DayRun[];
    added: DayRun[];
}

/** What someone's words gave the form, by its parts. */
interface Heard {
    title?: string;
    when?: Pick<EventFormData, 'isAllDay' | 'startDate' | 'endDate' | 'startTime' | 'endTime'>;
    rrule?: string;
    except?: string[];
    keeps?: KeepsTo;
    memberIds?: string[];
    tags?: string[];
}
interface TypedWords {
    words: string;
    leftOut: string[];
    parts: TypedPart[];
    heard: Heard;
}
const NOTHING_TYPED: TypedWords = { words: '', leftOut: [], parts: [], heard: {} };

const AddEventForm = ({
    selectedDate,
    selectedEvent,
    initialDraft = null,
    storedItems,
    onClose,
    defaultStartTime = '10:00',
    onMake,
    showsGregorian = true,
    showsNepali = true,
}: AddEventFormProps) => {
    const keepsNew: KeepsTo = showsGregorian ? 'gregorian' : 'nepali';
    // Who is signed in is the session's to say, from the first render.
    const { principal } = useSession();
    const [formData, setFormData] = useState<EventFormData>(() => buildCreateEventFormData(selectedDate, initialDraft, defaultStartTime, keepsNew));
    const typedInputRef = useRef<HTMLInputElement>(null);
    /** A title someone wrote stays, whatever the words above it say. */
    const isTitleOwnRef = useRef(false);
    const submitLockRef = useRef(false);
    const isMountedRef = useRef(true);
    const recurrenceExceptionIdRef = useRef(1);
    const recurrenceRdateIdRef = useRef(1);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [recurrenceUi, setRecurrenceUi] = useState<RecurrenceUiState>(() =>
        getDefaultRecurrenceUiState(buildCreateEventFormData(selectedDate, initialDraft, defaultStartTime, keepsNew).startDate)
    );
    const [exceptionsEnabled, setExceptionsEnabled] = useState(false);
    const [recurrenceExceptions, setRecurrenceExceptions] = useState<RecurrenceExceptionRow[]>([]);
    const [rdatesEnabled, setRdatesEnabled] = useState(false);
    const [recurrenceRdates, setRecurrenceRdates] = useState<RecurrenceExceptionRow[]>([]);
    const [selectedFamilyMemberIds, setSelectedFamilyMemberIds] = useState<string[]>([]);
    const { ask: askWhichDates, dialog: whichDatesDialog } = useDateScope();
    /** The event as it was when the form opened on it, for telling what was changed. */
    const [loaded, setLoaded] = useState<LoadedEvent | null>(null);
    const [typed, setTyped] = useState<TypedWords>(NOTHING_TYPED);
    const [exampleTurn] = useState(nextExample);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [selectedTags, setSelectedTags] = useState<CalendarTag[]>([]);
    const [tagDraft, setTagDraft] = useState('');
    const memberGridRef = useRef<HTMLDivElement>(null);
    const lastLoadedSourceRef = useRef(selectedEvent ? '' : buildCreateDraftSourceKey(selectedDate, initialDraft));
    const [memberGridWidth, setMemberGridWidth] = useState(0);
    const familyMembersQuery = useFamilyMembers();
    const tagsQuery = useCalendarTags();
    const familyMembers = familyMembersQuery.data;
    const calendarTags = tagsQuery.data;
    const example = useMemo(
        () => typedExample(exampleTurn, familyMembers.filter((member) => member.id !== principal.familyMemberId), { showsNepali }),
        [exampleTurn, familyMembers, principal.familyMemberId, showsNepali]
    );
    const availableCalendarTags = useMemo(
        () => sortCalendarTagRecords(dedupeCalendarTagRecords(calendarTags)),
        [calendarTags]
    );
    const availableCalendarTagByKey = useMemo(
        () => new Map(availableCalendarTags.map((tag) => [String(tag.normalizedName || normalizeCalendarTagKey(tag.name)), tag])),
        [availableCalendarTags]
    );
    const selectedMasterEvent = (((selectedEvent as any)?.__masterEvent as CalendarItem | undefined) || selectedEvent) ?? null;
    const isImportedEvent = Boolean(
        selectedEvent &&
            (selectedEvent.sourceReadOnly || String(selectedEvent.sourceType || '').trim().toLowerCase() === 'apple-caldav')
    );
    /** One date of a repeating event that was changed by itself, and so has nothing to say of how it repeats. */
    const isOneDate = Boolean(selectedEvent?.recurringEventId);

    const selectedFamilyMembersById = useMemo(() => {
        const byId = new Map<string, FamilyMember>();
        for (const member of familyMembers) {
            byId.set(member.id, member);
        }

        for (const member of selectedEvent?.pertainsTo || []) {
            if (!byId.has(member.id)) {
                byId.set(member.id, member);
            }
        }

        return byId;
    }, [familyMembers, selectedEvent]);
    const selectedTagKeys = useMemo(
        () => new Set(selectedTags.map((tag) => String(tag.normalizedName || normalizeCalendarTagKey(tag.name)).trim()).filter(Boolean)),
        [selectedTags]
    );
    const tagSuggestions = useMemo(() => {
        const draftKey = normalizeCalendarTagKey(tagDraft);
        return availableCalendarTags
            .filter((tag) => !selectedTagKeys.has(String(tag.normalizedName || normalizeCalendarTagKey(tag.name)).trim()))
            .filter((tag) => !draftKey || String(tag.normalizedName || '').includes(draftKey))
            .slice(0, 8);
    }, [availableCalendarTags, selectedTagKeys, tagDraft]);
    const canRepeat = !isOneDate && recurrenceUi.mode !== 'never';
    const canEditImportedTags = !isSubmitting;
    const detailsReadOnly = false;

    // How it keeps to its Nepali date, if it can. One that has not left its day keeps the date it had there.
    const nepali = useMemo(
        () => (isDay(formData.startDate) ? keepingNepali(ruleOf(recurrenceUi, formData.startDate), formData.startDate, loaded?.formData.startDate === formData.startDate ? selectedEvent?.nepaliStart : null) : null),
        [formData.startDate, loaded, recurrenceUi, selectedEvent]
    );
    const nepaliStart = nepaliStartAs(formData.keeps, nepali);
    const recurrenceSummaryText = useMemo(() => {
        const day = formData.startDate;
        // A rule is only asked about the event's own clock, so that may as well be UTC.
        const at = formData.isAllDay ? day : `${day}T${formData.startTime}:00.000Z`;
        const inWords = (rrule: string | null) => (isDay(day) ? repeatsInWords({ id: '', isAllDay: formData.isAllDay, startDate: at, endDate: at, timeZone: formData.isAllDay ? null : 'UTC', rrule, nepaliStart }) : null);
        const own = nepaliStart && nepali ? inWords(nepali.rrule) : recurrenceUi.mode === 'rrule' ? inWords(ruleOf(recurrenceUi, day)) : null;
        return own ?? recurrenceSummary(recurrenceUi, day || format(new Date(), 'yyyy-MM-dd'));
    }, [formData.isAllDay, formData.startDate, formData.startTime, nepali, nepaliStart, recurrenceUi]);
    const expandedExceptionDates = useMemo(
        () => (exceptionsEnabled ? buildDateListFromRows(recurrenceExceptions) : []),
        [exceptionsEnabled, recurrenceExceptions]
    );
    const exceptionsSummaryText = useMemo(() => {
        if (!exceptionsEnabled) return 'Off';
        const count = expandedExceptionDates.length;
        return count === 0 ? 'On' : `${count} excluded date${count === 1 ? '' : 's'}`;
    }, [exceptionsEnabled, expandedExceptionDates.length]);
    const expandedRdates = useMemo(
        () => (rdatesEnabled ? buildDateListFromRows(recurrenceRdates) : []),
        [rdatesEnabled, recurrenceRdates]
    );
    const rdatesSummaryText = useMemo(() => {
        if (!rdatesEnabled) return 'Off';
        const count = expandedRdates.length;
        return count === 0 ? 'On' : `${count} extra date${count === 1 ? '' : 's'}`;
    }, [rdatesEnabled, expandedRdates.length]);
    const repeatEndSummaryText = useMemo(() => {
        if (recurrenceUi.mode === 'never') return 'No end (does not repeat)';
        if (recurrenceUi.repeatEndMode === 'forever') return 'Repeat forever';
        if (recurrenceUi.repeatEndMode === 'count') {
            const count = clampRecurrenceNumber(recurrenceUi.repeatEndCount, 1, 1000);
            return `End after ${count} occurrence${count === 1 ? '' : 's'}`;
        }
        if (!recurrenceUi.repeatEndUntil) return 'Ends on a specific date';
        return isDay(recurrenceUi.repeatEndUntil) ? `Ends on ${dayName(recurrenceUi.repeatEndUntil, 'full')}` : 'Ends on a specific date';
    }, [recurrenceUi]);
    const localTimeZone = useMemo(() => getLocalTimeZone(), []);
    const effectiveEventTimeZone = useMemo(() => resolveTimeZone(formData.timeZone), [formData.timeZone]);
    const summaryLines = useMemo(() => {
        const lines: string[] = [];
        const startInstant = formData.isAllDay
            ? parseISO(`${formData.startDate || format(new Date(), 'yyyy-MM-dd')}T00:00:00`)
            : parseZonedDateTime(formData.startDate, formData.startTime, effectiveEventTimeZone);
        const endInstant = formData.isAllDay
            ? parseISO(`${formData.endDate || formData.startDate || format(new Date(), 'yyyy-MM-dd')}T00:00:00`)
            : parseZonedDateTime(formData.endDate, formData.endTime, effectiveEventTimeZone);

        if (startInstant && !Number.isNaN(startInstant.getTime())) {
            const localDateEnd = endInstant && !Number.isNaN(endInstant.getTime()) ? endInstant : startInstant;
            const sameLocalDay = formatDateInputInTimeZone(startInstant, localTimeZone) === formatDateInputInTimeZone(localDateEnd, localTimeZone);
            lines.push(
                sameLocalDay
                    ? formatHumanDateInTimeZone(startInstant, localTimeZone)
                    : `${formatHumanDateInTimeZone(startInstant, localTimeZone)} - ${formatHumanDateInTimeZone(localDateEnd, localTimeZone)}`
            );
        }

        if (!formData.isAllDay && startInstant && endInstant && !Number.isNaN(startInstant.getTime()) && !Number.isNaN(endInstant.getTime())) {
            lines.push(formatTimeRangeInTimeZone(startInstant, endInstant, localTimeZone));
            if (effectiveEventTimeZone !== localTimeZone) {
                lines.push(formatTimeRangeInTimeZone(startInstant, endInstant, effectiveEventTimeZone, true));
            }
        } else if (formData.isAllDay) {
            lines.push('All day');
        }

        lines.push(isOneDate ? 'One date of a repeating event' : summarizeRecurrenceForEvent(recurrenceSummaryText, recurrenceUi.mode));

        if (selectedFamilyMemberIds.length === 0) {
            lines.push('Pertains to everyone');
        } else {
            const names = selectedFamilyMemberIds
                .map((memberId) => selectedFamilyMembersById.get(memberId)?.name || 'Unknown member')
                .filter(Boolean);
            lines.push(`Pertains to ${humanJoin(names)}`);
        }

        lines.push(summarizeAlert(formData));
        return lines;
    }, [
        effectiveEventTimeZone,
        formData.alarmEnabled,
        formData.endDate,
        formData.endTime,
        formData.isAllDay,
        formData.startDate,
        formData.startTime,
        isOneDate,
        localTimeZone,
        recurrenceSummaryText,
        recurrenceUi.mode,
        selectedFamilyMemberIds,
        selectedFamilyMembersById,
    ]);

    useEffect(() => {
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        const gridElement = memberGridRef.current;
        if (!gridElement) return;

        const updateWidth = () => {
            setMemberGridWidth(gridElement.clientWidth);
        };

        updateWidth();
        const raf = window.requestAnimationFrame(updateWidth);

        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(updateWidth);
            observer.observe(gridElement);

            return () => {
                window.cancelAnimationFrame(raf);
                observer.disconnect();
            };
        }

        window.addEventListener('resize', updateWidth);
        return () => {
            window.cancelAnimationFrame(raf);
            window.removeEventListener('resize', updateWidth);
        };
    }, [familyMembers.length]);

    const useThreeColumnMemberGrid = useMemo(() => {
        if (familyMembers.length < 3 || memberGridWidth <= 0 || typeof document === 'undefined') {
            return false;
        }

        const visibleRowsAtTwoWide = Math.max(1, Math.floor(MEMBER_GRID_MAX_HEIGHT_PX / MEMBER_GRID_ROW_HEIGHT_PX));
        const twoWideWouldScroll = Math.ceil(familyMembers.length / 2) > visibleRowsAtTwoWide;
        if (!twoWideWouldScroll) {
            return false;
        }

        const estimatedColumnWidth = (memberGridWidth - MEMBER_GRID_GAP_PX * 2) / 3;
        const maxTextWidth = estimatedColumnWidth - MEMBER_GRID_CHROME_WIDTH_PX;
        if (!Number.isFinite(maxTextWidth) || maxTextWidth <= 0) {
            return false;
        }

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) {
            return false;
        }
        context.font = MEMBER_GRID_TEXT_FONT;

        return familyMembers.every((member) => {
            const label = member.name || 'Unnamed member';
            return context.measureText(label).width <= maxTextWidth;
        });
    }, [familyMembers, memberGridWidth]);

    useEffect(() => {
        if ((!selectedDate && !initialDraft) || selectedEvent) {
            return;
        }

        const raf = window.requestAnimationFrame(() => {
            typedInputRef.current?.focus();
        });

        return () => {
            window.cancelAnimationFrame(raf);
        };
    }, [initialDraft, selectedDate, selectedEvent]);

    useEffect(() => {
        if (selectedEvent) {
            const selectedSourceKey = `event:${selectedEvent.id}:${String(selectedEvent.updatedAt || selectedEvent.lastModified || selectedEvent.startDate || '')}`;
            if (lastLoadedSourceRef.current === selectedSourceKey) {
                return;
            }
            lastLoadedSourceRef.current = selectedSourceKey;
            const recurrenceSourceEvent = selectedMasterEvent ?? selectedEvent;
            const eventTimeZone = resolveTimeZone(selectedEvent.timeZone || getLocalTimeZone());
            const startInstant = parseISO(selectedEvent.startDate);
            const endInstantForInputs = parseISO(selectedEvent.endDate);
            const startDate =
                selectedEvent.isAllDay || Number.isNaN(startInstant.getTime())
                    ? selectedEvent.startDate
                    : formatDateInputInTimeZone(startInstant, eventTimeZone);
            const exclusiveEndDate = selectedEvent.isAllDay ? parseISO(selectedEvent.endDate) : null;
            const endDate =
                selectedEvent.isAllDay && exclusiveEndDate && !Number.isNaN(exclusiveEndDate.getTime())
                    ? format(addDays(exclusiveEndDate, -1), 'yyyy-MM-dd')
                    : selectedEvent.isAllDay
                      ? selectedEvent.startDate
                      : Number.isNaN(endInstantForInputs.getTime())
                        ? format(parseISO(selectedEvent.endDate), 'yyyy-MM-dd')
                        : formatDateInputInTimeZone(endInstantForInputs, eventTimeZone);
            const startTime =
                selectedEvent.isAllDay || Number.isNaN(startInstant.getTime())
                    ? defaultStartTime
                    : formatTimeInputInTimeZone(startInstant, eventTimeZone);
            const endTime = selectedEvent.isAllDay
                ? format(addHours(parse(defaultStartTime, 'HH:mm', new Date()), 1), 'HH:mm')
                : Number.isNaN(endInstantForInputs.getTime())
                  ? format(parseISO(selectedEvent.endDate), 'HH:mm')
                  : formatTimeInputInTimeZone(endInstantForInputs, eventTimeZone);
            const alarmDefaults = deriveAlarmDefaults(selectedEvent);
            const loadedExdateTokens = normalizeDateOnlyList([
                ...(Array.isArray(recurrenceSourceEvent.exdates) ? recurrenceSourceEvent.exdates.map((entry) => String(entry)) : []),
                ...collectRecurrenceLineTokens(recurrenceSourceEvent.recurrenceLines, 'EXDATE'),
            ]);
            const loadedRdateTokens = normalizeDateOnlyList([
                ...(Array.isArray(recurrenceSourceEvent.rdates) ? recurrenceSourceEvent.rdates.map((entry) => String(entry)) : []),
                ...collectRecurrenceLineTokens(recurrenceSourceEvent.recurrenceLines, 'RDATE'),
            ]);
            const storedExceptionRows = normalizeStoredRecurrenceExceptionRows((recurrenceSourceEvent as any)?.xProps?.recurrenceExceptionRows);
            const exceptionRowsToRender =
                storedExceptionRows.length > 0
                    ? storedExceptionRows
                    : loadedExdateTokens.map((dateOnly) => ({
                          mode: 'date' as const,
                          date: dateOnly,
                          rangeStart: dateOnly,
                          rangeEnd: dateOnly,
                      }));
            const storedRdateRows = normalizeStoredRecurrenceExceptionRows((recurrenceSourceEvent as any)?.xProps?.recurrenceRdateRows);
            const rdateRowsToRender =
                storedRdateRows.length > 0
                    ? storedRdateRows
                    : loadedRdateTokens.map((dateOnly) => ({
                          mode: 'date' as const,
                          date: dateOnly,
                          rangeStart: dateOnly,
                          rangeEnd: dateOnly,
                      }));

            const nextFormState: EventFormData = {
                id: selectedEvent.id,
                title: selectedEvent.title,
                description: selectedEvent.description || '',
                startDate,
                endDate,
                startTime,
                endTime,
                isAllDay: selectedEvent.isAllDay,
                keeps: keepsToOf(selectedEvent.nepaliStart),
                status: String(selectedEvent.status || DEFAULT_EVENT_STATUS),
                location: String(selectedEvent.location || ''),
                timeZone: eventTimeZone,
                rrule: String(recurrenceSourceEvent.rrule || ''),
                rdatesCsv: Array.isArray(recurrenceSourceEvent.rdates) ? recurrenceSourceEvent.rdates.join(', ') : '',
                exdatesCsv: loadedExdateTokens.join(', '),
                recurrenceId: String(selectedEvent.recurrenceId || ''),
                recurringEventId: String(selectedEvent.recurringEventId || ''),
                recurrenceIdRange: String(selectedEvent.recurrenceIdRange || ''),
                travelDurationBeforeMinutes:
                    typeof selectedEvent.travelDurationBeforeMinutes === 'number' ? String(selectedEvent.travelDurationBeforeMinutes) : '',
                travelDurationAfterMinutes:
                    typeof selectedEvent.travelDurationAfterMinutes === 'number' ? String(selectedEvent.travelDurationAfterMinutes) : '',
                ...alarmDefaults,
            };
            setFormData(nextFormState);
            setTyped(NOTHING_TYPED);
            const recurrenceSourceStartDate = recurrenceSourceEvent.isAllDay
                ? recurrenceSourceEvent.startDate
                : format(parseISO(recurrenceSourceEvent.startDate), 'yyyy-MM-dd');
            const nextRecurrenceUi = parseRecurrenceUiStateFromRrule(recurrenceSourceEvent.rrule || '', recurrenceSourceStartDate);
            setRecurrenceUi(nextRecurrenceUi);
            const nextExceptions: RecurrenceExceptionRow[] = exceptionRowsToRender.map((row, index) => ({ ...row, rowId: `recurrence-exception-loaded-${index + 1}` }));
            const nextRdates: RecurrenceExceptionRow[] = rdateRowsToRender.map((row, index) => ({ ...row, rowId: `recurrence-rdate-loaded-${index + 1}` }));
            setLoaded({ formData: nextFormState, recurrenceUi: nextRecurrenceUi, takenOut: dayRunsOf(nextExceptions), added: dayRunsOf(nextRdates) });
            recurrenceExceptionIdRef.current = Math.max(recurrenceExceptionIdRef.current, exceptionRowsToRender.length + 1);
            recurrenceRdateIdRef.current = Math.max(recurrenceRdateIdRef.current, rdateRowsToRender.length + 1);
            setExceptionsEnabled(exceptionRowsToRender.length > 0);
            setRecurrenceExceptions(nextExceptions);
            setRdatesEnabled(rdateRowsToRender.length > 0);
            setRecurrenceRdates(nextRdates);
            setSelectedFamilyMemberIds((selectedEvent.pertainsTo || []).map((member) => member.id));
            setSelectedTags(sortCalendarTagRecords(dedupeCalendarTagRecords(selectedEvent.tags || [])));
            setTagDraft('');
        } else if (selectedDate || initialDraft) {
            const createSourceKey = buildCreateDraftSourceKey(selectedDate, initialDraft);
            if (lastLoadedSourceRef.current === createSourceKey) {
                return;
            }
            lastLoadedSourceRef.current = createSourceKey;
            const nextFormState = buildCreateEventFormData(selectedDate, initialDraft, defaultStartTime, keepsNew);
            setFormData(nextFormState);
            setRecurrenceUi(getDefaultRecurrenceUiState(nextFormState.startDate));
            setLoaded(null);
            setTyped(NOTHING_TYPED);
            isTitleOwnRef.current = false;
            recurrenceExceptionIdRef.current = 1;
            recurrenceRdateIdRef.current = 1;
            setExceptionsEnabled(false);
            setRecurrenceExceptions([]);
            setRdatesEnabled(false);
            setRecurrenceRdates([]);
            setSelectedFamilyMemberIds([]);
            setSelectedTags([]);
            setTagDraft('');
        }
    }, [defaultStartTime, initialDraft, keepsNew, selectedDate, selectedEvent, selectedMasterEvent]);

    /** Has it start on another day, and keep to the date of the calendar that day was chosen in. */
    const changeStartDate = (startDate: string, keeps: KeepsTo) => {
        setRecurrenceUi((previous) => followStart(previous, formData.startDate, startDate));
        setFormData((previous) => ({
            ...previous,
            startDate,
            keeps,
            // A later start takes the end along, so that the event is as long as it was.
            ...(isDay(startDate) && isDay(previous.startDate) && isDay(previous.endDate) && { endDate: addDaysTo(previous.endDate, daysBetween(previous.startDate, startDate)) }),
        }));
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        if (name === 'title') isTitleOwnRef.current = true;
        if (name === 'startTime' && !selectedEvent && recurrenceUi.mode === 'rrule' && isClock(value) && isClock(formData.startTime)) {
            // "At 8 AM and 8 PM" is an hour later for an event that begins at 9.
            const by = minutesOf(value) - minutesOf(formData.startTime);
            setRecurrenceUi((previous) => ({ ...previous, advancedRrule: withTimesMoved(previous.advancedRrule, by) }));
        }
        setFormData((prevState) => {
            const newState = { ...prevState, [name]: value } as EventFormData;

            if (name === 'startTime' && !prevState.isAllDay) {
                const startDateTime = parse(value, 'HH:mm', new Date());
                const timeDiff = parse(prevState.endTime, 'HH:mm', new Date()).getTime() - parse(prevState.startTime, 'HH:mm', new Date()).getTime();
                const newEndTime = addHours(startDateTime, timeDiff / (60 * 60 * 1000));
                newState.endTime = format(newEndTime, 'HH:mm');
            }

            if (name === 'alarmAction' && value === 'audioUntilAck') {
                newState.alarmRepeatUntilAcknowledged = true;
            }

            return newState;
        });
    };

    const handleAllDayToggle = (checked: boolean) => {
        setFormData((prevState) => ({
            ...prevState,
            isAllDay: checked,
            endDate: checked ? prevState.startDate : prevState.endDate,
        }));
    };

    const handleBooleanFieldChange = (name: keyof EventFormData, checked: boolean) => {
        setFormData((prevState) => ({ ...prevState, [name]: checked }));
    };

    const handleFamilyMemberToggle = (memberId: string, checked: boolean | 'indeterminate') => {
        if (checked === 'indeterminate') {
            return;
        }

        setSelectedFamilyMemberIds((previous) => {
            if (checked) {
                return previous.includes(memberId) ? previous : [...previous, memberId];
            }
            return previous.filter((id) => id !== memberId);
        });
    };

    const addTags = useCallback((values: Array<CalendarTag | string>) => {
        setSelectedTags((previous) =>
            sortCalendarTagRecords(dedupeCalendarTagRecords([...(previous || []), ...values], availableCalendarTagByKey))
        );
        setTagDraft('');
    }, [availableCalendarTagByKey]);

    const handleTagDraftInput = useCallback((value: string) => {
        const { committed, remaining } = splitCalendarTagDraft(value);
        if (committed.length > 0) {
            setSelectedTags((previous) =>
                sortCalendarTagRecords(dedupeCalendarTagRecords([...(previous || []), ...committed], availableCalendarTagByKey))
            );
            setTagDraft(remaining);
            return;
        }

        setTagDraft(value);
    }, [availableCalendarTagByKey]);

    const handleAddTagDraft = useCallback(() => {
        const normalizedDraft = normalizeCalendarTagName(tagDraft);
        if (!normalizedDraft) {
            setTagDraft('');
            return;
        }

        addTags([normalizedDraft]);
    }, [addTags, tagDraft]);

    const handleRemoveTag = useCallback((tagKey: string) => {
        setSelectedTags((previous) =>
            previous.filter((tag) => String(tag.normalizedName || normalizeCalendarTagKey(tag.name)).trim() !== tagKey)
        );
    }, []);

    const makeDefaultExceptionRow = useCallback((defaultDate: string): RecurrenceExceptionRow => {
        const normalizedDefault = parseExdateTokenToDateOnly(defaultDate) || format(new Date(), 'yyyy-MM-dd');
        const nextId = recurrenceExceptionIdRef.current++;
        return {
            rowId: `recurrence-exception-${nextId}`,
            mode: 'date',
            date: normalizedDefault,
            rangeStart: normalizedDefault,
            rangeEnd: normalizedDefault,
        };
    }, []);

    const addExceptionRow = useCallback(() => {
        const fallbackDate = formData.startDate || format(new Date(), 'yyyy-MM-dd');
        setRecurrenceExceptions((prev) => [...prev, makeDefaultExceptionRow(fallbackDate)]);
    }, [formData.startDate, makeDefaultExceptionRow]);

    const removeExceptionRow = useCallback(
        (rowId: string) => {
            const hasRemainingRows = recurrenceExceptions.some((entry) => entry.rowId !== rowId);
            setRecurrenceExceptions((prev) => prev.filter((entry) => entry.rowId !== rowId));
            if (!hasRemainingRows) {
                setExceptionsEnabled(false);
            }
        },
        [recurrenceExceptions]
    );

    const makeDefaultRdateRow = useCallback((defaultDate: string): RecurrenceExceptionRow => {
        const normalizedDefault = parseExdateTokenToDateOnly(defaultDate) || format(new Date(), 'yyyy-MM-dd');
        const nextId = recurrenceRdateIdRef.current++;
        return {
            rowId: `recurrence-rdate-${nextId}`,
            mode: 'date',
            date: normalizedDefault,
            rangeStart: normalizedDefault,
            rangeEnd: normalizedDefault,
        };
    }, []);

    const addRdateRow = useCallback(() => {
        const fallbackDate = formData.startDate || format(new Date(), 'yyyy-MM-dd');
        setRecurrenceRdates((prev) => [...prev, makeDefaultRdateRow(fallbackDate)]);
    }, [formData.startDate, makeDefaultRdateRow]);

    const removeRdateRow = useCallback(
        (rowId: string) => {
            const hasRemainingRows = recurrenceRdates.some((entry) => entry.rowId !== rowId);
            setRecurrenceRdates((prev) => prev.filter((entry) => entry.rowId !== rowId));
            if (!hasRemainingRows) {
                setRdatesEnabled(false);
            }
        },
        [recurrenceRdates]
    );

    const toggleRdatesWidget = useCallback(() => {
        if (rdatesEnabled) {
            setRdatesEnabled(false);
            return;
        }

        setRdatesEnabled(true);
        setRecurrenceRdates((prev) => {
            if (prev.length > 0) return prev;
            const fallbackDate = formData.startDate || format(new Date(), 'yyyy-MM-dd');
            return [makeDefaultRdateRow(fallbackDate)];
        });
    }, [rdatesEnabled, formData.startDate, makeDefaultRdateRow]);

    const toggleExceptionsWidget = useCallback(() => {
        if (exceptionsEnabled) {
            setExceptionsEnabled(false);
            return;
        }

        setExceptionsEnabled(true);
        setRecurrenceExceptions((prev) => {
            if (prev.length > 0) return prev;
            const fallbackDate = formData.startDate || format(new Date(), 'yyyy-MM-dd');
            return [makeDefaultExceptionRow(fallbackDate)];
        });
    }, [exceptionsEnabled, formData.startDate, makeDefaultExceptionRow]);

    /**
     * Reads the words again, and puts what they say into the form. What was changed by hand stays, until the words say
     * something else of that part of it.
     */
    const hear = ({ words = typed.words, leftOut = typed.leftOut }: { words?: string; leftOut?: string[] }) => {
        if (!words.trim() && !typed.words.trim()) {
            if (words !== typed.words) setTyped({ ...NOTHING_TYPED, words });
            return;
        }
        const opened = buildCreateEventFormData(selectedDate, initialDraft, defaultStartTime, keepsNew);
        const now = wallClock(new Date());
        const read = words.trim()
            ? readTyped(words, {
                  today: now.day,
                  minute: now.minute,
                  day: opened.startDate,
                  people: familyMembers,
                  me: principal.familyMemberId,
                  tags: availableCalendarTags.map((tag) => tag.name),
                  leaveOut: leftOut,
              })
            : null;
        const next: Heard = {};
        if (read) {
            next.title = read.title;
            if (read.dates) {
                const { isAllDay, startDate, endDate, startTime, endTime } = read.dates;
                // Dragged out on the day view it has its times, until the words give others.
                const keepsTimes = isAllDay && !opened.isAllDay && startDate === endDate && !read.parts.some((part) => part.kind === 'time');
                next.when = keepsTimes ? { isAllDay: false, startDate, endDate, startTime: opened.startTime, endTime: opened.endTime } : { isAllDay, startDate, endDate, startTime, endTime };
            }
            if (read.rrule) next.rrule = read.rrule;
            if (read.except.length > 0) next.except = read.except;
            if (read.dates?.keeps) next.keeps = read.dates.keeps;
            if (read.memberIds.length > 0) next.memberIds = read.memberIds;
            if (read.tags.length > 0) next.tags = read.tags;
        }
        const isNew = (part: keyof Heard) => JSON.stringify(next[part]) !== JSON.stringify(typed.heard[part]);

        const { isAllDay, startDate, endDate, startTime, endTime } = next.when ?? opened;
        const day = isNew('when') ? startDate : formData.startDate;
        setFormData((previous) => ({
            ...previous,
            ...(!isTitleOwnRef.current && { title: next.title ?? '' }),
            ...(isNew('when') && { isAllDay, startDate, endDate, startTime, endTime }),
            // Another day is kept to in the calendar it was written in.
            ...((isNew('when') || isNew('keeps')) && { keeps: next.keeps ?? opened.keeps }),
        }));
        setRecurrenceUi((previous) => (isNew('rrule') ? parseRecurrenceUiStateFromRrule(next.rrule, day) : followStart(previous, formData.startDate, day)));
        if (isNew('except')) {
            setExceptionsEnabled(next.except !== undefined);
            setRecurrenceExceptions((next.except ?? []).map(makeDefaultExceptionRow));
        }
        if (isNew('memberIds')) setSelectedFamilyMemberIds(next.memberIds ?? []);
        if (isNew('tags')) setSelectedTags(sortCalendarTagRecords(dedupeCalendarTagRecords(next.tags ?? [], availableCalendarTagByKey)));
        setTyped({ words, leftOut: read ? leftOut : [], parts: read?.parts ?? [], heard: next });
    };

    // The family and the tags may arrive after someone has begun to type.
    const hearAgainRef = useRef(hear);
    hearAgainRef.current = hear;
    useEffect(() => hearAgainRef.current({}), [familyMembers, availableCalendarTagByKey]);

    /** Closes the form at once, and says so if what it did could not be kept. */
    const makeAndClose = async (edit: CalendarEdit, failure: string) => {
        onClose();
        try {
            await onMake(edit);
        } catch (error) {
            console.error(failure, error);
            window.alert(`${failure} Please try again.`);
        } finally {
            submitLockRef.current = false;
            if (isMountedRef.current) setIsSubmitting(false);
        }
    };

    const deleteEvent = (scope: DateScope | null) => {
        if (!selectedEvent) return;
        void makeAndClose(eventDeleted({ event: selectedEvent as unknown as StoredCalendarItem, items: storedItems, scope }), 'Unable to delete event.');
    };
    const handleDeleteClick = async () => {
        if (!selectedEvent || isSubmitting) return;
        const scopes = scopesOf(selectedEvent as unknown as StoredCalendarItem, storedItems);
        if (scopes.length === 0) {
            setDeleteConfirmOpen(true);
            return;
        }
        const scope = await askWhichDates('delete', scopes);
        if (scope !== 'cancel') deleteEvent(scope);
    };

    /** When the event is, as it is kept, or `null` when it would end before it starts. */
    const readDates = (): Pick<CalendarItemFields, 'isAllDay' | 'startDate' | 'endDate'> | null => {
        const { isAllDay, startDate, endDate, startTime, endTime } = formData;
        if (isAllDay) {
            return isDay(startDate) && isDay(endDate) && endDate >= startDate ? { isAllDay, startDate, endDate: addDaysTo(endDate, 1) } : null;
        }
        // Times are the event's own time zone's.
        const [start, end] = [parseZonedDateTime(startDate, startTime, effectiveEventTimeZone), parseZonedDateTime(endDate, endTime, effectiveEventTimeZone)];
        if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
        return { isAllDay, startDate: start.toISOString(), endDate: end.toISOString() };
    };

    /** How the event is to repeat, when that was changed. */
    const readRepeats = (): Repeats | undefined => {
        if (isOneDate) return undefined;
        const repeats = recurrenceUi.mode !== 'never';
        const ruleFor = (state: RecurrenceUiState) => {
            const rule = ruleOf(state, formData.startDate);
            return (nepaliStart && keepingNepali(rule, formData.startDate)?.rrule) || rule || '';
        };
        const now = {
            rrule: ruleFor(recurrenceUi),
            takenOut: repeats && exceptionsEnabled ? dayRunsOf(recurrenceExceptions) : [],
            added: repeats && rdatesEnabled ? dayRunsOf(recurrenceRdates) : [],
        };
        const before = loaded
            ? { rrule: ruleFor(followStart(loaded.recurrenceUi, loaded.formData.startDate, formData.startDate)), takenOut: loaded.takenOut, added: loaded.added }
            : { rrule: '', takenOut: [], added: [] };
        const isSame = (part: keyof typeof now) => JSON.stringify(now[part]) === JSON.stringify(before[part]);
        // Keeping to another kind of date, a repeating event is on other days.
        const changesKeeping = loaded !== null && repeats && keepsOtherwise(selectedEvent?.nepaliStart, nepaliStart, loaded.formData.startDate !== formData.startDate);
        if (isSame('rrule') && isSame('takenOut') && isSame('added') && !changesKeeping) return undefined;
        // Lists nobody touched move along with the event.
        return { rrule: now.rrule || null, ...(!isSame('takenOut') && { takenOut: now.takenOut }), ...(!isSame('added') && { added: now.added }) };
    };

    const readAlarms = () => {
        if (!formData.alarmEnabled) return [];
        const isAbsolute = formData.alarmTriggerMode === 'absolute';
        const repeatsUntilAcknowledged = formData.alarmAction === 'audioUntilAck';
        return [
            {
                action: String((repeatsUntilAcknowledged ? 'audio' : formData.alarmAction) || DEFAULT_ALARM_ACTION).toUpperCase(),
                triggerType: formData.alarmTriggerMode,
                triggerAt: isAbsolute && formData.alarmTriggerAt ? new Date(formData.alarmTriggerAt).toISOString() : '',
                triggerOffsetMinutesBeforeStart: isAbsolute ? 0 : Math.max(0, parseOptionalInt(formData.alarmTriggerMinutesBefore) ?? 15),
                repeatCount: parseOptionalInt(formData.alarmRepeatCount) ?? 0,
                repeatDurationMinutes: parseOptionalInt(formData.alarmRepeatDurationMinutes) ?? 0,
                repeatUntilAcknowledged: Boolean(formData.alarmRepeatUntilAcknowledged) || repeatsUntilAcknowledged,
            },
        ];
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitLockRef.current) return;
        const dates = readDates();
        if (!dates) {
            window.alert('Please provide a valid start/end date range.');
            return;
        }
        submitLockRef.current = true;
        setIsSubmitting(true);

        const isChanged = (...names: Array<keyof EventFormData>) => !loaded || names.some((name) => loaded.formData[name] !== formData[name]);
        const syncFields = (['recurrenceId', 'recurrenceIdRange', 'recurringEventId'] as const).filter((name) => formData[name] !== (loaded?.formData[name] ?? ''));
        const repeats = readRepeats();
        const fields: CalendarItemFields = {
            title: formData.title.trim(),
            description: formData.description,
            // The form offers only the three statuses an event can have.
            status: (formData.status.trim().toLowerCase() || DEFAULT_EVENT_STATUS) as CalendarItemStatus,
            location: formData.location.trim(),
            timeZone: formData.timeZone.trim() || getLocalTimeZone(),
            nepaliStart,
            travelDurationBeforeMinutes: parseOptionalInt(formData.travelDurationBeforeMinutes) ?? null,
            travelDurationAfterMinutes: parseOptionalInt(formData.travelDurationAfterMinutes) ?? null,
            // Dates nobody touched are left as they are, to the second.
            ...(isChanged('isAllDay', 'startDate', 'endDate', 'startTime', 'endTime', 'timeZone') && dates),
            // So are alarms, of which the form shows only the first.
            ...(isChanged(...ALARM_FIELDS) && { alarms: readAlarms() }),
            ...Object.fromEntries(syncFields.map((name) => [name, formData[name].trim() || null])),
        };
        // A tag still being typed counts.
        const draftTagName = normalizeCalendarTagName(tagDraft);
        const tags = dedupeCalendarTagRecords(draftTagName ? [...selectedTags, draftTagName] : selectedTags, availableCalendarTagByKey);
        const written = { fields, repeats, memberIds: selectedFamilyMemberIds, tags };

        if (!selectedEvent) {
            const isNew = { eventType: 'default', visibility: 'default', transparency: formData.isAllDay ? ('transparent' as const) : ('opaque' as const) };
            await makeAndClose(eventAdded({ ...written, fields: { ...fields, ...isNew } }), 'Unable to save event.');
            return;
        }
        const event = selectedEvent as unknown as StoredCalendarItem;
        const scope = await askWhichDates('edit', scopesOf(event, storedItems, { changesRepeats: Boolean(repeats) }));
        if (scope === 'cancel') {
            submitLockRef.current = false;
            if (isMountedRef.current) setIsSubmitting(false);
            return;
        }
        await makeAndClose(eventSaved({ event, items: storedItems, scope, ...written }), 'Unable to save event.');
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            {whichDatesDialog}
            {selectedEvent ? null : (
                <TypedEventField
                    words={typed.words}
                    parts={typed.parts}
                    example={example}
                    inputRef={typedInputRef}
                    disabled={isSubmitting}
                    onChange={(words) => hear({ words })}
                    onLeaveOut={(text) => hear({ leftOut: [...typed.leftOut, text] })}
                />
            )}
            <div>
                <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                    <p className="text-base font-semibold text-slate-900">{formData.title.trim() || 'Untitled event'}</p>
                    <div className="mt-2 space-y-1">
                        {summaryLines.map((line) => (
                            <p key={line} className="text-sm text-slate-600">
                                {line}
                            </p>
                        ))}
                    </div>
                </div>
                <Label htmlFor="title">Title</Label>
                <Input
                    type="text"
                    id="title"
                    name="title"
                    value={formData.title}
                    onChange={handleChange}
                    required
                    disabled={detailsReadOnly || isSubmitting}
                />
            </div>
            <div>
                <Label htmlFor="description">Description</Label>
                <Textarea
                    id="description"
                    name="description"
                    value={formData.description}
                    onChange={handleChange}
                    disabled={detailsReadOnly || isSubmitting}
                />
            </div>
            {isImportedEvent ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                    Apple-synced events are fully editable here for now, including delete. Those changes stay local to Family Organizer until a future Apple sync rewrites them.
                </div>
            ) : null}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Label htmlFor="event-tag-input">Tags</Label>
                    <p className="text-xs text-muted-foreground">Reusable labels for future calendar filters</p>
                </div>
                {selectedTags.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No tags yet. Add one or more labels to group related calendar events.</p>
                ) : (
                    <div className="flex flex-wrap gap-2">
                        {selectedTags.map((tag) => {
                            const tagKey = String(tag.normalizedName || normalizeCalendarTagKey(tag.name)).trim();
                            return (
                                <button
                                    key={tagKey}
                                    type="button"
                                    onClick={() => handleRemoveTag(tagKey)}
                                    disabled={!canEditImportedTags}
                                    className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-900 transition hover:bg-sky-200 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    <span>{tag.name}</span>
                                    <span className="text-[11px] uppercase tracking-wide text-sky-700">Remove</span>
                                </button>
                            );
                        })}
                    </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                        id="event-tag-input"
                        value={tagDraft}
                        onChange={(event) => handleTagDraftInput(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                                event.preventDefault();
                                handleAddTagDraft();
                            }
                        }}
                        placeholder="School, travel, birthday"
                        disabled={!canEditImportedTags}
                    />
                    <Button type="button" variant="outline" onClick={handleAddTagDraft} disabled={!canEditImportedTags}>
                        Add Tag
                    </Button>
                </div>
                {tagSuggestions.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                        {tagSuggestions.map((tag) => (
                            <Button
                                key={String(tag.normalizedName || normalizeCalendarTagKey(tag.name))}
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => addTags([tag])}
                                disabled={!canEditImportedTags}
                                className="rounded-full"
                            >
                                {tag.name}
                            </Button>
                        ))}
                    </div>
                ) : null}
                <p className="text-xs text-muted-foreground">Type a label and press Enter, click Add Tag, or separate multiple tags with commas.</p>
            </div>
            <fieldset disabled={detailsReadOnly || isSubmitting} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
                <div>
                    <Label htmlFor="status">Status</Label>
                    <select
                        id="status"
                        name="status"
                        value={formData.status}
                        onChange={handleChange}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                        <option value="confirmed">Confirmed</option>
                        <option value="tentative">Tentative</option>
                        <option value="cancelled">Cancelled</option>
                    </select>
                </div>
                <div>
                    <Label htmlFor="timeZone">Time Zone</Label>
                    <Input id="timeZone" name="timeZone" value={formData.timeZone} onChange={handleChange} placeholder="America/New_York" />
                </div>
            </div>
            <div>
                <Label htmlFor="location">Location</Label>
                <Input id="location" name="location" value={formData.location} onChange={handleChange} placeholder="Address, room, or meeting URL" />
            </div>
            <div className="flex items-center space-x-2">
                <Switch id="isAllDay" checked={formData.isAllDay} onCheckedChange={handleAllDayToggle} />
                <Label htmlFor="isAllDay">All-day event</Label>
            </div>
            <div>
                <Label htmlFor="startDate">Start Date</Label>
                <Input type="date" id="startDate" name="startDate" value={formData.startDate} onChange={(event) => changeStartDate(event.target.value, 'gregorian')} required />
            </div>
            {showsNepali || nepaliStart ? <NepaliStartDate day={formData.startDate} onPick={(day) => changeStartDate(day, 'nepali')} /> : null}
            {nepali && (showsNepali || nepaliStart) ? (
                <KeepsToChoice day={formData.startDate} keeping={nepali} nepaliStart={nepaliStart} onKeep={(keeps) => setFormData((previous) => ({ ...previous, keeps }))} />
            ) : null}
            {!formData.isAllDay && (
                <div>
                    <Label htmlFor="startTime">Start Time</Label>
                    <Input type="time" id="startTime" name="startTime" value={formData.startTime} onChange={handleChange} required />
                </div>
            )}
            <div>
                <Label htmlFor="endDate">{formData.isAllDay ? 'End Date' : 'End Date (for multi-day support)'}</Label>
                <Input type="date" id="endDate" name="endDate" value={formData.endDate} onChange={handleChange} min={formData.startDate} required />
            </div>
            {!formData.isAllDay && (
                <div>
                    <Label htmlFor="endTime">End Time</Label>
                    <Input type="time" id="endTime" name="endTime" value={formData.endTime} onChange={handleChange} min={formData.startTime} required />
                </div>
            )}
            {isOneDate ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm text-slate-600">This is one date of a repeating event, changed by itself.</p>
            ) : (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <Label>Repeat</Label>
                        <p className="text-xs text-muted-foreground">{recurrenceSummaryText}</p>
                    </div>
                    <div>
                        <Label htmlFor="repeatMode">Repeat</Label>
                        <select
                            id="repeatMode"
                            value={recurrenceUi.mode}
                            onChange={(event) => {
                                const nextMode = event.target.value as RepeatMode;
                                setRecurrenceUi((prev) => ({
                                    ...prev,
                                    mode: nextMode,
                                    customExpanded: nextMode === 'custom' ? true : prev.customExpanded,
                                    unsupportedRrule: nextMode === 'rrule' ? prev.unsupportedRrule : false,
                                }));
                            }}
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        >
                            <option value="never">Never</option>
                            <option value="daily">Every day</option>
                            <option value="weekly">Every week</option>
                            <option value="biweekly">Every 2 weeks</option>
                            <option value="monthly">Every month</option>
                            <option value="yearly">Every year</option>
                            <option value="custom">Custom</option>
                            <option value="rrule">{recurrenceUi.mode === 'rrule' && recurrenceUi.unsupportedRrule && !/RRULE/.test(recurrenceSummaryText) ? recurrenceSummaryText : 'Custom RRULE string'}</option>
                        </select>
                    </div>
                    {recurrenceUi.mode === 'custom' ? (
                        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                            <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                                <div>
                                    <Label htmlFor="customInterval">Every</Label>
                                    <Input
                                        id="customInterval"
                                        type="number"
                                        min={1}
                                        max={1000}
                                        value={String(recurrenceUi.customInterval)}
                                        onChange={(event) => {
                                            const parsed = clampRecurrenceNumber(Number(event.target.value || 1), 1, 1000);
                                            setRecurrenceUi((prev) => ({ ...prev, customInterval: parsed }));
                                        }}
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="customUnit">Unit</Label>
                                    <select
                                        id="customUnit"
                                        value={recurrenceUi.customUnit}
                                        onChange={(event) =>
                                            setRecurrenceUi((prev) => {
                                                const nextUnit = event.target.value as CustomUnit;
                                                const fallbackStartMonth = monthOfDate(formData.startDate || format(new Date(), 'yyyy-MM-dd'));
                                                return {
                                                    ...prev,
                                                    customUnit: nextUnit,
                                                    customYearMonths:
                                                        nextUnit === 'year' && prev.customYearMonths.length === 0
                                                            ? [fallbackStartMonth]
                                                            : prev.customYearMonths,
                                                };
                                            })
                                        }
                                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    >
                                        <option value="day">{recurrenceUi.customInterval === 1 ? 'day' : 'days'}</option>
                                        <option value="week">{recurrenceUi.customInterval === 1 ? 'week' : 'weeks'}</option>
                                        <option value="month">{recurrenceUi.customInterval === 1 ? 'month' : 'months'}</option>
                                        <option value="year">{recurrenceUi.customInterval === 1 ? 'year' : 'years'}</option>
                                    </select>
                                </div>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <p className="text-sm text-slate-700">{recurrenceSummaryText}</p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setRecurrenceUi((prev) => ({ ...prev, customExpanded: !prev.customExpanded }))}
                                >
                                    {recurrenceUi.customExpanded ? 'Hide details' : 'Edit details'}
                                </Button>
                            </div>
                            {recurrenceUi.customExpanded ? (
                                <div className="space-y-3">
                                    {recurrenceUi.customUnit === 'week' ? (
                                        <div className="space-y-2">
                                            <Label>Days of week</Label>
                                            <div className="flex flex-wrap gap-2">
                                                {WEEKDAY_CHIPS.map((weekday) => {
                                                    const selected = recurrenceUi.customWeekDays.includes(weekday.code);
                                                    return (
                                                        <button
                                                            key={weekday.code}
                                                            type="button"
                                                            onClick={() =>
                                                                setRecurrenceUi((prev) => {
                                                                    const exists = prev.customWeekDays.includes(weekday.code);
                                                                    const nextDays = exists
                                                                        ? prev.customWeekDays.filter((entry) => entry !== weekday.code)
                                                                        : [...prev.customWeekDays, weekday.code];
                                                                    return { ...prev, customWeekDays: sortWeekdayCodes(nextDays) };
                                                                })
                                                            }
                                                            className={`rounded-md border px-3 py-1 text-xs ${
                                                                selected ? 'border-primary bg-primary/10 text-primary' : 'border-slate-300 bg-white text-slate-700'
                                                            }`}
                                                        >
                                                            {weekday.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ) : null}
                                    {recurrenceUi.customUnit === 'month' ? (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setRecurrenceUi((prev) => ({ ...prev, customMonthMode: 'days' }))}
                                                    className={`rounded-md border px-3 py-1 text-xs ${
                                                        recurrenceUi.customMonthMode === 'days'
                                                            ? 'border-primary bg-primary/10 text-primary'
                                                            : 'border-slate-300 bg-white text-slate-700'
                                                    }`}
                                                >
                                                    On days
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setRecurrenceUi((prev) => ({ ...prev, customMonthMode: 'week' }))}
                                                    className={`rounded-md border px-3 py-1 text-xs ${
                                                        recurrenceUi.customMonthMode === 'week'
                                                            ? 'border-primary bg-primary/10 text-primary'
                                                            : 'border-slate-300 bg-white text-slate-700'
                                                    }`}
                                                >
                                                    On week
                                                </button>
                                            </div>
                                            {recurrenceUi.customMonthMode === 'days' ? (
                                                <div className="space-y-2">
                                                    <Label>Month days</Label>
                                                    <div className="grid grid-cols-7 gap-1">
                                                        {MONTH_DAY_CHOICES.map((dayValue) => {
                                                            const selected = recurrenceUi.customMonthDays.includes(dayValue);
                                                            const text = dayValue === -1 ? 'Last' : String(dayValue);
                                                            return (
                                                                <button
                                                                    key={dayValue}
                                                                    type="button"
                                                                    onClick={() =>
                                                                    setRecurrenceUi((prev) => {
                                                                        const exists = prev.customMonthDays.includes(dayValue);
                                                                        const next = exists
                                                                            ? prev.customMonthDays.filter((entry) => entry !== dayValue)
                                                                            : [...prev.customMonthDays, dayValue];
                                                                        return { ...prev, customMonthDays: sortMonthDays(next) };
                                                                    })
                                                                }
                                                                    className={`rounded border px-2 py-1 text-xs ${
                                                                        selected
                                                                            ? 'border-primary bg-primary/10 text-primary'
                                                                            : 'border-slate-300 bg-white text-slate-700'
                                                                    }`}
                                                                >
                                                                    {text}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <div>
                                                        <Label htmlFor="customMonthOrdinal">Week</Label>
                                                        <select
                                                            id="customMonthOrdinal"
                                                            value={String(recurrenceUi.customMonthOrdinal)}
                                                            onChange={(event) =>
                                                                setRecurrenceUi((prev) => ({ ...prev, customMonthOrdinal: Number(event.target.value) }))
                                                            }
                                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                                        >
                                                            <option value="1">1st</option>
                                                            <option value="2">2nd</option>
                                                            <option value="3">3rd</option>
                                                            <option value="4">4th</option>
                                                            <option value="5">5th</option>
                                                            <option value="-1">Last</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <Label htmlFor="customMonthWeekday">Day</Label>
                                                        <select
                                                            id="customMonthWeekday"
                                                            value={recurrenceUi.customMonthWeekday}
                                                            onChange={(event) =>
                                                                setRecurrenceUi((prev) => ({ ...prev, customMonthWeekday: event.target.value as WeekdayToken }))
                                                            }
                                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                                        >
                                                            <option value="SU">Sunday</option>
                                                            <option value="MO">Monday</option>
                                                            <option value="TU">Tuesday</option>
                                                            <option value="WE">Wednesday</option>
                                                            <option value="TH">Thursday</option>
                                                            <option value="FR">Friday</option>
                                                            <option value="SA">Saturday</option>
                                                            <option value="DAY">Day</option>
                                                            <option value="WEEKDAY">Weekday</option>
                                                            <option value="WEEKEND">Weekend Day</option>
                                                        </select>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ) : null}
                                    {recurrenceUi.customUnit === 'year' ? (
                                        <div className="space-y-3">
                                            <div>
                                                <Label>Months</Label>
                                                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                                                    {MONTH_OPTIONS.map((month) => {
                                                        const selected = recurrenceUi.customYearMonths.includes(month.value);
                                                        return (
                                                            <button
                                                                key={month.value}
                                                                type="button"
                                                                onClick={() =>
                                                                    setRecurrenceUi((prev) => {
                                                                        const exists = prev.customYearMonths.includes(month.value);
                                                                        const next = exists
                                                                            ? prev.customYearMonths.filter((entry) => entry !== month.value)
                                                                            : [...prev.customYearMonths, month.value];
                                                                        return { ...prev, customYearMonths: sortMonthNumbers(next) };
                                                                    })
                                                                }
                                                                className={`rounded border px-2 py-1 text-xs ${
                                                                    selected
                                                                        ? 'border-primary bg-primary/10 text-primary'
                                                                        : 'border-slate-300 bg-white text-slate-700'
                                                                }`}
                                                            >
                                                                {month.label.slice(0, 3)}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <Switch
                                                    id="customYearUseWeekday"
                                                    checked={recurrenceUi.customYearUseWeekday}
                                                    onCheckedChange={(checked) =>
                                                        setRecurrenceUi((prev) => ({ ...prev, customYearUseWeekday: checked }))
                                                    }
                                                />
                                                <Label htmlFor="customYearUseWeekday">On week</Label>
                                            </div>
                                            {recurrenceUi.customYearUseWeekday ? (
                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <div>
                                                        <Label htmlFor="customYearOrdinal">Week</Label>
                                                        <select
                                                            id="customYearOrdinal"
                                                            value={String(recurrenceUi.customYearOrdinal)}
                                                            onChange={(event) =>
                                                                setRecurrenceUi((prev) => ({ ...prev, customYearOrdinal: Number(event.target.value) }))
                                                            }
                                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                                        >
                                                            <option value="1">1st</option>
                                                            <option value="2">2nd</option>
                                                            <option value="3">3rd</option>
                                                            <option value="4">4th</option>
                                                            <option value="5">5th</option>
                                                            <option value="-1">Last</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <Label htmlFor="customYearWeekday">Day</Label>
                                                        <select
                                                            id="customYearWeekday"
                                                            value={recurrenceUi.customYearWeekday}
                                                            onChange={(event) =>
                                                                setRecurrenceUi((prev) => ({ ...prev, customYearWeekday: event.target.value as WeekdayToken }))
                                                            }
                                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                                        >
                                                            <option value="SU">Sunday</option>
                                                            <option value="MO">Monday</option>
                                                            <option value="TU">Tuesday</option>
                                                            <option value="WE">Wednesday</option>
                                                            <option value="TH">Thursday</option>
                                                            <option value="FR">Friday</option>
                                                            <option value="SA">Saturday</option>
                                                            <option value="DAY">Day</option>
                                                            <option value="WEEKDAY">Weekday</option>
                                                            <option value="WEEKEND">Weekend Day</option>
                                                        </select>
                                                    </div>
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {recurrenceUi.mode === 'rrule' ? (
                        <div className="space-y-2">
                            <Label htmlFor="advancedRrule">RRULE</Label>
                            <Input
                                id="advancedRrule"
                                value={recurrenceUi.advancedRrule}
                                onChange={(event) =>
                                    setRecurrenceUi((prev) => ({
                                        ...prev,
                                        advancedRrule: event.target.value,
                                        unsupportedRrule: false,
                                    }))
                                }
                                placeholder="FREQ=WEEKLY;BYDAY=MO,WE,FR"
                            />
                            {recurrenceUi.unsupportedRrule ? (
                                <p className="text-xs text-amber-700">
                                    There are no fields here for a repeat like this one. It can be said in words above when adding an event, or changed here as a rule.
                                </p>
                            ) : null}
                        </div>
                    ) : null}
                    <input type="hidden" name="rrule" value={serializeRecurrenceToRrule(recurrenceUi, formData.startDate || format(new Date(), 'yyyy-MM-dd'))} />
                    <input type="hidden" name="rdatesCsv" value={recurrenceUi.mode !== 'never' && rdatesEnabled ? expandedRdates.join(', ') : ''} />
                    <input type="hidden" name="exdatesCsv" value={recurrenceUi.mode !== 'never' && exceptionsEnabled ? expandedExceptionDates.join(', ') : ''} />
                    <input type="hidden" name="recurrenceId" value={formData.recurrenceId} />
                    <input type="hidden" name="recurringEventId" value={formData.recurringEventId} />
                    <input type="hidden" name="recurrenceIdRange" value={formData.recurrenceIdRange} />
                </div>
            )}
            {canRepeat ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <button type="button" onClick={toggleRdatesWidget} className="flex w-full items-center justify-between gap-3 text-left">
                        <span className="text-sm font-medium text-slate-900">One-off Days</span>
                        <span className="text-xs text-muted-foreground">{rdatesSummaryText}</span>
                    </button>
                    {rdatesEnabled ? (
                        <div className="space-y-3">
                            {recurrenceRdates.map((oneOff, index) => (
                                <div key={oneOff.rowId} className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <Label htmlFor={`rdate-mode-${oneOff.rowId}`}>One-off {index + 1}</Label>
                                        <Button type="button" size="sm" variant="outline" onClick={() => removeRdateRow(oneOff.rowId)}>
                                            Remove
                                        </Button>
                                    </div>
                                    <div>
                                        <Label htmlFor={`rdate-mode-${oneOff.rowId}`}>Type</Label>
                                        <select
                                            id={`rdate-mode-${oneOff.rowId}`}
                                            value={oneOff.mode}
                                            onChange={(event) =>
                                                setRecurrenceRdates((prev) =>
                                                    prev.map((entry) =>
                                                        entry.rowId === oneOff.rowId
                                                            ? {
                                                                  ...entry,
                                                                  mode: event.target.value as RecurrenceExceptionMode,
                                                              }
                                                            : entry
                                                    )
                                                )
                                            }
                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                        >
                                            <option value="date">Single date</option>
                                            <option value="range">Date range</option>
                                        </select>
                                    </div>
                                    {oneOff.mode === 'date' ? (
                                        <div>
                                            <Label htmlFor={`rdate-date-${oneOff.rowId}`}>One-off Date</Label>
                                            <Input
                                                id={`rdate-date-${oneOff.rowId}`}
                                                type="date"
                                                value={oneOff.date}
                                                onChange={(event) =>
                                                    setRecurrenceRdates((prev) =>
                                                        prev.map((entry) =>
                                                            entry.rowId === oneOff.rowId
                                                                ? { ...entry, date: event.target.value, rangeStart: event.target.value, rangeEnd: event.target.value }
                                                                : entry
                                                        )
                                                    )
                                                }
                                            />
                                        </div>
                                    ) : (
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div>
                                                <Label htmlFor={`rdate-range-start-${oneOff.rowId}`}>Range Start</Label>
                                                <Input
                                                    id={`rdate-range-start-${oneOff.rowId}`}
                                                    type="date"
                                                    value={oneOff.rangeStart}
                                                    onChange={(event) =>
                                                        setRecurrenceRdates((prev) =>
                                                            prev.map((entry) =>
                                                                entry.rowId === oneOff.rowId ? { ...entry, rangeStart: event.target.value } : entry
                                                            )
                                                        )
                                                    }
                                                />
                                            </div>
                                            <div>
                                                <Label htmlFor={`rdate-range-end-${oneOff.rowId}`}>Range End</Label>
                                                <Input
                                                    id={`rdate-range-end-${oneOff.rowId}`}
                                                    type="date"
                                                    value={oneOff.rangeEnd}
                                                    onChange={(event) =>
                                                        setRecurrenceRdates((prev) =>
                                                            prev.map((entry) =>
                                                                entry.rowId === oneOff.rowId ? { ...entry, rangeEnd: event.target.value } : entry
                                                            )
                                                        )
                                                    }
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                            <Button type="button" variant="outline" onClick={addRdateRow}>
                                Add another one-off day
                            </Button>
                        </div>
                    ) : null}
                </div>
            ) : null}
            {canRepeat ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <button type="button" onClick={toggleExceptionsWidget} className="flex w-full items-center justify-between gap-3 text-left">
                        <span className="text-sm font-medium text-slate-900">Exceptions</span>
                        <span className="text-xs text-muted-foreground">{exceptionsSummaryText}</span>
                    </button>
                    {exceptionsEnabled ? (
                        <div className="space-y-3">
                            {recurrenceExceptions.map((exception, index) => (
                                <div key={exception.rowId} className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <Label htmlFor={`exception-mode-${exception.rowId}`}>Exception {index + 1}</Label>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={() => removeExceptionRow(exception.rowId)}
                                        >
                                            Remove
                                        </Button>
                                    </div>
                                    <div>
                                        <Label htmlFor={`exception-mode-${exception.rowId}`}>Type</Label>
                                        <select
                                            id={`exception-mode-${exception.rowId}`}
                                            value={exception.mode}
                                            onChange={(event) =>
                                                setRecurrenceExceptions((prev) =>
                                                    prev.map((entry) =>
                                                        entry.rowId === exception.rowId
                                                            ? {
                                                                  ...entry,
                                                                  mode: event.target.value as RecurrenceExceptionMode,
                                                              }
                                                            : entry
                                                    )
                                                )
                                            }
                                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                        >
                                            <option value="date">Single date</option>
                                            <option value="range">Date range</option>
                                        </select>
                                    </div>
                                    {exception.mode === 'date' ? (
                                        <div>
                                            <Label htmlFor={`exception-date-${exception.rowId}`}>Exception Date</Label>
                                            <Input
                                                id={`exception-date-${exception.rowId}`}
                                                type="date"
                                                value={exception.date}
                                                onChange={(event) =>
                                                    setRecurrenceExceptions((prev) =>
                                                        prev.map((entry) =>
                                                            entry.rowId === exception.rowId
                                                                ? { ...entry, date: event.target.value, rangeStart: event.target.value, rangeEnd: event.target.value }
                                                                : entry
                                                        )
                                                    )
                                                }
                                            />
                                        </div>
                                    ) : (
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div>
                                                <Label htmlFor={`exception-range-start-${exception.rowId}`}>Range Start</Label>
                                                <Input
                                                    id={`exception-range-start-${exception.rowId}`}
                                                    type="date"
                                                    value={exception.rangeStart}
                                                    onChange={(event) =>
                                                        setRecurrenceExceptions((prev) =>
                                                            prev.map((entry) =>
                                                                entry.rowId === exception.rowId ? { ...entry, rangeStart: event.target.value } : entry
                                                            )
                                                        )
                                                    }
                                                />
                                            </div>
                                            <div>
                                                <Label htmlFor={`exception-range-end-${exception.rowId}`}>Range End</Label>
                                                <Input
                                                    id={`exception-range-end-${exception.rowId}`}
                                                    type="date"
                                                    value={exception.rangeEnd}
                                                    onChange={(event) =>
                                                        setRecurrenceExceptions((prev) =>
                                                            prev.map((entry) =>
                                                                entry.rowId === exception.rowId ? { ...entry, rangeEnd: event.target.value } : entry
                                                            )
                                                        )
                                                    }
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                            <Button type="button" variant="outline" onClick={addExceptionRow}>
                                Add another exception
                            </Button>
                        </div>
                    ) : null}
                </div>
            ) : null}
            {canRepeat ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <Label htmlFor="repeatEndMode">Repeat End</Label>
                        <p className="text-xs text-muted-foreground">{repeatEndSummaryText}</p>
                    </div>
                    <div>
                        <select
                            id="repeatEndMode"
                            value={recurrenceUi.repeatEndMode}
                            onChange={(event) => {
                                const nextMode = event.target.value as RepeatEndMode;
                                setRecurrenceUi((prev) => ({ ...prev, repeatEndMode: nextMode }));
                            }}
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        >
                            <option value="forever">Repeat forever</option>
                            <option value="until">End on date</option>
                            <option value="count">End after occurrences</option>
                        </select>
                    </div>
                    {recurrenceUi.repeatEndMode === 'until' ? (
                        <div>
                            <Label htmlFor="repeatEndUntil">Ends On</Label>
                            <Input
                                id="repeatEndUntil"
                                type="date"
                                value={recurrenceUi.repeatEndUntil}
                                onChange={(event) => setRecurrenceUi((prev) => ({ ...prev, repeatEndUntil: event.target.value }))}
                                min={formData.startDate || undefined}
                            />
                        </div>
                    ) : null}
                    {recurrenceUi.repeatEndMode === 'count' ? (
                        <div>
                            <Label htmlFor="repeatEndCount">Occurrences</Label>
                            <Input
                                id="repeatEndCount"
                                type="number"
                                min={1}
                                max={1000}
                                value={String(recurrenceUi.repeatEndCount)}
                                onChange={(event) => {
                                    const parsed = clampRecurrenceNumber(Number(event.target.value || 1), 1, 1000);
                                    setRecurrenceUi((prev) => ({ ...prev, repeatEndCount: parsed }));
                                }}
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Label>Recurrence Sync Metadata</Label>
                    <p className="text-xs text-muted-foreground">Optional advanced fields for recurrence exceptions and sync.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="recurrenceId">RECURRENCE-ID</Label>
                        <Input
                            id="recurrenceId"
                            name="recurrenceId"
                            value={formData.recurrenceId}
                            onChange={handleChange}
                            placeholder="2026-04-08T09:00:00Z"
                        />
                    </div>
                    <div>
                        <Label htmlFor="recurrenceIdRange">RECURRENCE-ID RANGE</Label>
                        <Input
                            id="recurrenceIdRange"
                            name="recurrenceIdRange"
                            value={formData.recurrenceIdRange}
                            onChange={handleChange}
                            placeholder="THISANDFUTURE"
                        />
                    </div>
                </div>
                <div>
                    <Label htmlFor="recurringEventId">Recurring Event ID (parent/master)</Label>
                    <Input
                        id="recurringEventId"
                        name="recurringEventId"
                        value={formData.recurringEventId}
                        onChange={handleChange}
                        placeholder="Master event id for recurrence exception rows"
                    />
                </div>
            </div>
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Label>Alarms & Travel</Label>
                    <p className="text-xs text-muted-foreground">Supports display/audio alarms and audio-until-ack behavior metadata.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                        <Label htmlFor="travelDurationBeforeMinutes">Travel Before (minutes)</Label>
                        <Input
                            id="travelDurationBeforeMinutes"
                            name="travelDurationBeforeMinutes"
                            value={formData.travelDurationBeforeMinutes}
                            onChange={handleChange}
                            inputMode="numeric"
                            placeholder="15"
                        />
                    </div>
                    <div>
                        <Label htmlFor="travelDurationAfterMinutes">Travel After (minutes)</Label>
                        <Input
                            id="travelDurationAfterMinutes"
                            name="travelDurationAfterMinutes"
                            value={formData.travelDurationAfterMinutes}
                            onChange={handleChange}
                            inputMode="numeric"
                            placeholder="0"
                        />
                    </div>
                </div>
                <div className="flex items-center space-x-2">
                    <Switch
                        id="alarmEnabled"
                        checked={formData.alarmEnabled}
                        onCheckedChange={(checked) => handleBooleanFieldChange('alarmEnabled', checked)}
                    />
                    <Label htmlFor="alarmEnabled">Enable alarm</Label>
                </div>
                {formData.alarmEnabled && (
                    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <Label htmlFor="alarmAction">Alarm Action</Label>
                                <select
                                    id="alarmAction"
                                    name="alarmAction"
                                    value={formData.alarmAction}
                                    onChange={handleChange}
                                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                >
                                    <option value="display">Display</option>
                                    <option value="audio">Audio</option>
                                    <option value="audioUntilAck">Audio Until Acknowledged</option>
                                </select>
                            </div>
                            <div>
                                <Label htmlFor="alarmTriggerMode">Trigger Mode</Label>
                                <select
                                    id="alarmTriggerMode"
                                    name="alarmTriggerMode"
                                    value={formData.alarmTriggerMode}
                                    onChange={handleChange}
                                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                >
                                    <option value="relative">Relative to start</option>
                                    <option value="absolute">Absolute datetime</option>
                                </select>
                            </div>
                        </div>
                        {formData.alarmTriggerMode === 'absolute' ? (
                            <div>
                                <Label htmlFor="alarmTriggerAt">Trigger At</Label>
                                <Input
                                    type="datetime-local"
                                    id="alarmTriggerAt"
                                    name="alarmTriggerAt"
                                    value={formData.alarmTriggerAt}
                                    onChange={handleChange}
                                />
                            </div>
                        ) : (
                            <div>
                                <Label htmlFor="alarmTriggerMinutesBefore">Minutes Before Start</Label>
                                <Input
                                    id="alarmTriggerMinutesBefore"
                                    name="alarmTriggerMinutesBefore"
                                    value={formData.alarmTriggerMinutesBefore}
                                    onChange={handleChange}
                                    inputMode="numeric"
                                    placeholder="15"
                                />
                            </div>
                        )}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <Label htmlFor="alarmRepeatCount">Repeat Count</Label>
                                <Input
                                    id="alarmRepeatCount"
                                    name="alarmRepeatCount"
                                    value={formData.alarmRepeatCount}
                                    onChange={handleChange}
                                    inputMode="numeric"
                                    placeholder="0"
                                />
                            </div>
                            <div>
                                <Label htmlFor="alarmRepeatDurationMinutes">Repeat Duration (minutes)</Label>
                                <Input
                                    id="alarmRepeatDurationMinutes"
                                    name="alarmRepeatDurationMinutes"
                                    value={formData.alarmRepeatDurationMinutes}
                                    onChange={handleChange}
                                    inputMode="numeric"
                                    placeholder="5"
                                />
                            </div>
                        </div>
                        <div className="flex items-center space-x-2">
                            <Switch
                                id="alarmRepeatUntilAcknowledged"
                                checked={formData.alarmRepeatUntilAcknowledged}
                                onCheckedChange={(checked) => handleBooleanFieldChange('alarmRepeatUntilAcknowledged', checked)}
                            />
                            <Label htmlFor="alarmRepeatUntilAcknowledged">Continue audio until acknowledged</Label>
                        </div>
                    </div>
                )}
            </div>
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Label>Pertains To</Label>
                    <p className="text-xs text-muted-foreground">Leave unselected to apply to everyone</p>
                </div>
                {familyMembersQuery.isLoading || tagsQuery.isLoading ? (
                    <p className="text-xs text-muted-foreground">Loading family members...</p>
                ) : familyMembersQuery.error || tagsQuery.error ? (
                    <p className="text-xs text-destructive">Could not load family members.</p>
                ) : familyMembers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No family members available yet.</p>
                ) : (
                    <div
                        ref={memberGridRef}
                        className={`grid max-h-44 grid-cols-1 gap-2 overflow-y-auto pr-1 ${useThreeColumnMemberGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
                    >
                        {familyMembers.map((member) => {
                            const isChecked = selectedFamilyMemberIds.includes(member.id);
                            return (
                                <label
                                    key={member.id}
                                    htmlFor={`event-member-${member.id}`}
                                    className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                        isChecked ? 'border-primary/40 bg-primary/10' : 'border-slate-200 bg-white hover:bg-slate-100'
                                    }`}
                                >
                                    <Checkbox
                                        id={`event-member-${member.id}`}
                                        checked={isChecked}
                                        onCheckedChange={(checked) => handleFamilyMemberToggle(member.id, checked)}
                                    />
                                    <span className="min-w-0 truncate">{member.name || 'Unnamed member'}</span>
                                </label>
                            );
                        })}
                    </div>
                )}

            <div className="flex flex-wrap gap-2">
                {selectedFamilyMemberIds.length === 0 ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
                            Everyone
                        </span>
                    ) : (
                        selectedFamilyMemberIds.map((memberId) => (
                            <span key={memberId} className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700">
                                {selectedFamilyMembersById.get(memberId)?.name || 'Unknown member'}
                            </span>
                        ))
                    )}
                </div>
            </div>
            </fieldset>
            <div className="flex items-center justify-between gap-3">
                <div>
                    {selectedEvent ? (
                        <Button type="button" variant="destructive" onClick={() => void handleDeleteClick()} disabled={isSubmitting}>
                            Delete Event
                        </Button>
                    ) : null}
                </div>
                <div className="flex justify-end space-x-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                        Cancel
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? 'Saving...' : formData.id ? 'Update' : 'Add'} Event
                    </Button>
                </div>
            </div>
            <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Event?</AlertDialogTitle>
                        <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => {
                                setDeleteConfirmOpen(false);
                                deleteEvent(null);
                            }}
                            disabled={isSubmitting}
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </form>
    );
};

export default AddEventForm;
