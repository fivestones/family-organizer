import type { NextRequest } from 'next/server';
import { ExchangeRatesNotConfiguredError, refreshExchangeRates } from '@/lib/server/exchange-rates';
import { jsonError, jsonOk, requireSession } from '@/lib/server/request-session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const context = await requireSession(request);
    if (!context.ok) return context.response;
    try {
        return jsonOk(await refreshExchangeRates(context.db));
    } catch (error) {
        if (error instanceof ExchangeRatesNotConfiguredError) return jsonError(503, 'rates_not_configured', error.message);
        console.error('Failed to refresh exchange rates:', error);
        return jsonError(502, 'rates_unavailable', 'Could not update exchange rates.');
    }
}
