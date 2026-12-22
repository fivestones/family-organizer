import { dayName, type Day } from '@/lib/data';

/** The day a page shows, in its heading: spelled out where there is room, short on a phone. Only one is ever read out. */
export function DayInHeading({ day, today }: { day: Day; today: Day }) {
    return (
        <>
            <span className="md:hidden">{dayName(day, 'short', { today })}</span>
            <span className="hidden md:inline">{dayName(day, 'full', { today })}</span>
        </>
    );
}
