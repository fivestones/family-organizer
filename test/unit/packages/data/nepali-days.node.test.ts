import NepaliDate from 'nepali-date-converter';
import { describe, expect, it } from 'vitest';
import { addDays, fromNepaliDay, nepaliMonthLength, toNepaliDay } from '@family-organizer/data';

describe('Bikram Samvat days', () => {
    it('are those of the published calendar for the year this was written in', () => {
        // Bikram Samvat 2083, month by month, as published.
        expect(Array.from({ length: 12 }, (_, month) => nepaliMonthLength(2083, month))).toEqual([31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30]);
        expect(toNepaliDay('2026-04-14')).toEqual({ year: 2083, month: 0, date: 1 });
        // December 25 is Poush 10.
        expect(toNepaliDay('2026-12-25')).toEqual({ year: 2083, month: 8, date: 10 });
    });

    it('agree with the converter the old screens use, on every day it knows', () => {
        const wrong: string[] = [];
        for (let day = '1943-04-14'; day <= '2034-04-13'; day = addDays(day, 1)) {
            const old = new NepaliDate(new Date(`${day}T00:00:00`));
            const found = toNepaliDay(day);
            if (found?.year !== old.getYear() || found.month !== old.getMonth() || found.date !== old.getDate() || fromNepaliDay(found) !== day) wrong.push(day);
        }
        expect(wrong).toEqual([]);
    });

    it('are not made up where there is no table for them', () => {
        expect([toNepaliDay('1943-04-13'), toNepaliDay('2034-04-14'), fromNepaliDay({ year: 1999, month: 0, date: 1 }), fromNepaliDay({ year: 2091, month: 0, date: 1 })]).toEqual([null, null, null, null]);
        // Poush 2083 has 30 days.
        expect(fromNepaliDay({ year: 2083, month: 8, date: 31 })).toBeNull();
    });
});
