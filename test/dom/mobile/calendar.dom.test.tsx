// @vitest-environment jsdom

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import type { TestDevice } from '@/test/utils/device';
import { openScreenDevice } from '@/test/utils/screen-device';
import { Phone, phoneSession } from '@/test/utils/phone-session';
import { Alert, placed } from '@/test/utils/react-native';
import { Calendar } from '../../../mobile/src/powersync/calendar/Calendar';

// The phone's Calendar tab over a real local database. React Native, the long list and the finger that drags are stood
// in for, so this is what the calendar says and does, and not how it looks or how a drag feels.

const { kept, params } = vi.hoisted(() => ({ kept: new Map<string, unknown>(), params: { current: {} as Record<string, unknown> } }));
vi.mock('react-native', () => import('@/test/utils/react-native'));
vi.mock('react-native-safe-area-context', async () => ({ SafeAreaView: (await import('@/test/utils/react-native')).View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
vi.mock('react-native-mmkv', () => {
    const get = (key: string) => kept.get(key);
    return { createMMKV: () => ({ getString: get, getNumber: get, getBoolean: get, set: (key: string, value: unknown) => kept.set(key, value) }) };
});
vi.mock('expo-haptics', () => ({ impactAsync: async () => undefined, notificationAsync: async () => undefined, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('react-native-reanimated', async () => {
    const { View, Text } = await import('@/test/utils/react-native');
    const { useRef } = await import('react');
    const same = (value: unknown) => value;
    return { default: { View, Text }, useSharedValue: (value: unknown) => useRef({ value }).current, useAnimatedStyle: (style: () => unknown) => style(), withSpring: same, withTiming: same };
});
// A mouse is the finger, already held for long enough.
vi.mock('react-native-gesture-handler', () => {
    const Pan = () => {
        const heard: Record<string, any> = {};
        const gesture: Record<string, any> = { heard };
        for (const name of ['enabled', 'activateAfterLongPress', 'runOnJS', 'onStart', 'onUpdate', 'onEnd']) {
            gesture[name] = (value: unknown) => {
                heard[name] = value;
                return gesture;
            };
        }
        return gesture;
    };
    const at = (event: React.MouseEvent) => ({ absoluteX: event.clientX, absoluteY: event.clientY });
    const GestureDetector = ({ gesture: { heard }, children }: any) => (
        <div
            onMouseDown={(event) => heard.enabled && heard.onStart(at(event))}
            onMouseMove={(event) => heard.enabled && heard.onUpdate(at(event))}
            onMouseUp={(event) => heard.enabled && heard.onEnd(at(event), true)}
        >
            {children}
        </div>
    );
    return { Gesture: { Pan }, GestureDetector };
});
// Seven rows, about what a phone has room for, from the one it was opened at or told to go to.
vi.mock('@shopify/flash-list', async () => {
    const { forwardRef, useEffect, useImperativeHandle, useState } = await import('react');
    return {
        FlashList: forwardRef(function FlashList({ data, renderItem, keyExtractor, initialScrollIndex = 0, onViewableItemsChanged, onEndReached }: any, ref) {
            const [first, setFirst] = useState(initialScrollIndex);
            useImperativeHandle(ref, () => ({ scrollToIndex: async ({ index }: { index: number }) => setFirst(index) }));
            const rows = data.slice(first, first + 7);
            useEffect(() => onViewableItemsChanged({ viewableItems: rows.map((item: unknown) => ({ item })) }), [first]); // eslint-disable-line react-hooks/exhaustive-deps
            return (
                <div>
                    {rows.map((item: unknown, index: number) => <React.Fragment key={keyExtractor(item)}>{renderItem({ item, index: first + index })}</React.Fragment>)}
                    <button onClick={() => setFirst(first + 7)}>Scroll on</button>
                    <button onClick={onEndReached}>Reach the end</button>
                </div>
            );
        }),
    };
});
vi.mock('expo-router', () => ({ useLocalSearchParams: () => params.current }));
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
    const shown = render(<Phone manager={manager} frozen={frozen}><Calendar /></Phone>);
    await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
    // The day view does not say that it is loading.
    if (!empty && kept.get('cal.viewMode') === 'day') await screen.findAllByRole('button', { name: /^(Piano lesson|Dentist)/ });
    return shown;
}

const press = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const write = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const answer = (label: string) => act(async () => Alert.alert.mock.calls.at(-1)![2].find((choice: { text: string }) => choice.text === label).onPress());
/** The month named at the top. */
const title = () => button(/^Current view/).nextElementSibling!.querySelector('span')!.textContent;
const day = (key: string) => screen.getByTestId(`calendar-day-${key}`);
const panel = () => within(screen.getByTestId('calendar-day-panel'));
const inDay = async (key: string) => {
    await press(day(key));
    return panel().queryAllByRole('button').map((found) => found.getAttribute('aria-label')).filter((label) => !/^(Add event|Parent login)/.test(label!));
};
/** Drags with a mouse, which stands in for a finger that has been held down. */
async function drag(element: HTMLElement, from: [number, number], to: [number, number]) {
    const [start, end] = [from, to].map(([clientX, clientY]) => ({ clientX, clientY }));
    await act(async () => void fireEvent.mouseDown(element, start));
    await act(async () => void fireEvent.mouseMove(element, end));
    await act(async () => void fireEvent.mouseUp(element, end));
}
const row = async (id: string) => ((await device.rows(`SELECT * FROM calendar_items WHERE id = '${id}'`)) as Array<Record<string, unknown>>)[0];
const history = async () => (await device.rows('SELECT summary FROM history_events ORDER BY occurred_at, summary')) as Array<{ summary: string }>;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00:00`) });
    kept.clear();
    placed.clear();
    vi.clearAllMocks();
});
afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await device.close();
});

describe('the month', () => {
    it('opens on today with what is on it, a repeating event on every one of its dates', async () => {
        await open(eli);
        expect(title()).toBe('March 2027');
        expect(panel().getByText('Wednesday, March 10')).toBeInTheDocument();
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

    it('follows its scrolling in the title, and goes back to today', async () => {
        await open(eli);
        expect(screen.queryByRole('button', { name: 'Jump to today' })).toBeNull();
        await press(screen.getByText('Scroll on'));
        expect(screen.queryByTestId(`calendar-day-${TODAY}`)).toBeNull();
        expect(title()).toBe('April 2027');
        await press(button('Jump to today'));
        expect(title()).toBe('March 2027');
        expect(day(TODAY)).toHaveAttribute('aria-selected', 'true');
        expect(screen.queryByRole('button', { name: 'Jump to today' })).toBeNull();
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
        render(<Phone manager={phoneSession(device, eli)}><Calendar /></Phone>);
        await waitFor(() => expect(panel().getByText(/1 event ·/)).toBeInTheDocument());
        await press(button('Open filters'));
        await press(screen.getByLabelText('Show Eli'));
        await write('Search events', 'studio');
        await press(button('Close'));
        expect(await inDay(TODAY)).toEqual([expect.stringMatching(/^Piano lesson/)]);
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

    it('is added by a parent, with a tag there is and a new one, and the day it is on is shown', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await press(button('Save calendar event'));
        expect(Alert.alert).toHaveBeenLastCalledWith('Missing title', expect.any(String));
        await write('Calendar event title', ' Science night ');
        await write('Event start date', '2027-03-12');
        await press(button('Save calendar event'));
        expect(Alert.alert).toHaveBeenLastCalledWith('Invalid range', expect.any(String));
        await write('Event end date', '2027-03-13');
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

    it('is added at a time, which takes up the time', async () => {
        await open(dana);
        await press(button('Add event for selected day'));
        await write('Calendar event title', 'Haircut');
        await press(screen.getByRole('switch'));
        await write('Event start time', '25:00');
        await press(button('Save calendar event'));
        expect(Alert.alert).toHaveBeenLastCalledWith('Invalid date/time', expect.any(String));
        await write('Event start time', '13:30');
        await write('Event end time', '14:15');
        await press(button('Save calendar event'));
        await waitFor(() => expect(panel().getByText('Haircut')).toBeInTheDocument());
        expect((await device.rows("SELECT starts_at, ends_at, transparency FROM calendar_items WHERE title = 'Haircut'"))[0]).toEqual({ starts_at: at('2027-03-10T13:30:00'), ends_at: at('2027-03-10T14:15:00'), transparency: 'opaque' });
    });

    it('that happens once is changed and removed without asking which dates', async () => {
        await open(dana);
        await press(button(/^Dentist/));
        await press(button('Edit this event'));
        expect(screen.getByLabelText('Event start time')).toHaveValue('09:10');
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
        await press(button('Close event editor'));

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

    it('is not changed while the server takes no changes', async () => {
        await open(dana, { frozen: true });
        await press(button('Add event for selected day'));
        expect(screen.queryByRole('dialog')).toBeNull();
        await press(button(/^Dentist/));
        expect(screen.getByText('Changes are paused on the family server.')).toBeInTheDocument();
    });
});

describe('logging a parent in', () => {
    it('goes on to add the event that was asked for, on that day', async () => {
        const shown = await open(nobody);
        await press(day('2027-03-18'));
        await press(button('Parent login'));
        expect(screen.getByText('Household')).toBeInTheDocument();
        shown.unmount();
        await device.close();
        await open(dana);
        expect(screen.getByLabelText('Event start date')).toHaveValue('2027-03-18');
        await press(button('Close event editor'));
        // Once.
        cleanup();
        render(<Phone manager={phoneSession(device, dana)}><Calendar /></Phone>);
        await waitFor(() => expect(panel().getByText(/3 events/)).toBeInTheDocument());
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
        expect(screen.getAllByTestId(/^calendar-hours-/).map((found) => found.dataset.testid!.slice(-2))).toEqual(['10', '11', '12', '13', '14', '15']);
        await press(button('Next days'));
        expect(screen.getAllByTestId(/^calendar-hours-/)[0]).toHaveAttribute('data-testid', 'calendar-hours-2027-03-13');
        await press(button('Jump to today'));
        expect(screen.getByTestId(`calendar-hours-${TODAY}`)).toBeInTheDocument();
    });

    it('opens as a link says', async () => {
        await open(eli, { asked: { view: 'day', days: '2', date: '2027-03-17' } });
        expect(screen.getAllByTestId(/^calendar-hours-/)).toHaveLength(2);
        expect(button(/^Piano lesson/)).toBeInTheDocument();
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
        // Two hours down, to the next day.
        await drag(button(/^Dentist/), [100, 230], [300, 318]);
        await waitFor(async () => expect(await row(DENTIST)).toMatchObject({ starts_at: at('2027-03-11T11:10:00'), ends_at: at('2027-03-11T12:00:00') }));
        expect(await history()).toEqual([{ summary: 'Moved event "Dentist"' }]);
        // An all-day event has no time to be moved by.
        await drag(button(/^Book fair/), [100, 125], [300, 400]);
        await waitFor(async () => expect(await row(FAIR)).toMatchObject({ start_date: '2027-03-11', end_date: '2027-03-12' }));
    });

    it('leaves an event that is put back, or dropped on nothing', async () => {
        await toDays(dana, { days: '2' });
        place();
        await drag(button(/^Dentist/), [100, 230], [102, 234]);
        // Over the header, under which the day's early hours are scrolled.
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

describe('the agenda', () => {
    const toAgenda = async (principal: Principal, options = {}) => {
        kept.set('cal.viewMode', 'agenda');
        return open(principal, options);
    };

    it('lists what is on from today, and goes on for as long as there is anything', async () => {
        await toAgenda(eli);
        expect(screen.getByText('Today', { selector: 'span' })).toBeInTheDocument();
        expect(screen.queryByText('Wednesday, March 3')).toBeNull();
        expect(screen.getAllByRole('button', { name: /^Piano lesson/ }).length).toBeGreaterThan(1);
        await press(screen.getByText('Scroll on'));
        await press(screen.getByText('Scroll on'));
        // Half a year ahead: with little on, it looks further by itself.
        expect(screen.getByText('Saturday, September 4')).toBeInTheDocument();
        await press(button(/^Garden party/));
        expect(within(screen.getByTestId('calendar-event')).getByText('Garden party')).toBeInTheDocument();
    });

    it('with nothing on it has a parent add the first event', async () => {
        await toAgenda(dana, { empty: true });
        expect(screen.getByText('No events')).toBeInTheDocument();
        await press(button('Add event'));
        expect(screen.getByLabelText('Event start date')).toHaveValue(TODAY);
    });
});
