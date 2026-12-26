import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { familyDay, useSetting } from '../lib/data';

/** Runs `check` now, every so often, and when the app comes back to the front. */
function useClock(check, everyMs) {
  useEffect(() => {
    check();
    const timer = setInterval(check, everyMs);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [check, everyMs]);
}

const nowTo = everyMs => Math.floor(Date.now() / everyMs) * everyMs;

/** Live. The time now, in milliseconds, to the last `everyMs`. */
export function useNow(everyMs) {
  const [now, setNow] = useState(() => nowTo(everyMs));
  useClock(useCallback(() => setNow(nowTo(everyMs)), [everyMs]), everyMs);
  return now;
}

/** Live. The time now, in milliseconds, read again every so often: for a clock that is counting down. */
export function useTicking(everyMs) {
  const [now, setNow] = useState(() => Date.now());
  useClock(useCallback(() => setNow(Date.now()), []), everyMs);
  return now;
}

/**
 * Live. The family's today, by the household's day boundary and time zone. A screen that reads it is drawn again when
 * the day moves on, and not each time the clock is checked.
 */
export function useFamilyDay() {
  const { data: schedule, isLoading: isLoadingSchedule, error: scheduleError } = useSetting('householdSchedule');
  const { data: timeZone, isLoading: isLoadingZone, error: zoneError } = useSetting('householdTimeZone');
  const [, setDay] = useState('');
  useClock(useCallback(() => setDay(familyDay(new Date(), schedule, timeZone)), [schedule, timeZone]), 15000);
  // Worked out as it is drawn, so that a setting just read is never a frame behind.
  return { today: familyDay(new Date(), schedule, timeZone), schedule, timeZone, isLoading: isLoadingSchedule || isLoadingZone, error: scheduleError || zoneError };
}

/**
 * The day a screen shows: today until someone picks another day, and then theirs. When the family's day moves on, a
 * screen that was showing today moves with it, and one showing a day someone chose stays on it. `opensOn` is a day
 * already chosen.
 */
export function useShownDay(today, opensOn = null) {
  const [chosen, setChosen] = useState(opensOn);
  // The chosen day has come round: from here the screen follows today again.
  if (chosen !== null && chosen === today) setChosen(null);
  const choose = useCallback(day => setChosen(day === today ? null : day), [today]);
  return [chosen ?? today, choose];
}
