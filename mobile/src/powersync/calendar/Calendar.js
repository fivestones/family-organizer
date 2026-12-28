import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { addDays, eventMoved, eventToShow, isDay, makeEdit, pointerToEvent, readAddress, scopesOf, seriesOf, useCalendar, wallClock } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { memberName } from '../names';
import { Notices } from '../Notices';
import { useSession } from '../session';
import { SyncState } from '../SyncState';
import { FLASH_MS, useAsked } from '../things/arrival';
import { useDiscuss } from '../things/Discuss';
import { WayBackToTab } from '../things/WayBack';
import { useNow, useShownDay } from '../time';
import { ANY_WAY_UP, useWayUp } from '../turning';
import { AgendaView } from './AgendaView';
import { calendarDays, isLeftIn, isSameMonth, monthTitles, movedDates, startsAt, weekStart } from './calendar-data';
import { DayView } from './DayView';
import { DragProvider } from './Drag';
import { EventDetail } from './EventDetail';
import { EventForm } from './EventForm';
import { FilterSheet } from './FilterSheet';
import { Header } from './Header';
import { JumpSheet } from './JumpSheet';
import { MonthView } from './MonthView';
import { PointedOutProvider } from './PointedOut';
import { ScopeSheet } from './ScopeChooser';
import { useCalendarSettings } from './settings';
import { SettingsSheet } from './SettingsSheet';
import { useSides } from './sides';

// The old Calendar tab, with its reads and writes on PowerSync.

const single = (value) => (Array.isArray(value) ? value[0] : value) || '';

// A login mounts the app afresh. What the calendar was showing, and the day someone was adding an event to, are left here
// for the calendar that opens after it, for as long as a login may take.
const LOGIN_TAKES_MS = 3 * 60_000;
/** iOS puts up no sheet while the one with the names is on its way out. */
const AFTER_LOGIN_MS = 700;
/** Long enough for a view to get to an event, and to see it lit there. */
const LIT_MS = FLASH_MS + 600;
let left = null;
function takeLeft() {
  const found = left && Date.now() - left.at < LOGIN_TAKES_MS ? left : null;
  left = null;
  return found;
}

