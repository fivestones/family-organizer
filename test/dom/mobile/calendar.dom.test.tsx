// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, placed, screen as glass } from '@/test/utils/react-native';
import { setNepaliYears } from '@family-organizer/data/calendar/nepali';
import CalendarTab from '../../../mobile/app/(family)/(tabs)/calendar';
import { NepaliDatesNotice } from '../../../mobile/src/powersync/NepaliDates';

// The phone's Calendar tab over a real local database. React Native, the long list and the finger that drags are stood
// in for, so this is what the calendar says and does, and not how it looks or how a drag feels.

const { ends, kept, params, router, turned } = vi.hoisted(() => ({
    router: { push: vi.fn(), navigate: vi.fn(), setParams: vi.fn() },
    /** What the phone says to keep clear of at its ends, and which way it says its screen is turned. */
    ends: { left: 0, right: 0 },
    turned: { interfaceOrientation: 0 },
    kept: new Map<string, unknown>(),
    params: { current: {} as Record<string, unknown> },
}));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaProvider: ({ children }: any) => children, SafeAreaView: (await import('@/test/utils/react-native')).View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, ...ends }) }));
vi.mock('react-native-mmkv', () => {
    const get = (key: string) => kept.get(key);
    return { createMMKV: () => ({ getString: get, getNumber: get, getBoolean: get, set: (key: string, value: unknown) => kept.set(key, value) }) };
});
vi.mock('expo-haptics', () => ({ impactAsync: async () => undefined, notificationAsync: async () => undefined, selectionAsync: async () => undefined, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('react-native-reanimated', async () => {
    const { ScrollView, View, Text } = await import('@/test/utils/react-native');
    const { createElement, useEffect, useRef } = await import('react');
    const same = (value: unknown) => value;
    // What a list does on the phone's drawing thread, done here as it scrolls.
    const { forwardRef } = await import('react');
    const flat = (hear?: (event: unknown) => void) => hear && (({ nativeEvent }: any) => hear(nativeEvent));
    const Scroller = forwardRef(function Scroller({ onScroll: heard, ...props }: any, ref) {
        return createElement(ScrollView, { ...props, ref, onScroll: flat(heard.onScroll), onScrollBeginDrag: flat(heard.onBeginDrag), onScrollEndDrag: flat(heard.onEndDrag), onMomentumScrollEnd: flat(heard.onMomentumEnd) });
    });
    return {
        default: { ScrollView: Scroller, View, Text }, useAnimatedRef: () => useRef(null), useAnimatedScrollHandler: same, scrollTo: (list: any, x: number, y: number, animated: boolean) => list.current?.scrollTo({ x, y, animated }), useSharedValue: (value: unknown) => useRef({ value }).current, useAnimatedStyle: (style: () => unknown) => style(), withSpring: same, withTiming: same, runOnJS: same, FadeIn: { duration: same }, FadeOut: { duration: same },
        SensorType: { ACCELEROMETER: 1 },
        useAnimatedSensor: () => ({ sensor: { value: turned } }),
        useAnimatedReaction: (look: () => unknown, react: (now: unknown, before: unknown) => void) => useEffect(() => react(look(), null)),
    };
});
vi.mock('react-native-gesture-handler', () => import('@/test/utils/phone-gestures'));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return { router, useLocalSearchParams: () => params.current, useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]) };
});
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: () => null }));
vi.mock('../../../mobile/src/components/AvatarPhotoImage', () => ({ AvatarPhotoImage: ({ fallback }: any) => fallback }));
vi.mock('../../../mobile/src/providers/NetworkStatusProvider', () => ({ useNetworkStatus: () => ({ isOnline: true, isOffline: false }) }));
vi.mock('../../../mobile/src/providers/DeviceSessionProvider', () => ({ useDeviceSession: () => ({ clearDeviceSession: vi.fn() }) }));
vi.mock('../../../mobile/src/lib/server-url', () => ({ getServerUrl: () => 'https://family.test' }));
vi.mock('../../../mobile/src/theme/ThemeProvider', async () => {
    const { getThemeColors } = await import('../../../mobile/src/theme/tokens');
    const colors = getThemeColors('classic');
    return { useAppTheme: () => ({ colors, themeName: 'classic' }) };
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [DANA, ELI, FAY] = [uuid(1), uuid(2), uuid(3)];
const [FAIR, LESSON, DENTIST, TRIP, PARTY] = [uuid(11), uuid(12), uuid(13), uuid(14), uuid(15)];
const [SCHOOL, HEALTH] = [uuid(21), uuid(22)];
/** A Wednesday. */
const TODAY = '2027-03-10';
const created_at = '2027-03-01T00:00:00.000Z';
const at = (local: string) => new Date(local).toISOString();
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const dana: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const nobody = { type: 'kid', familyMemberId: null } as Principal;

let device: TestDevice;
async function open(principal: Principal, { asked = {}, empty = false, frozen = false } = {}) {
    params.current = asked;
    device = await openScreenDevice(principal, { now: `${TODAY}T12:00:00` });
    await device.receive('family_members', [[DANA, 'Dana', 'parent'], [ELI, 'Eli', 'child'], [FAY, 'Fay', 'child']].map(([id, name, role], index) => ({ id, name, role, sort_order: index })));
    if (!empty) {
        const event = (id: string, title: string, more: object) => ({
            id, title, status: 'confirmed', event_type: 'default', visibility: 'default', transparency: 'opaque', sequence: 0, rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at, ...more,
        });
        for (const row of [
            event(FAIR, 'Book fair', { start_date: TODAY, end_date: '2027-03-11' }),
            // Every Wednesday at 4, since the week before.
            event(LESSON, 'Piano lesson', { starts_at: at('2027-03-03T16:00:00'), ends_at: at('2027-03-03T17:00:00'), time_zone: zone, rrule: 'FREQ=WEEKLY;BYDAY=WE;COUNT=6', location: 'Studio two' }),
            event(DENTIST, 'Dentist', { starts_at: at('2027-03-10T09:10:00'), ends_at: at('2027-03-10T10:00:00'), time_zone: zone, description: 'Bring the form' }),
            event(TRIP, 'Camping trip', { start_date: '2027-03-19', end_date: '2027-03-22' }),
            event(PARTY, 'Garden party', { starts_at: at('2027-09-04T14:00:00'), ends_at: at('2027-09-04T18:00:00'), time_zone: zone }),
        ]) await device.receive('calendar_items', [row]);
        await device.receive('calendar_tags', [[SCHOOL, 'School'], [HEALTH, 'Health']].map(([id, name]) => ({ id, name, created_at, updated_at: created_at })));
        await device.receive('calendar_item_tags', [[FAIR, SCHOOL], [DENTIST, HEALTH]].map(([item, tag]) => ({ id: `${item}.${tag}`, calendar_item_id: item, tag_id: tag })));
        await device.receive('calendar_item_members', [[LESSON, ELI], [DENTIST, FAY]].map(([item, member]) => ({ id: `${item}.${member}`, calendar_item_id: item, family_member_id: member })));
    }
    const manager = phoneSession(device, principal);
    const shown = render(<Phone manager={manager} frozen={frozen}><NepaliDatesNotice><CalendarTab /></NepaliDatesNotice></Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
    // The day view does not say that it is loading.
    if (!empty && kept.get('cal.viewMode') === 'day') await screen.findAllByRole('button', { name: /^(Piano lesson|Dentist|Camping trip)/ });
    return shown;
}

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const write = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());
/** Chooses a day in the event form, from the picker that opens under the one it has, a year or more away too. */
async function pick(label: string, day: string) {
    await press(screen.getByLabelText(label));
    await press(button(/Choose another month$/));
    await write('Year', day.slice(0, 4));
    await press(within(screen.getByTestId('date-picker')).getByRole('button', { name: new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }));
    await press(screen.getByTestId(`date-picker-${day}`));
}
/** The months named at the top, one for each calendar. */
const months = () => within(screen.getByTestId('calendar-months')).getAllByRole('header').map((name) => name.textContent);
/** Scrolls the weeks by so many, from where they are. */
const scrollBy = (weeks: number) =>
    act(async () => {
        const list = screen.getByTestId('calendar-weeks-list');
        list.scrollTop += weeks * 72;
        fireEvent.scroll(list);
    });
/** How wide a day is in the day view. */
const columnWidth = () => parseFloat(screen.getAllByTestId(/^calendar-hours-\d/)[0].style.width);
/** The days in sight in one of the day view's rows. More are drawn, out of sight on either side of them. */
const shownDays = (inRow = 0, count = Math.round((glass.width - 72) / columnWidth())) => {
    const strip = screen.getByTestId(`calendar-days-${inRow}`);
    const [before, ...drawn] = Array.from(strip.children) as HTMLElement[];
    const first = Math.round((strip.scrollLeft - parseFloat(before.style.width)) / columnWidth());
    return drawn.slice(first, first + count).map((found) => found.dataset.testid!.slice(-10));
};
/** Scrolls the days sideways by so many, by a row's hours or by the names over it. */
const scrollDays = (days: number, inRow = 0, by: 'days' | 'names' = 'days') =>
    act(async () => {
        const strip = screen.getByTestId(by === 'days' ? `calendar-days-${inRow}` : `calendar-day-names-${inRow}`);
        strip.scrollLeft += days * columnWidth();
        fireEvent.scroll(strip);
    });
/** The color laid over a day by a calendar's month: `[how strong, how long it took]`. */
const layer = (calendar: string, key: string) => {
    const over = screen.getAllByTestId(new RegExp(`^calendar-color-${calendar}-`)).find((found) => {
        const [first, last] = [found.dataset.testid!.slice(-21, -11), found.dataset.testid!.slice(-10)];
        return first <= key && key <= last;
    });
    return over ? [over.style.opacity, over.style.transitionDuration] : ['0', ''];
};
/** Which of the months being looked at color a day. */
const color = (key: string) => {
    const [gregorian, nepali] = ['gregorian', 'nepali'].map((calendar) => layer(calendar, key)[0] === '1');
    return gregorian ? (nepali ? 'both' : 'gregorian') : nepali ? 'nepali' : 'neither';
};
const day = (key: string) => screen.getByTestId(`calendar-day-${key}`);
const panel = () => within(screen.getByTestId('calendar-day-panel'));
const inDay = async (key: string) => {
    await press(day(key));
    return panel().queryAllByRole('button').map((found) => found.getAttribute('aria-label')).filter((label) => !/^(Add event|Parent login|Hide the day)/.test(label!));
};
/** Drags with a mouse, which stands in for a finger that has been held down. `midway` is before it is let go of. */
async function drag(element: HTMLElement, from: [number, number], to: [number, number], midway?: () => void) {
    const [start, end] = [from, to].map(([clientX, clientY]) => ({ clientX, clientY }));
    await act(async () => void fireEvent.mouseDown(element, start));
    await act(async () => void fireEvent.mouseMove(element, end));
    midway?.();
    await act(async () => void fireEvent.mouseUp(element, end));
}
const row = async (id: string) => ((await device.rows(`SELECT * FROM calendar_items WHERE id = '${id}'`)) as Array<Record<string, unknown>>)[0];
const history = async () => (await device.rows('SELECT summary FROM history_events ORDER BY occurred_at, summary')) as Array<{ summary: string }>;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    kept.clear();
    placed.clear();
    Object.assign(glass, { width: 393, height: 852 });
    Object.assign(ends, { left: 0, right: 0 });
    // Room for five weeks, about what a phone has.
    placed.set('calendar-weeks-list', [150, 380]);
    vi.clearAllMocks();
});
afterEach(async () => {
    // Long enough ago that the next test is not taken for the calendar after a login.
    vi.setSystemTime(new Date(`${TODAY}T01:00:00`));
    cleanup();
    vi.useRealTimers();
    await device.close();
});

