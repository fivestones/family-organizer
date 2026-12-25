import { NextRequest } from 'next/server';
import { requireParentForDevices } from '@/lib/server/device-route';
import { listDevices, nameDevice, removeDevice } from '@/lib/server/devices';
import { jsonError, jsonOk } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ deviceId: string }> };

/** Names a device, or with an empty name lets it go by what it says of itself. */
export async function PUT(request: NextRequest, { params }: Params) {
    const asked = await requireParentForDevices(request);
    if (!asked.ok) return asked.response;
    const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
    if (!body || typeof body.name !== 'string') return jsonError(400, 'invalid_body', 'Give the device a name');
    if (!(await nameDevice(asked.db, (await params).deviceId, body.name))) return jsonError(404, 'device_not_found', 'That device is not on the list');
    return jsonOk(await listDevices(asked.db, asked.deviceId));
}

/** Shuts a device out. Not the one this is asked from, which would leave nobody to see what happened. */
export async function DELETE(request: NextRequest, { params }: Params) {
    const asked = await requireParentForDevices(request);
    if (!asked.ok) return asked.response;
    const { deviceId } = await params;
    if (deviceId === asked.deviceId) return jsonError(400, 'this_device', 'This is the device you are using. Remove it from another one.');
    if (!(await removeDevice(asked.db, deviceId))) return jsonError(404, 'device_not_found', 'That device is not on the list');
    return jsonOk(await listDevices(asked.db, asked.deviceId));
}
