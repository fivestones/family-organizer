// A voice message, for the website and the phone: the microphone is held while speaking, and letting go sends it. How
// each records is its own.

/** What its file is called, less the ending. */
export const VOICE_NAME = 'Voice message';

/** Held for less than this, the microphone was only pressed. */
export const SHORTEST_VOICE_MS = 700;

/** As long as one may be: what the website records, which every device can play, is then just under what the server takes. */
export const LONGEST_VOICE_MS = 5 * 60_000;

/** How many steps of its loudness are kept. */
export const VOICE_STEPS = 48;

/** What sliding the finger that holds the microphone does: left throws it away, and up goes on without being held. */
export function slidTo(right: number, down: number): 'cancel' | 'lock' | null {
    if (right < -90) return 'cancel';
    return down < -70 && Math.abs(right) < 60 ? 'lock' : null;
}
