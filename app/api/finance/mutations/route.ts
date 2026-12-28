import type { NextRequest } from 'next/server';

import type { FinanceRequest } from '@family-organizer/data/finance/types';
import { executeFinanceRequest, FinanceError } from '@/lib/server/finance';
import { jsonError, jsonOk, requireSession } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

/** Every change to money, asked for under the app's own session. */
export async function POST(request: NextRequest) {
    const context = await requireSession(request);
    if (!context.ok) return context.response;

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return jsonError(400, 'invalid_body', 'Invalid request body');
    }

    try {
        return jsonOk({ result: await executeFinanceRequest(context.db, context.session.principal, body as FinanceRequest) });
    } catch (error) {
        if (error instanceof FinanceError) return jsonError(error.status, error.code ?? 'finance_refused', error.message);
        console.error('Finance request failed:', error);
        return jsonError(500, 'finance_failed', 'Finance change failed.');
    }
}
