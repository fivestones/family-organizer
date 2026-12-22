import { hasDayOff, isDayOff, lastDayOff } from './away';
import { addDays, dayToDate } from './family-day';
import { dayKey, isSkipped, occurrencesBetween, plannedBetween, toUtcDay } from './occurrences';
import type { ChoreTerms, ChoreTimeOff, Day, RotationType } from './types';
import { stretchesOf, stretchOn, termsOn, type Scheduled, type Stretch } from './versions';

// Whose turn a chore is, and who does it while they are away.
//
// The turns of a rotation run on as though nobody were ever away. Time off changes who does the days it covers and no
// others: the person it names, the next in the rotation who is here, or nobody. Where the turns are to be given back,
// whoever was away then does the next turns of whoever stood in, until as many have been given back.

/** A rotation needs someone to pass the turn to. */
export const rotates = (terms: ChoreTerms) => Boolean(terms.rrule) && terms.rotationType !== 'none' && !terms.isUpForGrabs && terms.assigneeIds.length > 1;

/** Which day, week or month of a rotation a day is in. Weeks are counted from the chore's start. */
function blockOf(terms: ChoreTerms, day: Date): number {
    if (terms.rotationType === 'monthly') return day.getUTCFullYear() * 12 + day.getUTCMonth();
    const offset = Math.round((day.getTime() - toUtcDay(terms.startDate).getTime()) / 86400000);
    return terms.rotationType === 'weekly' ? Math.floor(offset / 7) : offset;
}

/** One turn: a day, week or month of a rotation. */
interface Turn {
    holder: string;
    /** Its first day. */
    begins: Day;
    /** It had waited for its holder, and the turns that run in order go on after it from where they were. */
    waited: boolean;
    /** Whose turn is next in the order. */
    next: string;
}
/** A turn that was called off, and goes to its holder once more. */
interface Waiting {
    holder: string;
    /** Where the turn called off begins. */
    from: Day;
    /** The last of its days, or the day it was called off when that is later. No turn that has begun by then changes hands. */
    after: Day;
}
interface Turns {
    /** The last day they have been worked out to. */
    through: Day;
    days: Map<Day, Turn>;
    /** Still to come after that. */
    waiting: readonly Waiting[];
    /** Where each turn that was called off went, both by their first days. */
    movedTo: Map<Day, Day>;
}
/** By a chore's versions, which a chore keeps when only its time off is different. */
const turnsOf = new WeakMap<object, Pick<Scheduled, 'exdates' | 'skips' | 'pauseState'> & { since: Map<Day, Turns> }>();
/** Turns are worked out this far past the day asked for, so that a list of days asks once. */
const TURNS_AHEAD_DAYS = 62;
/** A month's. The last one in a range may be cut short, and is not gone by. */
const LONGEST_TURN_DAYS = 31;

/**
 * The turns around a day, whoever is away: `null` when the chore has none. They are played forward from the day they
 * began, even for one day's answer, because a turn passes each time the chore falls due in a new day, week or month.
 * One whose every day has been called off waits: its holder has the first turn that begins afterward, and the others
 * follow in their order.
 */
