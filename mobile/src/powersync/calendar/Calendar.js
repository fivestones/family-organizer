import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { addDays, isDay, scopesOf, seriesOf, useCalendar, wallClock } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { memberName } from '../names';
import { Notices } from '../Notices';
import { useSession } from '../session';
import { SyncState } from '../SyncState';
import { useNow, useShownDay } from '../time';
import { AgendaView } from './AgendaView';
import { calendarDays, isLeftIn, monthTitles, movedDates } from './calendar-data';
import { moveEvent } from './changes';
import { DayView } from './DayView';
import { DragProvider } from './Drag';
import { EventDetail } from './EventDetail';
import { EventForm } from './EventForm';
import { FilterSheet } from './FilterSheet';
import { Header } from './Header';
import { MonthView } from './MonthView';
import { ScopeSheet } from './ScopeChooser';
import { useCalendarSettings } from './settings';
import { SettingsSheet } from './SettingsSheet';

// The old Calendar tab, with its reads and writes on PowerSync.

const single = (value) => (Array.isArray(value) ? value[0] : value) || '';

// Someone who is not a parent asked to add an event, and is logging a parent in. That mounts the app afresh, so the day
// they asked for is kept outside it, for as long as a login may take.
let asked = null;
const LOGIN_TAKES_MS = 3 * 60_000;
function takeAsked(canEdit) {
  const day = canEdit && asked && Date.now() - asked.at < LOGIN_TAKES_MS ? asked.day : null;
  asked = null;
  return day;
}

export function Calendar() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createScreenStyles(colors), [colors]);
  const { family, frozen, member } = useSession();
  const { openHousehold } = useCheckingOff();
  const canEdit = member?.role === 'parent';
  const settings = useCalendarSettings();
  const { viewMode, visibleDayCount, dayRowCount, excludedMemberIds, excludedTagIds, setViewMode, setVisibleDayCount } = settings;

  // The calendar is on this device's clock, as the times on it are.
  const now = useNow(60_000);
  const today = wallClock(new Date(now)).day;
  const [selectedDay, selectDay] = useShownDay(today);
  // What a view that scrolls has in sight. The day view has the days it was given.
  const [scrolled, setScrolled] = useState(null);
  const [jump, setJump] = useState(null);

  const { data: { items, tags }, isLoading, error } = useCalendar();
  const [textQuery, setTextQuery] = useState('');
  const hasFilters = excludedMemberIds.length > 0 || excludedTagIds.length > 0 || textQuery.trim() !== '';
  const days = useMemo(() => calendarDays(items), [items]);
  const eventsOn = useMemo(() => {
    if (!hasFilters) return days;
    const filters = { excludedMemberIds, excludedTagIds, textQuery };
    const shown = new Set(items.filter((item) => isLeftIn(item, filters)).map((item) => item.id));
    return (day) => days(day).filter((event) => shown.has(event.id));
  }, [days, excludedMemberIds, excludedTagIds, hasFilters, items, textQuery]);

  // One sheet at a time, whose content stays while it slides away: an event, or the form for one or for a new one.
  const [sheet, setSheet] = useState({ visible: false, opened: 0 });
  const showSheet = useCallback((content) => setSheet((previous) => ({ visible: true, opened: previous.opened + 1, isForm: false, event: null, day: null, ...content })), []);
  useEffect(() => {
    const day = takeAsked(canEdit);
    if (day) showSheet({ isForm: true, day });
  }, [canEdit, showSheet]);
  const [openSheet, setOpenSheet] = useState(null);
  const [moving, setMoving] = useState({ visible: false, scopes: [] });
  const closeSheet = () => setSheet((previous) => ({ ...previous, visible: false }));

  // A link to the calendar may name a view, how many days it shows, and a day.
  const params = useLocalSearchParams();
  const [linkedView, linkedCount, linkedDay] = [single(params.view), Number(single(params.days)), single(params.date)];
  useEffect(() => {
    if (['month', 'day', 'agenda'].includes(linkedView)) setViewMode(linkedView);
    if (Number.isInteger(linkedCount) && linkedCount >= 1 && linkedCount <= 14) setVisibleDayCount(linkedCount);
    if (isDay(linkedDay)) {
      selectDay(linkedDay);
      setJump({ day: linkedDay });
    }
  }, [linkedCount, linkedDay, linkedView, selectDay, setViewMode, setVisibleDayCount]);

  const start = viewMode === 'agenda' ? today : selectedDay;
  const sight = viewMode !== 'day' && scrolled ? scrolled : { first: start, last: viewMode === 'day' ? addDays(start, visibleDayCount * dayRowCount - 1) : start, middle: start };
  const [title, otherTitle] = monthTitles(sight.middle, settings);
  const isTodayShown = viewMode !== 'day' && !scrolled ? true : sight.first <= today && today <= sight.last;

  function goToToday() {
    selectDay(today);
    setJump({ day: today });
  }

  function add(day) {
    if (canEdit) {
      if (!frozen) showSheet({ isForm: true, day });
      return;
    }
    asked = { day, at: Date.now() };
    openHousehold();
  }

  const openEvent = useCallback((event) => showSheet({ event }), [showSheet]);

  async function move({ event, days: byDays, minutes }, scope) {
    try {
      await moveEvent({ event, items, scope, dates: movedDates(event, byDays, minutes) });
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
    today, eventsOn, isLoading, error, canAdd: canEdit, canEdit: canEdit && !frozen, isPaused: frozen,
    showGregorian: settings.showGregorian, showBs: settings.showBs, onAdd: add, onOpenEvent: openEvent,
  };
  const scrollProps = { jump, onScrolled: setScrolled };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        <Header
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setScrolled(null);
            setViewMode(mode);
          }}
          periodLabel={title}
          periodLabelSecondary={otherTitle}
          showTodayButton={!isTodayShown}
          onTodayPress={goToToday}
          hasActiveFilters={hasFilters}
          onFilterPress={() => setOpenSheet('filters')}
          onSettingsPress={() => setOpenSheet('settings')}
        >
          <SyncState iconOnly quiet={colors.inkMuted} />
        </Header>
        <Notices messages={viewMode === 'day' && error ? [error.message || 'Failed to load the calendar'] : []} style={styles.notices} />

        <DragProvider onMove={handleMove} style={styles.container}>
          {viewMode === 'day' ? (
            <DayView {...viewProps} now={now} day={selectedDay} visibleDayCount={visibleDayCount} dayRowCount={dayRowCount} hourHeight={settings.dayHourHeight} onDay={selectDay} />
          ) : viewMode === 'agenda' ? (
            <AgendaView {...viewProps} {...scrollProps} hasFilters={hasFilters} />
          ) : (
            <MonthView {...viewProps} {...scrollProps} selectedDay={selectedDay} personName={member ? memberName(family, member.id) : ''} onSelectDay={selectDay} />
          )}
        </DragProvider>
      </View>

      <Modal visible={sheet.visible} animationType="slide" transparent onRequestClose={closeSheet} presentationStyle="overFullScreen">
        {sheet.isForm ? (
          <EventForm
            key={sheet.opened}
            event={sheet.event}
            day={sheet.day}
            items={items}
            knownTags={tags}
            isPaused={frozen}
            onSaved={selectDay}
            onClose={closeSheet}
          />
        ) : sheet.event ? (
          <EventDetail
            event={sheet.event}
            series={seriesOf(sheet.event, items)}
            today={today}
            canEdit={canEdit}
            isPaused={frozen}
            onEdit={() => setSheet((previous) => ({ ...previous, isForm: true }))}
            onClose={closeSheet}
          />
        ) : null}
      </Modal>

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
