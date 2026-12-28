import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/server/db';
import { checkShortcutToken, listShortcutFamilyMembers, SHORTCUT_CHORE_CAPABILITY, SHORTCUT_TOKEN_HEADER } from '@/lib/server/shortcuts';

export const dynamic = 'force-dynamic';

function noStoreJson(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(request: NextRequest) {
    const db = getDb();
    const auth = await checkShortcutToken(db, request.headers.get(SHORTCUT_TOKEN_HEADER), SHORTCUT_CHORE_CAPABILITY);
    if (!auth.ok) return noStoreJson({ error: 'Unauthorized shortcut', reason: auth.reason }, 401);
    return noStoreJson({ familyMembers: await listShortcutFamilyMembers(db) });
}
