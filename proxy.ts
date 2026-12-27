// The gate every request passes: it knows the household's devices from everyone else, and which app's pages to show.
// Next.js runs it on Node, in the server's own process, so it can ask the database about a device.
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { INSTALLATION_HEADER, installationHeader, WRITES_FROZEN_MESSAGE } from '@family-organizer/data/session/check-in';
import { isSelfAuthenticatingApiPath, isServedWhileFrozen } from '@/lib/device-auth';
import { recognizeBrowser } from '@/lib/device-auth-server';
import { lastReadConfig } from '@/lib/server/installation';
import { mayWriteWhileFrozen } from '@/lib/server/sessions';

// 2. Paths that are always allowed (e.g., static assets, manifest)
// You might want to allow manifest.json so the PWA is recognized,
// but blocking it until auth is also fine.
const PUBLIC_FILE_EXTENSIONS = ['.ico', '.png', '.jpg', '.jpeg', '.svg', '.css', '.js', '.mjs', '.ttf', '.woff', '.woff2'];
const PUBLIC_ALLOWLIST_PATHS = [
    '/manifest.json',
    '/manifest.webmanifest',
    '/offline.html',
    '/activate',
    // The activation page as the app on PowerSync has it, which /activate is shown from on such a deployment.
    '/sync/activate',
    '/api/health',
    '/api/device-activate',
];
const PUBLIC_ALLOWLIST_PREFIXES = ['/api/mobile/'];

const POWERSYNC_HOME = '/sync';
const isPowerSyncPage = (pathname: string) => pathname === POWERSYNC_HOME || pathname.startsWith(`${POWERSYNC_HOME}/`);
/** A page of the app, as opposed to an API route or one of the files a page loads. */
const isAppPage = (pathname: string) => !pathname.startsWith('/api/') && !pathname.startsWith('/_next/') && !pathname.startsWith('/@powersync/') && !/\.[a-z0-9]+$/i.test(pathname);

export async function proxy(request: NextRequest) {
    const response = await admit(request);
    const { pathname } = request.nextUrl;
    // Safari keeps a page that has been left, as it was, for the way back to it. A page of the app on PowerSync kept like
    // that still holds the local database, and the next page would wait for it without end. It keeps none sent like this.
    if (isPowerSyncPage(pathname) || (process.env.DATA_BACKEND === 'powersync' && isAppPage(pathname))) response.headers.set('Cache-Control', 'no-store');
    // The health report is asked for by machines, and does its own looking at the database.
    if (!pathname.startsWith('/api/') || pathname === '/api/health') return response;

    const says = await lastReadConfig();
    if (says.installationId === undefined) return response;
    // While the app is being moved nothing of the family's may change, by any route, on either backend.
    const letThrough = response.headers.get('x-middleware-next') === '1';
    const answer =
        letThrough && says.writesFrozen && !isServedWhileFrozen(request.method, pathname) && !(await mayWriteWhileFrozen(request.headers))
            ? NextResponse.json({ error: WRITES_FROZEN_MESSAGE, code: 'writes_frozen' }, { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } })
            : response;
    answer.headers.set(INSTALLATION_HEADER, installationHeader(says));
    return answer;
}

/** Whether the request gets in, and which app's pages it is shown. */
async function admit(request: NextRequest): Promise<NextResponse> {
    // 1. Read the key INSIDE the function to ensure we get the runtime value
    const SECRET_KEY = process.env.DEVICE_ACCESS_KEY;

    const { pathname, searchParams } = request.nextUrl;

    // --- A. PASS: Check if the request is for a static asset ---
    // We generally allow static files to pass so we don't break browser defaults,
    // but you can block these too if you want extreme strictness.
    if (
        PUBLIC_ALLOWLIST_PATHS.includes(pathname) ||
        PUBLIC_ALLOWLIST_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
        isSelfAuthenticatingApiPath(pathname) ||
        PUBLIC_FILE_EXTENSIONS.some((ext) => pathname.endsWith(ext))
    ) {
        // The activation page too is the app on PowerSync's on a deployment whose clients are on it.
        if (pathname === '/activate' && process.env.DATA_BACKEND === 'powersync') {
            return NextResponse.rewrite(new URL(`${POWERSYNC_HOME}/activate`, request.url));
        }
        return NextResponse.next();
    }

    if (SECRET_KEY) {
        // --- B. PASS: Check if device is already authenticated ---
        if ((await recognizeBrowser(request.cookies)).authorized) {
            // On a deployment whose clients are on PowerSync, every page is shown from the app built on it, which
            // lives under /sync, at the address the old page had. The old pages need InstantDB and are not reached.
            if (process.env.DATA_BACKEND === 'powersync' && isAppPage(pathname) && !isPowerSyncPage(pathname)) {
                return NextResponse.rewrite(new URL(`${POWERSYNC_HOME}${pathname === '/' ? '' : pathname}`, request.url));
            }
            return NextResponse.next();
        }

        // --- C. ACTIVATE: Check if this is the Magic Link ---
        // URL Pattern: https://your-site.com/?activate=SUPER_SECRET_KEY
        // The route looks at the key, and counts wrong ones.
        const activationKey = searchParams.get('activate');
        if (activationKey && request.method === 'GET' && !pathname.startsWith('/api/')) {
            return NextResponse.rewrite(new URL(`/api/device-activate?activate=${encodeURIComponent(activationKey)}`, request.url));
        }
    }

    // --- D. BLOCK: Deny everything else ---
    // If they aren't authorized and aren't providing the key,
    // rewrite the URL to a 404 page or return a raw 404/403.

    // Option 2: Return a raw JSON error (Good for APIs)
    if (pathname.startsWith('/api')) {
        return new NextResponse(JSON.stringify({ error: 'Unauthorized Device' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
        });
    }

    // Option 3: Hard 404 for the main page.
    // This effectively makes the server "ghost" the user.
    return new NextResponse('Not Found', { status: 404 });
}

// Configure which paths this runs on
export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         */
        '/((?!_next/static|_next/image|favicon.ico).*)',
    ],
};
