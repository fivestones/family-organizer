import { NextRequest } from 'next/server';
import { requireParentForDevices } from '@/lib/server/device-route';
import { endSharedAccess, listDevices } from '@/lib/server/devices';
import { jsonError, jsonOk } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

/** Lets in only the devices on the list from now on, and no longer what every device used to share. */
export async function DELETE(request: NextRequest) {
    const asked = await requireParentForDevices(request);
    if (!asked.ok) return asked.response;
    // The one asking would be shut out with the rest. It is on the list as soon as it has checked in.
    if (!asked.deviceId) return jsonError(409, 'not_listed_yet', 'This device is not on the list yet. Reload the page and try again.');
    await endSharedAccess(asked.db);
    return jsonOk(await listDevices(asked.db, asked.deviceId));
}
