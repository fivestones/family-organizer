'use client';

import React, { useMemo, useState } from 'react';
import { CalendarMinus } from 'lucide-react';
import type { SharedScheduleSettings } from '@family-organizer/shared-core';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import {
    addDays,
    assignedDuring,
    cancelTimeOff,
    dayName,
    doneWhileOff,
    formatDay,
    hasDayOff,
    isDayOff,
    lastDayOff,
    morningChores,
    overlaps,
    saveTimeOff,
    settledPeriodsMoved,
    useChoreCompletionsBetween,
    useChores,
    useFamilyMembers,
    usePaidPeriodsFrom,
    useRoutines,
    useTimeOff,
    withoutTimeOff,
    withTimeOff,
    type Chore,
    type Day,
    type FamilyMember,
    type Routine,
    type TimeOff as SavedTimeOff,
    type TimeOffChange,
    type TimeOffCover,
} from '@/lib/data';
import { cn } from '@/lib/utils';
import { useFamilyDay } from '../useFamilyDay';
import { useIsParent } from '../session';
import { sameTitleLines } from './same-title';
import { choicesOf, coverOf, isIncluded, jobsDuring, jobsOf, movedDays, needsCover, weightMoved, type Choices, type JobGroup, type JobLine, type MovedDay } from './time-off-jobs';
import { daysOffText, everyWeeks } from './time-off-text';
import TimeOffDates, { datesOf, enteredAs, problemWith, sameDays, type DatesDraft } from './TimeOffDates';

// Someone is away: the days, once or every so many weeks, which of their jobs, and who does each of them
// (docs/chore-walkthroughs/large-families/implementation-plan.md, "6. Time off that covers only the days off" and
// "7. Repeating time off").

interface Opening {
    /** Someone's own, from their page in Settings. */
    memberId?: string;
    /** From one chore, which starts as the only one chosen. */
    choreId?: string;
    /** The first day off to start from. */
    day?: Day;
    /** One already entered, to change. */
    timeOffId?: string;
}

/** The button that opens it. For parents. */
export default function TimeOff(props: Opening) {
    const [open, setOpen] = useState(false);
    if (!useIsParent()) return null;
    return (
        <>
            <Button type="button" variant="outline" onClick={() => setOpen(true)}>
                <CalendarMinus className="mr-2 h-4 w-4" />
                Time off
            </Button>
            <TimeOffDialog {...props} open={open} onOpenChange={setOpen} />
        </>
    );
}

export function TimeOffDialog({ open, onOpenChange, ...opening }: Opening & { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Time off</DialogTitle>
                    <DialogDescription>Only the days off change. Every other turn stays where it is.</DialogDescription>
                </DialogHeader>
                {open ? <LoadTimeOff {...opening} close={() => onOpenChange(false)} /> : null}
            </DialogContent>
        </Dialog>
    );
}

function LoadTimeOff({ close, ...opening }: Opening & { close: () => void }) {
    const chores = useChores();
    const routines = useRoutines();
    const saved = useTimeOff();
    const family = useFamilyMembers();
    const day = useFamilyDay();
    if ([chores, routines, saved, family, day].some((read) => read.isLoading)) return <p className="text-sm text-muted-foreground">Loading…</p>;
    return <Editor opening={opening} chores={chores.data} routines={routines.data} saved={saved.data} family={family.data} today={day.today} schedule={day.schedule} close={close} />;
}

const short = (day: Day, today: Day) => dayName(day, 'short', { today });
const monthDay = (day: Day) => formatDay(day, { month: 'short', day: 'numeric' });

/** Someone else is to do it. */
const isPassedOn = (cover: TimeOffCover) => cover.kind === 'rotation' || (cover.kind !== 'none' && cover.memberId !== null);

const selectClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Draft extends Choices, DatesDraft {
    id: string | undefined;
    owesTurns: boolean;
    coverPast: boolean;
    takeBack: ReadonlySet<string>;
}

interface EditorProps {
    opening: Opening;
    chores: Chore[];
    routines: Routine[];
    saved: SavedTimeOff[];
    family: FamilyMember[];
    today: Day;
    schedule: SharedScheduleSettings;
    close: () => void;
}

