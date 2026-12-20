import 'server-only';

import { HOUSEHOLD_SCHEDULE_SETTINGS_NAME, parseSharedScheduleSettings } from '@family-organizer/shared-core';
import { familyDay, isTimeZone } from '@family-organizer/data/chores/family-day';
import type { Day } from '@family-organizer/data/chores/types';
import type { Kysely, Transaction } from 'kysely';
import type { Database } from '@/db/types';

/** The zone whose day starts first. A day it has reached has begun somewhere. */
const EARLIEST_ZONE = 'Pacific/Kiritimati';

/**
 * The family's day as its devices count it: in the household's time zone, turning over at its day boundary. With
 * no zone set, each device counts on its own clock and the server cannot know which, so `latest` gives the day it
 * already is somewhere: no device can be ahead of it.
 */
export async function householdDay(db: Kysely<Database> | Transaction<Database>, now: Date, { latest = false } = {}): Promise<Day> {
    const settings = await db.selectFrom('settings').select(['name', 'value']).where('name', 'in', [HOUSEHOLD_SCHEDULE_SETTINGS_NAME, 'householdTimeZone']).execute();
    const stored = (name: string) => settings.find((setting) => setting.name === name)?.value ?? null;
    const zone = stored('householdTimeZone');
    const schedule = parseSharedScheduleSettings(stored(HOUSEHOLD_SCHEDULE_SETTINGS_NAME));
    if (isTimeZone(zone)) return familyDay(now, schedule, zone);
    return familyDay(now, schedule, latest ? EARLIEST_ZONE : null);
}
