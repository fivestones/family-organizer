import { NextRequest, NextResponse } from 'next/server';
import { getDeviceAuthContextFromNextRequest } from '@/lib/device-auth-server';
import { addQueueItem, NoSuchCategoryError } from '@/lib/server/content-queue';
import { getDb } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

interface AddItemBody {
    categorySlug: string;
    title: string;
    richTextContent?: string;
    linkUrl?: string;
    durationMs?: number;
}

export async function POST(request: NextRequest) {
    const deviceAuth = await getDeviceAuthContextFromNextRequest(request);
    if (!deviceAuth.authorized) {
        const reason = 'reason' in deviceAuth ? deviceAuth.reason : 'unknown';
        return NextResponse.json(
            { error: 'Unauthorized device', reason },
            { status: 401 },
        );
    }

    let body: AddItemBody;
    try {
        body = (await request.json()) as AddItemBody;
    } catch {
        return NextResponse.json(
            { error: 'Invalid request body' },
            { status: 400 },
        );
    }

    if (!body.categorySlug || !body.title) {
        return NextResponse.json(
            { error: 'categorySlug and title are required' },
            { status: 400 },
        );
    }

    try {
        return NextResponse.json(await addQueueItem(getDb(), body), { status: 201, headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
        if (error instanceof NoSuchCategoryError) return NextResponse.json({ error: error.message }, { status: 404 });
        console.error('Failed to add content queue item', error);
        return NextResponse.json(
            { error: 'Failed to add item to queue' },
            { status: 500, headers: { 'Cache-Control': 'no-store' } },
        );
    }
}
