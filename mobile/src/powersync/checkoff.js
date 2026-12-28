import { useState } from 'react';
import { Alert } from 'react-native';
import { completeChore, dayName, daySpanName, familyDay, firstCompletion, isDone, memberPeriods, momentName, reopenChore, settledOn, usePaydayVersions } from '../lib/data';
import { useCheckingOff } from './CheckingOff';
import { memberName } from './names';
import { useSession } from './session';

// Checking off a chore, the same wherever the phone lets someone do it. Who may change which day, and whom a change is
// recorded for, is as on the web (components/sync/chores/ChoresTracker.tsx).

/** Asks before doing something, and answers whether to. */
export function confirm(title, message, action) {
  return new Promise((answer) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => answer(false) },
        { text: action, onPress: () => answer(true) },
      ],
      { cancelable: true, onDismiss: () => answer(false) }
    );
  });
}

/**
 * Where a chore stands for one person, from its day's `completions`: what they have done of it, who claimed it if it is
 * up for grabs, and whether that leaves them nothing to do.
 */
export function standingOf(chore, completions, memberId) {
  const completionsOnDate = completions.filter((entry) => entry.choreId === chore.id && isDone(entry));
  const claimedBy = chore.isUpForGrabs ? firstCompletion(completionsOnDate)?.completedBy : null;
  const completion = completionsOnDate.find((entry) => entry.completedBy === memberId) || null;
  return { chore, completionsOnDate, claimedBy, completion, blocked: Boolean(claimedBy && !completion) };
}

/** How a chore stands for someone, in words: "Done • 4:10 PM • Recorded by Dana". `row` is from `standingOf`. */
export function doneInWords({ completion, blocked }, { day, today, schedule, timeZone, nameOf }) {
  if (blocked) return 'Already claimed';
  if (!completion) return 'Not done yet';
  // The time alone says when, unless it was done on another day than the one it was due.
  const doneOn = familyDay(new Date(completion.completedAt), schedule, timeZone);
  const when = doneOn === day
    ? new Date(completion.completedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : momentName(completion.completedAt, 'short', { today });
  const by = completion.markedBy && completion.markedBy !== completion.completedBy ? ` • Recorded by ${nameOf(completion.markedBy)}` : '';
  return `Done • ${when}${by}`;
}

/**
 * Asks who is checking something off on `day`, and answers `null` if nobody does. With nobody logged in, today needs
 * only a name and any other day needs whoever it is to log in. `onAsk` is called before a name is asked for, so that a
 * screen can keep showing the same person whoever is picked.
 */
export function useWhoChecksOff({ day, today, onAsk }) {
  const { member } = useSession();
  const { askWho, openHousehold } = useCheckingOff();
  return async (about) => {
    if (!member && day !== today) {
      if (await confirm('Login required', `Log in to check off ${about.kind === 'task' ? 'tasks' : 'chores'} for another day.`, 'Log in')) openHousehold();
      return null;
    }
    onAsk?.();
    return askWho(about);
  };
}

/** Checks chores off for `memberId` on `day`. `onAsk` is as in `useWhoChecksOff`. */
export function useCheckoff({ day, today, memberId, onAsk }) {
  const { family, frozen, member: currentUser } = useSession();
  const whoChecksOff = useWhoChecksOff({ day, today, onAsk });
  const { data: paydayVersions } = usePaydayVersions();
  const [pendingChoreIds, setPendingChoreIds] = useState(() => new Set());
  const [paidDay, setPaidDay] = useState(null);

  const nameOf = (id) => memberName(family, id);
  const fullDay = dayName(day, 'full', { today });
  const isPastForThem = day < today && currentUser?.role !== 'parent';

  // A change to a day that has been paid waits for the next payday, and says so where it is made.
  async function noticePaidDay(changed) {
    const settled = await settledOn(day).catch(() => null);
    const outcome = changed.some((chore) => chore.weight || chore.rewardType === 'fixed') ? settled?.get(memberId) : null;
    setPaidDay(outcome ? { day, outcome } : null);
  }

  /** Where the credit goes for a chore marked before its day. */
  function creditForEarly() {
    const period = memberPeriods(memberId, paydayVersions, [], day, day)[0];
    return period
      ? `Credit goes to the allowance period ${daySpanName(period.periodStart, period.periodEnd, 'full', { today })}.`
      : `Credit goes to ${fullDay}. No payday covers this date yet.`;
  }

  /** Marks one chore done or not done. */
  async function save(chore, done, who) {
    const input = { choreId: chore.id, memberId, day, markedBy: who.id };
    const change = done ? await completeChore({ ...input, earlyFor: day > today ? day : undefined }) : await reopenChore(input);
    if (change.status === 'claimed') {
      Alert.alert('Already completed', `${chore.title || 'This chore'} was already completed by ${nameOf(change.claimedBy)}.`);
    }
  }

  /** Marks a chore done, or not done if it was, asking what has to be asked first. */
  async function toggle({ chore, completion }) {
    setPendingChoreIds((previous) => new Set(previous).add(chore.id));
    try {
      const title = chore.title || 'This chore';
      const who = await whoChecksOff({ title, ownerId: chore.isUpForGrabs ? null : memberId });
      if (!who) return;
      if (!completion && day > today) {
        const about = [`${title} · ${nameOf(memberId)} · Due ${fullDay}`, who.id !== memberId && `Recorded by ${nameOf(who.id)} for ${nameOf(memberId)}`, creditForEarly()];
        if (!(await confirm('Mark ahead of schedule?', about.filter(Boolean).join('\n\n'), 'Mark early'))) return;
      }
      await save(chore, !completion, who);
      await noticePaidDay([chore]);
    } catch (problem) {
      Alert.alert('Unable to update chore', problem?.message || 'Please try again.');
    } finally {
      setPendingChoreIds((previous) => {
        const next = new Set(previous);
        next.delete(chore.id);
        return next;
      });
    }
  }

  /** Marks several done together, after asking once. */
  async function markAllDone(chores) {
    const count = `${chores.length} visible chore${chores.length === 1 ? '' : 's'}`;
    try {
      const who = await whoChecksOff({ title: count, ownerId: memberId });
      if (!who) return;
      const about = [`This will mark ${count} complete for ${fullDay}.`, day > today && creditForEarly()];
      if (!(await confirm('Mark visible chores done?', about.filter(Boolean).join('\n\n'), 'Mark Done'))) return;
      for (const chore of chores) await save(chore, true, who);
      await noticePaidDay(chores);
    } catch (problem) {
      Alert.alert('Unable to update chore', problem?.message || 'Please try again.');
    }
  }

  /** What to say above the chores about changing this day. */
  const notices = [
    paidDay?.day === day &&
      (paidDay.outcome === 'paid'
        ? `${fullDay} is already paid. This will show as a correction at the next payday.`
        : `The allowance for ${fullDay} was skipped. This will only be paid if a parent opens that period again.`),
  ].filter(Boolean);

  return { isPastForThem, isReadOnly: frozen || isPastForThem, markAllDone, notices, pendingChoreIds, toggle };
}
