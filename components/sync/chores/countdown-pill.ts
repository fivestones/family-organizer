import type { CountdownSlot } from '@/lib/data';

// What the pill beside a timed chore says: worked out afresh from the chore's window, the time now and whether it is
// done, and from nothing remembered. It never says something the chore's window denies: a chore is over only once its
// deadline has passed, and one whose deadline has passed is never still to come.

export type PillState = 'upcoming' | 'active' | 'over' | 'late' | 'done';

type Window = Pick<CountdownSlot, 'countdownStartMs' | 'countdownEndMs' | 'deadlineMs' | 'durationSecs' | 'state'>;

/** How long a count of time over goes on before it says only "Late". */
export const LATE_AFTER_MS = 60 * 60_000;

function duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

/** `null` when there is nothing to say: a chore with no deadline whose planned time went more than an hour ago. */
export function countdownPill(slot: Window, nowMs: number): { state: PillState; text: string } | null {
    if (slot.state === 'completed') return { state: 'done', text: 'Done' };
    // The plan starts a chore when the one before it is checked off, which can be hours after this one's own deadline.
    const { deadlineMs } = slot;
    const startMs = deadlineMs === null ? slot.countdownStartMs : Math.min(slot.countdownStartMs, deadlineMs - slot.durationSecs * 1000);
    if (nowMs < startMs) return { state: 'upcoming', text: `in ${duration(startMs - nowMs)}` };

    // Down to its planned end; then, with a deadline still to come, down to that.
    const endMs = deadlineMs === null || nowMs < Math.min(slot.countdownEndMs, deadlineMs) ? Math.min(slot.countdownEndMs, deadlineMs ?? Infinity) : deadlineMs;
    if (nowMs < endMs) return { state: 'active', text: duration(endMs - nowMs) };

    const over = nowMs - endMs;
    if (over < LATE_AFTER_MS) return { state: 'over', text: `+${duration(over)} over` };
    return deadlineMs === null ? null : { state: 'late', text: 'Late' };
}

const URGENCY: Record<PillState, number> = { late: 0, over: 0, active: 1, upcoming: 2, done: 4 };

/** Of several people's turns at one chore, the one that most needs doing now. */
export function mostUrgent<T extends Window>(slots: readonly T[], nowMs: number): T | null {
    const urgency = (slot: T) => {
        const pill = countdownPill(slot, nowMs);
        return pill ? URGENCY[pill.state] : 3;
    };
    return slots.reduce<T | null>((first, slot) => (first && urgency(first) <= urgency(slot) ? first : slot), null);
}
