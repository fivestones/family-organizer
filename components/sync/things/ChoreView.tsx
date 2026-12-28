'use client';

import { useState } from 'react';
import { ChoreBadges, ChoreFacts, useChoreDetails } from '@/components/sync/chores/ChoreDetailDialog';
import { EditChore } from '@/components/sync/chores/EditChore';
import TimeOff from '@/components/sync/chores/TimeOff';
import { useIsParent } from '@/components/sync/session';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { Button } from '@/components/ui/button';
import { choreOn, dayToDate, dayToShow, repeats, useChoreBoard, useFamilyMembers, useTaskSeriesWithTasks, type ChoreOnDay, type Day } from '@/lib/data';

/** A chore as its own details have it, on a day or for every time. */
export function ChoreView({ id, day }: { id: string; day?: Day }) {
    const { today } = useFamilyDay();
    const { chores } = useChoreBoard(day ?? today).data;
    const chore = chores.find((each) => each.id === id);
    if (!chore) return null;
    const shown = day ?? dayToShow(chore, today);
    return <OnDay key={shown} chore={choreOn(chore, shown)} day={shown} isEveryTime={!day && repeats(chore)} />;
}

function OnDay({ chore, day, isEveryTime }: { chore: ChoreOnDay; day: Day; isEveryTime: boolean }) {
    const isParent = useIsParent();
    const { completions } = useChoreBoard(day).data;
    const { data: taskSeries } = useTaskSeriesWithTasks();
    const { data: familyMembers } = useFamilyMembers();
    const [isEditing, setEditing] = useState(false);
    const shown = { chore, completions, familyMembers, selectedDate: dayToDate(day) };
    const detail = useChoreDetails({ ...shown, taskSeries, selectedMember: 'All' });
    return (
        <div data-testid="chore-view" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <ChoreBadges chore={chore} detail={detail} />
                <div className="flex shrink-0 flex-wrap gap-2">
                    {isEveryTime ? null : <TimeOff day={day} choreId={chore.id} />}
                    {isParent ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                            Edit Chore
                        </Button>
                    ) : null}
                </div>
            </div>
            <ChoreFacts {...shown} detail={detail} isNarrow isEveryTime={isEveryTime} />
            {isEditing ? <EditChore chore={chore} day={day} onClose={() => setEditing(false)} /> : null}
        </div>
    );
}
