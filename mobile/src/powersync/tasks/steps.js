import { useState } from 'react';
import { Alert } from 'react-native';
import { dayToDate, updateTaskProgress } from '../../lib/data';
import { useWhoChecksOff } from '../checkoff';
import { useSession } from '../session';

/**
 * Moving a series' tasks on, the same wherever the phone lets someone do it, with the rules a chore has: on a past day
 * only a parent may, and with nobody logged in today's tasks need only a name. `why` says why nothing can be changed.
 */
export function useTaskSteps({ day, today, series, chore }) {
  const { frozen, member } = useSession();
  const whoChecksOff = useWhoChecksOff({ day, today });
  const [busyTaskId, setBusyTaskId] = useState(null);
  const why = frozen ? 'Changes are paused on the family server.' : day < today && member?.role !== 'parent' ? 'Only a parent can change a past day.' : null;

  /**
   * Moves a task on, and answers whether it did. `more` is what goes with it, or what makes it once someone has said who
   * they are: files are not sent for nobody.
   */
  async function move(task, nextState, more = {}) {
    if (!series || why) return false;
    setBusyTaskId(task.id);
    try {
      const who = await whoChecksOff({ title: task.title || 'This task', kind: 'task', ownerId: series.familyMemberId });
      if (!who) return false;
      await updateTaskProgress({
        taskId: task.id,
        nextState,
        day,
        affectedMemberId: series.familyMemberId || who.id,
        seriesId: series.id,
        choreId: chore?.id || null,
        schedule: chore,
        referenceDate: dayToDate(day),
        ...(typeof more === 'function' ? await more() : more),
      });
      return true;
    } catch (problem) {
      Alert.alert('Unable to update task', problem?.message || 'Please try again.');
      return false;
    } finally {
      setBusyTaskId(null);
    }
  }

  return { busyTaskId, move, why };
}
