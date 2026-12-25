import type { NextRequest } from 'next/server';
import { createFirstParent, firstParentStatus } from '@/lib/server/first-parent';
import { jsonError, jsonOk, requireDeviceAndDatabase } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const context = await requireDeviceAndDatabase(request);
    if (!context.ok) return context.response;
    return jsonOk({ status: await firstParentStatus(context.db) });
}

export async function POST(request: NextRequest) {
    const context = await requireDeviceAndDatabase(request);
    if (!context.ok) return context.response;

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!name || name.length > 100 || /[\u0000-\u001f]/.test(name)) return jsonError(400, 'invalid_name', 'Enter a name of up to 100 characters.');
    if (typeof body?.pin !== 'string' || !/^\d{4,6}$/.test(body.pin)) return jsonError(400, 'invalid_pin', 'Choose a PIN with 4 to 6 digits.');
    if (!/^[0-9a-f]{32}$/.test(code)) return jsonError(400, 'invalid_code', 'Paste the full setup code from the server.');

    const result = await createFirstParent(context.db, { name, pin: body.pin, code });
    if (result.status === 'created') return jsonOk({ familyMemberId: result.familyMemberId });
    if (result.status === 'invalid_code') return jsonError(403, result.status, 'This setup code is incorrect or expired. Generate a new code on the server.');
    if (result.status === 'frozen') return jsonError(409, result.status, 'Changes are paused. Try again when the server allows changes.');
    return jsonError(409, result.status, 'First parent setup is closed. Reload to sign in.');
}
