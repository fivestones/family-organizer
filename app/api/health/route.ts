import { NextResponse, type NextRequest } from 'next/server';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { getDb, isPostgresConfigured } from '@/lib/server/db';
import { readDataHealth } from '@/lib/server/health';

export const dynamic = 'force-dynamic';

// Answers the container's health check with `ok`, which means only that the app is up, so a missed backup never
// restarts the container. To an activated device it also says how the database, the sync service and the backups are
// doing: `data.attention` lists what someone should look at. A deployment with no Postgres, which is every one still
// on InstantDB, has no `data`.
export async function GET(request: NextRequest) {
    const headers = { 'Cache-Control': 'no-store' };
    if (!(await getDeviceAuthContextFromNextRequest(request)).authorized) return NextResponse.json({ ok: true }, { headers });

    const data = isPostgresConfigured() ? await readDataHealth(getDb()) : undefined;
    return NextResponse.json({ ok: true, service: 'family-organizer', timestamp: new Date().toISOString(), ...(data ? { data } : {}) }, { headers });
}