export function Calendar() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createScreenStyles(colors), [colors]);
  const { family, frozen, member } = useSession();
  const { openHousehold } = useCheckingOff();
  const canEdit = member?.role === 'parent';
  const settings = useCalendarSettings();
  const { viewMode, excludedMemberIds, excludedTagIds, setViewMode, setVisibleDayCount } = settings;

  // On its side, a phone has room for more days but only one row of them. A whole week of them begins on Sunday.
  const { isWide, isLow } = useWayUp();
  const [dayCount, rowCount] = isLow ? [settings.wideDayCount, 1] : [settings.visibleDayCount, settings.dayRowCount];
  const { sides, watch } = useSides();
  const panel = isWide ? { panelSize: settings.panelWidth, onPanelSize: settings.setPanelWidth } : { panelSize: settings.panelHeight, onPanelSize: settings.setPanelHeight };

  // The calendar is on this device's clock, as the times on it are.
  const now = useNow(60_000);
  const today = wallClock(new Date(now)).day;
  const [opened] = useState(takeLeft);
  const [selectedDay, selectDay] = useShownDay(today, opened?.selectedDay);
  // Until someone scrolls to other days.
  const [scrolledToDay, setScrolledToDay] = useState(null);
  const firstDay = isLow && dayCount === 7 && selectedDay !== scrolledToDay ? weekStart(selectedDay) : selectedDay;
  const showFrom = useCallback(
    (day) => {
      setScrolledToDay(day);
      selectDay(day);
    },
    [selectDay]
  );
  const [jump, setJump] = useState(() => (opened?.first ? { first: opened.first } : { day: selectedDay }));
  // What a view that scrolls has in sight. The day view has the days it was given.
  const inSight = useRef(null);
  const [scrolled, setScrolled] = useState(null);
  const handleScrolled = useCallback(
    (sight) => {
      inSight.current = sight;
      const isTodayIn = sight.first <= today && today <= sight.last;
      // Only what is said of it is drawn again, and not every week that goes by.
      setScrolled((previous) => (previous?.isTodayIn === isTodayIn && isSameMonth(previous.middle, sight.middle) ? previous : { middle: sight.middle, isTodayIn }));
    },
    [today]
  );
  const hoursAt = useRef(opened?.hours ?? []);

  const { data: { items, tags }, isLoading, error } = useCalendar();
  const [textQuery, setTextQuery] = useState(opened?.textQuery ?? '');
  // What is typed is there at once, and the calendar follows it.
  const searchedFor = useDeferredValue(textQuery.trim());
  const hasFilters = excludedMemberIds.length > 0 || excludedTagIds.length > 0 || searchedFor !== '';
  // The last day anything is on that is not one of a repeating event's dates, which may have no last.
  const lastDay = useMemo(() => items.reduce((last, item) => (!item.rrule && startsAt(item) > last ? startsAt(item) : last), new Date(0)), [items]);
  const eventsOn = useMemo(
    () => calendarDays(items, hasFilters ? (item) => isLeftIn(item, { excludedMemberIds, excludedTagIds, textQuery: searchedFor }) : undefined),
    [excludedMemberIds, excludedTagIds, hasFilters, items, searchedFor]
  );

  // One sheet at a time, whose content stays while it slides away: an event, or the form for one or for a new one.
  const [sheet, setSheet] = useState({ visible: false, opened: 0 });
  const showSheet = useCallback((content) => setSheet((previous) => ({ visible: true, opened: previous.opened + 1, isForm: false, event: null, day: null, ...content })), []);
  const adding = canEdit ? opened?.adding : null;
  useEffect(() => {
    if (!adding) return undefined;
    const ready = setTimeout(() => showSheet({ isForm: true, day: adding }), AFTER_LOGIN_MS);
    return () => clearTimeout(ready);
  }, [adding, showSheet]);
  const [openSheet, setOpenSheet] = useState(null);
  const [moving, setMoving] = useState({ visible: false, scopes: [] });
  const closeSheet = () => setSheet((previous) => ({ ...previous, visible: false }));
  // A form with something in it asks before it goes.
  const leavingForm = useRef(null);

  // What is left for the calendar after a login.
  const asked = useRef(null);
  const showing = useRef(null);
  useEffect(() => {
    showing.current = { selectedDay, textQuery };
  });
  useEffect(
    () => () => {
      const now = Date.now();
      const { day, at } = asked.current ?? {};
      left = { ...showing.current, first: inSight.current?.first, hours: hoursAt.current, adding: now - at < LOGIN_TAKES_MS ? day : null, at: now };
    },
    []
  );

  // A link to the calendar may name a view, how many days it shows, and a day.
  const params = useLocalSearchParams();
  const [linkedView, linkedCount, linkedDay] = [single(params.view), Number(single(params.days)), single(params.date)];
  const wasFollowed = useRef(opened !== null);
  useEffect(() => {
    // One followed before a login is not followed again after it.
    if (wasFollowed.current) {
      wasFollowed.current = false;
      return;
    }
    if (['month', 'day', 'agenda'].includes(linkedView)) setViewMode(linkedView);
    if (Number.isInteger(linkedCount) && linkedCount >= 1 && linkedCount <= 14) setVisibleDayCount(linkedCount);
    if (isDay(linkedDay)) {
      selectDay(linkedDay);
      setJump({ day: linkedDay });
    }
  }, [linkedCount, linkedDay, linkedView, selectDay, setViewMode, setVisibleDayCount]);

  // The month view names its own months.
  const inView = viewMode === 'day' ? firstDay : scrolled?.middle ?? jump.first ?? jump.day;
  const titles = viewMode === 'month' ? [] : monthTitles(inView, settings);
  const isTodayShown = viewMode === 'day' ? firstDay <= today && today < addDays(firstDay, dayCount * rowCount) : scrolled?.isTodayIn ?? true;

  /** The calendars a date can be chosen in. */
  const calendars = [...(settings.showGregorian ? ['gregorian'] : []), ...(settings.showBs ? ['nepali'] : [])];
  // The calendar whose month's name was tapped, to go to another date in it.
  const [asksFor, setAsksFor] = useState(null);

  const changeDayCount = isLow
    ? (count) => {
        setScrolledToDay(null);
        settings.setWideDayCount(count);
      }
    : null;

  /** Chooses a day, and goes to it if it is not in sight. */
  function showDay(day) {
    selectDay(day);
    if (inSight.current && (day < inSight.current.first || day > inSight.current.last)) setJump({ day });
  }
  function goTo(day) {
    setScrolledToDay(null);
    selectDay(day);
    setJump({ day });
  }

  // Coming here to see one event: the day it is on, and a light on it. Where the filters leave it out there is only the day.
  const arriving = useAsked();
  const [goal, setGoal] = useState(null);
  const [pointedOut, setPointedOut] = useState(null);
  useEffect(() => {
    if (!arriving || isLoading || goal?.arriving === arriving) return;
    const { id, day: askedDay } = readAddress(arriving.at) ?? {};
    const event = eventToShow(items, id, askedDay, today)?.shown;
    if (!event) return;
    const { day, minute } = wallClock(startsAt(event));
    goTo(day);
    setGoal({ arriving, day, minute: event.isAllDay ? null : minute });
    setPointedOut(event);
  }, [arriving, goal, isLoading, items, today]); // eslint-disable-line react-hooks/exhaustive-deps -- `goTo` is another every time, and does the same.
  useEffect(() => {
    if (!pointedOut) return undefined;
    const end = setTimeout(() => setPointedOut(null), LIT_MS);
    return () => clearTimeout(end);
  }, [pointedOut]);

  const discuss = useDiscuss();
  const talkAbout = (event) => discuss(pointerToEvent(event, seriesOf(event, items)));
  // iOS shows one sheet at a time, so the names of whoever could log in wait until this one has gone.
  const afterSheet = useRef(null);
  function discussEvent(event) {
    const { onPress } = talkAbout(event);
    if (Platform.OS === 'ios') afterSheet.current = onPress;
    else onPress();
    closeSheet();
  }
  function handleSheetGone() {
    afterSheet.current?.();
    afterSheet.current = null;
  }

  function add(day) {
    if (canEdit) {
      if (!frozen) showSheet({ isForm: true, day });
      return;
    }
    asked.current = { day, at: Date.now() };
    openHousehold();
  }
  /** Only to log in: the calendar after it is as this one was. */
  function login() {
    asked.current = null;
    openHousehold();
  }

  const openEvent = useCallback((event) => showSheet({ event }), [showSheet]);

  async function move({ event, days: byDays, minutes }, scope) {
    try {
      await makeEdit(eventMoved({ event, items, scope, dates: movedDates(event, byDays, minutes) }));
    } catch (problem) {
      Alert.alert('Unable to move event', problem?.message || 'Please try again.');
    }
  }
  function handleMove(dragged) {
    const scopes = scopesOf(dragged.event, items);
    if (scopes.length > 0) setMoving({ visible: true, dragged, scopes });
    else void move(dragged, null);
  }
  const closeMoving = () => setMoving((previous) => ({ ...previous, visible: false }));

  const viewProps = {
    today, family, eventsOn, isLoading, error, canAdd: canEdit, canEdit: canEdit && !frozen, isPaused: frozen,
    showGregorian: settings.showGregorian, showBs: settings.showBs, onAdd: add, onLogin: login, onOpenEvent: openEvent,
  };
  const scrollProps = { jump, onScrolled: handleScrolled };
  const toggleSheet = (name) => setOpenSheet((open) => (open === name ? null : name));

  return (
    <SafeAreaView style={[styles.safeArea, { paddingLeft: sides.left, paddingRight: sides.right }]} edges={['top']}>
      {watch}
      <View style={styles.container}>
        <Header
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setScrolled(null);
            inSight.current = null;
            setJump({ day: selectedDay });
            setViewMode(mode);
          }}
          titles={titles}
          onPickDate={setAsksFor}
          isLow={isLow}
          dayCount={dayCount}
          onDayCountChange={viewMode === 'day' ? changeDayCount : null}
          showTodayButton={!isTodayShown}
          onTodayPress={() => goTo(today)}
          hasActiveFilters={hasFilters}
          onFilterPress={() => toggleSheet('filters')}
          onSettingsPress={() => toggleSheet('settings')}
        >
          <SyncState iconOnly quiet={colors.inkMuted} />
        </Header>
        <Notices messages={viewMode === 'day' && error ? [error.message || 'Failed to load the calendar'] : []} style={styles.notices} />

        <View style={styles.container}>
          <PointedOutProvider value={pointedOut}>
            <DragProvider onMove={handleMove} today={today} style={styles.container}>
              {viewMode === 'day' ? (
                <DayView {...viewProps} now={now} day={firstDay} visibleDayCount={dayCount} dayRowCount={rowCount} hourHeight={settings.dayHourHeight} hoursAt={hoursAt} goal={goal} sides={sides} onDay={showFrom} />
              ) : viewMode === 'agenda' ? (
                <AgendaView {...viewProps} {...scrollProps} lastDay={wallClock(lastDay).day} hasFilters={hasFilters} />
              ) : (
                <MonthView {...viewProps} {...scrollProps} selectedDay={selectedDay} personName={member ? memberName(family, member.id) : ''} onSelectDay={selectDay} onPickMonth={setAsksFor} isWide={isWide} isLow={isLow} {...panel} />
              )}
            </DragProvider>
          </PointedOutProvider>
          {arriving ? <WayBackToTab tab={arriving.backTo} /> : null}
          {/* Over the calendar, which goes on being used behind them. */}
          <FilterSheet
            visible={openSheet === 'filters'}
            onClose={() => setOpenSheet(null)}
            familyMembers={family}
            tags={tags}
            excludedMemberIds={excludedMemberIds}
            onExcludedMemberIdsChange={settings.setExcludedMemberIds}
            excludedTagIds={excludedTagIds}
            onExcludedTagIdsChange={settings.setExcludedTagIds}
            textQuery={textQuery}
            onTextQueryChange={setTextQuery}
          />
          <SettingsSheet visible={openSheet === 'settings'} onClose={() => setOpenSheet(null)} settings={settings} />
        </View>
      </View>

      <Modal visible={sheet.visible} onDismiss={handleSheetGone} animationType="slide" transparent onRequestClose={() => (leavingForm.current ?? closeSheet)()} presentationStyle="overFullScreen" supportedOrientations={ANY_WAY_UP}>
        {sheet.isForm ? (
          <EventForm
            key={sheet.opened}
            event={sheet.event}
            day={sheet.day}
            today={today}
            calendars={calendars}
            items={items}
            knownTags={tags}
            family={family}
            memberId={member?.id}
            isPaused={frozen}
            leaving={leavingForm}
            onSaved={showDay}
            onClose={closeSheet}
          />
        ) : sheet.event ? (
          <EventDetail
            event={sheet.event}
            series={seriesOf(sheet.event, items)}
            today={today}
            canEdit={canEdit}
            isPaused={frozen}
            talk={{ ...talkAbout(sheet.event), onPress: () => discussEvent(sheet.event) }}
            onEdit={() => setSheet((previous) => ({ ...previous, isForm: true }))}
            onClose={closeSheet}
          />
        ) : null}
      </Modal>

      <JumpSheet
        asked={asksFor}
        day={selectedDay}
        opensAt={inView}
        today={today}
        calendars={calendars}
        onGo={goTo}
        onClose={() => setAsksFor(null)}
      />
      <ScopeSheet
        visible={moving.visible}
        action="Move"
        scopes={moving.scopes}
        onChoose={(scope) => {
          closeMoving();
          void move(moving.dragged, scope);
        }}
        onClose={closeMoving}
      />
    </SafeAreaView>
  );
}

const createScreenStyles = (colors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.bg },
    container: { flex: 1 },
    notices: { marginHorizontal: spacing.sm, marginBottom: spacing.xs },
  });
