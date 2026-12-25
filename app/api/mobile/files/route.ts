import { NextRequest, NextResponse } from 'next/server';
import { isParent } from '@family-organizer/data/session/principal';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { requireRequestFamilyMember } from '@/lib/request-family-member';
import { listS3Files } from '@/lib/s3-file-service';
import { askedUnderSession, jsonError, requireSession } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

/** Null for a parent, whichever app they are logged in to. Otherwise the answer that turns the request away. */
async function refuseUnlessParent(request: NextRequest): Promise<NextResponse | null> {
    if (askedUnderSession(request)) {
        const context = await requireSession(request);
        if (!context.ok) return context.response;
        return isParent(context.session.principal) ? null : jsonError(403, 'parent_required', 'Parent access required');
    }
    const context = await requireRequestFamilyMember(request, { requireParent: true });
    return 'error' in context ? NextResponse.json({ error: context.error }, { status: context.status }) : null;
}

export async function GET(request: NextRequest) {
    const deviceAuth = await getDeviceAuthContextFromNextRequest(request);
    if (!deviceAuth.authorized) {
        return NextResponse.json({ error: 'Unauthorized device' }, { status: 401 });
    }

    try {
        const refused = await refuseUnlessParent(request);
        if (refused) return refused;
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

