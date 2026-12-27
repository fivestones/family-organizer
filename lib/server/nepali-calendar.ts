import 'server-only';

import { sql, type Selectable, type Transaction } from 'kysely';
import { correctionOf, type DatedEvent } from '@family-organizer/data/calendar/nepali-correction';
import { NEPALI_YEARS, nepaliCalendarWith, type NepaliYear } from '@family-organizer/data/calendar/nepali';
import type { CalendarItemFields } from '@family-organizer/data/calendar/types';
import { daysBetween, isTimeZone } from '@family-organizer/data/chores/family-day';
import type { CalendarItemsTable, Database } from '@/db/types';
import { getDb, jsonb, type AppDatabase } from './db';
import { householdDay } from './family-day';
import { recordHistory } from './history';
import { servesFromPostgres, writesAreFrozen } from './installation';
import { agreedYear, fetchPage, NEPALI_SOURCES, NOT_OUT, type GetPage, type NepaliSource, type PublishedYear } from './nepali-sources';

// Keeping Nepali dates right (docs/powersync-migration.md, "Nepali dates that stay right").
//
// Nepal's calendar committee settles a year shortly before it begins, and until then the app's table is a guess. The
// server reads three published calendars, and a table of the years that the committee has settled. It takes a year as the
// committee has it, or before that as two of the calendars agree on it. When that is not what the app had,
// the events that keep to a Nepali date move with it, in the same transaction, and what changed is written down for the
// parents, who are shown it until one of them confirms.

/** Baisakh, and Magh: from here on the next year's calendar may be out any day. */
const [BAISAKH, MAGH] = [0, 9];
/** How often a year is read: every week, and every day around the time it is settled. Less a little, to keep to the hour. */
const [EVERY_WEEK, EVERY_DAY] = [6.9, 0.9].map((days) => days * 86_400_000) as [number, number];
/** This year's calendar, and those of the next two: a day more in one is most often a day less in the next. */
const YEARS_AHEAD = 2;
const LOCK = 7150;

interface Options {
    now?: Date;
    get?: GetPage;
    sources?: readonly NepaliSource[];
}

/** When each year was last asked about by this process, whether or not any two agreed. */
const askedAt = new Map<number, number>();
export const forgetWhatWasAsked = () => askedAt.clear();

type Db = AppDatabase | Transaction<Database>;
const yearsHeld = async (db: Db): Promise<Array<NepaliYear & { readAt: string }>> =>
    (await db.selectFrom('nepali_years').selectAll().orderBy('year').execute()).map((row) => ({ year: row.year, lengths: row.month_lengths, readAt: row.read_at }));

/** Which years are to be read now, soonest first. */
export async function yearsDue(db: AppDatabase, now: Date): Promise<number[]> {
    const held = await yearsHeld(db);
    const today = nepaliCalendarWith(held).toNepali(await householdDay(db, now));
    if (!today) return [];
    return Array.from({ length: YEARS_AHEAD + 1 }, (_, ahead) => today.year + ahead).filter((year) => {
        if (year > NEPALI_YEARS[1]) return false;
        const isBeingSettled = (year === today.year + 1 && today.month >= MAGH) || (year === today.year && today.month === BAISAKH);
        const every = isBeingSettled ? EVERY_DAY : EVERY_WEEK;
        const readAt = new Date(held.find((row) => row.year === year)?.readAt ?? 0).getTime();
        // One no two calendars agree on is asked about again the next day.
        return now.getTime() - readAt >= every && now.getTime() - (askedAt.get(year) ?? 0) >= EVERY_DAY;
    });
}

type TakenYear = PublishedYear & { year: number; isSettled?: boolean };

