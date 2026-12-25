import { NextRequest, NextResponse } from 'next/server';
import { DEVICE_AUTH_COOKIE_NAME, sha256hex, getDeviceAuthCookieOptions } from '@/lib/device-auth';
import { tryActivationKey } from '@/lib/server/activation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

type ActivateBody = {
    key?: string;
};

/** Marks this browser as one of the household's devices. */
async function letIn(request: NextRequest, response: NextResponse, secretKey: string): Promise<NextResponse> {
    // Prefer the Host header so the real public hostname is used even behind a reverse proxy
    const hostname = request.headers.get('host') ?? request.nextUrl.hostname;
    response.cookies.set(DEVICE_AUTH_COOKIE_NAME, await sha256hex(secretKey), getDeviceAuthCookieOptions(hostname));
    return response;
}

/** The key typed on the activation page. */
export async function POST(request: NextRequest) {
    const secretKey = process.env.DEVICE_ACCESS_KEY;
    if (!secretKey) {
        return NextResponse.json({ error: 'Device activation is not configured' }, { status: 503 });
    }

    let body: ActivateBody = {};
    try {
        body = (await request.json()) as ActivateBody;
    } catch {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const providedKey = typeof body?.key === 'string' ? body.key.trim() : '';
    if (!providedKey) {
        return NextResponse.json({ error: 'Activation key is required' }, { status: 400 });
    }

    const result = await tryActivationKey(providedKey, secretKey);
    if (!result.ok) {
        if (result.reason === 'too_many_tries') return NextResponse.json({ error: result.message }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(result.retryAfterSeconds) } });
        return NextResponse.json({ error: 'Invalid activation key' }, { status: 403 });
    }
    return letIn(request, NextResponse.json({ ok: true }, { headers: NO_STORE }), secretKey);
}

/**
 * The key in a link, `/?activate=<key>`, which the middleware sends here. A right one opens the app without the key
 * in the address. To a wrong one the server answers as it does to any device it does not know.
 */
export async function GET(request: NextRequest) {
    const secretKey = process.env.DEVICE_ACCESS_KEY;
    const providedKey = request.nextUrl.searchParams.get('activate');
    if (!secretKey || !providedKey) return new NextResponse('Not Found', { status: 404 });

    const result = await tryActivationKey(providedKey, secretKey);
    if (!result.ok) {
        if (result.reason === 'too_many_tries') return new NextResponse(result.message, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(result.retryAfterSeconds) } });
        return new NextResponse('Not Found', { status: 404 });
    }
    // Not a whole address: behind a reverse proxy the server does not know its own.
    return letIn(request, new NextResponse(null, { status: 307, headers: { ...NO_STORE, Location: '/' } }), secretKey);
}
