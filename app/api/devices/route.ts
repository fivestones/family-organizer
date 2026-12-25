import { NextRequest } from 'next/server';
import { requireParentForDevices } from '@/lib/server/device-route';
import { listDevices } from '@/lib/server/devices';
import { jsonOk } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

/** Every device the household has let in, for a parent. */
export async function GET(request: NextRequest) {
    const asked = await requireParentForDevices(request);
    if (!asked.ok) return asked.response;
    return jsonOk(await listDevices(asked.db, asked.deviceId));
}