/** What there is to go by, for the years there is. */
async function readYears(years: readonly number[], held: readonly NepaliYear[], get: GetPage, sources: readonly NepaliSource[]): Promise<TakenYear[]> {
    const calendar = nepaliCalendarWith(held);
    const read = await Promise.all(
        sources.map(async (source) => {
            const said = new Map<number, PublishedYear | null>();
            for (const year of years) {
                const expected = Array.from({ length: 12 }, (_, month) => calendar.fromNepali({ year, month, date: 1 })!);
                try {
                    const read = await source.read(year, expected, get);
                    if (read !== NOT_OUT) said.set(year, read);
                    if (!read) console.warn(`[nepali-calendar] could not make sense of ${year} at ${source.name}`);
                } catch (error) {
                    console.warn(`[nepali-calendar] could not read ${year} at ${source.name}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            return { isCommittees: source.isCommittees, said };
        })
    );
    return years.flatMap((year) => {
        const saidBy = (committees: boolean) => read.filter((source) => Boolean(source.isCommittees) === committees).map(({ said }) => said.get(year) ?? null);
        const committees = saidBy(true).find((said) => said !== null) ?? null;
        const agreed = agreedYear(saidBy(false), committees);
        if (committees && !agreed) console.warn(`[nepali-calendar] ${year} is published by the committee, and no other calendar has it so yet`);
        return agreed ? [{ year, ...agreed }] : [];
    });
}

/**
 * Reads the years that are due, corrects the calendar by them, and puts every event that keeps to a Nepali date on it.
 * Answers with the years that turned out to be other than was expected.
 */
export async function checkNepaliCalendar(db: AppDatabase, { now = new Date(), get = fetchPage, sources = NEPALI_SOURCES }: Options = {}): Promise<number[]> {
    const due = await yearsDue(db, now);
    for (const year of due) askedAt.set(year, now.getTime());
    const published = due.length > 0 ? await readYears(due, await yearsHeld(db), get, sources) : [];
    return correctNepaliCalendar(db, published, now);
}

/** Takes these years as they were published. Each has to begin where the one before it ends, or it is left for another day. */
export async function correctNepaliCalendar(db: AppDatabase, published: readonly TakenYear[], now: Date): Promise<number[]> {
    return db.transaction().execute(async (trx) => {
        await sql`SELECT pg_advisory_xact_lock(${LOCK})`.execute(trx);
        if (await writesAreFrozen(trx)) return [];
        const held = await yearsHeld(trx);
        const taken: Array<NepaliYear & { isSettled?: boolean }> = [];
        for (const { year, first, lengths, isSettled } of [...published].sort((left, right) => left.year - right.year)) {
            if (nepaliCalendarWith([...held, ...taken]).fromNepali({ year, month: 0, date: 1 }) === first) taken.push({ year, lengths, isSettled });
            else console.warn(`[nepali-calendar] ${year} is not taken: it does not begin where ${year - 1} ends`);
        }
        for (const { year, lengths } of taken) {
            const values = { month_lengths: [...lengths], read_at: now };
            await trx.insertInto('nepali_years').values({ year, ...values }).onConflict((conflict) => conflict.column('year').doUpdateSet(values)).execute();
        }

        const today = await householdDay(trx, now);
        const { changes, updates } = correctionOf(await eventsOf(trx), held, taken, today);
        for (const { id, fields } of updates) await trx.updateTable('calendar_items').set({ ...columnsOf(fields), updated_at: now }).where('id', '=', id).execute();
        if (changes.months.length === 0) return [];

        const years = Array.from(new Set(changes.months.map(({ year }) => year)));
        await trx.insertInto('nepali_corrections').values({ found_at: now, changes: jsonb(changes) }).execute();
        await recordHistory(trx, {
            occurredAt: now,
            domain: 'calendar',
            actionType: 'nepali_dates_corrected',
            summary: `Corrected the Nepali calendar for ${years.length > 1 ? `${years.slice(0, -1).join(', ')} and ${years.at(-1)}` : years[0]}`,
            metadata: { years, eventsMoved: new Set(changes.moved.map(({ itemId }) => itemId)).size },
        });
        console.log(`[nepali-calendar] corrected ${years.join(', ')}: ${changes.months.length} months, ${updates.length} events`);
        return years;
    });
}

const COLUMNS = ['id', 'start_date', 'end_date', 'starts_at', 'ends_at', 'time_zone', 'nepali_start', 'rrule', 'rdates', 'exdates', 'x_props', 'recurring_event_id', 'recurrence_id', 'status', 'source_type', 'source_sync_status'] as const;

async function eventsOf(trx: Transaction<Database>): Promise<DatedEvent[]> {
    // An event with no zone of its own is on the clock of whoever looks at it, which is the household's.
    const kept = (await trx.selectFrom('settings').select('value').where('name', '=', 'householdTimeZone').executeTakeFirst())?.value;
    const zone = isTimeZone(kept) ? kept : null;
    const rows = await trx.selectFrom('calendar_items').select(COLUMNS).execute();
    return rows.map((row: Pick<Selectable<CalendarItemsTable>, (typeof COLUMNS)[number]>) => ({
        id: row.id,
        isAllDay: row.start_date !== null,
        startDate: (row.start_date ?? row.starts_at)!,
        endDate: (row.end_date ?? row.ends_at)!,
        timeZone: row.time_zone ?? zone,
        nepaliStart: row.nepali_start,
        rrule: row.rrule,
        rdates: row.rdates,
        exdates: row.exdates,
        xProps: row.x_props as Record<string, unknown> | null,
        recurringEventId: row.recurring_event_id,
        recurrenceId: row.recurrence_id,
        status: row.status,
        sourceType: row.source_type,
        sourceSyncStatus: row.source_sync_status,
    }));
}

/** What a correction gives an event, by column. */
function columnsOf({ isAllDay, startDate, endDate, rrule, rdates, exdates, xProps, recurrenceId }: CalendarItemFields) {
    return {
        ...(startDate !== undefined && (isAllDay ? { start_date: startDate, end_date: endDate } : { starts_at: startDate, ends_at: endDate })),
        ...(rrule !== undefined && { rrule }),
        ...(rdates !== undefined && { rdates: [...(rdates ?? [])] }),
        ...(exdates !== undefined && { exdates: [...(exdates ?? [])] }),
        ...(xProps !== undefined && { x_props: xProps && jsonb(xProps) }),
        ...(recurrenceId !== undefined && { recurrence_id: recurrenceId }),
    };
}

// The clock it runs by: shortly after the server starts, and every hour, most of which find nothing to read.

const FIRST_CHECK_MS = 90_000;
const EVERY_HOUR_MS = 3_600_000;

/** Starts keeping the calendar right for as long as this server runs. `NEPALI_CALENDAR_CHECK=off` leaves it as it is. */
export function keepNepaliCalendarRight(): void {
    if (process.env.NODE_ENV !== 'production' || process.env.NEPALI_CALENDAR_CHECK === 'off') return;
    let isChecking = false;
    const check = async () => {
        if (isChecking) return;
        isChecking = true;
        try {
            if (await servesFromPostgres()) await checkNepaliCalendar(getDb());
        } catch (error) {
            console.error('[nepali-calendar] the check failed:', error);
        } finally {
            isChecking = false;
        }
    };
    setTimeout(check, FIRST_CHECK_MS);
    setInterval(check, EVERY_HOUR_MS);
}

/** After this long without two calendars agreeing on the year to come, someone should look. */
const TOO_LONG_DAYS = 28;

/** What the health report says of it, if anything. */
export async function nepaliCalendarConcern(db: AppDatabase, now: Date): Promise<string | null> {
    if (process.env.NEPALI_CALENDAR_CHECK === 'off') return null;
    const held = await yearsHeld(db);
    const today = nepaliCalendarWith(held).toNepali(now.toISOString().slice(0, 10));
    const readAt = held.find(({ year }) => year === today?.year)?.readAt;
    if (!readAt) return null;
    const days = daysBetween(readAt.slice(0, 10), now.toISOString().slice(0, 10));
    return days > TOO_LONG_DAYS ? `No two published Nepali calendars have been read and agreed on for ${days} days. Nepali dates may be out of date.` : null;
}