function turnsAround(chore: Scheduled, day: Day): Turns | null {
    const stretch = stretchOn(chore.versions, day);
    if (!rotates(stretch.terms)) return null;
    let kept = turnsOf.get(chore.versions);
    if (!kept || kept.exdates !== chore.exdates || kept.skips !== chore.skips || kept.pauseState !== chore.pauseState) {
        kept = { exdates: chore.exdates, skips: chore.skips, pauseState: chore.pauseState, since: new Map() };
        turnsOf.set(chore.versions, kept);
    }
    const had = kept.since.get(stretch.turnsFrom);
    if (had && day <= had.through) return had;

    // Nothing about whose turn it is changes between one stretch that begins the turns again and the next.
    const people = stretch.terms.assigneeIds;
    const through = addDays(day, TURNS_AHEAD_DAYS);
    const next = stretchesOf(chore.versions).find((later) => later.from > day && later.turnsFrom !== stretch.turnsFrom);
    const last = next && next.from <= through ? addDays(next.from, -1) : through;

    const blocks: Day[][] = [];
    let block = Number.NaN;
    for (const date of plannedBetween(chore, dayToDate(stretch.turnsFrom), dayToDate(last))) {
        const index = blockOf(stretch.terms, date);
        if (index !== block) blocks.push([]);
        block = index;
        blocks[blocks.length - 1]!.push(dayKey(date));
    }

    const calledOff = new Map((chore.skips ?? []).map((skip) => [skip.day, skip.enteredOn]));
    const waiting = calledOff.size > 0 ? waitingAt(chore, stretch) : [];
    const days = new Map<Day, Turn>();
    const movedTo = new Map<Day, Day>();
    let turn = Math.max(0, stretch.startsWith ? people.indexOf(stretch.startsWith) : 0) - 1;
    for (const due of blocks) {
        const begins = due[0]!;
        const place = waiting.findIndex(({ after }) => after < begins);
        const [waited] = place < 0 ? [] : waiting.splice(place, 1);
        if (waited) movedTo.set(waited.from, begins);
        else turn += 1;
        const holder = waited?.holder ?? people[turn % people.length]!;
        const each: Turn = { holder, begins, waited: Boolean(waited), next: people[(turn + 1) % people.length]! };
        for (const one of due) days.set(one, each);
        if (calledOff.size > 0 && due.every((one) => calledOff.has(one))) {
            const after = [due[due.length - 1]!, ...due.map((one) => calledOff.get(one)!)].sort().pop()!;
            waiting.push({ holder, from: begins, after });
        }
    }
    const turns = { through: last < day ? day : last, days, waiting, movedTo };
    kept.since.set(stretch.turnsFrom, turns);
    return turns;
}

/** The turns still waiting when a chore's turns begin again: those of anyone who is still on it. */
function waitingAt(chore: Scheduled, stretch: Stretch): Waiting[] {
    const stretches = stretchesOf(chore.versions);
    const index = stretches.findIndex((each) => each.turnsFrom === stretch.turnsFrom);
    const before = stretches[index - 1];
    // The day before the first of these is the last of the others, so theirs are worked out to their end.
    const waiting = before ? (turnsAround(chore, addDays(stretches[index]!.from, -1))?.waiting ?? []) : [];
    return waiting.filter(({ holder }) => stretch.terms.assigneeIds.includes(holder));
}

/** Whose turn a day is, whoever is away: nobody's when the chore has no turns. A day called off has one too. */
export const turnOn = (chore: Scheduled, day: Day): string | null => turnsAround(chore, day)?.days.get(day)?.holder ?? null;

/**
 * Whose turn would begin a chore's turns again on a day it falls due, in their order. A turn that waits is not one of
 * them: it comes along by itself.
 */
export function turnInOrder(chore: Scheduled, day: Day, from: Day): string | null {
    const turn = turnsAround(chore, day)?.days.get(day);
    return turn ? (turn.waited && turn.begins >= from ? turn.next : turn.holder) : null;
}

/** Whose turn comes after the one a day is in, in their order. */
export const turnAfter = (chore: Scheduled, day: Day): string | null => turnsAround(chore, day)?.days.get(day)?.next ?? null;

export interface MovedTurn {
    holder: string;
    /** The first day of the turn they have instead; `null` when the chore does not come round to them again. */
    to: Day | null;
}

/** How far ahead the turn that someone waits for is looked for. */
const WAITS_AT_MOST_DAYS = 3 * 366;

/** What calling off a day did to the turns: nothing when the chore has none, or when part of its week or month is still to be done. */
export function movedTurn(chore: Scheduled, day: Day): MovedTurn | null {
    if (!isSkipped(chore, day)) return null;
    const { turnsFrom } = stretchOn(chore.versions, day);
    const next = stretchesOf(chore.versions).find((later) => later.from > day && later.turnsFrom !== turnsFrom);
    // Asked about the end of the longest turn there is, so that the whole of this one is in.
    const ends = addDays(day, LONGEST_TURN_DAYS);
    const turns = turnsAround(chore, next && next.from <= ends ? addDays(next.from, -1) : ends);
    const turn = turns?.days.get(day);
    if (!turns || !turn) return null;
    const { holder, begins } = turn;
    const soon = turns.movedTo.get(begins);
    if (soon) return { holder, to: soon };
    if (!turns.waiting.some(({ from }) => from === begins)) return null;
    for (const date of plannedBetween(chore, dayToDate(addDays(day, 1)), dayToDate(addDays(day, WAITS_AT_MOST_DAYS)))) {
        const to = turnsAround(chore, dayKey(date))?.movedTo.get(begins);
        if (to) return { holder, to };
    }
    return { holder, to: null };
}

