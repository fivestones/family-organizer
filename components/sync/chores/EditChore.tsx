'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { changeChoreSchedule, dayToDate, updateChore, useChoreBoard, useFamilyMembers, useSetting, useUnitDefinitions, type Chore, type Day } from '@/lib/data';
import { useFamilyDay } from '../useFamilyDay';
import DetailedChoreForm from './DetailedChoreForm';

/** The form for changing a chore, over whatever it is being looked at from. `day` is the one in view there. */
export function EditChore({ chore, day, onClose }: { chore: Chore; day: Day; onClose: () => void }) {
    const { today, schedule } = useFamilyDay();
    const { data: family } = useFamilyMembers();
    const { data: units } = useUnitDefinitions();
    const { data: board } = useChoreBoard(day);
    const { data: countdown } = useSetting('countdown');
    const { toast } = useToast();

    const save = async (done: string, change: () => Promise<unknown>) => {
        try {
            await change();
            toast({ title: done });
            onClose();
        } catch (error) {
            toast({ title: 'Unable to change the chore', description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });
        }
    };

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>Edit Chore</DialogTitle>
                </DialogHeader>
                <DetailedChoreForm
                    familyMembers={family}
                    onUpdate={(changes, from) => void save('Chore updated', () => updateChore(chore.id, changes, from))}
                    onScheduleAction={(change) => save('Schedule updated', () => changeChoreSchedule(chore.id, change, today))}
                    initialChore={chore}
                    initialDate={dayToDate(day)}
                    unitDefinitions={units}
                    availableChoreAnchors={board.chores}
                    completions={board.completions}
                    scheduleSettings={schedule}
                    routineMarkerStatuses={board.markers}
                    countdownSettings={countdown}
                />
            </DialogContent>
        </Dialog>
    );
}
