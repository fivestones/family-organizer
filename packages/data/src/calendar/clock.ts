import { dayToDate, isTimeZone, wallClock } from '../chores/family-day';
import type { Day } from '../chores/types';

// The clock a repeating event is worked out on: the one of its own time zone, so that a lesson at 4 PM stays at 4 PM
// when the clocks change. A time on it is held as though that clock were UTC, so its 4 PM is 16:00Z.

export const DAY_MS = 86_400_000;
const FLOATING = /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2})(?::?(\d{2}))?(?:\.\d+)?)?$/;

/** The zone an event's clock is in, or `null` for this device's. */
export const zoneOf = (item: { timeZone?: string | null }): string | null => (isTimeZone(item.timeZone) ? item.timeZone : null);

/** What a clock shows at a moment, written as though that clock were UTC. */
export function clockAt(moment: Date, zone: string | null): Date {
    const { day, minute } = wallClock(moment, zone);
    // A clock is a whole number of minutes from UTC, so the seconds are the moment's own.
    return new Date(dayToDate(day).getTime() + minute * 60_000 + (((moment.getTime() % 60_000) + 60_000) % 60_000));
}

/** The moment at which a clock shows a time. One the clocks jump over is taken as the time it would have been. */
export function momentAt(clock: Date, zone: string | null): Date {
    const behind = (moment: Date) => clockAt(moment, zone).getTime() - moment.getTime();
    const first = new Date(clock.getTime() - behind(clock));
    const second = new Date(clock.getTime() - behind(first));
    return clockAt(second, zone).getTime() === clock.getTime() ? second : new Date(Math.max(first.getTime(), second.getTime()));
}

export interface Written {
    /** On the event's clock, as though that were UTC. */
    clock: Date;
    /** Only a date was written, with no time. */
    isDay: boolean;
}

/** A date taken out of a repeating event, added to it or replaced, however it was written: `20270301`, `2027-03-01T16:00:00`, `…Z`. */
export function readWritten(written: string, zone: string | null): Written | null {
    const text = written.trim();
    const floating = FLOATING.exec(text);
    if (floating) {
        const [, year, month, day, hour = '00', minute = '00', second = '00'] = floating;
        return { clock: new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`), isDay: floating[4] === undefined };
    }
    const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(text);
    const moment = new Date(compact ? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z` : text);
    return text === '' || Number.isNaN(moment.getTime()) ? null : { clock: clockAt(moment, zone), isDay: false };
}

/** The day a clock shows. */
export const dayOf = (clock: Date): Day => clock.toISOString().slice(0, 10);
