import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import * as messaging from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

// Who has a thread open, and who is writing in it, for the app on PowerSync. The app on InstantDB has Instant's
// rooms for this and never asks here.

export async function POST(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to say who is here', (db, actor, body) => messaging.threadPresence(db, actor, { ...body, threadId }));
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to leave the thread', (db, actor) => messaging.leaveThreadPresence(db, actor, { threadId }));
}