describe('the month', () => {
    it('opens on today with what is on it, a repeating event on every one of its dates', async () => {
        await open(eli);
        expect(months()).toEqual(['March 2027', 'फागुन २०८३']);
        expect(panel().getByText('Wednesday, March 10')).toBeInTheDocument();
        expect(panel().getByText('फागुन २६')).toBeInTheDocument();
        expect(panel().getByText(/3 events · Eli/)).toBeInTheDocument();
        expect(await inDay(TODAY)).toEqual(['Book fair, All day', expect.stringMatching(/^Dentist, 9:10/), expect.stringMatching(/^Piano lesson, 4:00/)]);
        expect(await inDay('2027-03-17')).toEqual([expect.stringMatching(/^Piano lesson/)]);
        // Three days away, and not the one it ends at midnight before.
        expect(await inDay('2027-03-21')).toEqual(['Camping trip, All day · Fri, Mar 19 to Sun, Mar 21']);
        expect(await inDay('2027-03-22')).toEqual([]);
        expect(panel().getByText('No events')).toBeInTheDocument();
    });

    it('counts what a day’s dots do not show', async () => {
        await open(eli);
        // One dot for the all-day event and two for the timed ones.
        expect(within(day(TODAY)).queryByText(/^\+/)).toBeNull();
        expect(day(TODAY)).toHaveAccessibleName('Wednesday, March 10, 3 events');
    });

    it('colors the month being looked at in each calendar, and both where they overlap', async () => {
        await open(eli);
        expect([color('2027-02-22'), color(TODAY), color('2027-03-20'), color('2027-02-10')]).toEqual(['nepali', 'both', 'gregorian', 'neither']);
        // Up to the day the other calendar's month begins or ends.
        expect([color('2027-02-28'), color('2027-03-01'), color('2027-03-14'), color('2027-03-15')]).toEqual(['nepali', 'both', 'both', 'gregorian']);
        // Two weeks on, the next Nepali month is the one in sight, and March still is.
        await scrollBy(2);
        expect(months()).toEqual(['March 2027', 'चैत २०८३']);
        expect([color(TODAY), color('2027-03-20'), color('2027-04-05'), color('2027-04-14')]).toEqual(['gregorian', 'both', 'nepali', 'neither']);
    });

    it('fades one month into the next, unless they are going past too fast for it', async () => {
        await open(eli);
        await scrollBy(4);
        expect(months()[0]).toBe('April 2027');
        expect(layer('gregorian', '2027-04-05')).toEqual(['1', '450ms']);
        expect(layer('gregorian', '2027-03-31')).toEqual(['0', '450ms']);
        // Another month before that one could have finished.
        vi.setSystemTime(Date.now() + 100);
        await scrollBy(4);
        expect(months()[0]).toBe('May 2027');
        expect(layer('gregorian', '2027-05-05')).toEqual(['1', '0ms']);
        vi.setSystemTime(Date.now() + 2000);
        await scrollBy(4);
        expect(layer('gregorian', '2027-06-05')).toEqual(['1', '450ms']);
    });

    it('has no break between months, and says where each begins', async () => {
        await open(eli);
        const drawn = screen.getAllByTestId(/^calendar-day-\d/).map((found) => found.dataset.testid!.slice(-10));
        const inOrder = [...drawn].sort();
        expect(inOrder.every((key, index) => index === 0 || new Date(key).getTime() - new Date(inOrder[index - 1]!).getTime() === 86_400_000)).toBe(true);
        expect(within(day('2027-03-01')).getByText('Mar')).toBeInTheDocument();
        expect(within(day('2027-03-15')).getByText('चैत')).toBeInTheDocument();
        expect(within(day('2027-03-02')).queryByText('Mar')).toBeNull();
    });

    it('scrolls for lifetimes either way, and goes back to today', async () => {
        await open(eli);
        expect(screen.queryByRole('button', { name: 'Jump to today' })).toBeNull();
        await scrollBy(5);
        expect(months()).toEqual(['April 2027', 'वैशाख २०८४']);
        await scrollBy(-52 * 80);
        expect(months()[0]).toMatch(/ 1947$/);
        await press(day(screen.getAllByTestId(/^calendar-day-1947/)[0]!.dataset.testid!.slice(-10)));
        expect(panel().getByText(/1947$/)).toBeInTheDocument();
        // Bikram Samvat is only known up to 2090.
        await scrollBy(52 * 140);
        expect(months()).toEqual([expect.stringMatching(/ 2087$/), 'No BS dates here']);
        await press(button('Jump to today'));
        expect(months()).toEqual(['March 2027', 'फागुन २०८३']);
        expect(day(TODAY)).toHaveAttribute('aria-selected', 'true');
        expect(screen.queryByRole('button', { name: 'Jump to today' })).toBeNull();
    });

    it('opens on the months today is in, whatever part of them it is', async () => {
        await open(eli);
        const { weekToShow } = await import('../../../mobile/src/powersync/calendar/Weeks');
        const { monthsInSight } = await import('../../../mobile/src/powersync/calendar/calendar-data');
        const { addDays } = await import('@family-organizer/data');
        const missed: string[] = [];
        for (let index = 0; index < 730; index += 1) {
            const key = addDays('2026-01-01', index);
            const first = weekToShow(key, 5);
            expect(key >= first && key <= addDays(first, 34)).toBe(true);
            const [seen, itself] = [monthsInSight(first, addDays(first, 34)), monthsInSight(key, key)];
            if (seen.gregorian !== itself.gregorian || seen.nepali !== itself.nepali) missed.push(key);
        }
        expect(missed).toEqual([]);
    });

    it('names its days in either calendar or both, and always in one', async () => {
        await open(eli);
        expect(within(day(TODAY)).getByText('10')).toBeInTheDocument();
        expect(within(day(TODAY)).getByText('२६')).toBeInTheDocument();
        await press(button('Calendar settings'));
        await press(screen.getByLabelText('Gregorian dates'));
        expect(within(day(TODAY)).queryByText('10')).toBeNull();
        expect(within(day(TODAY)).getByText('२६')).toBeInTheDocument();
        await press(screen.getByLabelText('Bikram Samvat dates'));
        expect(within(day(TODAY)).getByText('10')).toBeInTheDocument();
        expect(within(day(TODAY)).queryByText('२६')).toBeNull();
        expect(months()).toEqual(['March 2027']);
        expect(kept.get('cal.showGregorian')).toBe(true);
    });

    it('leaves out whom and what the filters say, and keeps those for next time', async () => {
        const shown = await open(eli);
        await press(button('Open filters'));
        await press(screen.getByLabelText('Hide Eli'));
        await press(screen.getByLabelText('Hide tag School'));
        await press(button('Close'));
        expect(await inDay(TODAY)).toEqual([expect.stringMatching(/^Dentist/)]);
        shown.unmount();
        render(<Phone manager={phoneSession(device, eli)}><CalendarTab /></Phone>);
        await waitFor(() => expect(panel().getByText(/1 event ·/)).toBeInTheDocument());
        await press(button('Open filters'));
        await press(screen.getByLabelText('Show Eli'));
        await write('Search events', 'studio');
        await press(button('Close'));
        expect(await inDay(TODAY)).toEqual([expect.stringMatching(/^Piano lesson/)]);
    });
});

