import { NextRequest, NextResponse } from 'next/server';
import { isParent } from '@family-organizer/data/session/principal';
import { listS3Files } from '@/lib/s3-file-service';
import { jsonError, requireSession } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const asked = await requireSession(request);
    if (!asked.ok) return asked.response;
    if (!isParent(asked.session.principal)) return jsonError(403, 'parent_required', 'Parent access required');

    try {
        const files = await listS3Files();
        return NextResponse.json(
            {
                files: files.map((file) => ({
                    key: file.key,
                    size: file.size,
                    lastModified: file.lastModified ? file.lastModified.toISOString() : undefined,
                })),
            },
            { headers: { 'Cache-Control': 'no-store' } }
        );
    } catch (error) {
        console.error('Error listing mobile files', error);
        return NextResponse.json({ error: 'Failed to list files' }, { status: 500 });
    }
}

