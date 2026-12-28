import { toChores, toCompletion, type RawChores } from '../powersync/chore-rows';
import { CHORE_TABLES, readChores } from '../powersync/chores';
import type { ClientDatabase } from '../powersync/schema';
import { all, sqlFor, type Reader } from '../powersync/sql';
import { dayName, dayToDate } from '../chores/family-day';
import { assigneesOn, firstCompletion, isDone, isDoneBy } from '../chores/schedule';
import type { Chore, ChoreCompletion, Day } from '../chores/types';
import { choreStart, repeats, termsOn } from '../chores/versions';
import { listed } from '../listed';
import { addressOf, addressOn, readAddress } from './address';

// How a chore stands on a day: whose it is, and whether it is done. It takes every version of the chore, everyone's time
// off and the day's checkoffs to say, so it is read only where a label shows it, and not to count or to filter.

export const STANDING_TABLES = [...CHORE_TABLES, 'chore_completions', 'family_members'] as const;

export interface RawStanding {
    chores: RawChores | null;
    completions: ClientDatabase['chore_completions'][];
    members: Array<Pick<ClientDatabase['family_members'], 'id' | 'name'>>;
}

export const NO_STANDING: RawStanding = { chores: null, completions: [], members: [] };

/** What it takes to say how the chores among these stand. Nothing is read where there are none. */
export async function readStanding(reader: Reader, addresses: readonly string[]): Promise<RawStanding> {
    const ids = new Set(addresses.flatMap((address) => {
        const read = readAddress(address);
        return read?.kind === 'chore' || read?.kind === 'chore_on' ? [read.id] : [];
    }));
    if (ids.size === 0) return NO_STANDING;
    return {
        chores: await readChores(reader),
        completions: await all(reader, sqlFor.selectFrom('chore_completions').selectAll().where('chore_id', 'in', Array.from(ids)).where('completed_at', 'is not', null).orderBy('id')),
        members: await all(reader, sqlFor.selectFrom('family_members').select(['id', 'name'])),
    };
}

/** Whose a chore is on a day, and whether it is done: "Mon, Mar 1 · Eli and Fay · Done". */
function onDay(chore: Chore, day: Day, completions: readonly ChoreCompletion[], nameOf: (id: string) => string): string {
    const people = assigneesOn(chore, dayToDate(day));
    if (!termsOn(chore, day).isUpForGrabs) return [dayName(day, 'short'), listed(people.map(nameOf)), isDoneBy(chore, completions, day, people) ? 'Done' : ''].filter(Boolean).join(' · ');
    const winner = firstCompletion(completions.filter((completion) => completion.choreId === chore.id && completion.dateDue === day && isDone(completion)))?.completedBy;
    return [dayName(day, 'short'), winner ? `Done by ${nameOf(winner)}` : 'Up for grabs'].join(' · ');
}

/** What stands under the name of each of these that is a chore, or a day of one, by address. */
export function toStanding(raw: RawStanding, addresses: readonly string[]): ReadonlyMap<string, string> {
    const chores = new Map((raw.chores ? toChores(raw.chores) : []).map((chore) => [chore.id, chore]));
    const completions = raw.completions.map(toCompletion);
    const names = new Map(raw.members.map(({ id, name }) => [id, name?.trim() || 'Someone']));
    const nameOf = (id: string) => names.get(id) ?? 'Someone';
    const standing = new Map<string, string>();
    for (const address of addresses) {
        const { kind, id, day } = readAddress(address) ?? {};
        const chore = id ? chores.get(id) : undefined;
        if (!chore) continue;
        if (kind === 'chore_on' && day) standing.set(addressOn('chore_on', chore.id, day), onDay(chore, day, completions, nameOf));
        if (kind === 'chore') standing.set(addressOf('chore', chore.id), repeats(chore) ? 'Every time' : onDay(chore, choreStart(chore), completions, nameOf));
    }
    return standing;
}
