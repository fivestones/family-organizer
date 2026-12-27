import { describe, expect, it } from 'vitest';
import { readTyped, repeatsInWords, type TypedContext } from '@family-organizer/data';

// An event written in plain words. It is Sunday, December 27, 2026, at half past two.

const context: TypedContext = {
    today: '2026-12-27',
    minute: 14 * 60 + 30,
    people: [{ id: 'dana', name: 'Dana Reed' }, { id: 'eli', name: 'Eli' }, { id: 'fay', name: 'Fay' }, { id: 'fay-too', name: 'Fay Reed' }],
    me: 'dana',
    tags: ['After school', 'Health'],
};
const read = (words: string, more: Partial<TypedContext> = {}) => readTyped(words, { ...context, ...more });
/** The title and when it is: "Dentist, 2026-12-28 15:00-16:00". */
function said(words: string, more: Partial<TypedContext> = {}): string {
    const { title, dates, rrule } = read(words, more);
    if (!dates) return title;
    const { isAllDay, startDate, endDate, startTime, endTime } = dates;
    const to = startDate === endDate ? '' : endDate;
    return `${title}, ${isAllDay ? `${startDate}${to && ` to ${to}`}` : `${startDate} ${startTime}-${to && `${to} `}${endTime}`}${rrule ? `, ${rrule}` : ''}`;
}

