import { describe, expect, it } from 'vitest';
import { deviceRequest } from '@/test/utils/family-fixture';

describe('GET /api/health', () => {
    it('answers a container health check, or anyone else, with nothing but that it is up', async () => {
        const { GET } = await import('@/app/api/health/route');
        const response = await GET(deviceRequest('/api/health', { activated: false }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
    });

    it('says more to an activated device', async () => {
        const { GET } = await import('@/app/api/health/route');
        const response = await GET(deviceRequest('/api/health'));

        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.ok).toBe(true);
        expect(body.service).toBe('family-organizer');
        expect(typeof body.timestamp).toBe('string');
    });
});