describe('going to a date', () => {
    const picker = () => within(screen.getByTestId('date-picker'));
    const choose = (name: string | RegExp) => press(picker().getByRole('button', { name }));

    it('is in the calendar whose month’s name was tapped', async () => {
        await open(eli);
        await press(button('March 2027. Go to another date'));
        expect(picker().getByRole('button', { name: 'Gregorian' })).toHaveAttribute('aria-selected', 'true');
        await choose('Next year');
        await choose('November 2028');
        await press(screen.getByTestId('date-picker-2028-11-23'));
        expect(screen.queryByTestId('calendar-jump')).toBeNull();
        expect(months()).toEqual(['November 2028', 'मंसिर २०८५']);
        expect(panel().getByText('Thursday, November 23, 2028')).toBeInTheDocument();
    });

    it('takes a year in Bikram Samvat as it is typed, in either kind of digits', async () => {
        await open(eli);
        await press(button('फागुन २०८३. Go to another date'));
        expect(picker().getByRole('button', { name: 'Bikram Samvat' })).toHaveAttribute('aria-selected', 'true');
        await write('Year', '2057');
        await choose('असोज २०५७');
        // Its days are that month's, with the other calendar's under them.
        expect(within(screen.getByTestId('date-picker-2000-10-05')).getByText('१९')).toBeInTheDocument();
        await choose('असोज २०५७. Choose another month');
        await write('Year', '२०५८');
        await choose('असोज २०५८');
        await choose('Go to असोज २०५८');
        expect(months()).toEqual(['September 2001', 'असोज २०५८']);
        expect(panel().getByText('Monday, September 17, 2001')).toBeInTheDocument();
    });

    it('keeps its place when changed from one calendar to the other', async () => {
        await open(eli);
        await press(button('March 2027. Go to another date'));
        await choose('March 2027');
        await choose('Bikram Samvat');
        expect(picker().getByRole('button', { name: /^फागुन २०८३/ })).toBeInTheDocument();
        await choose('Next month');
        await choose('Next month');
        await choose('Gregorian');
        expect(picker().getByRole('button', { name: /^April 2027/ })).toBeInTheDocument();
    });

    it('is asked for from the other views too, whose months are named over them', async () => {
        kept.set('cal.viewMode', 'day');
        await open(eli);
        await press(button('फागुन २०८३. Go to another date'));
        await choose('चैत २०८३');
        await press(screen.getByTestId('date-picker-2027-03-31'));
        expect(screen.getByLabelText('Wednesday, March 31')).toBeInTheDocument();
        await press(button(/^Current view: Day/));
        await press(button('Switch to Agenda view'));
        await press(button('March 2027. Go to another date'));
        await choose('September 2027');
        await choose('Go to September 2027');
        expect(screen.getByText('Garden party')).toBeInTheDocument();
        // Years before anything, it is at the first there is.
        await press(button('September 2027. Go to another date'));
        await write('Year', '1990');
        await choose('May 1990');
        await choose('Go to May 1990');
        expect(screen.getByText('Wednesday, March 3')).toBeInTheDocument();
        expect(screen.getByText('Book fair')).toBeInTheDocument();
    });
});

describe('on its side', () => {
    /** Turns the phone, with the calendar's place kept as the phone keeps it. */
    const turn = async (shown: Awaited<ReturnType<typeof open>>, principal = eli) => {
        Object.assign(glass, { width: glass.height, height: glass.width });
        await act(async () => shown.rerender(<Phone manager={phoneSession(device, principal)}><NepaliDatesNotice><CalendarTab /></NepaliDatesNotice></Phone>));
    };

    it('shows several days beside each other, as many as were last chosen for it', async () => {
        kept.set('cal.viewMode', 'day');
        const shown = await open(eli);
        expect(shownDays()).toEqual([TODAY]);
        await turn(shown);
        expect(shownDays()).toEqual([TODAY, '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14']);
        await press(button('Show 3 days'));
        expect(shownDays()).toHaveLength(3);
        // A week of them begins on Sunday, and goes on by a week.
        await press(button('Show 7 days'));
        expect(shownDays()).toEqual(['2027-03-07', '2027-03-08', '2027-03-09', TODAY, '2027-03-11', '2027-03-12', '2027-03-13']);
        expect(screen.queryByRole('button', { name: 'Jump to today' })).toBeNull();
        await press(button('Next days'));
        expect(shownDays()[0]).toBe('2027-03-14');
        // Scrolled to, they begin on any day, and go on from there.
        await scrollDays(3);
        expect(shownDays()[0]).toBe('2027-03-17');
        await press(button('Next days'));
        expect(shownDays()[0]).toBe('2027-03-24');
        await press(button('Jump to today'));
        expect(shownDays()[0]).toBe('2027-03-07');
        await turn(shown);
        expect(shownDays()).toEqual([TODAY]);
        expect(screen.queryByRole('button', { name: 'Show 3 days' })).toBeNull();
        expect([kept.get('cal.wideDayCount'), kept.get('cal.dayCount')]).toEqual([7, undefined]);
    });

    it('has the month’s weeks where they were, with the day beside them', async () => {
        const shown = await open(eli);
        await scrollBy(4);
        const list = screen.getByTestId('calendar-weeks-list');
        const week = list.scrollTop / 72;
        await turn(shown);
        expect(list.scrollTop / 50).toBe(week);
        expect(months()[0]).toBe('April 2027');
        await press(day('2027-04-07'));
        expect(panel().getByText('Wednesday, April 7')).toBeInTheDocument();
        await turn(shown);
        expect(list.scrollTop / 72).toBe(week);
    });

    it('keeps clear of the end with the island, and uses the other', async () => {
        kept.set('cal.viewMode', 'day');
        const shown = await open(eli);
        const width = () => Math.round(columnWidth() * 5 + 44 + 28);
        // The phone gives both ends the same, and says which way it is turned only once it has been asked.
        Object.assign(ends, { left: 59, right: 59 });
        turned.interfaceOrientation = 0;
        await turn(shown);
        expect(width()).toBe(852 - 59 - 59);
        for (const way of [90, 270]) {
            turned.interfaceOrientation = way;
            await act(async () => shown.rerender(<Phone manager={phoneSession(device, eli)}><NepaliDatesNotice><CalendarTab /></NepaliDatesNotice></Phone>));
            expect(width()).toBe(852 - 59 - 10);
        }
    });
});

describe('the day’s events in the month', () => {
    const handle = () => screen.getByTestId('calendar-panel-handle');
    const height = () => screen.getByTestId('calendar-day-panel').style.height;
    const again = (shown: Awaited<ReturnType<typeof open>>) => act(async () => shown.rerender(<Phone manager={phoneSession(device, eli)}><NepaliDatesNotice><CalendarTab /></NepaliDatesNotice></Phone>));

    it('are made larger and smaller by a handle, and stay as they were left', async () => {
        placed.set('calendar-day-panel', [600, 200]);
        const shown = await open(eli);
        // They are as tall as they need to be until someone says otherwise.
        expect(height()).toBe('auto');
        await drag(handle(), [200, 600], [200, 500]);
        await again(shown);
        expect(height()).toBe('300px');
        expect(kept.get('cal.panelHeight')).toBe(300);
        // Never so tall that no weeks are left, nor too small to read.
        await drag(handle(), [200, 600], [200, 0]);
        expect(kept.get('cal.panelHeight')).toBe(Math.round(852 * 0.62));
        await drag(handle(), [200, 600], [200, 725]);
        expect(kept.get('cal.panelHeight')).toBe(88);
        expect(await inDay(TODAY)).toHaveLength(3);
    });

    it('go away when pulled all the way, and come back', async () => {
        placed.set('calendar-day-panel', [600, 200]);
        kept.set('cal.panelHeight', 260);
        await open(eli);
        await drag(handle(), [200, 600], [200, 790]);
        expect(kept.get('cal.panelHeight')).toBe(-260);
        expect(panel().queryByText(/event/)).toBeNull();
        expect(button('Show the day’s events')).toHaveAttribute('aria-expanded', 'false');
        vi.setSystemTime(Date.now() + 1000);
        await press(button('Show the day’s events'));
        expect(kept.get('cal.panelHeight')).toBe(260);
        expect(panel().getByText('Book fair')).toBeInTheDocument();
        // The handle is also a button, for whoever does not pull.
        await press(button('Hide the day’s events'));
        expect(panel().queryByText('Book fair')).toBeNull();
    });

    it('have a width of their own beside the weeks', async () => {
        kept.set('cal.panelHeight', 260);
        const shown = await open(eli);
        Object.assign(glass, { width: 852, height: 393 });
        await again(shown);
        const width = () => screen.getByTestId('calendar-day-panel').style.width;
        expect(width()).toBe(`${Math.round(852 * 0.28)}px`);
        // Its stand-in is as wide as the screen, which is as far as it goes.
        await drag(handle(), [600, 200], [1200, 200]);
        expect([kept.get('cal.panelWidth'), kept.get('cal.panelHeight')]).toEqual([252, 260]);
    });
});