/** What is about to go: all of a time off, or the days of one that repeats from today on. */
type Ending = 'stop' | 'all';

function Editor({ opening, chores, routines, saved, family, today, schedule, close }: EditorProps) {
    const morning = useMemo(() => morningChores(chores, schedule), [chores, schedule]);
    /** The jobs of one that repeats are those from today on, since one can run for years. */
    const jobsFrom = (dates: Pick<SavedTimeOff, 'firstDay' | 'repeatWeeks'>) => (dates.repeatWeeks && dates.firstDay < today ? today : dates.firstDay);
    const draftOf = (entry: SavedTimeOff | undefined, memberId: string): Draft => {
        const rest = { coverPast: false, takeBack: new Set<string>() };
        if (entry) return { ...choicesOf(entry, chores, jobsDuring(withoutTimeOff(chores, entry.id), routines, memberId, entry, morning, jobsFrom(entry))), ...rest, ...enteredAs(entry), id: entry.id, owesTurns: entry.owesFrom !== null };
        const chosen = chores.find((chore) => chore.id === opening.choreId);
        const one = chosen && assignedDuring(chosen).includes(memberId);
        const first = opening.day ?? today;
        const left = new Set(one ? chores.map((chore) => chore.id).filter((id) => id !== chosen.id) : []);
        return { ...rest, ...enteredAs({ firstDay: first, returnDay: addDays(first, 1), repeatWeeks: null, daysHere: [], lastDay: null, fromAfternoon: false }), id: undefined, left, coverBy: undefined, turns: { kind: 'rotation' }, own: new Map(), owesTurns: false };
    };
    const opened = saved.find((entry) => entry.id === opening.timeOffId);
    const theirs = chores.find((chore) => chore.id === opening.choreId);
    const assigned = theirs ? assignedDuring(theirs) : [];
    const people = opening.memberId ? family.filter((member) => member.id === opening.memberId) : assigned.length > 0 ? family.filter((member) => assigned.includes(member.id)) : family;

    const [memberId, setMemberId] = useState(opened?.memberId ?? people[0]?.id ?? '');
    const [entered, setDraft] = useState(() => draftOf(opened, memberId));
    const [ending, setEnding] = useState<Ending | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const change = (part: Partial<Draft>) => {
        setDraft((current) => ({ ...current, ...part }));
        setError('');
    };

    // What only they do is skipped when they are away again and again, until someone is chosen for it.
    const draft = useMemo<Draft>(() => (entered.repeatWeeks && entered.coverBy === undefined ? { ...entered, coverBy: null } : entered), [entered]);
    const nameOf = (id: string) => family.find((member) => member.id === id)?.name || 'someone';
    const name = nameOf(memberId);
    const dates = useMemo(() => datesOf(draft), [draft]);
    const { firstDay, returnDay } = dates;
    const problem = problemWith(draft, name, today);
    const valid = problem === null;
    const previous = saved.find((entry) => entry.id === draft.id);
    const entries = saved.filter((entry) => entry.memberId === memberId).reverse();

    // The jobs they would have on these days, as though this time off were not there.
    const without = useMemo(() => (draft.id ? withoutTimeOff(chores, draft.id) : chores), [chores, draft.id]);
    const listed = jobsFrom(dates);
    const lines = useMemo(() => (valid ? jobsDuring(without, routines, memberId, dates, morning, listed) : []), [valid, without, routines, memberId, dates, morning, listed]);
    const alike = useMemo(() => sameTitleLines(chores, new Map(family.map((member) => [member.id, member.name])), today), [chores, family, today]);

    // The days that are shown: all of them, or for one that repeats, the first time round and any already over.
    const from = previous && previous.firstDay < firstDay ? previous.firstDay : firstDay;
    const until = previous && previous.returnDay > returnDay ? previous.returnDay : returnDay;
    const cycle = Math.max(dates.repeatWeeks ?? 0, previous?.repeatWeeks ?? 0) * 7;
    const shownTo = cycle > 0 ? addDays(from > today ? from : today, cycle - 1) : addDays(until, -1);
    // A day ahead can have been done early.
    const marks = useChoreCompletionsBetween(valid ? from : today, valid ? (cycle > 0 ? addDays(shownTo, 366) : until) : today);
    const paid = usePaidPeriodsFrom(valid ? from : today);

    const everyChore = draft.left.size === 0;
    const jobs = useMemo(() => {
        // A job of one that repeats can be over, and not listed: it keeps the cover its days had.
        const isListed = new Set(lines.flatMap((line) => line.chores.map((chore) => chore.id)));
        const over = previous?.repeatWeeks ? previous.jobs.filter((job) => !isListed.has(job.choreId) && !draft.left.has(job.choreId)) : [];
        return [...jobsOf(lines, draft), ...over];
    }, [lines, draft, previous]);
    const proposal = useMemo<TimeOffChange>(
        () => ({
            ...(draft.id && { id: draft.id }),
            memberId,
            ...dates,
            everyChore,
            coverBy: draft.coverBy ?? null,
            owesTurns: draft.owesTurns,
            coverPast: draft.coverPast,
            takeBack: Array.from(draft.takeBack),
            jobs,
        }),
        [draft, memberId, dates, everyChore, jobs]
    );
    const next = useMemo(() => {
        if (ending && draft.id) return ending === 'all' ? without : withoutTimeOff(chores, draft.id, today);
        return valid ? withTimeOff(chores, proposal, { today, completions: marks.data, morning }) : chores;
    }, [valid, ending, draft.id, without, chores, proposal, today, marks.data, morning]);
    // Turns given back come after the days off.
    const through = draft.owesTurns ? addDays(shownTo, 62) : shownTo;
    const days = useMemo(() => (valid ? movedDays(chores, next, routines, from, through) : []), [valid, chores, next, routines, from, through]);
    const weights = useMemo(() => (valid ? weightMoved(chores, next, from, through) : new Map<string, number>()), [valid, chores, next, from, through]);
    const corrected = useMemo(() => {
        const moved = chores.flatMap((chore, index) => (next[index] === chore ? [] : settledPeriodsMoved(chore, next[index]!, paid.data, marks.data)));
        return Array.from(new Map(moved.map((period) => [`${period.memberId}:${period.periodStart}`, period])).values());
    }, [chores, next, paid.data, marks.data]);

    const done = useMemo(() => {
        const all = valid && !ending ? doneWhileOff(chores, proposal, { completions: marks.data, morning }) : [];
        // Of one that has been repeating, only those not asked about before.
        return previous?.repeatWeeks ? all.filter((each) => !isDayOff({ ...previous, aDayLater: previous.fromAfternoon && morning.has(each.choreId) }, each.dateDue)) : all;
    }, [valid, ending, chores, proposal, marks.data, morning, previous]);
    const included = lines.filter((line) => isIncluded(line, draft));
    const waiting = included.some((line) => needsCover(line, draft));
    const passesTurns = included.some((line) => line.group === 'rotation' && coverOf(line, draft).kind !== 'none');
    // Someone away for one stretch of it can still stand in for the rest of one that repeats.
    const isAwayToo = (entry: SavedTimeOff) => (dates.repeatWeeks ? entry.repeatWeeks !== null && overlaps(entry, dates, listed) : hasDayOff(entry, firstDay, addDays(returnDay, -1)));
    const standIns = family.filter((member) => member.id !== memberId && !(valid && saved.some((entry) => entry.id !== draft.id && entry.memberId === member.id && entry.everyChore && isAwayToo(entry))));
    const last = previous ? lastDayOff(previous) : null;
    /** It has been repeating, and would go on. */
    const canStop = Boolean(previous?.repeatWeeks) && previous!.firstDay < today && (last === null || last >= today);

    /** Its weeks are being moved, and some of them are over. */
    const movesPast = canStop && valid && !ending && !sameDays(previous!, dates);

    if (!memberId) return <p className="text-sm">Assign someone to this chore first.</p>;

    const save = async () => {
        setBusy(true);
        try {
            if (ending && draft.id) await cancelTimeOff(draft.id, ending === 'stop' ? today : undefined);
            else await saveTimeOff(proposal, today);
            close();
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'It could not be saved.');
            setBusy(false);
        }
    };
    const choose = (id: string) => {
        setMemberId(id);
        setDraft(draftOf(undefined, id));
        setEnding(null);
        setError('');
    };
    const load = (id: string) => {
        setDraft(draftOf(saved.find((entry) => entry.id === id), memberId));
        setEnding(null);
        setError('');
    };

    return (
        <div className="space-y-5 text-sm">
            <div className={cn('grid gap-3', entries.length > 0 && 'sm:grid-cols-2')}>
                <div className="space-y-1.5">
                    <Label htmlFor="time-off-person">Who is away</Label>
                    <select id="time-off-person" className={selectClass} value={memberId} disabled={Boolean(opened) || people.length < 2} onChange={(event) => choose(event.target.value)}>
                        {(opened ? family : people).map((member) => (
                            <option key={member.id} value={member.id}>
                                {member.name}
                            </option>
                        ))}
                    </select>
                </div>
                {entries.length > 0 ? (
                    <div className="space-y-1.5">
                        <Label htmlFor="time-off-entry">Entered already</Label>
                        <select id="time-off-entry" className={selectClass} value={draft.id ?? ''} onChange={(event) => load(event.target.value)}>
                            <option value="">New time off</option>
                            {entries.map((entry) => (
                                <option key={entry.id} value={entry.id}>
                                    {daysOffText(entry, today)}
                                </option>
                            ))}
                        </select>
                    </div>
                ) : null}
            </div>

            <TimeOffDates draft={draft} change={change} name={name} disabled={ending !== null} />
            {movesPast ? (
                <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
                    The days before today change too. To change only what is ahead, choose Remove…, stop this one from today, and add a new one.
                </p>
            ) : null}

            {ending ? (
                canStop ? (
                    <RadioGroup value={ending} onValueChange={(value) => setEnding(value as Ending)} aria-label="What to remove" className="gap-3 rounded-lg border p-3">
                        {(
                            [
                                ['stop', 'Stop from today', 'The days before today stay as they were.'],
                                ['all', 'Remove all of it', `Every day goes back to ${name}, the days before today too.`],
                            ] as const
                        ).map(([value, label, note]) => (
                            <div key={value} className="flex items-start gap-2.5">
                                <RadioGroupItem id={`time-off-${value}`} value={value} className="mt-0.5" />
                                <div>
                                    <Label htmlFor={`time-off-${value}`}>{label}</Label>
                                    <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
                                </div>
                            </div>
                        ))}
                    </RadioGroup>
                ) : null
            ) : problem ? (
                <p role="status" className="rounded-lg bg-muted px-3 py-2">
                    {problem}
                </p>
            ) : (
                <Jobs lines={lines} draft={draft} change={change} name={name} standIns={standIns} nameOf={nameOf} alike={alike} chores={chores} />
            )}

            {valid && !ending && passesTurns ? (
                <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
                    <div>
                        <Label htmlFor="time-off-owes">{name} gives the turns back</Label>
                        <p className="mt-1 text-xs text-muted-foreground">Afterward, {name} does the next turns of whoever covered.</p>
                    </div>
                    <Switch id="time-off-owes" checked={draft.owesTurns} onCheckedChange={(owesTurns) => change({ owesTurns })} />
                </div>
            ) : null}

            {valid && !ending ? (
                <Finished
                    done={done.map((each) => ({ id: each.id, day: each.dateDue, title: chores.find((chore) => chore.id === each.choreId)?.title ?? '' }))}
                    draft={draft}
                    change={change}
                    name={name}
                    today={today}
                    covered={included.some((line) => isPassedOn(coverOf(line, draft)))}
                />
            ) : null}

            {valid ? (
                <Preview
                    days={days}
                    weights={weights}
                    corrected={corrected}
                    name={name}
                    nameOf={nameOf}
                    today={today}
                    again={!ending && dates.repeatWeeks && (!dates.lastDay || dates.lastDay > shownTo) ? `After that, the same ${everyWeeks(dates.repeatWeeks)}.` : null}
                />
            ) : null}

            {error ? (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
                {waiting && valid && !ending ? <p className="mr-auto text-amber-800">Choose who covers what only {name} does.</p> : null}
                {ending ? (
                    <>
                        <Button type="button" variant="outline" onClick={() => setEnding(null)}>
                            Keep it
                        </Button>
                        <Button type="button" variant="destructive" disabled={busy} onClick={save}>
                            {ending === 'stop' ? 'Stop from today' : 'Remove time off'}
                        </Button>
                    </>
                ) : (
                    <>
                        {draft.id ? (
                            <Button type="button" variant="outline" onClick={() => setEnding(canStop ? 'stop' : 'all')}>
                                Remove…
                            </Button>
                        ) : null}
                        <Button type="button" disabled={busy || !valid || waiting || marks.isLoading || (!everyChore && included.length === 0)} onClick={save}>
                            Save time off
                        </Button>
                    </>
                )}
            </div>
        </div>
    );
}

/** The value of a cover in a list to choose from. */
const valueOf = (cover: TimeOffCover) => (cover.kind === 'person' ? `person:${cover.memberId ?? ''}` : cover.kind);
const coverFrom = (value: string): TimeOffCover => (value.startsWith('person:') ? { kind: 'person', memberId: value.slice(7) } : value === 'rotation' ? { kind: 'rotation' } : { kind: 'none' });

interface CoverSelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> {
    value: string;
    onChoose: (value: string) => void;
    standIns: readonly FamilyMember[];
    nameOf: (id: string) => string;
    inTurn?: boolean;
    children?: React.ReactNode;
}

function CoverSelect({ value, onChoose, standIns, nameOf, inTurn, children, ...rest }: CoverSelectProps) {
    const chosen = value.startsWith('person:') ? value.slice(7) : '';
    return (
        <select {...rest} value={value} onChange={(event) => onChoose(event.target.value)}>
            {children}
            {inTurn ? <option value="rotation">Next in the rotation</option> : null}
            {/* One chosen before they went away themselves is still shown. */}
            {chosen && !standIns.some((member) => member.id === chosen) ? <option value={value}>{nameOf(chosen)} (away)</option> : null}
            {standIns.map((member) => (
                <option key={member.id} value={`person:${member.id}`}>
                    {member.name}
                </option>
            ))}
            <option value="none">Nobody, skip it</option>
        </select>
    );
}

interface JobsProps {
    lines: readonly JobLine[];
    draft: Draft;
    change: (part: Partial<Draft>) => void;
    name: string;
    standIns: readonly FamilyMember[];
    nameOf: (id: string) => string;
    alike: ReadonlyMap<string, string>;
    chores: readonly Chore[];
}

function Jobs({ lines, draft, change, name, standIns, nameOf, alike, chores }: JobsProps) {
    const everyChore = draft.left.size === 0;
    const groups: Array<{ group: JobGroup; title: string; note?: string }> = [
        { group: 'rotation', title: 'Rotations' },
        { group: 'only', title: `Only ${name}` },
        { group: 'one-off', title: 'One-offs in these dates' },
        { group: 'own', title: 'Their own jobs', note: 'Skipped. Everyone else still does theirs.' },
        { group: 'routine', title: 'Routines', note: 'Every step is skipped.' },
    ];
    // Who does what only they do is asked once, at the first group it is about.
    const asks = groups.find(({ group }) => (group === 'only' || group === 'one-off') && lines.some((line) => line.group === group && line.coverable.length > 0))?.group;
    const picker = { standIns, nameOf };

    const include = (line: JobLine, on: boolean) => {
        const left = new Set(draft.left);
        for (const { id } of line.chores) if (on) left.delete(id);
            else left.add(id);
        change({ left });
    };
    const cover = (line: JobLine, value: string) => {
        const own = new Map(draft.own);
        for (const { id } of line.coverable) if (value === 'usual') own.delete(id);
            else own.set(id, coverFrom(value));
        change({ own });
    };

    return (
        <fieldset className="space-y-4 rounded-lg border p-3">
            <legend className="px-1 font-semibold">Jobs</legend>
            <label className="flex items-start gap-2.5">
                <Checkbox
                    className="mt-0.5"
                    checked={everyChore}
                    onCheckedChange={() => change({ left: new Set(everyChore ? chores.map((chore) => chore.id) : []) })}
                />
                <span>
                    <span className="font-medium">Select all</span>
                    <span className="block text-xs text-muted-foreground">Covers any job added for these days later too.</span>
                </span>
            </label>
            {lines.length === 0 ? <p className="text-muted-foreground">{name} has no jobs on these days.</p> : null}
            {groups.map(({ group, title, note }) => {
                const mine = lines.filter((line) => line.group === group);
                if (mine.length === 0) return null;
                return (
                    <section key={group} aria-label={title} className="space-y-2 border-t pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-semibold">{title}</h3>
                            {group === 'rotation' ? (
                                <CoverSelect {...picker} aria-label="Who takes the turns" className={cn(selectClass, 'sm:w-56')} inTurn value={valueOf(draft.turns)} onChoose={(value) => change({ turns: coverFrom(value) })} />
                            ) : group === asks ? (
                                <CoverSelect
                                    {...picker}
                                    aria-label={`Who covers what only ${name} does`}
                                    className={cn(selectClass, 'sm:w-56', draft.coverBy === undefined && 'border-amber-500')}
                                    value={draft.coverBy === undefined ? '' : draft.coverBy ? `person:${draft.coverBy}` : 'none'}
                                    onChoose={(value) => change({ coverBy: value.startsWith('person:') ? value.slice(7) : null })}
                                >
                                    <option value="" disabled>
                                        Choose who covers
                                    </option>
                                </CoverSelect>
                            ) : note ? (
                                <p className="text-xs text-muted-foreground">{note}</p>
                            ) : null}
                        </div>
                        <ul className="space-y-1.5">
                            {mine.map((line) => {
                                const on = isIncluded(line, draft);
                                const own = draft.own.get(line.coverable[0]?.id ?? '');
                                return (
                                    <li key={line.id} className="flex items-start justify-between gap-3">
                                        <label className={cn('flex min-w-0 items-start gap-2.5', !on && 'text-muted-foreground')}>
                                            <Checkbox className="mt-0.5" checked={on} onCheckedChange={(checked) => include(line, checked === true)} />
                                            <span className="min-w-0">
                                                {line.title}
                                                {group === 'routine' ? <span className="text-xs text-muted-foreground"> · {line.chores.length === 1 ? '1 step' : `${line.chores.length} steps`}</span> : null}
                                                {alike.get(line.id) ? <span className="block text-xs text-muted-foreground">{alike.get(line.id)}</span> : null}
                                            </span>
                                        </label>
                                        {on && line.coverable.length > 0 ? (
                                            <CoverSelect
                                                {...picker}
                                                aria-label={`Who covers ${line.title}`}
                                                className="h-7 max-w-[11rem] shrink-0 rounded-md border border-transparent bg-transparent px-1 text-xs text-muted-foreground hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                inTurn={group === 'rotation'}
                                                value={own ? valueOf(own) : group === 'routine' ? 'none' : 'usual'}
                                                onChoose={(value) => cover(line, value)}
                                            >
                                                {group === 'routine' ? null : <option value="usual">As above</option>}
                                            </CoverSelect>
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                );
            })}
        </fieldset>
    );
}

interface FinishedProps {
    done: ReadonlyArray<{ id: string; day: Day; title: string }>;
    draft: Draft;
    change: (part: Partial<Draft>) => void;
    name: string;
    today: Day;
    /** Someone else does at least one of the jobs. */
    covered: boolean;
}

/** What to do about days already over: work they did on them after all, and work nobody did. */
function Finished({ done, draft, change, name, today, covered }: FinishedProps) {
    const past = draft.firstDay < today && covered;
    if (done.length === 0 && !past) return null;
    return (
        <section aria-label="Days already over" className="space-y-3 rounded-lg border p-3">
            {done.length > 0 ? (
                <div className="space-y-1.5">
                    <h3 className="font-semibold">Keep {name}’s {done.length === 1 ? 'checkoff' : 'checkoffs'}?</h3>
                    <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                        {done.map(({ id, day, title }) => (
                            <li key={id}>
                                <label className="flex items-start gap-2.5">
                                    <Checkbox
                                        className="mt-0.5"
                                        checked={!draft.takeBack.has(id)}
                                        onCheckedChange={(checked) => {
                                            const takeBack = new Set(draft.takeBack);
                                            if (checked === true) takeBack.delete(id);
                                            else takeBack.add(id);
                                            change({ takeBack });
                                        }}
                                    />
                                    <span>
                                        {short(day, today)} · {title}
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
            {past ? (
                <label className="flex items-start gap-2.5">
                    <Checkbox className="mt-0.5" checked={draft.coverPast} onCheckedChange={(checked) => change({ coverPast: checked === true })} />
                    <span>
                        <span className="font-medium">Give the days before today to whoever covers</span>
                        <span className="block text-xs text-muted-foreground">Otherwise nobody owes what was not done on them.</span>
                    </span>
                </label>
            ) : null}
        </section>
    );
}

interface PreviewProps {
    days: readonly MovedDay[];
    weights: ReadonlyMap<string, number>;
    corrected: ReadonlyArray<{ memberId: string; periodStart: Day; periodEnd: Day }>;
    name: string;
    nameOf: (id: string) => string;
    today: Day;
    /** What follows the days shown, for one that repeats. */
    again: string | null;
}

function Preview({ days, weights, corrected, name, nameOf, today, again }: PreviewProps) {
    const names = (ids: readonly string[]) => ids.map(nameOf).join(', ') || 'Nobody';
    return (
        <section aria-label="What changes" className="space-y-3 rounded-lg bg-muted p-3">
            <h3 className="font-semibold">What changes</h3>
            {days.length === 0 ? <p>No one’s days change.</p> : null}
            <ul className="max-h-64 space-y-2.5 overflow-y-auto">
                {days.map(({ day, moved, skipped, unfilled }) => (
                    <li key={day}>
                        <h4 className="font-medium">{short(day, today)}</h4>
                        <ul className="mt-0.5 space-y-0.5">
                            {moved.map((job) => (
                                <li key={job.id}>
                                    {job.title} · {names(job.before)} → {names(job.after)}
                                </li>
                            ))}
                            {unfilled.map((job) => (
                                <li key={job.id} className="font-medium text-amber-800">
                                    {job.title} · no one is free
                                </li>
                            ))}
                            {skipped.length > 0 ? (
                                <li className="text-muted-foreground">Skipped: {skipped.map((job) => (job.steps > 0 ? `${job.title} (${job.steps === 1 ? '1 step' : `${job.steps} steps`})` : job.title)).join(', ')}</li>
                            ) : null}
                        </ul>
                    </li>
                ))}
            </ul>
            {again ? <p>{again}</p> : null}
            {weights.size > 0 ? (
                <div className="border-t pt-3">
                    <h4 className="font-medium">{again ? 'Pay on these days' : 'Pay'}</h4>
                    <p className="mt-0.5">
                        {Array.from(weights)
                            .sort(([, left], [, right]) => left - right)
                            .map(([id, weight]) => `${nameOf(id)} ${weight > 0 ? '+' : '−'}${Number(Math.abs(weight).toFixed(2))} weight`)
                            .join(' · ')}
                    </p>
                    <p className="text-xs text-muted-foreground">An allowance is shared over the weight a person has, so {name} still earns all of it by doing what is left.</p>
                </div>
            ) : null}
            {corrected.map((period) => (
                <p key={`${period.memberId}:${period.periodStart}`} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
                    <span className="font-medium">{nameOf(period.memberId)}</span> · {monthDay(period.periodStart)} to {monthDay(period.periodEnd)} is paid. A correction will be offered at payday.
                </p>
            ))}
        </section>
    );
}
