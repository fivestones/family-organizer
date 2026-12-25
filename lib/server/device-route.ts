import 'server-only';

import type { NextRequest } from 'next/server';
import { isParent } from '@family-organizer/data/session/principal';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { requireRequestFamilyMember } from '@/lib/request-family-member';
import type { AppDatabase } from './db';
import { askedUnderSession, jsonError, requireDeviceAndDatabase, requireSession } from './request-session';

/**
 * A parent asking about the household's devices, from the app on either backend: the list is needed most while the app
 * is still on InstantDB, to see that every device is ready to leave it.
 */
export async function requireParentForDevices(request: NextRequest): Promise<{ ok: true; db: AppDatabase; deviceId: string | null } | { ok: false; response: Response }> {
    const context = await requireDeviceAndDatabase(request);
    if (!context.ok) return context;
    if (askedUnderSession(request)) {
        const asked = await requireSession(request);
        if (!asked.ok) return asked;
        if (!isParent(asked.session.principal)) return { ok: false, response: jsonError(403, 'parent_required', 'Parent access required') };
    } else {
        const asked = await requireRequestFamilyMember(request, { requireParent: true });
        if ('error' in asked) return { ok: false, response: jsonError(asked.status, 'parent_required', asked.error) };
    }
    const device = await getDeviceAuthContextFromNextRequest(request);
    return { ok: true, db: context.db, deviceId: device.authorized ? device.deviceId : null };
}