describe('the filters and settings', () => {
    /** Pulls a sheet's top by so many points, down when they are more than none. */
    const pull = (name: string, by: number) => drag(screen.getByRole('adjustable', { name: `${name}, show more or less` }), [200, 400], [200, 400 + by]);
    const size = (name: string) => screen.getByRole('adjustable', { name: `${name}, show more or less` }).getAttribute('aria-valuetext');

    it('leave the calendar in use while they are open', async () => {
        await open(eli);
        await press(button('Open filters'));
        expect(screen.queryByRole('dialog')).toBeNull();
        await press(screen.getByLabelText('Hide Eli'));
        expect(await inDay('2027-03-17')).toEqual([]);
        await press(screen.getByLabelText('Show Eli'));
        expect(await inDay('2027-03-17')).toHaveLength(1);
        await scrollBy(5);
        expect(months()[0]).toBe('April 2027');
        // The other one takes its place.
        await press(button('Calendar settings'));
        await waitFor(() => expect(screen.queryByTestId('calendar-filters')).toBeNull());
        expect(screen.getByTestId('calendar-settings')).toBeInTheDocument();
    });

    it('show more and less as they are pulled, and go away when pulled to the bottom', async () => {
        await open(eli);
        await press(button('Open filters'));
        expect(size('Filters')).toBe('46% open');
        await pull('Filters', -300);
        expect(size('Filters')).toBe('97% open');
        await pull('Filters', 650);
        expect(size('Filters')).toBe('15% open');
        // Not far enough to go to another size.
        await pull('Filters', -60);
        expect(size('Filters')).toBe('15% open');
        await pull('Filters', 100);
        await waitFor(() => expect(screen.queryByTestId('calendar-filters')).toBeNull());
        await press(button('Open filters'));
        expect(size('Filters')).toBe('46% open');
    });
});

describe('an event', () => {
    it('is read by anyone, with how it repeats in words', async () => {
        await open(eli);
        await press(button(/^Piano lesson/));
        const sheet = within(screen.getByTestId('calendar-event'));
        for (const said of ['Studio two', 'Eli', 'Every week on Wednesday, 6 times', 'Wednesday, March 10']) expect(sheet.getByText(said)).toBeInTheDocument();
        expect(sheet.queryByRole('button', { name: 'Edit this event' })).toBeNull();
        expect(sheet.getByText('Read only. A parent can change events.')).toBeInTheDocument();
    });

    it('goes away when its top is pulled down, and stays when it is pulled a little', async () => {
        await open(eli);
        await press(button(/^Piano lesson/));
        await drag(screen.getByTestId('calendar-event-top'), [200, 300], [200, 350]);
        expect(screen.getByTestId('calendar-event')).toBeInTheDocument();
        await drag(screen.getByTestId('calendar-event-top'), [200, 300], [200, 460]);
        expect(screen.queryByTestId('calendar-event')).toBeNull();
    });

    it('is added by a parent, with a tag there is and a new one, and the day it is on is shown', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await press(button('Save calendar event'));
        expect(Alert.alert).toHaveBeenLastCalledWith('Missing title', expect.any(String));
        await write('Calendar event title', ' Science night ');
        await pick('Event end date', '2027-03-09');
        expect(screen.getByText('It ends before it starts.')).toBeInTheDocument();
        await press(button('Save calendar event'));
        expect(Alert.alert).toHaveBeenLastCalledWith('Invalid range', expect.any(String));
        await pick('Event end date', '2027-03-11');
        // A later start takes the end along.
        await pick('Event start date', '2027-03-12');
        expect(screen.getByLabelText('Event end date')).toHaveTextContent('Sat, Mar 13');
        await write('Calendar event tags', 'school, Volunteers');
        await press(button('Save calendar event'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(() => expect(panel().getByText('Science night')).toBeInTheDocument());
        expect(panel().getByText('Friday, March 12')).toBeInTheDocument();
        const [made] = (await device.rows("SELECT * FROM calendar_items WHERE title = 'Science night'")) as Array<Record<string, unknown>>;
        expect(made).toMatchObject({ start_date: '2027-03-12', end_date: '2027-03-14', starts_at: null, transparency: 'transparent', time_zone: zone, uid: made!.id });
        const names = (await device.rows(`SELECT t.id, t.name FROM calendar_item_tags j JOIN calendar_tags t ON t.id = j.tag_id WHERE j.calendar_item_id = '${made!.id}' ORDER BY t.name`)) as Array<{ id: string; name: string }>;
        expect(names.map(({ name }) => name)).toEqual(['School', 'Volunteers']);
        expect(names[0]!.id).toBe(SCHOOL);
        expect(await history()).toEqual([{ summary: 'Created event "Science night"' }]);
    });

    it('is for everyone, or for whoever is chosen', async () => {
        await open(dana);
        const people = async (title: string) =>
            ((await device.rows(`SELECT m.family_member_id AS id FROM calendar_item_members m JOIN calendar_items i ON i.id = m.calendar_item_id WHERE i.title = '${title}' ORDER BY 1`)) as Array<{ id: string }>).map(({ id }) => id);
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Swimming');
        expect(screen.getByText(/^Everyone/)).toBeInTheDocument();
        for (const name of ['Eli', 'Fay', 'Dana']) await press(screen.getByRole('checkbox', { name }));
        await press(screen.getByRole('checkbox', { name: 'Dana' }));
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Swimming')).toBeInTheDocument());
        expect(await people('Swimming')).toEqual([ELI, FAY]);
        expect((await device.rows('SELECT family_member_id AS id FROM history_event_members ORDER BY 1')).map((found: any) => found.id)).toEqual([ELI, FAY]);
        // What is already chosen is there to be changed.
        await press(button(/^Swimming/));
        await press(button('Edit this event'));
        expect(screen.getByRole('checkbox', { name: 'Fay' })).toHaveAttribute('aria-checked', 'true');
        await press(screen.getByRole('checkbox', { name: 'Fay' }));
        await press(button('Save calendar event'));
        await waitFor(async () => expect(await people('Swimming')).toEqual([ELI]));
    });

    it('is shown where it was put, however far that is', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Reunion');
        await pick('Event start date', '2031-08-02');
        expect(screen.getByLabelText('Event end date')).toHaveTextContent('Sat, Aug 2, 2031');
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Reunion')).toBeInTheDocument());
        expect(months()[0]).toBe('August 2031');
    });

    it('is added at a time, which takes up the time', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Haircut');
        await press(screen.getByLabelText('All-day event'));
        await press(screen.getByLabelText('Event start time'));
        for (const name of ['PM', '1 o’clock', '30 minutes past']) await press(button(name));
        // It is an hour long until something else is said.
        expect(screen.getByLabelText('Event end time')).toHaveTextContent('2:30 PM');
        await press(screen.getByLabelText('Event end time'));
        expect(screen.getAllByTestId('time-picker')).toHaveLength(1);
        await press(button('15 minutes past'));
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Haircut')).toBeInTheDocument());
        expect((await device.rows("SELECT starts_at, ends_at, transparency FROM calendar_items WHERE title = 'Haircut'"))[0]).toEqual({ starts_at: at('2027-03-10T13:30:00'), ends_at: at('2027-03-10T14:15:00'), transparency: 'opaque' });
    });

    it('that happens once is changed and removed without asking which dates', async () => {
        await open(dana);
        await press(button(/^Dentist/));
        await press(button('Edit this event'));
        expect(screen.getByLabelText('Event start time')).toHaveTextContent('9:10 AM');
        await write('Calendar event title', 'Dentist for Fay');
        await press(button('Remove tag Health'));
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Dentist for Fay')).toBeInTheDocument());
        expect(await row(DENTIST)).toMatchObject({ starts_at: at('2027-03-10T09:10:00'), description: 'Bring the form', sequence: 1 });
        expect(await device.rows(`SELECT id FROM calendar_item_tags WHERE calendar_item_id = '${DENTIST}'`)).toEqual([]);

        await press(button(/^Dentist for Fay/));
        await press(button('Edit this event'));
        await press(button('Delete calendar event'));
        await answer('Delete');
        await waitFor(() => expect(panel().queryByText('Dentist for Fay')).toBeNull());
        expect(await row(DENTIST)).toBeUndefined();
    });

    it('that repeats is changed on one date', async () => {
        await open(dana);
        await press(day('2027-03-17'));
        await press(button(/^Piano lesson/));
        await press(button('Edit this event'));
        await write('Calendar event title', 'Recital');
        await press(button('Save calendar event'));
        expect(screen.getByText('Edit recurring event')).toBeInTheDocument();
        await press(button('This event only'));
        await waitFor(() => expect(panel().getByText('Recital')).toBeInTheDocument());
        expect(await inDay('2027-03-17')).toEqual([expect.stringMatching(/^Recital, 4:00/)]);
        expect(await inDay('2027-03-24')).toEqual([expect.stringMatching(/^Piano lesson/)]);
        expect(await inDay(TODAY)).toHaveLength(3);
    });

    it('that repeats is removed from a date on, a choice its first date does not have', async () => {
        await open(dana);
        await press(day('2027-03-03'));
        await press(button(/^Piano lesson/));
        await press(button('Edit this event'));
        await press(button('Delete calendar event'));
        expect(within(screen.getByTestId('calendar-scope')).queryByText('This and following events')).toBeNull();
        await press(within(screen.getByTestId('calendar-scope')).getByText('Cancel'));
        await press(button('Cancel event editing'));

        await press(day('2027-03-17'));
        await press(button(/^Piano lesson/));
        await press(button('Edit this event'));
        await press(button('Delete calendar event'));
        await press(button('This and following events'));
        await waitFor(async () => expect(panel().getByText('No events')).toBeInTheDocument());
        expect(await inDay('2027-03-24')).toEqual([]);
        expect(await inDay(TODAY)).toHaveLength(3);
        expect(await history()).toEqual([{ summary: 'Deleted following events in "Piano lesson" series' }]);
    });

    it('starts to repeat, and stops, on the dates that are chosen for it', async () => {
        await open(dana);
        const edit = async (name: RegExp) => {
            await press(button(name));
            await press(button('Edit this event'));
        };
        await edit(/^Dentist/);
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Never');
        expect(screen.queryByLabelText('Last day it repeats')).toBeNull();
        await press(screen.getByLabelText('How the event repeats'));
        await press(button('Every 2 weeks'));
        await pick('Last day it repeats', '2027-04-07');
        // On whichever weekday the event is moved to.
        await pick('Event start date', '2027-03-11');
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every 2 weeks on Thursday');
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Thursday, March 11')).toBeInTheDocument());
        expect((await row(DENTIST))!.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TH;UNTIL=20270407');
        await waitFor(async () => expect(await inDay('2027-03-25')).toEqual([expect.stringMatching(/^Dentist, 9:10/)]));
        expect(await inDay('2027-04-08')).toEqual([]);

        // How it repeats is never for one date alone.
        await press(day('2027-03-25'));
        await edit(/^Dentist/);
        await press(screen.getByLabelText('How the event repeats'));
        await press(button('Never'));
        await press(button('Save calendar event'));
        const choices = within(screen.getByTestId('calendar-scope'));
        expect(choices.queryByText('This event only')).toBeNull();
        await press(choices.getByRole('button', { name: 'This and following events' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(async () => expect(await device.rows("SELECT rrule FROM calendar_items WHERE title = 'Dentist' ORDER BY starts_at")).toEqual([{ rrule: expect.stringContaining('UNTIL=') }, { rrule: null }]));
        expect(await inDay('2027-03-11')).toEqual([expect.stringMatching(/^Dentist/)]);
        expect(await inDay('2027-03-25')).toEqual([expect.stringMatching(/^Dentist/)]);
    });

    it('asks before what was filled in is lost, however the form is left', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        const pullDown = () => drag(screen.getByTestId('calendar-event-form-top'), [200, 300], [200, 460]);
        await write('Calendar event title', 'Picnic');
        await pullDown();
        expect(Alert.alert).toHaveBeenLastCalledWith('Discard this event?', undefined, expect.any(Array));
        expect(screen.getByLabelText('Calendar event title')).toHaveValue('Picnic');
        await press(button('Cancel event editing'));
        await answer('Discard');
        expect(screen.queryByRole('dialog')).toBeNull();
        // With nothing in it there is nothing to ask.
        const asked = Alert.alert.mock.calls.length;
        await press(button('Add event for selected day'));
        await pullDown();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(Alert.alert).toHaveBeenCalledTimes(asked);
    });

    it('is not changed while the server takes no changes', async () => {
        await open(dana, { frozen: true });
        await press(button('Add event for selected day'));
        expect(screen.queryByRole('dialog')).toBeNull();
        await press(button(/^Dentist/));
        expect(screen.getByText('Changes are paused on the family server.')).toBeInTheDocument();
    });
});

describe('what is said about an event', () => {
    it('is behind a button in its details, for the date it was opened on', async () => {
        await open(eli);
        await press(day('2027-03-17'));
        await press(panel().getByRole('button', { name: /^Piano lesson/ }));
        await press(within(screen.getByTestId('calendar-event')).getByRole('button', { name: 'Discuss this' }));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { address: `event_on:${LESSON}.2027-03-17`, name: 'Piano lesson', within: `event:${LESSON} all:calendar`, discuss: '1' } });
        expect(screen.queryByTestId('calendar-event')).toBeNull();

        await press(day(TODAY));
        await press(panel().getByRole('button', { name: /^Dentist/ }));
        await press(button('Discuss this'));
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/about', params: { address: `event:${DENTIST}`, name: 'Dentist', within: 'all:calendar', discuss: '1' } });
    });

    it.each(['month', 'agenda', 'day'])('leads to it on its date in the %s, lights it, and leads back', async (view) => {
        kept.set('cal.viewMode', view);
        await open(eli, { asked: { at: `event_on:${LESSON}.2027-03-31`, backTo: 'messages' } });
        const lit = await screen.findByTestId('pointed-out');
        expect(lit.parentElement).toHaveTextContent(/Piano lesson/);
        expect(router.setParams).toHaveBeenCalledWith({ at: undefined, backTo: undefined });
        // Its hour is in sight, with some of what is before it.
        if (view === 'day') expect(shownDays()).toContain('2027-03-31');
        await waitFor(() => expect(screen.queryByTestId('pointed-out')).toBeNull(), { timeout: 3500 });
        await press(button('Back to Messages'));
        expect(router.navigate).toHaveBeenLastCalledWith('/messages');
    });

    it('leads to the next date of an event that was talked about as a whole', async () => {
        await open(eli, { asked: { at: `event:${PARTY}` } });
        expect((await screen.findByTestId('pointed-out')).parentElement).toHaveTextContent(/Garden party/);
        expect(months()).toContain('September 2027');
        expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
    });
});

