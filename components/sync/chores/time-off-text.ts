import { addDays, awayOn, dayName, daySpanName, weekdayName, type Day, type DayNameLength, type TimeOff } from '@/lib/data';

// A time off in words.

type Dates = Pick<TimeOff, 'firstDay' | 'returnDay' | 'repeatWeeks' | 'daysHere' | 'lastDay'>;

const list = (parts: readonly string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

export const everyWeeks = (weeks: number) => (weeks === 1 ? 'every week' : weeks === 2 ? 'every other week' : `every ${weeks} weeks`);

/** The days someone who visits is here: "Fri, Sat and Sun every other week and every Wed". */
function visits({ daysHere, repeatWeeks }: Dates, length: DayNameLength): string {
    const weeks = repeatWeeks ?? 1;
    const names = [...daysHere].sort().map((day) => weekdayName(day, length));
    const often = (name: string) => names.filter((each) => each === name).length;
    const [always, sometimes] = [true, false].map((all) => Array.from(new Set(names.filter((name) => (often(name) === weeks) === all)))) as [string[], string[]];
    if (sometimes.some((name) => often(name) > 1)) return `${daysHere.length} days ${everyWeeks(weeks)}`;
    return list([...(sometimes.length > 0 ? [`${list(sometimes)} ${everyWeeks(weeks)}`] : []), ...(always.length > 0 ? [`every ${list(always)}`] : [])]);
}

/** Which days a time off is, short enough for a list: "Mon, Apr 12 to Sun, Apr 18", "Fri to Thu every other week". */
export function daysOffText(off: Dates, today: Day): string {
    const last = addDays(off.returnDay, -1);
    const short = (day: Day) => dayName(day, 'short', { today });
    if (!off.repeatWeeks) return daySpanName(off.firstDay, last, 'short', { today });
    const days =
        off.daysHere.length > 0
            ? `Only here ${visits(off, 'short')}`
            : `${last === off.firstDay ? weekdayName(last, 'short') : `${weekdayName(off.firstDay, 'short')} to ${weekdayName(last, 'short')}`} ${everyWeeks(off.repeatWeeks)}`;
    return [days, ...(off.firstDay > today ? [`from ${short(off.firstDay)}`] : []), ...(off.lastDay ? [`until ${short(off.lastDay)}`] : [])].join(', ');
}

/** A repeating time off as a sentence about someone: "Liam is away every other week from Friday." */
export const awaySentence = (name: string, off: Dates) =>
    off.daysHere.length > 0 ? `${name} is only here ${visits(off, 'full')}.` : `${name} is away ${everyWeeks(off.repeatWeeks ?? 1)} from ${weekdayName(off.firstDay, 'full')}.`;

/** What a person's row says on a day they are away from everything: "Away until Fri, Mar 19". `null` on any other day. */
export function awayText(timeOff: readonly TimeOff[], memberId: string, day: Day, today: Day): string | null {
    const away = awayOn(timeOff, memberId, day);
    if (!away) return null;
    return away.backOn ? `Away until ${dayName(away.backOn, 'short', { today })}` : 'Away';
}
