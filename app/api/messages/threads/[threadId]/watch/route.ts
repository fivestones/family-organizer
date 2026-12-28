import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import * as messaging from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to watch thread', (db, actor) => messaging.watchThread(db, actor, { threadId }));
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to leave watch mode', (db, actor) => messaging.stopWatchingThread(db, actor, { threadId }));
}
