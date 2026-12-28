import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import * as messaging from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to mark thread as read', (db, actor, body) => messaging.markThreadRead(db, actor, { threadId, lastReadMessageId: body.lastReadMessageId }));
}
