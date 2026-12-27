import { describe, expect, it } from 'vitest';
import { readTyped, repeatsInWords, typedExample, TYPED_EXAMPLES, type TypedContext } from '@family-organizer/data';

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

    it.each([
        // December 27 is Poush 12. Magh begins on January 15, a Friday.
        ['Prayer walk the first saturday of the nepali month at 3pm', 'Prayer walk, 2027-01-16 15:00-16:00, FREQ=MONTHLY', 'nepaliWeekday'],
        ['Prayer walk every nepali month on the first saturday', 'Prayer walk, 2027-01-16, FREQ=MONTHLY', 'nepaliWeekday'],
        ['Prayer walk every first saturday BS', 'Prayer walk, 2027-01-16, FREQ=MONTHLY', 'nepaliWeekday'],
        ['Fast last saturday of every bs month', 'Fast, 2027-01-09, FREQ=MONTHLY', 'nepaliLastWeekday'],
        ['Mela the first saturday of every magh', 'Mela, 2027-01-16, FREQ=YEARLY', 'nepaliWeekday'],
        ['Rent the last day of the Nepali month', 'Rent, 2027-01-14, FREQ=MONTHLY', 'nepaliLast'],
        ['Rent the last day of every Nepali month', 'Rent, 2027-01-14, FREQ=MONTHLY', 'nepaliLast'],
        ['Rent on the first day of every nepali month', 'Rent, 2027-01-15, FREQ=MONTHLY', 'nepali'],
        ['Rent on the 5th of the nepali month', 'Rent, 2027-01-19, FREQ=MONTHLY', 'nepali'],
        ['x every month BS', 'X, 2026-12-27, FREQ=MONTHLY', 'nepali'],
        ['Rent every month (BS)', 'Rent, 2026-12-27, FREQ=MONTHLY', 'nepali'],
        ['Rent every month on the 5th on the Nepali Calendar', 'Rent, 2027-01-19, FREQ=MONTHLY', 'nepali'],
        ['Rent on the 5th on the Nepali Calendar', 'Rent, 2027-01-19', 'nepali'],
        ['Rent the 5th on the Nepali Calendar', 'Rent, 2027-01-19', 'nepali'],
        ['Rent 12/1 BS', 'Rent, 2027-03-15', 'nepali'],
        ['Rent magh 5 gate', 'Rent, 2027-01-19', 'nepali'],
        ['Bill the 5th of next nepali month', 'Bill, 2027-01-19', 'nepali'],
        ['Birthday jan 5 every year on the Nepali calendar', 'Birthday, 2027-01-05, FREQ=YEARLY', 'nepali'],
        ['Mela first saturday of magh', 'Mela, 2027-01-16', 'nepali'],
        ['Nepali cooking every tuesday at 5', 'Nepali cooking, 2026-12-29 17:00-18:00, FREQ=WEEKLY;BYDAY=TU', undefined],
        ['BS degree party friday', 'BS degree party, 2027-01-01', undefined],
        ['Meet Nepali friends friday', 'Meet Nepali friends, 2027-01-01', undefined],
    ])('may go by the Nepali calendar: %s', (words, expected, keeps) => {
        expect(said(words)).toBe(expected);
        expect(read(words).dates?.keeps).toBe(keeps);
    });

    it.each([
        ['Rent on the first of the month', 'Rent, 2027-01-01, FREQ=MONTHLY;BYMONTHDAY=1'],
        ['Rent on the 1st and 15th of every month', 'Rent, 2027-01-01, FREQ=MONTHLY;BYMONTHDAY=1,15'],
        ['Book club every first and third monday 7pm', 'Book club, 2027-01-04 19:00-20:00, FREQ=MONTHLY;BYDAY=1MO,3MO'],
        ['Report the last weekday of every month', 'Report, 2026-12-31, FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1'],
        ['Thanksgiving the fourth thursday of november every year', 'Thanksgiving, 2027-11-25, FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'],
        ['Clean first saturday every month', 'Clean, 2027-01-02, FREQ=MONTHLY;BYDAY=1SA'],
        ['Meeting last friday of january at 4', 'Meeting, 2027-01-29 16:00-17:00'],
        ['Meeting the first monday of next month', 'Meeting, 2027-01-04'],
        ['Report last day of next month', 'Report, 2027-01-31'],
        ['Party on the first saturday at 3pm', 'Party, 2027-01-02 15:00-16:00'],
        ['Dentist friday next week at 3', 'Dentist, 2027-01-08 15:00-16:00'],
        ['Checkup a week from friday', 'Checkup, 2027-01-08'],
        ['Pay quarterly', 'Pay, 2026-12-27, FREQ=MONTHLY;INTERVAL=3'],
        ['Camp every day from jan 5 to jan 9 at 9am', 'Camp, 2027-01-05 09:00-10:00, FREQ=DAILY;UNTIL=20270109'],
        ['Camp july 5-7 every year', 'Camp, 2027-07-05 to 2027-07-07, FREQ=YEARLY'],
        ['Field trip all day friday', 'Field trip, 2027-01-01'],
        ['Bake cookies for friday', 'Bake cookies, 2027-01-01'],
    ])('may be on a day of its month, or of another: %s', (words, expected) => expect(said(words)).toBe(expected));

    it.each([
        ['x every 3 days but not on Saturday', 'X, 2026-12-27, FREQ=DAILY;INTERVAL=3;BYDAY=SU,MO,TU,WE,TH,FR'],
        ['Clean every day except sunday', 'Clean, 2026-12-28, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA'],
        ['Vitamins daily, not on weekends', 'Vitamins, 2026-12-28, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
        ['Swim mon-fri but not wed 6am', 'Swim, 2026-12-28 06:00-07:00, FREQ=WEEKLY;BYDAY=MO,TU,TH,FR'],
    ])('leaves out days of the week: %s', (words, expected) => expect(said(words)).toBe(expected));

    it('leaves out the dates it says to', () => {
        expect(read('Piano every tuesday at 4 except January 5 and January 12')).toMatchObject({ title: 'Piano', rrule: 'FREQ=WEEKLY;BYDAY=TU', except: ['2027-01-05', '2027-01-12'] });
        expect(read('Nobody but Friday').title).toBe('Nobody but');
    });

    it.each([
        // It is half past two. With no word on which days, it is today.
        ['Water plants every two hours', 'Water plants, 2026-12-27 15:00-15:30, FREQ=HOURLY;INTERVAL=2;UNTIL=20261227'],
        ['Medicine every 8 hours for 3 days starting tomorrow at 8am', 'Medicine, 2026-12-28 08:00-08:30, FREQ=HOURLY;INTERVAL=8;UNTIL=20261230'],
        ['Medicine every 2 hours from 8am to 8pm tomorrow', 'Medicine, 2026-12-28 08:00-08:30, FREQ=DAILY;BYHOUR=8,10,12,14,16,18,20;BYMINUTE=0;UNTIL=20261228'],
        ['Medicine every two hours until 8pm', 'Medicine, 2026-12-27 15:00-15:30, FREQ=DAILY;BYHOUR=15,17,19;BYMINUTE=0;UNTIL=20261227'],
        ['Stretch every hour 9am-5pm every weekday for 5 minutes', 'Stretch, 2026-12-28 09:00-09:05, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9,10,11,12,13,14,15,16,17;BYMINUTE=0'],
        ['Medicine twice a day', 'Medicine, 2026-12-27 20:00-20:30, FREQ=DAILY;BYHOUR=8,20;BYMINUTE=0'],
        ['Medicine three times a day at 7am until jan 5', 'Medicine, 2026-12-27 19:00-19:30, FREQ=DAILY;BYHOUR=7,13,19;BYMINUTE=0;UNTIL=20270105'],
        ['Pray at 6am and 6pm every day', 'Pray, 2026-12-27 18:00-18:30, FREQ=DAILY;BYHOUR=6,18;BYMINUTE=0'],
        ['Feed the dog at 7am and 5pm friday', 'Feed the dog, 2027-01-01 07:00-07:30, FREQ=DAILY;BYHOUR=7,17;BYMINUTE=0;UNTIL=20270101'],
        ['Rush hour friday', 'Rush hour, 2027-01-01'],
    ])('may be on several times a day: %s', (words, expected) => expect(said(words)).toBe(expected));

    it.each([
        ['Eli has a game', 'Game', ['eli']],
        ['Eli has a game saturday at 10', 'Game', ['eli']],
        ['Eli and Dana have piano every Tuesday', 'Piano', ['eli', 'dana']],
        ['Eli needs to pack friday', 'Pack', ['eli']],
        ['Friday at 3 Eli has a haircut', 'Haircut', ['eli']],
        ['Eli: dentist friday', 'Dentist', ['eli']],
        ['dentist friday at 3 Eli', 'Dentist', ['eli']],
        ['Dana and I have a date friday', 'Date', ['dana']],
        ['I have a meeting tomorrow', 'Meeting', ['dana']],
        // A name that only begins the title stays there.
        ['Eli dentist friday', 'Eli dentist', ['eli']],
        ['Eli’s recital friday', 'Eli’s recital', ['eli']],
        ['Eli’s birthday march 3', 'Eli’s birthday', []],
        ['Pick up Eli friday', 'Pick up Eli', []],
        ['Elise has a game', 'Elise has a game', []],
        ['Reed has a game', 'Reed has a game', []],
        ['Eli has', 'Eli has', ['eli']],
    ])('is about whoever does it: %s', (words, title, memberIds) => expect(read(words)).toMatchObject({ title, memberIds }));

    it('does not say whom it is about again, once that is only words', () => {
        expect(read('Eli has a game friday', { leaveOut: ['Eli has a'] })).toMatchObject({ title: 'Eli has a game', memberIds: [] });
        expect(read('Eli dentist friday', { leaveOut: ['Eli'] })).toMatchObject({ title: 'Eli dentist', memberIds: [] });
    });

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
    ])('leaves alone what is only part of a title: %s', (words) => expect(read(words)).toEqual({ title: words, dates: null, rrule: null, except: [], memberIds: [], tags: [], parts: [] }));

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
        const others = ['Eli has medicine every 2 hours from 8am to 8pm every day except January 5', 'Prayer walk the first saturday of the nepali month at 3pm', 'Rent 5th of every month on the Nepali calendar'];
        for (const words of [whole, ...others]) for (let length = 0; length <= words.length; length += 1) expect(() => read(words.slice(0, length))).not.toThrow();
        expect(said(whole)).toBe('Piano, 2026-12-30 16:00-17:30, FREQ=WEEKLY;INTERVAL=2;BYDAY=WE;UNTIL=20270626');
    });
});

