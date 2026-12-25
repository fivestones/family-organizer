import { NextRequest, NextResponse } from 'next/server';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { getFamilyMemberById, isInstantFamilyAuthConfigured, verifyFamilyMemberCredentials } from '@/lib/instant-admin';
import { issueMobileShortcutToken, MOBILE_SHORTCUT_CHORE_CAPABILITY } from '@/lib/mobile-shortcut-tokens';
import { clearPinTries, takePinTry, tooManyPinTries } from '@/lib/pin-tries';
import { getDb } from '@/lib/server/db';
import { servesFromPostgres } from '@/lib/server/installation';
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

function failureStatusForCredentialError(message: string) {
    if (message === 'Family member not found') return 404;
    if (message === 'Incorrect PIN') return 403;
    if (message === 'PIN is required') return 400;
    return 500;
}

export async function POST(request: NextRequest) {
    const deviceAuth = getDeviceAuthContextFromNextRequest(request);
    if (!deviceAuth.authorized) {
        const reason = 'reason' in deviceAuth ? deviceAuth.reason : 'unknown';
        return noStoreJson({ error: 'Unauthorized device', reason }, 401);
    }
    if (deviceAuth.source !== 'bearer') {
        return noStoreJson({ error: 'Unauthorized device', reason: 'bearer_required' }, 401);
    }

    const onPostgres = await servesFromPostgres();
    if (!onPostgres && !isInstantFamilyAuthConfigured()) {
        return noStoreJson({ error: 'Instant auth is not configured' }, 503);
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

    if (onPostgres) {
        // The same steps as below, against Postgres: the member is a parent, their PIN is right, and a token is issued.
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
            issuedPlatform: deviceAuth.mobileSession.platform,
            issuedDeviceName: deviceAuth.mobileSession.deviceName || null,
        });
        return noStoreJson({ shortcutToken: issued.token, parentFamilyMemberId: issued.parentFamilyMemberId, label: issued.label });
    }

    const member = (await getFamilyMemberById(familyMemberId)) as any;
    if (!member) {
        return noStoreJson({ error: 'Family member not found' }, 404);
    }
    if (member.role !== 'parent') {
        return noStoreJson({ error: 'Selected member is not a parent' }, 403);
    }
    const waitMs = member.pinHash && typeof body.pin === 'string' && body.pin.trim() ? takePinTry(member.id) : 0;
    if (waitMs > 0) return tooManyTries(waitMs);

    try {
        await verifyFamilyMemberCredentials(familyMemberId, body.pin);
        clearPinTries(member.id);
        const issued = await issueMobileShortcutToken({
            capability: MOBILE_SHORTCUT_CHORE_CAPABILITY,
            label,
            parentFamilyMemberId: familyMemberId,
            issuedPlatform: deviceAuth.mobileSession.platform,
            issuedDeviceName: deviceAuth.mobileSession.deviceName || null,
        });
        return noStoreJson({
            shortcutToken: issued.token,
            parentFamilyMemberId: issued.parentFamilyMemberId,
            label: issued.label,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to issue shortcut token';
        return noStoreJson({ error: message }, failureStatusForCredentialError(message));
    }
}
