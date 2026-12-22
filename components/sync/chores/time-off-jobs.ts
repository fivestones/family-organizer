import {
    addDays,
    assignmentOn,
    choreOn,
    dayKey,
    dayToDate,
    daysFor,
    isDayOff,
    lastDayOff,
    occurrencesBetween,
    repeats,
    rotates,
    sortRoutines,
    termsOn,
    TWELVE_WEEKS,
    type Chore,
    type ChoreOnDay,
    type Day,
    type Routine,
    type TimeOff,
    type TimeOffCover,
    type TimeOffJob,
} from '@/lib/data';

// What the time-off dialog lists, sends and shows: someone's jobs in the days off, in the groups that are covered alike,
// and what covering them does to each day.

export type JobGroup = 'rotation' | 'only' | 'own' | 'routine' | 'one-off';

export interface JobLine {
    /** The chore's id, or the routine's for one that stands for its steps. */
    id: string;
    group: JobGroup;
    title: string;
    chores: readonly ChoreOnDay[];
    /** Those with a day that is theirs alone, which someone else can be asked to do. */
    coverable: readonly ChoreOnDay[];
}

const isShared = (chore: ChoreOnDay) => chore.isUpForGrabs || (chore.assigneeIds.length > 1 && !rotates(chore));

/** The dates of a time off, as they are being entered. */
export type EnteredDates = Pick<TimeOff, 'firstDay' | 'returnDay' | 'repeatWeeks' | 'daysHere' | 'lastDay' | 'fromAfternoon'>;

/**
 * The jobs someone would have on the days off if they were here. `chores` leave out the time off being changed. One that
 * repeats and began some time ago is asked about `from` a later day than its first, so that jobs long over are not in it.
 */
export function jobsDuring(chores: readonly Chore[], routines: readonly Routine[], memberId: string, dates: EnteredDates, morning: ReadonlySet<string>, from: Day = dates.firstDay): JobLine[] {
    const lines = new Map<string, JobLine>();
    const inOrder = sortRoutines(routines);
    for (const chore of chores) {
        const off = { ...dates, aDayLater: dates.fromAfternoon && morning.has(chore.id) };
        const ahead = addDays(from, TWELVE_WEEKS);
        const last = lastDayOff(off);
        const day = daysFor(chore, memberId, dayToDate(from), dayToDate(last && (last < ahead || !dates.repeatWeeks) ? last : ahead))
            .map(dayKey)
            .find((each) => isDayOff(off, each));
        if (!day) continue;
        const onDay = choreOn(chore, day);
        const shared = isShared(onDay);
        // A step that takes turns is someone else's to do that day, so it is listed with the rotations.
        const routine = rotates(onDay) ? undefined : inOrder.find((each) => each.choreIds.includes(chore.id));
        const id = routine?.id ?? chore.id;
        const line = lines.get(id);
        lines.set(id, {
            id,
            group: routine ? 'routine' : rotates(onDay) ? 'rotation' : !repeats(onDay) ? 'one-off' : shared ? 'own' : 'only',
            title: routine?.name || chore.title,
            chores: [...(line?.chores ?? []), onDay],
            coverable: [...(line?.coverable ?? []), ...(shared ? [] : [onDay])],
        });
    }
    return Array.from(lines.values());
}

export interface Choices {
    /** The chores left out. With none, the time off is from everything, chores added later too. */
    left: ReadonlySet<string>;
    /** Who does the jobs only they do: `null` for nobody, `undefined` while it has not been chosen. */
    coverBy: string | null | undefined;
    /** Who takes their turns. */
    turns: TimeOffCover;
    /** Chores covered in a way of their own. */
    own: ReadonlyMap<string, TimeOffCover>;
}

export const isIncluded = (line: JobLine, { left }: Pick<Choices, 'left'>) => line.chores.some((chore) => !left.has(chore.id));

/** How a line is covered: in its own way, or the way its group is. */
export function coverOf(line: JobLine, { coverBy, turns, own }: Choices): TimeOffCover {
    const chosen = own.get(line.coverable[0]?.id ?? '');
    if (chosen && chosen.kind !== 'usual') return chosen;
    if (line.group === 'rotation') return turns;
    if (line.group === 'routine' || line.coverable.length === 0) return { kind: 'none' };
    return { kind: 'usual', memberId: coverBy ?? null };
}

/** Whether someone must still be chosen for a line, or nobody. */
export const needsCover = (line: JobLine, choices: Choices) => choices.coverBy === undefined && line.coverable.length > 0 && isIncluded(line, choices) && coverOf(line, choices).kind === 'usual';

