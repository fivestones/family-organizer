import { beforeEach, describe, expect, it } from 'vitest';
import { __resetPinTriesForTests, clearPinTries, nextPinTry, takePinTry, tooManyPinTries, type PinTries } from '@/lib/pin-tries';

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
    beforeEach(__resetPinTriesForTests);

    it('is free three times, then waits longer each time, up to a quarter of an hour', () => {
        expect(waitsAfter(11)).toEqual([0, 0, 1, 2, 3, 4, 5, 10, 15, 15, 15]);
    });

    it('is not looked at during a wait, and trying then makes it no longer', () => {
        for (let n = 0; n < 3; n += 1) expect(takePinTry('dana', new Date(START))).toBe(0);
        expect(takePinTry('dana', new Date(START + 20_000))).toBe(40_000);
        expect(takePinTry('dana', new Date(START + 59_999))).toBe(1);
        expect(takePinTry('dana', new Date(START + MINUTE))).toBe(0);
        expect(takePinTry('dana', new Date(START + MINUTE))).toBe(2 * MINUTE);
    });

    it('is counted for each person apart, and from the start again after a right PIN or a day', () => {
        for (let n = 0; n < 3; n += 1) takePinTry('dana', new Date(START));
        expect(takePinTry('eli', new Date(START))).toBe(0);
        clearPinTries('dana');
        for (let n = 0; n < 3; n += 1) expect(takePinTry('dana', new Date(START))).toBe(0);
        const nextDay = START + 24 * 60 * MINUTE;
        for (let n = 0; n < 3; n += 1) expect(takePinTry('dana', new Date(nextDay))).toBe(0);
        expect(takePinTry('dana', new Date(nextDay))).toBe(MINUTE);
    });

    it('says how long is left, in whole minutes', () => {
        expect(tooManyPinTries(40_000)).toEqual({ message: 'Too many wrong PINs. Try again in a minute.', retryAfterSeconds: 40 });
        expect(tooManyPinTries(2 * MINUTE + 1)).toEqual({ message: 'Too many wrong PINs. Try again in 3 minutes.', retryAfterSeconds: 121 });
    });
});