describe('an event written in plain words', () => {
    it.each([
        ['dentist tomorrow at 3', 'Dentist, 2026-12-28 15:00-16:00'],
        ['Dentist, Friday, 3:30pm', 'Dentist, 2027-01-01 15:30-16:30'],
        ['checkup fri 3', 'Checkup, 2027-01-01 15:00-16:00'],
        ['checkup fri 4p', 'Checkup, 2027-01-01 16:00-17:00'],
        ['gym mon', 'Gym, 2026-12-28'],
        ['lunch with sam next tuesday 12-1', 'Lunch with sam, 2027-01-05 12:00-13:00'],
        ['meeting 10am-11:30am monday', 'Meeting, 2026-12-28 10:00-11:30'],
        ['practice from 4 to 5:30 on thursday', 'Practice, 2026-12-31 16:00-17:30'],
        ['teacher conference 9-5pm jan 8', 'Teacher conference, 2027-01-08 09:00-17:00'],
        ['flute tue 2-4pm', 'Flute, 2026-12-29 14:00-16:00'],
        ['visit 14:00', 'Visit, 2026-12-28 14:00-15:00'],
        ['concert 7.30pm fri', 'Concert, 2027-01-01 19:30-20:30'],
        ['meeting noon tomorrow', 'Meeting, 2026-12-28 12:00-13:00'],
        ['drive 10pm-2am', 'Drive, 2026-12-27 22:00-2026-12-28 02:00'],
        ['meet for 2 hours tomorrow at 1', 'Meet, 2026-12-28 13:00-15:00'],
        ['lesson friday at 2 for an hour and a half', 'Lesson, 2027-01-01 14:00-15:30'],
        ['class friday at 2 for 1h 15m', 'Class, 2027-01-01 14:00-15:15'],
        ['haircut in 2 hours', 'Haircut, 2026-12-27 16:30-17:30'],
        ['call in half an hour for 10 min', 'Call, 2026-12-27 15:00-15:10'],
    ])('has its time: %s', (words, expected) => expect(said(words)).toBe(expected));

    it.each([
        ['camping mar 19-21', 'Camping, 2027-03-19 to 2027-03-21'],
        ['camping 19 to 21 march', 'Camping, 2027-03-19 to 2027-03-21'],
        ['trip dec 30 - jan 3', 'Trip, 2026-12-30 to 2027-01-03'],
        ['trip mar 19 - mar 21, 2028', 'Trip, 2028-03-19 to 2028-03-21'],
        ['bake sale 1/9 - 1/10', 'Bake sale, 2027-01-09 to 2027-01-10'],
        ['trip fri-sun', 'Trip, 2027-01-01 to 2027-01-03'],
        ['sleepover fri and sat', 'Sleepover, 2027-01-01 to 2027-01-02'],
        ['camp jan 5 for 3 days', 'Camp, 2027-01-05 to 2027-01-07'],
        ['this weekend cleanup', 'Cleanup, 2027-01-02 to 2027-01-03'],
        ['week of march 3 break', 'Break, 2027-02-28 to 2027-03-06'],
        ['visitors until jan 5', 'Visitors, 2026-12-27 to 2027-01-05'],
        ['flight fri 9:15pm - sat 6am', 'Flight, 2027-01-01 21:15-2027-01-02 06:00'],
        ['camping fri 5pm to sunday', 'Camping, 2027-01-01 17:00-2027-01-03 18:00'],
        ['april 3rd, 2028 picnic', 'Picnic, 2028-04-03'],
        ['3rd of april picnic', 'Picnic, 2027-04-03'],
        ['4th of july party', 'Party, 2027-07-04'],
        ['fair on Friday, March 19', 'Fair, 2027-03-19'],
        ['checkup 2027-03-05', 'Checkup, 2027-03-05'],
        ['checkup 3/4/27', 'Checkup, 2027-03-04'],
        ['school starts on the 15th', 'School starts, 2027-01-15'],
        ['swim the day after tomorrow', 'Swim, 2026-12-29'],
        ['exam in 3 weeks', 'Exam, 2027-01-17'],
        ['leap party feb 29', 'Leap party, 2028-02-29'],
        ['party dec 20', 'Party, 2027-12-20'],
    ])('has its days: %s', (words, expected) => expect(said(words)).toBe(expected));

    it.each([
        ['puja baisakh 1', 'Puja, 2027-04-14'],
        ['puja 15 magh at 7am', 'Puja, 2027-01-29 07:00-08:00'],
        ['मेला फागुन ५', 'मेला, 2027-02-17'],
        ['New year Baishakh 1 2085', 'New year, 2028-04-14'],
        ['feast 2083/12/1 BS', 'Feast, 2027-03-15'],
        ['festival phagun 5-7', 'Festival, 2027-02-17 to 2027-02-19'],
        ['push 10 boxes', 'Push 10 boxes'],
    ])('may have a date in Bikram Samvat: %s', (words, expected) => expect(said(words)).toBe(expected));

    it.each([
        ['dinner at 7 friday', '19:00'],
        ['movie at 8 friday', '20:00'],
        ['school at 8 friday', '08:00'],
        ['meeting friday at 9', '09:00'],
        ['morning run at 6 friday', '06:00'],
        ['breakfast friday at 6:30', '06:30'],
        ['standup friday at 09:00', '09:00'],
        ['call friday 7 in the evening', '19:00'],
        ['dinner tonight', '19:00'],
        ['call tonight at 9', '21:00'],
        ['movie friday night', '19:00'],
        ['walk tomorrow morning', '09:00'],
    ])('takes the likelier half of the day: %s', (words, expected) => expect(read(words).dates).toMatchObject({ isAllDay: false, startTime: expected }));

    it.each([
        ['piano every wednesday at 4pm', 'Piano, 2026-12-30 16:00-17:00, FREQ=WEEKLY;BYDAY=WE', 'Every week on Wednesday'],
        ['trash every other tuesday', 'Trash, 2026-12-29, FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', 'Every 2 weeks on Tuesday'],
        ['standup weekdays 9am for 15 minutes', 'Standup, 2026-12-28 09:00-09:15, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday'],
        ['swim mon and wed 5pm', 'Swim, 2026-12-28 17:00-18:00, FREQ=WEEKLY;BYDAY=MO,WE', 'Every week on Monday, Wednesday'],
        ['swim every mon-fri 6am', 'Swim, 2026-12-28 06:00-07:00, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday'],
        ['rent on the 1st of every month', 'Rent, 2027-01-01, FREQ=MONTHLY;BYMONTHDAY=1', 'Every month on the 1st'],
        ['pay bills last day of every month', 'Pay bills, 2026-12-31, FREQ=MONTHLY;BYMONTHDAY=-1', 'Every month on the last'],
        ['book club first monday of every month 7pm', 'Book club, 2027-01-04 19:00-20:00, FREQ=MONTHLY;BYDAY=1MO', 'Every month on the 1st Monday'],
        ['birthday every march 5', 'Birthday, 2027-03-05, FREQ=YEARLY', 'Every year'],
        ['anniversary yearly on june 3', 'Anniversary, 2027-06-03, FREQ=YEARLY', 'Every year'],
        ['water plants every 3 days', 'Water plants, 2026-12-27, FREQ=DAILY;INTERVAL=3', 'Every 3 days'],
        ['every two weeks clean', 'Clean, 2026-12-27, FREQ=WEEKLY;INTERVAL=2;BYDAY=SU', 'Every 2 weeks on Sunday'],
        ['yoga each morning', 'Yoga, 2026-12-28 09:00-10:00, FREQ=DAILY', 'Every day'],
        ['swim every tuesday starting feb 2 at 4', 'Swim, 2027-02-02 16:00-17:00, FREQ=WEEKLY;BYDAY=TU', 'Every week on Tuesday'],
    ])('repeats: %s', (words, expected, inWords) => {
        expect(said(words)).toBe(expected);
        const { rrule, dates } = read(words);
        expect(repeatsInWords({ id: 'x', rrule, startDate: dates!.startDate, endDate: dates!.endDate, isAllDay: true, timeZone: null })).toBe(inWords);
    });

    it.each([
        ['class every tuesday until jun 26', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270626'],
        ['class every tuesday until may', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270531'],
        ['class every tuesday through december', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231'],
        ['class every tuesday until chaitra', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270413'],
        ['class every tuesday for 6 weeks', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270208'],
        ['class daily 10 times', 'FREQ=DAILY;COUNT=10'],
    ])('stops: %s', (words, expected) => expect(read(words)).toMatchObject({ title: 'Class', rrule: expected }));

    it('is for the people it names, and has the tags it is given', () => {
        expect(read('Piano for Eli and Fay Reed every Wed 4-5pm #after-school #music')).toMatchObject({ title: 'Piano', memberIds: ['eli', 'fay-too'], tags: ['After school', 'music'] });
        expect(read('checkup @eli friday')).toMatchObject({ title: 'Checkup', memberIds: ['eli'] });
        expect(read('for me: haircut 5pm')).toMatchObject({ title: 'Haircut', memberIds: ['dana'] });
        // Only named, or not one person alone.
        expect(read('lunch with Eli friday')).toMatchObject({ title: 'Lunch with Eli', memberIds: [] });
        expect(read('present for Eli’s birthday')).toMatchObject({ title: 'Present for Eli’s birthday', memberIds: [] });
        expect(read('cake for Reed')).toMatchObject({ title: 'Cake for Reed', memberIds: [] });
    });

    it.each([
        'May birthday', 'March of the penguins', 'Sat scores review', 'Sun block', 'Now stand up', 'A second opinion', 'The 4th grade play', 'The 1st meeting', 'Read ch 3-4', '1/2 day', 'Room 10a', 'Nov 31', 'Call mom', 'iPhone repair', 'Every', 'For', '#', '@', '',
    ])('leaves alone what is only part of a title: %s', (words) => expect(read(words)).toEqual({ title: words, dates: null, rrule: null, memberIds: [], tags: [], parts: [] }));

    it('leaves the rest of a title as it was', () => {
        expect(said('grades 4-5 concert friday')).toBe('Grades 4-5 concert, 2027-01-01');
        expect(said('buy 3 apples friday')).toBe('Buy 3 apples, 2027-01-01');
        expect(said('party at 7 at the park sat')).toBe('Party at the park, 2027-01-02 19:00-20:00');
        expect(said('sunday school 9am')).toBe('Sunday school, 2026-12-28 09:00-10:00');
    });

    it('is on the day it is being added to, when it names none', () => {
        expect(said('lunch 12:30', { day: '2027-03-20' })).toBe('Lunch, 2027-03-20 12:30-13:30');
        expect(said('call 4pm')).toBe('Call, 2026-12-27 16:00-17:00');
        expect(said('call 1pm')).toBe('Call, 2026-12-28 13:00-14:00');
        expect(said('piano every wed 4pm', { day: '2027-03-20' })).toBe('Piano, 2027-03-24 16:00-17:00, FREQ=WEEKLY;BYDAY=WE');
    });

    it('does not read again what someone has put back', () => {
        const { parts } = read('Friday club tomorrow at 5');
        expect(parts).toEqual([{ kind: 'date', text: 'tomorrow' }, { kind: 'time', text: 'at 5' }]);
        expect(read('movie friday at 8').parts.map(({ text }) => text)).toEqual(['friday', 'at 8']);
        expect(said('movie friday at 8', { leaveOut: ['friday'] })).toBe('Movie friday, 2026-12-27 20:00-21:00');
        expect(said('movie friday at 8', { leaveOut: ['friday', 'at 8'] })).toBe('Movie friday at 8');
    });

    it('reads what is half typed without trouble', () => {
        const whole = 'Piano for Eli every other Wed 4-5:30pm #after-school until June 26, 2027';
        for (let length = 0; length <= whole.length; length += 1) expect(() => read(whole.slice(0, length))).not.toThrow();
        expect(said(whole)).toBe('Piano, 2026-12-30 16:00-17:30, FREQ=WEEKLY;INTERVAL=2;BYDAY=WE;UNTIL=20270626');
    });
});
