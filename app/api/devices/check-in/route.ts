import { NextRequest } from 'next/server';
import { getDeviceTokenCookieOptions, DEVICE_TOKEN_COOKIE_NAME } from '@/lib/device-auth';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { describeBrowser } from '@/lib/device-description';
import { getDb, isPostgresConfigured } from '@/lib/server/db';
import { admitDevice, parseReport, recordCheckIn } from '@/lib/server/devices';
import { readClientConfig } from '@/lib/server/installation';
import { jsonError, jsonOk, SESSION_TOKEN_HEADER } from '@/lib/server/request-session';
import { findSession } from '@/lib/server/sessions';

export const dynamic = 'force-dynamic';

/**
 * A device says which build it runs and what it has not sent, and is told what the server says: which backend to be
 * on, whether changes are paused, and the oldest build that may run. Each does so as it starts, when it comes back to
 * the front, and every minute while it is on screen. It is also where a browser let in before each device had a token
 * of its own is given one, without anybody having to do anything.
 */
export async function POST(request: NextRequest) {
    const device = await getDeviceAuthContextFromNextRequest(request);
    if ('reason' in device) return jsonError(401, device.reason === 'removed' ? 'device_removed' : 'unauthorized_device', 'Unauthorized device');
    const report = parseReport(await request.json().catch(() => null));
    if (!report) return jsonError(400, 'invalid_body', 'Not a device report');
    if (!isPostgresConfigured()) return jsonOk({ backend: 'instant' });

    const db = getDb();
    const session = await findSession(db, request.headers.get(SESSION_TOKEN_HEADER));
    const familyMemberId = session ? session.principal.familyMemberId : report.familyMemberId;
    const describedAs = device.source === 'cookie' ? describeBrowser(request.headers.get('user-agent'), report) : null;

    const admitted = !device.deviceId && device.source === 'cookie' ? await admitDevice(db, { kind: 'browser', id: report.browserId, describedAs }) : null;
    if (!device.deviceId && device.source === 'cookie' && !admitted) return jsonError(401, 'device_removed', 'Unauthorized device');
    const deviceId = device.deviceId ?? admitted?.deviceId;
    if (deviceId) await recordCheckIn(db, deviceId, { ...report, familyMemberId, describedAs });

    const response = jsonOk(await readClientConfig(session?.principal.familyMemberId ?? null));
    if (admitted) response.cookies.set(DEVICE_TOKEN_COOKIE_NAME, admitted.token, getDeviceTokenCookieOptions());
    return response;
}
