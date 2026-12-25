import 'server-only';

import { createHash, timingSafeEqual } from 'crypto';
import { clearPinTries, nextPinTry, takePinTry, tooManyTries } from '@/lib/pin-tries';
import { getDb, isPostgresConfigured } from './db';

// The key that lets a device in, whichever way it is given: typed on the activation page, in a link, or by the phone.
// The key is the household's and not a person's, so wrong ones are counted together, and a try is counted before the
// key is looked at. A device that has been let in already is never asked for it again, so nobody is shut out by the wait.

/** Tries before the first wait. More than for a PIN, since a key is long and typed on glass. */
export const FREE_KEY_TRIES = 10;
/** The count's name where there is no table to keep it in. */
const IN_MEMORY = 'activation-key';

export type ActivationResult = { ok: true } | { ok: false; reason: 'incorrect_key' } | { ok: false; reason: 'too_many_tries'; message: string; retryAfterSeconds: number };

/** Counts a try, one at a time however many are asked at once. Answers how long to wait first. */
async function takeTry(now: Date): Promise<number> {
    if (!isPostgresConfigured()) return takePinTry(IN_MEMORY, now, FREE_KEY_TRIES);
    return getDb().transaction().execute(async (trx) => {
        await trx.insertInto('activation_tries').values({ count: 0, last_try_at: now }).onConflict((conflict) => conflict.doNothing()).execute();
        const row = await trx.selectFrom('activation_tries').selectAll().forUpdate().executeTakeFirstOrThrow();
        const next = nextPinTry({ count: row.count, lastTryAt: new Date(row.last_try_at), blockedUntil: row.blocked_until ? new Date(row.blocked_until) : null }, now, FREE_KEY_TRIES);
        if (!next.allowed) return next.waitMs;
        const { count, lastTryAt, blockedUntil } = next.tries;
        await trx.updateTable('activation_tries').set({ count, last_try_at: lastTryAt, blocked_until: blockedUntil }).execute();
        return 0;
    });
}

async function clearTries(): Promise<void> {
    if (isPostgresConfigured()) await getDb().updateTable('activation_tries').set({ count: 0, blocked_until: null }).execute();
    else clearPinTries(IN_MEMORY);
}

/** Compared by their digests, which are all of one length, so that how long it takes says nothing about the key. */
function sameKey(provided: string, key: string): boolean {
    const digest = (text: string) => createHash('sha256').update(text).digest();
    return timingSafeEqual(digest(provided), digest(key));
}

/** Whether a key lets a device in. A right one starts the count again. */
export async function tryActivationKey(provided: string, key: string, now = new Date()): Promise<ActivationResult> {
    const waitMs = await takeTry(now);
    if (waitMs > 0) return { ok: false, reason: 'too_many_tries', ...tooManyTries('activation keys', waitMs) };
    if (!sameKey(provided, key)) return { ok: false, reason: 'incorrect_key' };
    await clearTries();
    return { ok: true };
}

/** What to say of a key short enough to guess. Nothing of one that is long, as the setup scripts make them. */
export function activationKeyConcern(key: string | undefined): string | null {
    return key && key.length < 16 ? 'DEVICE_ACCESS_KEY is short enough to guess. Set a long random one, such as `openssl rand -hex 32` prints, and activate each device again.' : null;
}
