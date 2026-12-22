'use client';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
    assigneesOn,
    completeJointChore,
    dayToDate,
    formatDay,
    isDone,
    memberPeriods,
    reviewDay,
    firstCompletion,
    type AllowanceBoard,
    type Chore,
    type ChoreCompletion,
    type ChoreOnDay,
    type FamilyMember,
} from '@/lib/data';
import { sameTitleLines } from './same-title';

type DayProps = { day: string; completions: readonly ChoreCompletion[]; family: readonly FamilyMember[] };

export function FamilyReview({ day, chores, completions, family }: DayProps & { chores: readonly ChoreOnDay[] }) {
    const groups = reviewDay(chores, completions, day);
    const [filter, setFilter] = useState<keyof typeof groups | null>(null);
    const alike = useMemo(() => sameTitleLines(chores, new Map(family.map((m) => [m.id, m.name])), day), [chores, family, day]);
    return (
        <section aria-label="Family review" className="rounded-xl border bg-card p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
                <strong className="mr-auto">Family review</strong>
                {(['pending', 'missed', 'done'] as const).map((key) => (
                    <Button
                        size="sm"
                        key={key}
                        variant={filter === key ? 'default' : 'secondary'}
                        aria-expanded={filter === key}
                        onClick={() => setFilter(filter === key ? null : key)}
                    >
                        {groups[key].length} {key === 'missed' ? 'Marked not done' : key}
                    </Button>
                ))}
            </div>
            {filter && (
                <ul className="mt-2 max-h-44 divide-y overflow-y-auto">
                    {!groups[filter].length && <li className="py-2 text-muted-foreground">No entries here.</li>}
                    {Array.from(new Set(groups[filter])).map((id) => {
                        const job = chores.find((c) => c.id === id)!;
                        const marks = completions.filter((c) => c.choreId === id && c.dateDue === day);
                        const ids = job.isUpForGrabs
                            ? [firstCompletion(marks.filter(isDone))!.completedBy]
                            : assigneesOn(job, dayToDate(day)).filter((member) => {
                                  const mark = marks.find((c) => c.completedBy === member);
                                  return (mark && isDone(mark) ? 'done' : mark?.notDone ? 'missed' : 'pending') === filter;
                              });
                        return (
                            <li key={id} className="flex flex-wrap justify-between gap-2 py-2">
                                <span>
                                    {job.title}
                                    {alike.get(id) ? <span className="block text-xs text-muted-foreground">{alike.get(id)}</span> : null}
                                </span>
                                <strong>{ids.map((who) => family.find((m) => m.id === who)?.name).join(', ')}</strong>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

export function JointCheckoff({
    chore,
    day,
    today,
    completions,
    family,
    recorder,
    versions,
    onRecorded,
}: DayProps & {
    chore: Chore;
    today: string;
    recorder: string;
    versions: Pick<AllowanceBoard, 'terms' | 'paydays'>;
    onRecorded?: (chore: Chore, memberIds: string[]) => void;
}) {
    const [selection, setSelection] = useState<string[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const names = (ids: string[]) => ids.map((id) => family.find((m) => m.id === id)?.name || 'Unknown').join(', ');
    const assigned = assigneesOn(chore, dayToDate(day));
    const remaining = assigned.filter((id) => !completions.some((c) => c.choreId === chore.id && c.dateDue === day && c.completedBy === id && isDone(c)));
    const chosen = remaining.filter((id) => selection?.includes(id));
    const early = day > today;
    const submit = async () => {
        setBusy(true);
        try {
            const saved = await completeJointChore({ choreId: chore.id, day, memberIds: chosen, recorder, earlyFor: early ? day : undefined });
            setMessage(saved.length ? 'Recorded for ' + names(saved) : 'No remaining checkoffs.');
            setSelection(null);
            if (saved.length) onRecorded?.(chore, saved);
        } catch (e) {
            setMessage(e instanceof Error ? e.message : 'Could not record this chore.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
            <span>
                Partners · {names(assigned)}
                {remaining.length > 0 ? ' · Remaining: ' + names(remaining) : ' · All done'}
            </span>
            {remaining.length > 0 && (
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                        setSelection(remaining);
                        setMessage('');
                    }}
                >
                    Mark together
                </Button>
            )}
            {!selection && message && (
                <span role="status" className="font-medium text-emerald-700">
                    {message}
                </span>
            )}
            <Dialog
                open={!!selection}
                onOpenChange={(open) => {
                    if (!open) setSelection(null);
                }}
            >
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Record {chore.title} together</DialogTitle>
                        <DialogDescription>
                            Due {formatDay(day, { weekday: 'long', month: 'short', day: 'numeric' })} · Recorded by {names([recorder])}. Each person gets full
                            credit.
                        </DialogDescription>
                    </DialogHeader>
                    {remaining.map((id) => {
                        const period = early ? memberPeriods(id, versions, [], day, day)[0] : null;
                        return (
                            <label key={id} className="flex items-center gap-3 rounded-lg border p-3 text-sm font-medium">
                                <input
                                    type="checkbox"
                                    checked={chosen.includes(id)}
                                    onChange={(e) => setSelection(e.target.checked ? [...chosen, id] : chosen.filter((v) => v !== id))}
                                />
                                {names([id])}
                                {early && (
                                    <span className="text-muted-foreground">{period ? period.periodStart + ' – ' + period.periodEnd : 'No payday set'}</span>
                                )}
                            </label>
                        );
                    })}
                    {message && <p role="alert">{message}</p>}
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setSelection(null)}>
                            Cancel
                        </Button>
                        <Button disabled={!chosen.length || busy} onClick={submit}>
                            {early ? 'Mark early for ' + formatDay(day, { weekday: 'long', month: 'short', day: 'numeric' }) : 'Confirm checkoffs'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