describe('an event in plain words', () => {
    const say = (words: string) => write('Describe the event', words);
    const parts = () => within(screen.getByTestId('calendar-typed-parts')).getAllByRole('button').map((part) => part.textContent);

    it('fills in the form, and is added as it says', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await say('swim practice for Eli every other fri 4-5:30pm #school #pool');
        expect(parts().sort()).toEqual(['#pool', '#school', '4-5:30pm', 'every other fri', 'for Eli']);
        expect(screen.getByLabelText('Calendar event title')).toHaveValue('Swim practice');
        expect(screen.getByLabelText('Event start date')).toHaveTextContent('Fri, Mar 12');
        expect(screen.getByLabelText('Event start time')).toHaveTextContent('4:00 PM');
        expect(screen.getByLabelText('Event end time')).toHaveTextContent('5:30 PM');
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every 2 weeks on Friday');
        expect(screen.getByRole('checkbox', { name: 'Eli' })).toHaveAttribute('aria-checked', 'true');
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Swim practice')).toBeInTheDocument());
        const [made] = (await device.rows("SELECT * FROM calendar_items WHERE title = 'Swim practice'")) as Array<Record<string, unknown>>;
        expect(made).toMatchObject({ starts_at: at('2027-03-12T16:00:00'), ends_at: at('2027-03-12T17:30:00'), rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', transparency: 'opaque' });
        expect(await device.rows(`SELECT t.name FROM calendar_item_tags j JOIN calendar_tags t ON t.id = j.tag_id WHERE j.calendar_item_id = '${made!.id}' ORDER BY t.name`)).toEqual([{ name: 'School' }, { name: 'pool' }]);
        expect(await inDay('2027-03-26')).toEqual([expect.stringMatching(/^Swim practice/)]);
    });

    it('gives back to the title what was not meant', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await say('Black friday sales');
        expect(screen.getByLabelText('Event start date')).toHaveTextContent('Fri, Mar 12');
        await press(button('Leave “friday” in the title'));
        expect(screen.getByLabelText('Calendar event title')).toHaveValue('Black friday sales');
        expect(screen.getByLabelText('Event start date')).toHaveTextContent('Wed, Mar 10');
    });

    it('leaves what was changed by hand, until the words say something else of it', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await say('Dentist friday at 3');
        await write('Calendar event title', 'Dentist, upstairs');
        await press(screen.getByLabelText('Event start time'));
        await press(button('4 o’clock'));
        await say('Dentist friday at 3 for Fay');
        expect(screen.getByLabelText('Event start time')).toHaveTextContent('4:00 PM');
        expect(screen.getByRole('checkbox', { name: 'Fay' })).toHaveAttribute('aria-checked', 'true');
        await say('Dentist saturday at 3 for Fay');
        expect(screen.getByLabelText('Event start time')).toHaveTextContent('3:00 PM');
        expect(screen.getByLabelText('Event start date')).toHaveTextContent('Sat, Mar 13');
        expect(screen.getByLabelText('Calendar event title')).toHaveValue('Dentist, upstairs');
    });

    it('is for whoever it says has it, and not on the days it leaves out', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await say('Eli has piano every tue at 4 except mar 23');
        expect(screen.getByLabelText('Calendar event title')).toHaveValue('Piano');
        expect(screen.getByRole('checkbox', { name: 'Eli' })).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByText('Not on Tue, Mar 23.')).toBeInTheDocument();
        await press(button('Save calendar event'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(async () => expect(await inDay('2027-03-16')).toEqual([expect.stringMatching(/^Piano/)]));
        expect(await inDay('2027-03-23')).toEqual([]);
        expect(await inDay('2027-03-30')).toEqual([expect.stringMatching(/^Piano/)]);
    });

    it('can be on several times a day, which go along with the first', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await say('Medicine every day at 8am and 8pm from friday');
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every day at 8 AM and 8 PM');
        await press(screen.getByLabelText('Event start time'));
        await press(button('9 o’clock'));
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every day at 9 AM and 9 PM');
        await press(button('Save calendar event'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(async () => expect(await inDay('2027-03-13')).toEqual([expect.stringMatching(/^Medicine/), expect.stringMatching(/^Medicine/)]));
    });

    it('shows what can be said, with the names of the family, and something else the next time', async () => {
        const examples = new Set<string>();
        await open(dana);
        for (let time = 0; time < 3; time += 1) {
            await press(button('Add event for selected day'));
            examples.add(screen.getByLabelText('Describe the event').getAttribute('placeholder')!);
            await press(button('Cancel event editing'));
        }
        expect(examples.size).toBe(3);
        for (const example of Array.from(examples)) expect(example).not.toMatch(/Dana|Mom|Dad/);
    });

    it('is only for a new one', async () => {
        await open(dana);
        await press(button(/^Dentist/));
        await press(button('Edit this event'));
        expect(screen.queryByLabelText('Describe the event')).toBeNull();
    });
});

