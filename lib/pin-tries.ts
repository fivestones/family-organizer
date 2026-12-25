import 'server-only';

// How often a PIN may be guessed. The count belongs to the person whose PIN it is, not to the device or the address
// asking, and a try is counted before the PIN is looked at, so that many sent at once are not all looked at.
// The key that activates a device is counted the same way (lib/server/activation.ts).

const MINUTE_MS = 60 * 1000;
/** Tries before the first wait. */
export const FREE_TRIES = 3;
/** The wait after the last free try, then after each one that follows. The last goes on being the wait. */
const WAITS_MS = [1, 2, 3, 4, 5, 10, 15].map((minutes) => minutes * MINUTE_MS);
/** The count starts again once nobody has tried for this long. */
const FORGET_AFTER_MS = 24 * 60 * MINUTE_MS;

export interface PinTries {
    count: number;
    lastTryAt: Date;
    /** No PIN is looked at before this. */
    blockedUntil: Date | null;
}

export type PinTryDecision = { allowed: true; tries: PinTries } | { allowed: false; waitMs: number };

/** One more try: the count with it in, or how long to wait before there may be one. A right PIN clears the count. */
export function nextPinTry(before: PinTries | null, now: Date, freeTries = FREE_TRIES): PinTryDecision {
    if (before?.blockedUntil && before.blockedUntil > now) return { allowed: false, waitMs: before.blockedUntil.getTime() - now.getTime() };
    const count = before && now.getTime() - before.lastTryAt.getTime() < FORGET_AFTER_MS ? before.count + 1 : 1;
    const wait = count < freeTries ? 0 : WAITS_MS[Math.min(count - freeTries, WAITS_MS.length - 1)]!;
    return { allowed: true, tries: { count, lastTryAt: now, blockedUntil: wait ? new Date(now.getTime() + wait) : null } };
}

export const tooManyPinTries = (waitMs: number) => tooManyTries('PINs', waitMs);

export function tooManyTries(what: string, waitMs: number): { message: string; retryAfterSeconds: number } {
    const minutes = Math.ceil(waitMs / MINUTE_MS);
    return { message: `Too many wrong ${what}. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`, retryAfterSeconds: Math.ceil(waitMs / 1000) };
}

// ---- For the routes on InstantDB, which have no table to keep the count in ----

const kept = new Map<string, PinTries>();

/** Counts a try at someone's PIN, and answers how long to wait first: nothing, when it may be looked at now. */
export function takePinTry(familyMemberId: string, now = new Date(), freeTries = FREE_TRIES): number {
    const next = nextPinTry(kept.get(familyMemberId) ?? null, now, freeTries);
    if (!next.allowed) return next.waitMs;
    kept.set(familyMemberId, next.tries);
    return 0;
}

export function clearPinTries(familyMemberId: string): void {
    kept.delete(familyMemberId);
}

export function __resetPinTriesForTests(): void {
    kept.clear();
}
