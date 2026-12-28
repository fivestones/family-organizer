import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import * as messaging from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ messageId: string }> }) {
    const { messageId } = await context.params;
    return serveMessaging(request, 'Unable to edit message', (db, actor, body) => messaging.editMessage(db, actor, { messageId, body: body.body }));
}
