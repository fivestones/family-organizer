import { NextRequest } from 'next/server';
import { WRITES_FROZEN_MESSAGE } from '@family-organizer/data/session/check-in';
import { isParent } from '@family-organizer/data/session/principal';
import { writesAreFrozen } from '@/lib/server/installation';
import { hashPinServer } from '@/lib/server/pin';
import { jsonError, jsonOk, requireSession } from '@/lib/server/request-session';
import { endSessionsOfMember } from '@/lib/server/sessions';
import { clearPinTries } from '@/lib/server/sign-in';

export const dynamic = 'force-dynamic';

const MEMBER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PIN = /^\d{4,6}$/;

/**
 * Sets a family member's PIN, or with `pin: null` removes it. A parent does this, for anyone.
 *
 * A PIN never reaches a device and no device can write one: only its hash is kept, here, and what devices are
 * sent is whether there is one. Whoever knew the old one is not left logged in with it: the change ends that person's
 * sessions everywhere but on the device it is made from.
 */
export async function PUT(request: NextRequest) {
    const context = await requireSession(request);
    if (!context.ok) return context.response;
    const { db, session } = context;
    if (!isParent(session.principal)) return jsonError(403, 'parent_required', 'Parent access required');

    const body = (await request.json().catch(() => null)) as { familyMemberId?: unknown; pin?: unknown } | null;
    if (!body || typeof body.familyMemberId !== 'string' || !MEMBER_ID.test(body.familyMemberId)) return jsonError(400, 'invalid_member', 'familyMemberId is not valid');
    const pin = body.pin == null ? null : typeof body.pin === 'string' ? body.pin.trim() : '';
    if (pin !== null && !PIN.test(pin)) return jsonError(400, 'invalid_pin', 'Choose a PIN with 4 to 6 digits.');

    if (await writesAreFrozen(db, session.principal.familyMemberId)) return jsonError(503, 'writes_frozen', WRITES_FROZEN_MESSAGE, { 'Retry-After': '30' });

    const memberId = body.familyMemberId.toLowerCase();
    const pinHash = pin === null ? null : hashPinServer(pin);
    const changed = await db.transaction().execute(async (trx) => {
        const member = await trx.updateTable('family_members').set({ pin_hash: pinHash }).where('id', '=', memberId).returning('id').executeTakeFirst();
        if (!member) return false;
        await endSessionsOfMember(trx, memberId, new Date(), { keep: session.id });
        await clearPinTries(trx, memberId);
        return true;
    });
    if (!changed) return jsonError(404, 'member_not_found', 'Family member not found');
    return jsonOk({ ok: true, hasPin: pin !== null });
}
