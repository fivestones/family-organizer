'use client';

import React, { useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    addDays,
    choreStart,
    dayChanges,
    dayName,
    formatDay,
    plannedAfter,
    settledPeriodsMoved,
    termsOn,
    useChoreCompletionsBetween,
    usePaidPeriodsFrom,
    worthOf,
    type Chore,
    type ChoreChanges,
    type Day,
    type FamilyMember,
    type UnitDefinition,
} from '@/lib/data';
import { formatReward } from '@/lib/money';

// The day a change to a chore applies from, beside the button that saves it, and what the change does to days that
// are already over.

interface AppliesFromProps {
    /** The chore as it is saved. */
    chore: Chore;
    /** The chore as the form would leave it, and what that changes. */
    edited: Chore;
    changes: ChoreChanges;
    from: Day;
    onFrom: (day: Day) => void;
    /** The family's. */
    today: Day;
    familyMembers: readonly Pick<FamilyMember, 'id' | 'name'>[];
    unitDefinitions: readonly UnitDefinition[];
}

export default function AppliesFrom({ chore, edited, changes, from, onFrom, today, familyMembers, unitDefinitions }: AppliesFromProps) {
    const planned = plannedAfter(chore, from, changes);
    return (
        <div className="space-y-3">
            <div className="space-y-2">
                <Label htmlFor="applies-from">Applies from</Label>
                <Input id="applies-from" type="date" value={from} min={choreStart(chore)} onChange={(event) => event.target.value && onFrom(event.target.value)} />
                <p className="text-xs text-muted-foreground">
                    Who does it, when it repeats and what it is worth change from this day. The title, description, time of day and duration change every day.
                </p>
            </div>
            {edited !== chore && from < today ? (
                <PastChanges chore={chore} edited={edited} from={from} today={today} familyMembers={familyMembers} unitDefinitions={unitDefinitions} />
            ) : null}
            {planned.map((day) => (
                <p key={day} className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    A change from {dayName(day, 'full', { today })} is already planned.
                </p>
            ))}
        </div>
    );
}

function PastChanges({ chore, edited, from, today, familyMembers, unitDefinitions }: Omit<AppliesFromProps, 'changes' | 'onFrom'>) {
    const days = useMemo(() => dayChanges(chore, edited, from, addDays(today, -1)), [chore, edited, from, today]);
    const { data: completions } = useChoreCompletionsBetween(from, today);
    const { data: periods } = usePaidPeriodsFrom(from);
    const paid = useMemo(() => settledPeriodsMoved(chore, edited, periods, completions), [chore, edited, periods, completions]);

    const nameOf = (id: string) => familyMembers.find((member) => member.id === id)?.name || 'Unknown member';
    const names = (ids: readonly string[]) => ids.map(nameOf).join(', ') || 'Nobody';
    const worth = (version: Chore, day: Day) => {
        const terms = termsOn(version, day);
        const { weight, reward } = worthOf(terms);
        return `${reward ? formatReward(reward.amount, reward.unit, unitDefinitions) : `${weight} weight`}${terms.isUpForGrabs ? ', up for grabs' : ''}`;
    };
    const shown = (day: Day) => formatDay(day, { month: 'short', day: 'numeric' });

    if (days.length === 0) return null;
    return (
        <section aria-label="Past days that change" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <h3 className="font-semibold">
                {days.length} past {days.length === 1 ? 'day changes' : 'days change'}
            </h3>
            <ul className="max-h-40 space-y-1 overflow-y-auto">
                {days.map((change) => {
                    const moved = names(change.before) !== names(change.after);
                    const [was, is] = [worth(chore, change.day), worth(edited, change.day)];
                    return (
                        <li key={change.day}>
                            <span className="font-medium">{dayName(change.day, 'short', { today })}</span> · {moved ? `${names(change.before)} → ${names(change.after)}` : names(change.after)}
                            {change.worth && was !== is ? ` · ${was} → ${is}` : null}
                        </li>
                    );
                })}
            </ul>
            {paid.map((period) => (
                <p key={`${period.memberId}:${period.periodStart}`} className="border-t border-amber-200 pt-2">
                    <span className="font-medium">{nameOf(period.memberId)}</span> · {shown(period.periodStart)} – {shown(period.periodEnd)} is paid. A correction will be offered at payday.
                </p>
            ))}
        </section>
    );
}
