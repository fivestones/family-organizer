import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    return serveMessaging(request, 'Unable to tell the time', async () => ({ serverNow: new Date().toISOString() }));
}
