import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import { renameGroup } from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

/** Names a group, or takes its name away. */
export async function POST(request: NextRequest, context: { params: Promise<{ threadId: string }> }) {
    const { threadId } = await context.params;
    return serveMessaging(request, 'Unable to rename the group', (db, actor, { title }) => renameGroup(db, actor, { threadId, title }));
}
