import React from 'react';
import { useNepaliVersion } from '../../../src/lib/data';
import { Calendar } from '../../../src/powersync/calendar/Calendar';

// Drawn afresh once Nepali dates have been corrected, on what it was showing.
export default function CalendarTab() {
  return <Calendar key={useNepaliVersion()} />;
}
