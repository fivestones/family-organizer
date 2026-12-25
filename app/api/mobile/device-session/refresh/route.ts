import { NextRequest, NextResponse } from 'next/server';
import { extractBearerTokenFromAuthorizationHeader, refreshPhoneAccess } from '@/lib/device-auth-server';

export const dynamic = 'force-dynamic';

function noStoreJson(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
    const bearer = extractBearerTokenFromAuthorizationHeader(request.headers.get('authorization'));
    const result = await refreshPhoneAccess(bearer);
    if ('reason' in result) return noStoreJson({ error: 'Unauthorized device', reason: result.reason }, 401);

    return noStoreJson({
        deviceSessionToken: result.token,
        expiresAt: result.expiresAt,
        sessionId: result.sessionId,
    });
}