/** What the choices come to for each chore. Of everything, only those covered otherwise than a chore added later would be. */
export function jobsOf(lines: readonly JobLine[], choices: Choices): TimeOffJob[] {
    const coverBy = choices.coverBy ?? null;
    return lines.flatMap((line) => {
        const cover = coverOf(line, choices);
        const goesWithout =
            cover.kind === 'usual' ||
            cover.kind === (line.group === 'rotation' ? 'rotation' : coverBy ? 'person' : 'none') && (cover.kind !== 'person' || cover.memberId === coverBy);
        return line.chores
            .filter((chore) => !choices.left.has(chore.id))
            .flatMap((chore): TimeOffJob[] => {
                const alone = line.coverable.includes(chore);
                if (choices.left.size === 0 && (goesWithout || !alone)) return [];
                return [{ choreId: chore.id, cover: alone ? cover : { kind: 'none' } }];
            });
    });
}

const sameCover = (left: TimeOffCover, right: TimeOffCover) => left.kind === right.kind && ('memberId' in left ? left.memberId : null) === ('memberId' in right ? right.memberId : null);

/**
 * The choices a time off was saved with. `lines` are the jobs in its days. A cover that all of their turns share is the
 * choice for the turns, so that changing it changes them all, and only the others are a chore's own.
 */
export function choicesOf(saved: TimeOff, chores: readonly Pick<Chore, 'id'>[], lines: readonly JobLine[]): Choices {
    const said = new Map(saved.jobs.map((job) => [job.choreId, job.cover]));
    const inTurn: TimeOffCover = { kind: 'rotation' };
    const rotations = lines.filter((line) => line.group === 'rotation' && (saved.everyChore || said.has(line.id))).map((line) => line.id);
    const [shared = inTurn] = rotations.map((id) => said.get(id) ?? inTurn);
    const turns = rotations.every((id) => sameCover(said.get(id) ?? inTurn, shared)) ? shared : inTurn;
    return {
        left: new Set(saved.everyChore ? [] : chores.map((chore) => chore.id).filter((id) => !said.has(id))),
        coverBy: saved.coverBy,
        turns,
        own: new Map(Array.from(said).filter(([id, cover]) => cover.kind !== 'usual' && !(rotations.includes(id) && sameCover(cover, turns)))),
    };
}

export interface MovedDay {
    day: Day;
    /** Jobs that go to someone else, or come back. */
    moved: Array<{ id: string; title: string; before: readonly string[]; after: readonly string[] }>;
    /** Jobs nobody has to do: a routine's steps are counted under its name. */
    skipped: Array<{ id: string; title: string; steps: number }>;
    /** Jobs someone was to do, with no one free. */
    unfilled: Array<{ id: string; title: string }>;
}

const same = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((id) => right.includes(id));

/** What differs between the chores as they are and as a time off would leave them, day by day. `next` holds the same chores in the same order. */
export function movedDays(chores: readonly Chore[], next: readonly Chore[], routines: readonly Routine[], from: Day, to: Day): MovedDay[] {
    const days = new Map<Day, MovedDay>();
    const inOrder = sortRoutines(routines);
    chores.forEach((chore, index) => {
        const changed = next[index]!;
        if (changed === chore) return;
        const routine = inOrder.find((each) => each.choreIds.includes(chore.id));
        for (const date of occurrencesBetween(chore, dayToDate(from), dayToDate(to))) {
            const day = dayKey(date);
            if (termsOn(chore, day).isUpForGrabs) continue;
            const before = assignmentOn(chore, day).people;
            const { people: after, unfilled } = assignmentOn(changed, day);
            if (same(before, after) && !unfilled) continue;
            const entry = days.get(day) ?? { day, moved: [], skipped: [], unfilled: [] };
            days.set(day, entry);
            if (unfilled) entry.unfilled.push({ id: chore.id, title: chore.title });
            else if (after.some((id) => !before.includes(id))) entry.moved.push({ id: chore.id, title: chore.title, before, after });
            else {
                const step = routine && entry.skipped.find((each) => each.id === routine.id);
                if (step) step.steps += 1;
                else entry.skipped.push(routine ? { id: routine.id, title: routine.name, steps: 1 } : { id: chore.id, title: chore.title, steps: 0 });
            }
        }
    });
    return Array.from(days.values()).sort((left, right) => (left.day < right.day ? -1 : 1));
}

/** How much more or less weight each person has to do, in the days between two, both included. Nobody whose share is the same. */
export function weightMoved(chores: readonly Chore[], next: readonly Chore[], from: Day, to: Day): Map<string, number> {
    const moved = new Map<string, number>();
    const add = (id: string, weight: number) => moved.set(id, (moved.get(id) ?? 0) + weight);
    chores.forEach((chore, index) => {
        if (next[index] === chore) return;
        for (const date of occurrencesBetween(chore, dayToDate(from), dayToDate(to))) {
            const day = dayKey(date);
            const { weight, isUpForGrabs, rewardType } = termsOn(chore, day);
            if (isUpForGrabs || rewardType === 'fixed' || !weight) continue;
            for (const id of assignmentOn(chore, day).people) add(id, -weight);
            for (const id of assignmentOn(next[index]!, day).people) add(id, weight);
        }
    });
    return new Map(Array.from(moved).filter(([, weight]) => Math.abs(weight) > 1e-9));
}
