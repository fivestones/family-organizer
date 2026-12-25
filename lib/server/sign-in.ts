import 'server-only';

import type { Principal } from '@family-organizer/data/session/principal';
import { nextPinTry } from '@/lib/pin-tries';
import type { AppDatabase } from './db';
import { hashPinServer, verifyPinHashServer } from './pin';

export type SignInResult =
    | { ok: true; principal: Principal }
    | { ok: false; reason: 'member_not_found' | 'pin_required' | 'incorrect_pin' }
    | { ok: false; reason: 'too_many_tries'; waitMs: number };

/** Counts a try at someone's PIN, one at a time however many are asked at once. Answers how long to wait first. */
async function takePinTry(db: AppDatabase, familyMemberId: string, now: Date): Promise<number> {
    return db.transaction().execute(async (trx) => {
        await trx.insertInto('pin_tries').values({ family_member_id: familyMemberId, count: 0, last_try_at: now }).onConflict((conflict) => conflict.doNothing()).execute();
        const row = await trx.selectFrom('pin_tries').selectAll().where('family_member_id', '=', familyMemberId).forUpdate().executeTakeFirstOrThrow();
        const next = nextPinTry({ count: row.count, lastTryAt: new Date(row.last_try_at), blockedUntil: row.blocked_until ? new Date(row.blocked_until) : null }, now);
        if (!next.allowed) return next.waitMs;
        const { count, lastTryAt, blockedUntil } = next.tries;
        await trx.updateTable('pin_tries').set({ count, last_try_at: lastTryAt, blocked_until: blockedUntil }).where('family_member_id', '=', familyMemberId).execute();
        return 0;
    });
}

/** Starts someone's count again, once they have shown they know their PIN or a parent has given them another. */
export async function clearPinTries(db: AppDatabase, familyMemberId: string): Promise<void> {
    await db.updateTable('pin_tries').set({ count: 0, blocked_until: null }).where('family_member_id', '=', familyMemberId).execute();
}

/**
 * Who a sign-in is for, once the PIN has been checked. A member with no PIN needs none, as now, and a PIN that is
 * wrong too often is not looked at for a while. A PIN stored in the old unsalted form is rehashed when first used.
 */
export async function verifySignIn(db: AppDatabase, familyMemberId: string, pin: string | null | undefined, now = new Date()): Promise<SignInResult> {
    const member = await db.selectFrom('family_members').select(['id', 'role', 'pin_hash']).where('id', '=', familyMemberId).executeTakeFirst();
    if (!member) return { ok: false, reason: 'member_not_found' };

    if (member.pin_hash) {
        const provided = typeof pin === 'string' ? pin.trim() : '';
        if (!provided) return { ok: false, reason: 'pin_required' };
        const waitMs = await takePinTry(db, member.id, now);
        if (waitMs > 0) return { ok: false, reason: 'too_many_tries', waitMs };
        const verification = verifyPinHashServer(provided, member.pin_hash);
        if (!verification.valid) return { ok: false, reason: 'incorrect_pin' };
        await clearPinTries(db, member.id);
        if (verification.needsUpgrade) {
            await db.updateTable('family_members').set({ pin_hash: hashPinServer(provided) }).where('id', '=', member.id).execute();
        }
    }
    return { ok: true, principal: { type: member.role === 'parent' ? 'parent' : 'kid', familyMemberId: member.id } };
}
