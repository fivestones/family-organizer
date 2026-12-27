import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import { addToGroup } from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

/** Puts more people in a group. */
export async function POST(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to add to the group', (db, actor, { participantIds }) => addToGroup(db, actor, { threadId, participantIds }));
}
