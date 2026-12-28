import { NextRequest, NextResponse } from 'next/server';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { tooManyPinTries } from '@/lib/pin-tries';
import { getDb } from '@/lib/server/db';
import { issueShortcutToken, SHORTCUT_CHORE_CAPABILITY } from '@/lib/server/shortcuts';
import { verifySignIn } from '@/lib/server/sign-in';

export const dynamic = 'force-dynamic';

type ShortcutTokenRequestBody = {
    familyMemberId?: string;
    label?: string;
    pin?: string;
};

function noStoreJson(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function tooManyTries(waitMs: number) {
    const { message, retryAfterSeconds } = tooManyPinTries(waitMs);
    return NextResponse.json({ error: message }, { status: 429, headers: { 'Retry-After': String(retryAfterSeconds), 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
    const deviceAuth = await getDeviceAuthContextFromNextRequest(request);
    if (!deviceAuth.authorized) {
        const reason = 'reason' in deviceAuth ? deviceAuth.reason : 'unknown';
        return noStoreJson({ error: 'Unauthorized device', reason }, 401);
    }
    if (deviceAuth.source !== 'bearer') {
        return noStoreJson({ error: 'Unauthorized device', reason: 'bearer_required' }, 401);
    }

    let body: ShortcutTokenRequestBody = {};
    try {
        body = (await request.json()) as ShortcutTokenRequestBody;
    } catch {
        return noStoreJson({ error: 'Invalid request body' }, 400);
    }

    const familyMemberId = typeof body.familyMemberId === 'string' ? body.familyMemberId.trim() : '';
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 120) : '';
    if (!familyMemberId) {
        return noStoreJson({ error: 'familyMemberId is required' }, 400);
    }
    if (!label) {
        return noStoreJson({ error: 'label is required' }, 400);
    }

    const db = getDb();
    const parent = /^[0-9a-f-]{36}$/i.test(familyMemberId) ? await db.selectFrom('family_members').select('role').where('id', '=', familyMemberId).executeTakeFirst() : undefined;
    const checked = parent?.role === 'parent' ? await verifySignIn(db, familyMemberId, body.pin) : null;
    if (!checked?.ok) {
        if (!parent) return noStoreJson({ error: 'Family member not found' }, 404);
        if (!checked) return noStoreJson({ error: 'Selected member is not a parent' }, 403);
        if (checked.reason === 'too_many_tries') return tooManyTries(checked.waitMs);
        return checked.reason === 'pin_required' ? noStoreJson({ error: 'PIN is required' }, 400) : noStoreJson({ error: 'Incorrect PIN' }, 403);
    }
    const issued = await issueShortcutToken(db, {
        capability: SHORTCUT_CHORE_CAPABILITY,
        label,
        parentFamilyMemberId: familyMemberId,
        issuedPlatform: deviceAuth.platform,
        issuedDeviceName: deviceAuth.deviceName,
    });
    return noStoreJson({ shortcutToken: issued.token, parentFamilyMemberId: issued.parentFamilyMemberId, label: issued.label });
}