describe('Nepali dates', () => {
    const CORRECTION = uuid(31);
    /** 2084 as it was published: Asar begins on June 15 there, a day before it does in the app's own table. */
    const PUBLISHED = [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30];
    afterEach(() => setNepaliYears([]));
    const event = async (title: string) => (await device.rows(`SELECT start_date, nepali_start, rrule FROM calendar_items WHERE title = '${title}'`))[0];
    const save = async () => {
        await press(button('Save calendar event'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };

    it('are kept to by an event whose words have one, and every year from then on', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Describe the event', 'Puja every Asar 1');
        expect(button('असार १')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText(/this moves with it/)).toBeInTheDocument();
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every year on असार १');
        // What is chosen by hand stays, until the words give another day.
        await press(button('Jun 16'));
        await write('Describe the event', 'Big puja every Asar 1');
        expect(button('Jun 16')).toHaveAttribute('aria-selected', 'true');
        await write('Describe the event', 'Puja every Asar 2');
        expect(button('असार २')).toHaveAttribute('aria-selected', 'true');
        await write('Describe the event', 'Puja every Asar 1');
        await save();
        expect(await event('Puja')).toEqual({ start_date: '2027-06-16', nepali_start: '2084-03-01', rrule: 'FREQ=YEARLY' });
    });

    it('are kept to when a day is chosen among them, and not when it is chosen again among the others', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Puja');
        expect(button('Mar 10')).toHaveAttribute('aria-selected', 'true');
        await press(screen.getByLabelText('Event start date'));
        await press(button('Bikram Samvat'));
        await press(screen.getByTestId('date-picker-2027-03-15'));
        expect(button('चैत १')).toHaveAttribute('aria-selected', 'true');
        // It opens where it was chosen.
        await press(screen.getByLabelText('Event start date'));
        expect(button('Bikram Samvat')).toHaveAttribute('aria-selected', 'true');
        await press(button('Gregorian'));
        await press(screen.getByTestId('date-picker-2027-03-16'));
        expect(button('Mar 16')).toHaveAttribute('aria-selected', 'true');
        await press(button('चैत २'));
        await save();
        expect(await event('Puja')).toEqual({ start_date: '2027-03-16', nepali_start: '2083-12-02', rrule: null });
    });

    it('are no choice for what happens every week, or where they are not shown', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Describe the event', 'Class every Tuesday from Asar 1');
        expect(screen.queryByText('Keeps to')).toBeNull();
        await press(button('Cancel event editing'));
        await answer('Discard');
        await press(button('Calendar settings'));
        await press(screen.getByLabelText('Bikram Samvat dates'));
        await press(button('Add event for selected day'));
        expect(screen.queryByText('Keeps to')).toBeNull();
    });

    it('are said of an event that keeps to one, which is set loose for all its dates', async () => {
        await open(dana);
        await device.receive('calendar_items', [{ id: uuid(16), title: 'Puja', start_date: TODAY, end_date: '2027-03-11', nepali_start: '2083-11-26', rrule: 'FREQ=YEARLY', status: 'confirmed', event_type: 'default', visibility: 'default', transparency: 'opaque', sequence: 0, rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at }]);
        await press(await screen.findByRole('button', { name: /^Puja/ }));
        expect(screen.getByText(/^फागुन २६, २०८३\. If Nepal/)).toBeInTheDocument();
        expect(screen.getByText('Every year on फागुन २६')).toBeInTheDocument();
        await press(button('Edit this event'));
        await press(button('Mar 10'));
        await save();
        expect(await event('Puja')).toEqual({ start_date: TODAY, nepali_start: null, rrule: 'FREQ=YEARLY' });
    });

    const MOVED = { itemId: PARTY, keeps: '2084-03-01', nepaliWas: '2084-03-01', nepaliNow: '2084-03-01', was: '2027-06-16', now: '2027-06-15' };
    const correct = async (moved = [MOVED]) => {
        await device.receive('nepali_corrections', [{
            id: CORRECTION, found_at: '2027-03-10T03:00:00.000Z', confirmed_by: null, confirmed_at: null,
            changes: JSON.stringify({
                months: [{ year: 2084, month: 1, was: { first: '2027-05-15', length: 32 }, now: { first: '2027-05-15', length: 31 } }, { year: 2084, month: 2, was: { first: '2027-06-16', length: 31 }, now: { first: '2027-06-15', length: 32 } }],
                settled: [],
                moved,
                stayed: [{ itemId: TRIP, day: '2027-06-20', was: '2084-03-05', now: '2084-03-06' }],
            }),
        }]);
        await device.receive('nepali_years', [{ id: '2084', year: 2084, month_lengths: JSON.stringify(PUBLISHED) }]);
    };

    it('that were corrected are shown as they are now, and a parent is told until one confirms', async () => {
        await open(dana);
        expect(screen.queryByTestId('nepali-dates-notice')).toBeNull();
        await correct();
        const notice = await screen.findByTestId('nepali-dates-notice');
        expect(notice).toHaveTextContent('Nepali dates for 2084 were corrected. 1 event moved.');

        await press(within(notice).getByRole('button', { name: 'See changes' }));
        const sheet = within(screen.getByTestId('nepali-dates'));
        expect(sheet.getByText('Garden party')).toBeInTheDocument();
        expect(sheet.getByText('असार १, २०८४')).toBeInTheDocument();
        expect(sheet.getAllByText('Tue, Jun 15')).toHaveLength(2);
        expect(sheet.getAllByText('was Wed, Jun 16')).toHaveLength(2);
        expect(sheet.queryByText('Camping trip')).toBeNull();
        await press(sheet.getByRole('button', { name: '1 event stays where it is' }));
        expect(sheet.getByText('Camping trip')).toBeInTheDocument();
        // Closed without a word, it is still there.
        await press(sheet.getAllByRole('button', { name: 'Close' })[0]!);
        expect(screen.getByTestId('nepali-dates-notice')).toBeInTheDocument();

        await press(button('See changes'));
        await press(button('Confirm'));
        await waitFor(() => expect(screen.queryByTestId('nepali-dates-notice')).toBeNull());
        expect(await device.rows('SELECT confirmed_by FROM nepali_corrections')).toEqual([{ confirmed_by: DANA }]);
        // It can be looked back at.
        await press(button('Calendar settings'));
        await press(await screen.findByRole('button', { name: /^Corrected dates for 2084/ }));
        expect(within(screen.getByTestId('nepali-dates')).getByText(/Confirmed by Dana$/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    });

    it('that were corrected can be left to another parent, who is told so', async () => {
        await open(dana);
        await correct();
        const see = async () => press(within(await screen.findByTestId('nepali-dates-notice')).getByRole('button', { name: 'See changes' }));
        await see();
        // Dana is the only parent.
        expect(screen.queryByRole('button', { name: /^Leave it to/ })).toBeNull();
        await device.receive('family_members', [{ id: uuid(4), name: 'Lee', role: 'parent', sort_order: 3 }]);
        await press(await screen.findByRole('button', { name: 'Leave it to Lee' }));
        await waitFor(() => expect(screen.queryByTestId('nepali-dates-notice')).toBeNull());
        expect(await device.rows('SELECT correction_id, family_member_id FROM nepali_corrections_left')).toEqual([{ correction_id: CORRECTION, family_member_id: DANA }]);
        expect(await device.rows('SELECT confirmed_by FROM nepali_corrections')).toEqual([{ confirmed_by: null }]);
        // Dana can still look, and confirm after all.
        await press(button('Calendar settings'));
        await press(await screen.findByRole('button', { name: /Left to Lee$/ }));
        expect(screen.queryByRole('button', { name: /^Leave it to/ })).toBeNull();
        expect(button('Confirm')).toBeInTheDocument();
        // Lee leaves it too, so it is with nobody.
        await device.receive('nepali_corrections_left', [{ id: `${CORRECTION}.${uuid(4)}`, correction_id: CORRECTION, family_member_id: uuid(4), left_at: created_at }]);
        await screen.findByTestId('nepali-dates-notice');
        expect(await screen.findByText('Lee has seen this and left it to you.')).toBeInTheDocument();
    });

    it('that put an event in another month are pointed out, before the others', async () => {
        await open(dana);
        await correct([MOVED, { itemId: TRIP, keeps: '2084-02-32', nepaliWas: '2084-02-32', nepaliNow: '2084-03-01', was: '2027-06-15', now: '2027-06-15' }]);
        const notice = await screen.findByTestId('nepali-dates-notice');
        expect(notice).toHaveTextContent('2 events moved, 1 of them to another month.');
        await press(within(notice).getByRole('button', { name: 'See changes' }));
        const sheet = within(screen.getByTestId('nepali-dates'));
        const [trip, party] = [sheet.getByText('Camping trip'), sheet.getByText('Garden party')];
        expect(trip.compareDocumentPosition(party) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(sheet.getAllByTestId('nepali-other-month')).toHaveLength(1);
        expect(sheet.getByTestId('nepali-other-month')).toHaveTextContent('Now in another month: असार १जेठ २०८४ has only 31 days, so this is now on असार १.');
        expect(sheet.getByText('the same day')).toBeInTheDocument();
    });

    it('can be the last day of their month, and are kept to as that', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Describe the event', 'Rent last day of every Nepali month');
        // Phagun has 30 days, and its last is March 14.
        expect(button('Last day of फागुन')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText(/however many days that has/)).toBeInTheDocument();
        await save();
        expect(await event('Rent')).toEqual({ start_date: '2027-03-14', nepali_start: '2083-11-last', rrule: 'FREQ=MONTHLY' });
        // Kept to the date instead, it is on the 30th of every month.
        await press(day('2027-03-14'));
        await press(await screen.findByRole('button', { name: /^Rent/ }));
        expect(screen.getByText(/^Last day of फागुन २०८३\. If Nepal/)).toBeInTheDocument();
        await press(button('Edit this event'));
        await press(button('फागुन ३०'));
        await save();
        expect(await event('Rent')).toEqual({ start_date: '2027-03-14', nepali_start: '2083-11-30', rrule: 'FREQ=MONTHLY' });
    });

    it('can go by the weekday, chosen or in words', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Describe the event', 'Prayer walk the first saturday of the nepali month at 3pm');
        // Chait begins on Monday, March 15.
        expect(button('First Saturday of चैत')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('It is on the first Saturday of the Nepali month.')).toBeInTheDocument();
        expect(screen.getByLabelText('How the event repeats')).toHaveTextContent('Every Nepali month on the first Saturday');
        await press(button('Cancel event editing'));
        await answer('Discard');

        await press(day('2027-03-20'));
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Walk');
        expect(screen.queryByRole('button', { name: 'First Saturday of चैत' })).toBeNull();
        await press(screen.getByLabelText('How the event repeats'));
        await press(button('Every month on the third Saturday'));
        expect(button('Third Saturday of March')).toHaveAttribute('aria-selected', 'true');
        await press(button('First Saturday of चैत'));
        await save();
        expect(await event('Walk')).toEqual({ start_date: '2027-03-20', nepali_start: '2083-12-sat-1', rrule: 'FREQ=MONTHLY' });
    });

    it('that were corrected are on the calendar at once, on what it was showing', async () => {
        await open(dana, { asked: { date: '2027-06-15' } });
        expect(day('2027-06-15')).toHaveTextContent('३२');
        await correct();
        await waitFor(() => expect(day('2027-06-15')).toHaveTextContent('१'));
        expect(day('2027-06-15')).not.toHaveTextContent('३२');
    });

    it('are no news for a kid', async () => {
        await open(eli);
        await correct();
        await waitFor(() => expect(day(TODAY)).toBeInTheDocument());
        expect(screen.queryByTestId('nepali-dates-notice')).toBeNull();
    });
});

