'use client';

import { useMemo, useState } from 'react';
import { CalendarMinus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    addDays,
    assignedDuring,
    assigneesOn,
    choreOn,
    dateToDay,
    dayToDate,
    formatDay,
    isDay,
    occurrencesBetween,
    saveTimeOff,
    useChores,
    useAllowanceBoard,
    assignedWeight,
    useChoreCompletionsBetween,
    useFamilyMembers,
    withTimeOff,
    type Chore,
    type FamilyMember,
} from '@/lib/data';
import { useFamilyDay } from '../useFamilyDay';
import { useIsParent } from '../session';
import { sameTitleLines } from './same-title';

type Props = { memberId?: string; choreId?: string; day?: string };

export default function TimeOff(props: Props) {
    const [open, setOpen] = useState(false);
    const parent = useIsParent();
    if (!parent) return null;
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <Button type="button" variant="outline" onClick={() => setOpen(true)}>
                <CalendarMinus className="mr-2 h-4 w-4" />
                Time off
            </Button>
            <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Time off</DialogTitle>
                    <DialogDescription>
                        Pass turns to the next available person. The rotation continues from whoever takes the turn, including the rest of a week or month.
                    </DialogDescription>
                </DialogHeader>
                {open && <LoadTimeOff {...props} close={() => setOpen(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function LoadTimeOff(props: Props & { close: () => void }) {
    const jobs = useChores();
    const family = useFamilyMembers();
    const day = useFamilyDay();
    if (jobs.isLoading || family.isLoading || day.isLoading) return <p>Loading assignments…</p>;
    const chosen = jobs.data.find((c) => c.id === props.choreId);
    const people = family.data.filter((m) => (props.memberId ? m.id === props.memberId : !chosen || assignedDuring(chosen).includes(m.id)));
    return <Editor {...props} day={props.day ?? day.today} people={people} family={family.data} chores={jobs.data} today={day.today} />;
}

const label = (day: string) => formatDay(day, { weekday: 'short', month: 'short', day: 'numeric' });

function Editor({
    choreId,
    people,
    family,
    chores,
    day,
    today,
    close,
}: {
    choreId?: string;
    people: FamilyMember[];
    family: FamilyMember[];
    chores: Chore[];
    day: string;
    today: string;
    close: () => void;
}) {
    const [member, setMember] = useState(people[0]?.id ?? '');
    const [group, setGroup] = useState('');
    const [first, setFirst] = useState(day);
    const [back, setBack] = useState(addDays(day, 1));
    const [ids, setIds] = useState<string[]>(choreId ? [choreId] : []);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const mine = chores.filter((c) => assignedDuring(c).includes(member));
    const alike = useMemo(() => sameTitleLines(chores, new Map(family.map((m) => [m.id, m.name])), today), [chores, family, today]);
    const groups = Array.from(
        new Map(mine.flatMap((c) => (c.timeOff ?? []).filter((t) => t.memberId === member).map((t) => [t.groupId, t] as const))).values()
    );
    const previous = groups.find((t) => t.groupId === group);
    const load = (key: string) => {
        const entry = groups.find((t) => t.groupId === key);
        setGroup(key);
        setFirst(entry?.firstDay ?? day);
        setBack(entry?.returnDay ?? addDays(day, 1));
        setIds(entry ? mine.filter((c) => c.timeOff?.some((t) => t.groupId === key)).map((c) => c.id) : choreId ? [choreId] : []);
        setError('');
    };
    const valid = isDay(first) && isDay(back) && back > first;
    const from = valid ? (previous && previous.firstDay < first ? previous.firstDay : first) : day;
    const through = valid ? addDays(previous && previous.returnDay > back ? previous.returnDay : back, 35) : day;
    const marks = useChoreCompletionsBetween(from, through);
    const change = { memberId: member, groupId: group || undefined, choreIds: ids, firstDay: first, returnDay: back };
    const name = (id: string) => family.find((m) => m.id === id)?.name || 'Unknown';
    const rows = valid
        ? mine
              .filter((c) => ids.includes(c.id) || c.timeOff?.some((t) => t.groupId === group))
              .flatMap((c) => {
                  const proposed = withTimeOff(c, change);
                  const dates = occurrencesBetween(c, dayToDate(from), dayToDate(through));
                  const until = previous && previous.returnDay > back ? previous.returnDay : back;
                  let following = 0;
                  return dates.flatMap((date) => {
                      const key = dateToDay(date);
                      if (key >= until && ++following > 3) return [];
                      const before = assigneesOn(c, date);
                      const after = assigneesOn(proposed, date);
                      const changed = before.join() !== after.join();
                      if (!changed && key < until) return [];
                      const conflict = marks.data.some(
                          (m) => m.choreId === c.id && m.dateDue === key && m.completedAt && before.includes(m.completedBy) && !after.includes(m.completedBy)
                      );
                      return [{ key, job: choreOn(c, key), after, before, changed, conflict }];
                  });
              })
              .sort((a, b) => a.key.localeCompare(b.key))
        : [];
    const board = useAllowanceBoard(today);
    const next = chores.map((c) => withTimeOff(c, change));
    const impacted =
        valid && from <= today
            ? board.data.settlements.filter((s) => {
                  if (s.periodEnd < from || s.outcome === 'skipped') return false;
                  if (
                      board.data.settlements.some(
                          (other) => other.familyMemberId === s.familyMemberId && other.periodStart === s.periodStart && other.revision > s.revision
                      )
                  )
                      return false;
                  const weight = (jobs: Chore[]) => assignedWeight(s.familyMemberId, dayToDate(s.periodStart), dayToDate(s.periodEnd), jobs);
                  return weight(chores) !== weight(next);
              })
            : [];
    const save = async () => {
        setBusy(true);
        try {
            await saveTimeOff(change);
            close();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Unable to save.');
            setBusy(false);
        }
    };
    if (!people.length) return <p>Assign a person to this chore first.</p>;
    return (
        <div className="space-y-4 text-sm">
            <label className="grid gap-1 font-medium">
                Person
                <select
                    value={member}
                    className="h-10 rounded-md border bg-background px-3"
                    onChange={(e) => {
                        setMember(e.target.value);
                        load('');
                    }}
                >
                    {people.map((p) => (
                        <option key={p.id} value={p.id}>
                            {p.name}
                        </option>
                    ))}
                </select>
            </label>
            {groups.length > 0 && (
                <label className="grid gap-1 font-medium">
                    Edit time off
                    <select value={group} className="h-10 rounded-md border bg-background px-3" onChange={(e) => load(e.target.value)}>
                        <option value="">New dates</option>
                        {groups.map((t) => (
                            <option key={t.id} value={t.groupId}>
                                {t.firstDay} → {t.returnDay} ·{' '}
                                {mine
                                    .filter((c) => c.timeOff?.some((i) => i.groupId === t.groupId))
                                    .map((c) => c.title)
                                    .join(', ')}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
                <label>
                    First day off
                    <Input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
                </label>
                <label>
                    Back on
                    <Input type="date" value={back} onChange={(e) => setBack(e.target.value)} />
                </label>
            </div>
            <fieldset className="max-h-44 overflow-auto rounded-lg border p-3">
                <legend className="px-1 font-semibold">Chores</legend>
                {mine.map((c) => (
                    <label key={c.id} className="flex gap-2 py-1">
                        <input
                            type="checkbox"
                            checked={ids.includes(c.id)}
                            onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))}
                        />
                        <span>
                            {c.title}
                            {alike.get(c.id) ? <span className="block text-xs text-muted-foreground">{alike.get(c.id)}</span> : null}
                        </span>
                    </label>
                ))}
                {!mine.length && 'No assigned chores.'}
            </fieldset>
            <section className="space-y-2 rounded-lg bg-muted p-3">
                <h3 className="font-semibold">Assignments and allowance weight</h3>
                {!valid ? (
                    <p>Choose a return date after the first day off.</p>
                ) : !rows.length ? (
                    <p>No turns change in these dates.</p>
                ) : (
                    <ul className="max-h-52 space-y-2 overflow-auto">
                        {rows.map((r) => (
                            <li key={r.key + r.job.id} className="border-t pt-1">
                                <strong>
                                    {label(r.key)} · {r.job.title}
                                </strong>{' '}
                                · {r.job.isUpForGrabs ? 'Optional' : (r.job.weight ?? 0) + ' weight each'}
                                <div>
                                    {r.changed && (r.before.map(name).join(', ') || 'Uncovered') + ' → '}
                                    {r.after.map(name).join(', ') || <strong className="text-amber-700">Uncovered · nobody owes this</strong>}
                                </div>
                                {r.conflict && <p className="text-red-700">Review the existing checkoff before changing this turn.</p>}
                            </li>
                        ))}
                    </ul>
                )}
                {impacted.map((s) => (
                    <p key={s.id} className="rounded-md bg-amber-100 p-2 text-amber-950">
                        Paid period affected · {name(s.familyMemberId)} · {label(s.periodStart)} – {label(s.periodEnd)}
                    </p>
                ))}
                {from <= today && <p>Review any changes to paid periods in Distribution. No money moves here.</p>}
            </section>
            {error && (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
                {group && ids.length > 0 && (
                    <Button type="button" variant="outline" onClick={() => setIds([])}>
                        Preview cancellation
                    </Button>
                )}
                <Button
                    type="button"
                    disabled={busy || board.isLoading || !!board.error || marks.isLoading || !valid || (!group && !ids.length) || rows.some((r) => r.conflict)}
                    onClick={save}
                >
                    {!ids.length && group ? 'Cancel time off' : 'Save time off'}
                </Button>
            </div>
        </div>
    );
}
