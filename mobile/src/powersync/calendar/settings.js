import { useCallback, useState } from 'react';
import { createMMKV } from 'react-native-mmkv';

// How this device shows the calendar, kept on it and read at once, so the calendar never opens on another view first.
// They are under the names the old Calendar tab gave them, but for `wideDayCount`, for a screen on its side, and the sizes
// of the month view's panel, which it did not have.

let storage;
const store = () => (storage ??= createMMKV({ id: 'calendar-settings' }));

/** How many days a phone on its side can show beside each other. */
export const WIDE_DAY_COUNTS = [3, 5, 7];

const between = (least, most) => (value) => Math.max(least, Math.min(most, value));
const SETTINGS = {
  viewMode: { key: 'cal.viewMode', initial: 'month', allowed: ['month', 'day', 'agenda'] },
  visibleDayCount: { key: 'cal.dayCount', initial: 1, fit: between(1, 14) },
  wideDayCount: { key: 'cal.wideDayCount', initial: 5, allowed: WIDE_DAY_COUNTS },
  dayRowCount: { key: 'cal.dayRowCount', initial: 1, fit: between(1, 2) },
  dayHourHeight: { key: 'cal.dayHourHeight', initial: 44, fit: between(32, 112) },
  // How large the day's events were last made in the month view, under the weeks and beside them (`DayPanel`).
  panelHeight: { key: 'cal.panelHeight', initial: 0 },
  panelWidth: { key: 'cal.panelWidth', initial: 0 },
  showGregorian: { key: 'cal.showGregorian', initial: true },
  showBs: { key: 'cal.showBs', initial: true },
  excludedMemberIds: { key: 'cal.excludedMembers', initial: [] },
  excludedTagIds: { key: 'cal.excludedTags', initial: [] },
};

function read({ key, initial, allowed }) {
  try {
    const held =
      typeof initial === 'number' ? store().getNumber(key) : typeof initial === 'boolean' ? store().getBoolean(key) : store().getString(key);
    if (held === undefined) return initial;
    if (Array.isArray(initial)) return JSON.parse(held);
    return allowed && !allowed.includes(held) ? initial : held;
  } catch {
    return initial;
  }
}

function write({ key, fit }, value) {
  const kept = fit ? fit(value) : value;
  try {
    store().set(key, Array.isArray(kept) ? JSON.stringify(kept) : kept);
  } catch {
    // It holds until the app is closed.
  }
  return kept;
}

export function useCalendarSettings() {
  const [settings, setSettings] = useState(() => Object.fromEntries(Object.entries(SETTINGS).map(([name, setting]) => [name, read(setting)])));
  const change = useCallback((changed) => {
    const kept = Object.fromEntries(Object.entries(changed).map(([name, value]) => [name, write(SETTINGS[name], value)]));
    setSettings((previous) => ({ ...previous, ...kept }));
  }, []);
  return {
    ...settings,
    setViewMode: useCallback((viewMode) => change({ viewMode }), [change]),
    setVisibleDayCount: useCallback((visibleDayCount) => change({ visibleDayCount }), [change]),
    setWideDayCount: useCallback((wideDayCount) => change({ wideDayCount }), [change]),
    setDayRowCount: useCallback((dayRowCount) => change({ dayRowCount }), [change]),
    setDayHourHeight: useCallback((dayHourHeight) => change({ dayHourHeight }), [change]),
    setPanelHeight: useCallback((panelHeight) => change({ panelHeight }), [change]),
    setPanelWidth: useCallback((panelWidth) => change({ panelWidth }), [change]),
    // A day always has a date on it: turning off the only one shown turns the other on.
    setShowGregorian: useCallback((showGregorian) => change({ showGregorian, ...(!showGregorian && { showBs: true }) }), [change]),
    setShowBs: useCallback((showBs) => change({ showBs, ...(!showBs && { showGregorian: true }) }), [change]),
    setExcludedMemberIds: useCallback((excludedMemberIds) => change({ excludedMemberIds }), [change]),
    setExcludedTagIds: useCallback((excludedTagIds) => change({ excludedTagIds }), [change]),
  };
}