/** Someone's time off from a chore on a day. */
export const timeOffOn = (chore: Pick<Scheduled, 'timeOff'>, memberId: string, day: Day): ChoreTimeOff | undefined =>
    chore.timeOff?.find((off) => off.memberId === memberId && isDayOff(off, day));

/** The order one person's time off from a chore is looked at in: one made for the chore itself, then the latest made. */
export const inOrder = (timeOff: readonly ChoreTimeOff[]): ChoreTimeOff[] =>
    [...timeOff].sort((left, right) => Number(left.everyChore) - Number(right.everyChore) || (right.createdAt ?? '~').localeCompare(left.createdAt ?? '~') || left.id.localeCompare(right.id));

/** Who does a day that was someone's: nobody when it is skipped, or when there is no one to do it. */
interface Cover {
    by: string | null;
    /** The time off that asks for someone when there is no one. */
    unfilled: ChoreTimeOff | null;
}

function coverFor(chore: Scheduled, terms: ChoreTerms, day: Day, holder: string, off: ChoreTimeOff, asked: readonly string[] = [holder]): Cover {
    const settled = off.days[day];
    if (settled !== undefined) return { by: settled, unfilled: null };
    const { cover } = off;
    const passesOn = cover.kind === 'rotation' || cover.kind === 'usual';
    if (passesOn && rotates(terms)) {
        const people = terms.assigneeIds;
        const place = people.indexOf(holder);
        for (let step = 1; step < people.length; step += 1) {
            const by = people[(place + step) % people.length]!;
            if (!timeOffOn(chore, by, day)) return { by, unfilled: null };
        }
        return { by: null, unfilled: off };
    }
    if (cover.kind === 'none' || cover.kind === 'rotation' || (cover.kind === 'usual' && !cover.memberId)) return { by: null, unfilled: null };
    const by = cover.memberId;
    // Whoever was named has left the family, or two people who are away name each other.
    if (!by || asked.includes(by)) return { by: null, unfilled: off };
    const away = timeOffOn(chore, by, day);
    if (!away) return { by, unfilled: null };
    const next = coverFor(chore, terms, day, holder, away, [...asked, by]);
    // Skipping it is how the stand-in's own time off goes, and not what this one asked for.
    return next.by || away.days[day] === null ? next : { by: null, unfilled: off };
}

interface Owed {
    /** Who was away, and who did their turns. */
    from: string;
    to: string;
    days: number;
    /** They did the whole of a week or a month, however many days it had. */
    whole: RotationType | null;
    /** The first day it can be given back. */
    since: Day;
}
const givenBack = new WeakMap<object, { through: Day; days: Map<Day, string> }>();
const FOREVER: Day = '9999-12-31';

/**
 * Who does a day to give a turn back, when someone does. Played forward from the first time off whose turns are owed,
 * so that the answer for one day is the same however few days are asked for.
 */