describe('the examples of what can be said', () => {
    const family = [{ id: 'dana', name: 'Dana Reed', role: 'parent' }, { id: 'eli', name: 'Eli Reed', role: 'kid' }, { id: 'fay', name: 'Fay', role: 'kid' }];
    it('are each understood, in full', () => {
        for (let turn = 0; turn < TYPED_EXAMPLES.length; turn += 1) {
            const words = typedExample(turn, family, { showsNepali: true });
            const { title, dates, memberIds } = readTyped(words, { today: '2026-12-27', minute: 870, people: family });
            expect(dates, words).not.toBeNull();
            expect(title.split(' ').length, `${words} → ${title}`).toBeLessThan(4);
            expect(memberIds.length > 0, words).toBe(/Eli|Fay/.test(words) && !/Pick up/.test(words));
        }
    });
    it('name the children, or whoever there is', () => {
        expect([0, 1, 3].map((turn) => typedExample(turn, family, { showsNepali: true }))).toEqual(['Dentist Friday at 3 for Eli', 'Fay has a game Saturday at 10', 'Fay and Eli have piano every Tuesday at 4']);
        expect(typedExample(3, [], { showsNepali: true })).toBe('Mom and Dad have piano every Tuesday at 4');
        // Neither of two with one name can be meant by it.
        expect(typedExample(0, [...family, { name: 'Eli Stone', role: 'kid' }], { showsNepali: true })).toBe('Dentist Friday at 3 for Fay');
    });
    it('say nothing of the Nepali calendar to someone without it', () => {
        for (let turn = 0; turn < 40; turn += 1) expect(typedExample(turn, family, { showsNepali: false })).not.toMatch(/Nepali|BS|Magh/);
    });
});