describe('logging a parent in', () => {
    const logIn = async (shown: { unmount(): void }) => {
        expect(screen.getByText('Household')).toBeInTheDocument();
        shown.unmount();
        await device.close();
        await open(dana);
    };

    it('comes back to the calendar as it was', async () => {
        const shown = await open(nobody);
        await press(button('Open filters'));
        await write('Search events', 'party');
        await scrollBy(26);
        await press(day('2027-09-04'));
        const were = months();
        await press(button('Parent login'));
        await logIn(shown);
        expect(months()).toEqual(were);
        expect(day('2027-09-04')).toHaveAttribute('aria-selected', 'true');
        await waitFor(() => expect(panel().getByText('Garden party')).toBeInTheDocument());
        expect(await inDay('2027-09-08')).toEqual([]);
        // Someone who asked to log in is not adding anything.
        await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 800))));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('goes on to add the event that was asked for, on that day', async () => {
        kept.set('cal.viewMode', 'day');
        const shown = await open(nobody, { asked: { date: '2027-03-19' } });
        await press(button('Next days'));
        await press(screen.getByTestId('calendar-add-on-2027-03-20'));
        await logIn(shown);
        expect(await screen.findByLabelText('Event start date')).toHaveTextContent('Sat, Mar 20');
        await press(button('Cancel event editing'));
        expect(screen.getByTestId('calendar-hours-2027-03-20')).toBeInTheDocument();
        // Once.
        cleanup();
        render(<Phone manager={phoneSession(device, dana)}><CalendarTab /></Phone>);
        await screen.findAllByRole('button', { name: /^Camping trip/ });
        await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 800))));
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('days', () => {
    const toDays = async (principal: Principal, asked = {}) => {
        kept.set('cal.viewMode', 'day');
        return open(principal, { asked });
    };

    it('opens an event that is tapped, and adds one where there is none', async () => {
        await toDays(dana);
        await press(button(/^Dentist/));
        expect(within(screen.getByTestId('calendar-event')).getByText('Bring the form')).toBeInTheDocument();
        await press(screen.getAllByRole('button', { name: 'Close' })[0]!);
        await press(screen.getByTestId(`calendar-add-on-${TODAY}`));
        expect(screen.getByText('Add Event')).toBeInTheDocument();
    });

    it('goes on by as many days as it shows, in as many rows, and back to today', async () => {
        await toDays(eli);
        await press(button('Calendar settings'));
        await press(button('Show 3 days'));
        await press(button('2 rows'));
        await press(button('Close'));
        expect([shownDays(0, 3), shownDays(1, 3)]).toEqual([[TODAY, '2027-03-11', '2027-03-12'], ['2027-03-13', '2027-03-14', '2027-03-15']]);
        await press(button('Next days'));
        expect(shownDays(0, 3)[0]).toBe('2027-03-13');
        // The second row goes on where the first leaves off, whichever is scrolled.
        await scrollDays(1, 1);
        expect([shownDays(0, 3)[0], shownDays(1, 3)[0]]).toEqual(['2027-03-14', '2027-03-17']);
        await press(button('Jump to today'));
        expect(shownDays(0, 3)[0]).toBe(TODAY);
    });

    it('is scrolled sideways through, the names and the all-day events going along', async () => {
        await toDays(eli);
        const [names, hours] = [screen.getByTestId('calendar-day-names-0'), screen.getByTestId('calendar-days-0')];
        await scrollDays(1);
        expect(shownDays()).toEqual(['2027-03-11']);
        expect(names.scrollLeft).toBe(hours.scrollLeft);
        // By the names as well, and as far as anyone likes.
        for (let times = 0; times < 5; times += 1) await scrollDays(190, 0, 'names');
        expect(names.scrollLeft).toBe(hours.scrollLeft);
        const day = shownDays()[0];
        expect(day > '2029-01-01').toBe(true);
        expect(screen.getByTestId(`calendar-hours-${day}`)).toBeInTheDocument();
        await scrollDays(-1);
        expect(shownDays()[0] < day).toBe(true);
        await press(button('Jump to today'));
        expect(shownDays()).toEqual([TODAY]);
        expect(button(/^Dentist/)).toBeInTheDocument();
    });

    it('stays at the day it is at between two, until it has come to rest', async () => {
        await toDays(eli);
        await scrollDays(0.4);
        expect(button('Next days')).toBeInTheDocument();
        await press(button('Next days'));
        expect(shownDays()).toEqual(['2027-03-11']);
    });

    it('has so many all-day events in a list of their own that is scrolled', async () => {
        await toDays(eli);
        const list = () => screen.getByTestId('calendar-all-day-scroll-0');
        expect(list().style.height).toBe('36px');
        const many = Array.from({ length: 9 }, (_, index) => ({ id: uuid(40 + index), title: `Holiday ${index + 1}`, status: 'confirmed', start_date: '2027-03-11', end_date: '2027-03-12', rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at }));
        await device.receive('calendar_items', many);
        await scrollDays(1);
        // Five and a half of the nine, and how many there are.
        await waitFor(() => expect(list().style.height).toBe('162px'));
        expect(screen.getByTestId('calendar-all-day-count')).toHaveTextContent('9');
        expect(button('Holiday 9, all day')).toBeInTheDocument();
        await scrollDays(1);
        expect(list().style.height).toBe('0px');
    });

    it('opens as a link says', async () => {
        await open(eli, { asked: { view: 'day', days: '2', date: '2027-03-17' } });
        expect(shownDays(0, 2)).toEqual(['2027-03-17', '2027-03-18']);
        expect(within(screen.getByTestId('calendar-hours-2027-03-17')).getByRole('button', { name: /^Piano lesson/ })).toBeInTheDocument();
    });

    /** Two days side by side on their hours, 44 to the hour, scrolled down so that 8 AM is near the top. */
    const place = () => {
        placed.set('calendar-hours', [150, 500]);
        placed.set('calendar-all-day', [100, 50, 44, 320]);
        [TODAY, '2027-03-11'].forEach((key, index) => {
            placed.set(`calendar-hours-${key}`, [-200, 1056, 44 + index * 160, 160]);
            placed.set(`calendar-all-day-${key}`, [120, 30, 44 + index * 160, 160]);
        });
    };

    it('moves an event by as far as it is dragged, wherever it was held', async () => {
        await toDays(dana, { days: '2' });
        place();
        // Two hours down, to the next day. Before it is let go of, it says and shows where it would be.
        await drag(button(/^Dentist/), [100, 230], [300, 318], () => {
            expect(within(screen.getByTestId('calendar-lands-2027-03-11')).getByText('11:10 AM')).toBeInTheDocument();
            expect(within(screen.getByTestId('calendar-dragged')).getByText('Thu, Mar 11, 11:10 AM')).toBeInTheDocument();
            expect(screen.queryByTestId(`calendar-lands-${TODAY}`)).toBeNull();
        });
        expect(screen.queryByTestId('calendar-lands-2027-03-11')).toBeNull();
        await waitFor(async () => expect(await row(DENTIST)).toMatchObject({ starts_at: at('2027-03-11T11:10:00'), ends_at: at('2027-03-11T12:00:00') }));
        expect(await history()).toEqual([{ summary: 'Moved event "Dentist"' }]);
        // An all-day event has no time to be moved by.
        await drag(button(/^Book fair/), [100, 125], [300, 400], () => expect(screen.getAllByTestId(/^calendar-lands-/).map((found) => found.dataset.testid)).toEqual(['calendar-lands-2027-03-11']));
        await waitFor(async () => expect(await row(FAIR)).toMatchObject({ start_date: '2027-03-11', end_date: '2027-03-12' }));
    });

    it('leaves an event that is put back, or dropped on nothing', async () => {
        await toDays(dana, { days: '2' });
        place();
        await drag(button(/^Dentist/), [100, 230], [102, 234], () => expect(within(screen.getByTestId('calendar-dragged')).getByText('Stays where it is')).toBeInTheDocument());
        // Over the header, under which the day’s early hours are scrolled.
        await drag(button(/^Dentist/), [100, 230], [100, 60]);
        expect(await row(DENTIST)).toMatchObject({ starts_at: at('2027-03-10T09:10:00'), sequence: 0 });
        expect(await history()).toEqual([]);
    });

    it('is not dragged by a kid', async () => {
        await toDays(eli, { days: '2' });
        place();
        await drag(button(/^Dentist/), [100, 230], [300, 318]);
        expect(await row(DENTIST)).toMatchObject({ sequence: 0 });
    });

    it('asks which dates a dragged repeating event is moved on', async () => {
        await open(dana);
        placed.set('calendar-weeks', [100, 400]);
        placed.set('calendar-cell-2027-03-12', [200, 72, 200, 50]);
        await drag(button(/^Piano lesson/), [100, 700], [220, 230]);
        expect(screen.getByText('Move recurring event')).toBeInTheDocument();
        await press(button('All events in series'));
        await waitFor(async () => expect(await row(LESSON)).toMatchObject({ starts_at: at('2027-03-05T16:00:00'), rrule: 'FREQ=WEEKLY;BYDAY=FR;COUNT=6' }));
        await waitFor(() => expect(day('2027-03-19')).toHaveAccessibleName(/2 events/));
        expect(await inDay('2027-03-19')).toEqual(['Camping trip, All day · Fri, Mar 19 to Sun, Mar 21', expect.stringMatching(/^Piano lesson, 4:00/)]);
        expect(await history()).toEqual([{ summary: 'Moved all events in "Piano lesson" series' }]);
    });
});

