import { describe, expect, it } from 'vitest';
import { nextPinTry, tooManyPinTries, type PinTries } from '@/lib/pin-tries';

const START = new Date('2026-03-01T12:00:00.000Z').getTime();
const MINUTE = 60_000;

/** Tries a wrong PIN as soon as each wait is over, and answers with the waits, in minutes. */
function waitsAfter(tries: number): number[] {
    const waits: number[] = [];
    let state: PinTries | null = null;
    let now = START;
    for (let n = 0; n < tries; n += 1) {
        const next = nextPinTry(state, new Date(now));
        if (!next.allowed) throw new Error('tried too soon');
        state = next.tries;
        const until: number = state.blockedUntil?.getTime() ?? now;
        waits.push((until - now) / MINUTE);
        now = until;
    }
    return waits;
}

describe('trying a PIN', () => {
    it('is free three times, then waits longer each time, up to a quarter of an hour', () => {
        expect(waitsAfter(11)).toEqual([0, 0, 1, 2, 3, 4, 5, 10, 15, 15, 15]);
    });

    it('is not looked at during a wait, and trying then makes it no longer', () => {
        let tries: PinTries | null = null;
        /** How long a try at this moment has to wait, or 0 when the PIN is looked at. */
        const tryAt = (now: number) => {
            const next = nextPinTry(tries, new Date(now));
            if (!next.allowed) return next.waitMs;
            tries = next.tries;
            return 0;
        };
        for (let n = 0; n < 3; n += 1) expect(tryAt(START)).toBe(0);
        expect(tryAt(START + 20_000)).toBe(40_000);
        expect(tryAt(START + 59_999)).toBe(1);
        expect(tryAt(START + MINUTE)).toBe(0);
        expect(tryAt(START + MINUTE)).toBe(2 * MINUTE);
        // A day later the count starts again.
        const nextDay = START + 25 * 60 * MINUTE;
        for (let n = 0; n < 3; n += 1) expect(tryAt(nextDay)).toBe(0);
        expect(tryAt(nextDay)).toBe(MINUTE);
    });

    it('says how long is left, in whole minutes', () => {
        expect(tooManyPinTries(40_000)).toEqual({ message: 'Too many wrong PINs. Try again in a minute.', retryAfterSeconds: 40 });
        expect(tooManyPinTries(2 * MINUTE + 1)).toEqual({ message: 'Too many wrong PINs. Try again in 3 minutes.', retryAfterSeconds: 121 });
    });
});
