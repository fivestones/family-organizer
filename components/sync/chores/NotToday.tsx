'use client';

import React, { useMemo, useState } from 'react';
import { CalendarX2, ListX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { dayName, formatDay, skipChores, usePaidPeriodsFrom, type Chore, type ChoreCompletion, type Day, type FamilyMember, type Routine } from '@/lib/data';
import { sameTitleLines } from './same-title';
import { searchGroups, skipEffects, skipGroups } from './skip-jobs';
import { TimeOffDialog } from './TimeOff';

// "Not today": a parent calls chores off for the day on the screen, or gives someone the day off
// (docs/chore-walkthroughs/large-families/implementation-plan.md, "8. Not today").

interface NotTodayProps {
    chores: readonly Chore[];
    /** Those of the day. */
    completions: readonly ChoreCompletion[];
    routines: readonly Routine[];
    family: readonly FamilyMember[];
    day: Day;
    today: Day;
}

const plural = (count: number) => `${count} ${count === 1 ? 'chore' : 'chores'}`;
const monthDay = (day: Day) => formatDay(day, { month: 'short', day: 'numeric' });

/** The menu above the day list. For parents. */
export default function NotToday(props: NotTodayProps) {
    const [opened, setOpened] = useState<'skip' | { off: string } | null>(null);
    const off = opened !== null && opened !== 'skip' ? opened.off : null;
    const close = (open: boolean) => !open && setOpened(null);
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                        <CalendarX2 className="mr-2 h-4 w-4" />
                        Not today
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-[60dvh] w-56 overflow-y-auto">
                    <DropdownMenuItem onSelect={() => setOpened('skip')}>
                        <ListX className="mr-2 h-4 w-4" />
                        Skip chores…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Day off for…</DropdownMenuLabel>
                    {props.family.map((member) => (
                        <DropdownMenuItem key={member.id} onSelect={() => setOpened({ off: member.id })}>
                            {member.name}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>

            <Dialog open={opened === 'skip'} onOpenChange={close}>
                <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Skip chores {props.day === props.today ? 'today' : `on ${dayName(props.day, 'full', { today: props.today })}`}</DialogTitle>
                        <DialogDescription>They come off this one day for everyone on them, and nobody is charged for them.</DialogDescription>
                    </DialogHeader>
                    {opened === 'skip' ? <SkipForm {...props} close={() => setOpened(null)} /> : null}
                </DialogContent>
            </Dialog>
            <TimeOffDialog key={off ?? ''} memberId={off ?? undefined} day={props.day} open={off !== null} onOpenChange={close} />
        </>
    );
}

function SkipForm({ chores, completions, routines, family, day, today, close }: NotTodayProps & { close: () => void }) {
    const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
    const [search, setSearch] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const paid = usePaidPeriodsFrom(day);

    const names = useMemo(() => new Map(family.map((member) => [member.id, member.name || 'someone'])), [family]);
    const nameOf = useMemo(() => (id: string) => names.get(id) ?? 'someone', [names]);
    const groups = useMemo(() => skipGroups(chores, completions, routines, day), [chores, completions, routines, day]);
    const shown = useMemo(() => searchGroups(groups, search, nameOf), [groups, search, nameOf]);
    const alike = useMemo(() => sameTitleLines(chores, names, today), [chores, names, today]);
    const all = useMemo(() => new Set(groups.flatMap((group) => group.chores.map((chore) => chore.id))), [groups]);
    // One that someone has checked off since it was chosen is not skipped.
    const picked = useMemo(() => new Set(Array.from(chosen).filter((id) => all.has(id))), [chosen, all]);
    const { moved, corrected } = useMemo(() => skipEffects(chores, picked, day, today, paid.data, nameOf), [chores, picked, day, today, paid.data, nameOf]);

    const pick = (ids: readonly string[], on: boolean) => {
        setError('');
        setChosen((current) => {
            const next = new Set(current);
            for (const id of ids) if (on) next.add(id);
                else next.delete(id);
            return next;
        });
    };
    const hasAll = (ids: readonly string[]) => ids.every((id) => picked.has(id));
    const shownIds = shown.flatMap((group) => group.chores.map((chore) => chore.id));

    const save = async () => {
        setBusy(true);
        try {
            await skipChores({ choreIds: Array.from(picked), day, reason, today });
            close();
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'They could not be skipped.');
            setBusy(false);
        }
    };

    if (all.size === 0) return <p className="text-sm text-muted-foreground">Nothing is left to skip. A chore that has been checked off stays as it is.</p>;
    return (
        <div className="space-y-4 text-sm">
            {all.size > 8 ? <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a chore, routine or person" aria-label="Find a chore, routine or person" /> : null}
            <fieldset className="rounded-lg border">
                <legend className="sr-only">Chores to skip</legend>
                {shownIds.length > 0 ? (
                    <label className="flex items-center gap-2.5 border-b px-3 py-2.5 font-medium">
                        <Checkbox checked={hasAll(shownIds)} onCheckedChange={(on) => pick(shownIds, on === true)} />
                        {search.trim() ? `Select all ${shownIds.length} found` : 'Select all'}
                    </label>
                ) : (
                    <p className="px-3 py-4 text-muted-foreground">No open chore matches “{search.trim()}”.</p>
                )}
                <div className="max-h-[38dvh] divide-y overflow-y-auto">
                    {shown.map((group) => {
                        const ids = group.chores.map((chore) => chore.id);
                        return (
                            <section key={group.routineId ?? ''} aria-label={group.title} className="px-3 py-2.5">
                                {group.routineId ? (
                                    <label className="flex items-center gap-2.5 py-1 font-semibold">
                                        <Checkbox checked={hasAll(ids)} onCheckedChange={(on) => pick(ids, on === true)} />
                                        {group.title}
                                    </label>
                                ) : shown.length > 1 ? (
                                    <h3 className="py-1 font-semibold">{group.title}</h3>
                                ) : null}
                                <ul className={group.routineId ? 'pl-6' : undefined}>
                                    {group.chores.map((chore) => (
                                        <li key={chore.id}>
                                            <label className="flex items-start gap-2.5 py-1">
                                                <Checkbox className="mt-0.5" checked={picked.has(chore.id)} onCheckedChange={(on) => pick([chore.id], on === true)} />
                                                <span className="min-w-0">
                                                    {chore.title}
                                                    <span className="text-muted-foreground"> · {chore.people.map(nameOf).join(', ') || 'Nobody'}</span>
                                                    {alike.get(chore.id) ? <span className="block text-xs text-muted-foreground">{alike.get(chore.id)}</span> : null}
                                                </span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        );
                    })}
                </div>
            </fieldset>

            <div className="space-y-1.5">
                <Label htmlFor="skip-reason">Reason (optional)</Label>
                <Input id="skip-reason" value={reason} maxLength={120} onChange={(event) => setReason(event.target.value)} placeholder="No school, eating out" />
            </div>

            {moved.length > 0 || corrected.length > 0 ? (
                <section aria-label="What changes" className="space-y-2 rounded-lg bg-muted p-3">
                    {moved.length > 0 ? (
                        <>
                            <ul className="max-h-40 space-y-1 overflow-y-auto">
                                {moved.map(({ id, title, text }) => (
                                    <li key={id}>
                                        <span className="font-medium">{title}</span> · {text}
                                    </li>
                                ))}
                            </ul>
                            <p className="text-muted-foreground">Later turns move by one.</p>
                        </>
                    ) : null}
                    {corrected.map((period) => (
                        <p key={`${period.memberId}:${period.periodStart}`} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
                            <span className="font-medium">{nameOf(period.memberId)}</span> · {monthDay(period.periodStart)} to {monthDay(period.periodEnd)} is paid. A correction will be offered at payday.
                        </p>
                    ))}
                </section>
            ) : null}

            {error ? (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            ) : null}
            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={close}>
                    Cancel
                </Button>
                <Button type="button" disabled={busy || picked.size === 0} onClick={() => void save()}>
                    {picked.size === 0 ? 'Skip chores' : `Skip ${plural(picked.size)}`}
                </Button>
            </div>
        </div>
    );
}