describe('dragging over the month', () => {
    it('marks every day the event would be on', async () => {
        await open(dana);
        await press(day('2027-03-20'));
        placed.set('calendar-weeks', [100, 400]);
        placed.set('calendar-cell-2027-03-24', [200, 72, 150, 50]);
        // Held on its second day, so it begins the day before where it is dropped.
        await drag(button(/^Camping trip/), [100, 700], [170, 230], () => {
            expect(screen.getAllByTestId(/^calendar-lands-/).map((found) => found.dataset.testid!.slice(-2))).toEqual(['23', '24', '25']);
            expect(screen.getByText('Tue, Mar 23 to Thu, Mar 25')).toBeInTheDocument();
        });
        await waitFor(async () => expect(await row(TRIP)).toMatchObject({ start_date: '2027-03-23', end_date: '2027-03-26' }));
    });
});

describe('the agenda', () => {
    const [HEADING, EVENT] = [38, 68];
    const list = () => screen.getByTestId('calendar-agenda-list');
    const scrollAgenda = (to: number) =>
        act(async () => {
            list().scrollTop = to;
            fireEvent.scroll(list());
        });
    const toAgenda = async (principal: Principal, options = {}) => {
        kept.set('cal.viewMode', 'agenda');
        return open(principal, options);
    };

    it('lists what is on from today, and goes on for as long as there is anything', async () => {
        await toAgenda(eli);
        expect(screen.getByText('Today', { selector: 'span' })).toBeInTheDocument();
        // The week before is above it, out of sight.
        expect(list().scrollTop).toBe(HEADING + EVENT);
        expect(screen.getAllByRole('button', { name: /^Piano lesson/ }).length).toBeGreaterThan(1);
        // Half a year ahead: with little on, it looks further by itself.
        await scrollAgenda(2000);
        expect(button('September 2027. Go to another date')).toBeInTheDocument();
        expect(screen.getByText('Saturday, September 4')).toBeInTheDocument();
        await press(button(/^Garden party/));
        expect(within(screen.getByTestId('calendar-event')).getByText('Garden party')).toBeInTheDocument();
    });

    it('has no last year, for what repeats every year or is far off', async () => {
        kept.set('cal.viewMode', 'agenda');
        const shown = await open(eli);
        await device.receive('calendar_items', [
            { id: uuid(16), title: 'Leap day', status: 'confirmed', start_date: '2028-02-29', end_date: '2028-03-01', rrule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29', rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at },
        ]);
        await device.receive('calendar_items', [
            { id: uuid(17), title: 'Time capsule', status: 'confirmed', start_date: '2066-05-01', end_date: '2066-05-02', rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at },
        ]);
        shown.unmount();
        render(<Phone manager={phoneSession(device, eli)}><CalendarTab /></Phone>);
        await screen.findByText('Dentist');
        await press(button('March 2027. Go to another date'));
        const picker = within(screen.getByTestId('date-picker'));
        await write('Year', '2064');
        await press(picker.getByRole('button', { name: 'February 2064' }));
        await press(picker.getByRole('button', { name: 'Go to February 2064' }));
        expect(screen.getByText('Friday, February 29, 2064')).toBeInTheDocument();
        expect(screen.getByText('Time capsule')).toBeInTheDocument();
        await press(button('Jump to today'));
        expect(screen.getByText('Dentist')).toBeInTheDocument();
    });

    it('stays where it was when a filter leaves much less, and when everything is back', async () => {
        kept.set('cal.viewMode', 'agenda');
        await open(eli);
        // Every day, for years: what there was to scroll through when the filter comes.
        await device.receive('calendar_items', [
            { id: uuid(18), title: 'Walk', status: 'confirmed', starts_at: at('2027-01-01T07:00:00'), ends_at: at('2027-01-01T08:00:00'), time_zone: zone, rrule: 'FREQ=DAILY', rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at },
        ]);
        await waitFor(() => expect(screen.getAllByRole('button', { name: /^Walk/ }).length).toBeGreaterThan(5));
        const before = list().scrollTop;
        await press(button('Open filters'));
        for (const typed of ['g', 'ga', 'gar', 'garden']) await write('Search events', typed);
        expect(screen.queryByText('Dentist')).toBeNull();
        expect(within(list()).getByText('Garden party')).toBeInTheDocument();
        expect(button('September 2027. Go to another date')).toBeInTheDocument();
        await write('Search events', '');
        expect(within(list()).getByText('Dentist')).toBeInTheDocument();
        expect(list().scrollTop).toBe(before);
        expect(button('March 2027. Go to another date')).toBeInTheDocument();
    });

    it('finds what comes once in years, and says so when nothing matches', async () => {
        await toAgenda(eli);
        await device.receive('calendar_items', [
            { id: uuid(16), title: 'Leap day', status: 'confirmed', start_date: '2028-02-29', end_date: '2028-03-01', rrule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29', rdates: '[]', exdates: '[]', source_read_only: 0, created_at, updated_at: created_at },
        ]);
        await press(button('Open filters'));
        await write('Search events', 'leap');
        await waitFor(() => expect(screen.getByText('Tuesday, February 29, 2028')).toBeInTheDocument());
        expect(screen.getByText('Sunday, February 29, 2032')).toBeInTheDocument();
        await write('Search events', 'nothing has this');
        expect(screen.getByText('Nothing matches the filters.')).toBeInTheDocument();
    });

    it('says whom an event is for', async () => {
        await toAgenda(eli);
        expect(screen.getByRole('button', { name: /^Dentist, .*, Fay$/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Book fair, All day' })).toBeInTheDocument();
    });

    it('with nothing on it has a parent add the first event', async () => {
        await toAgenda(dana, { empty: true });
        expect(screen.getByText('No events')).toBeInTheDocument();
        await press(button('Add event'));
        expect(screen.getByLabelText('Event start date')).toHaveTextContent('Wed, Mar 10');
    });
});
