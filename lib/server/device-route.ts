import 'server-only';

import type { NextRequest } from 'next/server';
import { isParent } from '@family-organizer/data/session/principal';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import type { AppDatabase } from './db';
import { jsonError, requireSession } from './request-session';

/** A parent asking about the household's devices, and which of them is being used to ask. */
export async function requireParentForDevices(request: NextRequest): Promise<{ ok: true; db: AppDatabase; deviceId: string | null } | { ok: false; response: Response }> {
    const asked = await requireSession(request);
    if (!asked.ok) return asked;
    if (!isParent(asked.session.principal)) return { ok: false, response: jsonError(403, 'parent_required', 'Parent access required') };
    const device = await getDeviceAuthContextFromNextRequest(request);
    return { ok: true, db: asked.db, deviceId: device.authorized ? device.deviceId : null };
}
