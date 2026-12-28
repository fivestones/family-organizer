import type { NextRequest } from 'next/server';
import { serveMessaging } from '@/lib/server/message-route';
import * as messaging from '@/lib/server/messaging';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
    return serveMessaging(request, 'Unable to register push device', async (db, actor, body) => ({ device: await messaging.registerPushDevice(db, actor, body) }));
}