function givesBackOn(chore: Scheduled, day: Day): string | null {
    const owing = chore.timeOff?.filter((off) => off.owesFrom) ?? [];
    if (owing.length === 0) return null;
    const begins = owing.map((off) => off.firstDay).sort()[0]!;
    const ends = owing.map((off) => lastDayOff(off) ?? FOREVER).sort().pop()!;
    if (day <= begins) return null;
    const had = givenBack.get(chore);
    if (had && day <= had.through) return had.days.get(day) ?? null;

    const days = new Map<Day, string>();
    const last = addDays(day, TURNS_AHEAD_DAYS);
    let through = addDays(last, -LONGEST_TURN_DAYS);
    // From before the week or month it begins in, so that the whole of that one is seen.
    const earliest = addDays(begins, -LONGEST_TURN_DAYS);
    const { turnsFrom } = stretchOn(chore.versions, begins);
    let debts: Owed[] = [];
    let turn = null as { key: string; holder: string; terms: ChoreTerms; days: Day[] } | null;
    const play = () => {
        if (!turn) return;
        const { holder, terms, days: due } = turn;
        let place = 0;
        for (const debt of [...debts]) {
            if (debt.to !== holder || place >= due.length) continue;
            const whole = debt.whole === terms.rotationType;
            if (whole && place > 0) continue;
            const given = due.slice(place, whole ? undefined : place + debt.days);
            if (given.some((each) => each < debt.since || timeOffOn(chore, debt.from, each))) continue;
            for (const each of given) days.set(each, debt.from);
            place += given.length;
            debt.days -= given.length;
            if (whole || debt.days <= 0) debts = debts.filter((other) => other !== debt);
        }
        const taken = new Map<string, { days: number; since: Day }>();
        for (const each of due.slice(place)) {
            const off = timeOffOn(chore, holder, each);
            if (!off?.owesFrom) continue;
            const { by } = coverFor(chore, terms, each, holder, off);
            if (by && by !== holder && terms.assigneeIds.includes(by)) taken.set(by, { days: (taken.get(by)?.days ?? 0) + 1, since: off.owesFrom });
        }
        for (const [to, { days: count, since }] of Array.from(taken)) debts.push({ from: holder, to, days: count, whole: count === due.length ? terms.rotationType : null, since });
    };
    for (const date of occurrencesBetween(chore, dayToDate(turnsFrom > earliest ? turnsFrom : earliest), dayToDate(last))) {
        const due = dayKey(date);
        const stretch = stretchOn(chore.versions, due);
        const holder = turnOn(chore, due);
        const key = holder ? `${stretch.turnsFrom}:${blockOf(stretch.terms, date)}` : '';
        if (turn?.key !== key) {
            play();
            // Whoever has left the chore owes nothing on it, and is owed nothing.
            debts = debts.filter((debt) => stretch.terms.assigneeIds.includes(debt.from) && stretch.terms.assigneeIds.includes(debt.to));
            turn = holder ? { key, holder, terms: stretch.terms, days: [] } : null;
            if (due > ends && debts.length === 0) {
                through = FOREVER;
                turn = null;
                break;
            }
        }
        turn?.days.push(due);
    }
    play();
    givenBack.set(chore, { through, days });
    return days.get(day) ?? null;
}

/** Anyone who does days of a chore for those on it who are away, named by them or not on it themselves, from a day on. */
export function standInsFor(chore: Scheduled, from: Day): string[] {
    const people = (chore.timeOff ?? [])
        .filter((off) => hasDayOff(off, from, FOREVER) && stretchesOf(chore.versions).some((stretch) => stretch.terms.assigneeIds.includes(off.memberId)))
        .flatMap((off) => ['memberId' in off.cover ? off.cover.memberId : null, ...Object.values(off.days)]);
    return Array.from(new Set(people.filter((id): id is string => id !== null)));
}

export interface Assignment {
    /** Whom the day falls to. */
    people: readonly string[];
    /** The time off that asks for someone to stand in when nobody is free to. */
    unfilled: ChoreTimeOff | null;
}

/** Whom a chore falls to on a day it is due, with everyone's time off. */
export function assignmentOn(chore: Scheduled, day: Day): Assignment {
    const terms = termsOn(chore, day);
    const holder = rotates(terms) ? turnOn(chore, day) : terms.assigneeIds.length === 1 && !terms.isUpForGrabs ? terms.assigneeIds[0]! : null;
    if (!chore.timeOff?.length) return { people: rotates(terms) ? (holder ? [holder] : []) : terms.assigneeIds, unfilled: null };
    if (rotates(terms) && !holder) return { people: [], unfilled: null };
    if (!holder) {
        // Offered to several, or each does it for themselves: whoever is away has no part in it, unless they had done theirs.
        const isHere = (id: string) => {
            const off = timeOffOn(chore, id, day);
            return !off || off.days[day] === id;
        };
        return { people: terms.assigneeIds.filter(isHere), unfilled: null };
    }
    const giver = rotates(terms) ? givesBackOn(chore, day) : null;
    if (giver) return { people: [giver], unfilled: null };
    const off = timeOffOn(chore, holder, day);
    if (!off) return { people: [holder], unfilled: null };
    const { by, unfilled } = coverFor(chore, terms, day, holder, off);
    return { people: by ? [by] : [], unfilled };
}
