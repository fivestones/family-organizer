import { NextRequest, NextResponse } from 'next/server';
import { WRITES_FROZEN_MESSAGE } from '@family-organizer/data/session/check-in';
import { getDb } from '@/lib/server/db';
import { writesAreFrozen } from '@/lib/server/installation';
import { checkShortcutToken, createShortcutChore, SHORTCUT_CHORE_CAPABILITY, SHORTCUT_TOKEN_HEADER } from '@/lib/server/shortcuts';

export const dynamic = 'force-dynamic';

type ShortcutCreateChoreBody = {
    assigneeFamilyMemberId?: string;
    title?: string;
};

function noStoreJson(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function statusForCreateError(message: string) {
    if (message === 'Title is required') return 400;
    if (message === 'assigneeFamilyMemberId is required') return 400;
    if (message === 'Assignee not found') return 404;
    return 500;
}

export async function POST(request: NextRequest) {
    const db = getDb();
    const auth = await checkShortcutToken(db, request.headers.get(SHORTCUT_TOKEN_HEADER), SHORTCUT_CHORE_CAPABILITY);
    if (!auth.ok) return noStoreJson({ error: 'Unauthorized shortcut', reason: auth.reason }, 401);
    const body = (await request.json().catch(() => null)) as ShortcutCreateChoreBody | null;
    if (!body) return noStoreJson({ error: 'Invalid request body' }, 400);
    if (await writesAreFrozen(db)) return noStoreJson({ error: WRITES_FROZEN_MESSAGE }, 503);
    try {
        return noStoreJson(await createShortcutChore(db, { title: String(body.title || ''), assigneeFamilyMemberId: String(body.assigneeFamilyMemberId || '') }));
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to create chore';
        const status = statusForCreateError(message);
        if (status === 500) console.error('Failed to create a chore for a shortcut', error);
        return noStoreJson({ error: status === 500 ? 'Failed to create chore' : message }, status);
    }
}
