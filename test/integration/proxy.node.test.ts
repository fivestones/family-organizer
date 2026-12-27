import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

// SHA-256('test-device-key')
const EXPECTED_TOKEN = 'dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6';
const VALID_COOKIE = `activation_token=${EXPECTED_TOKEN}`;

describe('the gate', () => {
    beforeEach(() => {
        process.env.DEVICE_ACCESS_KEY = 'test-device-key';
        (process.env as any).NODE_ENV = 'test';
    });

    it('returns 401 JSON for unauthorized API requests', async () => {
        const response = await proxy(new NextRequest('http://localhost:3000/api/instant-auth-token'));
        expect(response.status).toBe(401);
        expect(await response.text()).toContain('Unauthorized Device');
    });

    it('returns hard 404 for unauthorized page requests', async () => {
        const response = await proxy(new NextRequest('http://localhost:3000/'));
        expect(response.status).toBe(404);
        expect(await response.text()).toBe('Not Found');
    });

    it('hands the key in an activation link to the route that counts wrong ones, from any page', async () => {
        const sentTo = async (path: string, init: { method?: string; headers?: Record<string, string> } = {}) => (await proxy(new NextRequest(`http://localhost:3000${path}`, init))).headers.get('x-middleware-rewrite');

        expect(await sentTo('/?activate=test-device-key')).toBe('http://localhost:3000/api/device-activate?activate=test-device-key');
        expect(await sentTo('/calendar?activate=a%20wrong%26one&month=3')).toBe('http://localhost:3000/api/device-activate?activate=a%20wrong%26one');
        // A device that is in already goes where the link points, and an API route is never a way in.
        expect(await sentTo('/?activate=test-device-key', { headers: { cookie: VALID_COOKIE } })).toBeNull();
        expect((await proxy(new NextRequest('http://localhost:3000/api/files?activate=test-device-key'))).status).toBe(401);
        expect((await proxy(new NextRequest('http://localhost:3000/?activate='))).status).toBe(404);
    });

    it('passes through when the device auth cookie is present', async () => {
        const response = await proxy(
            new NextRequest('http://localhost:3000/', {
                headers: { cookie: VALID_COOKIE },
            })
        );

        expect(response.headers.get('x-middleware-next')).toBe('1');
    });

    it('allows offline shell and manifest assets without device auth', async () => {
        const [manifestResponse, offlineResponse, activateResponse, deviceActivateApiResponse, mobileApiResponse, calendarSyncRunResponse] =
            await Promise.all([
                proxy(new NextRequest('http://localhost:3000/manifest.json')),
                proxy(new NextRequest('http://localhost:3000/offline.html')),
                proxy(new NextRequest('http://localhost:3000/activate')),
                proxy(new NextRequest('http://localhost:3000/api/device-activate')),
                proxy(new NextRequest('http://localhost:3000/api/mobile/device-activate')),
                proxy(new NextRequest('http://localhost:3000/api/calendar-sync/apple/run')),
            ]);

        expect(manifestResponse.headers.get('x-middleware-next')).toBe('1');
        expect(offlineResponse.headers.get('x-middleware-next')).toBe('1');
        expect(activateResponse.headers.get('x-middleware-next')).toBe('1');
        expect(deviceActivateApiResponse.headers.get('x-middleware-next')).toBe('1');
        expect(mobileApiResponse.headers.get('x-middleware-next')).toBe('1');
        expect(calendarSyncRunResponse.headers.get('x-middleware-next')).toBe('1');
    });

    it('blocks legacy upload and delete-image routes without device auth', async () => {
        const [uploadApiResponse, deleteImageApiResponse] = await Promise.all([
            proxy(new NextRequest('http://localhost:3000/api/upload')),
            proxy(new NextRequest('http://localhost:3000/api/delete-image')),
        ]);

        expect(uploadApiResponse.status).toBe(401);
        expect(await uploadApiResponse.text()).toContain('Unauthorized Device');
        expect(deleteImageApiResponse.status).toBe(401);
        expect(await deleteImageApiResponse.text()).toContain('Unauthorized Device');
    });

    it('shows the app built on PowerSync at every page\'s own address, on a deployment whose clients are on it', async () => {
        const at = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: VALID_COOKIE } }));
        const shown = async (path: string) => (await at(path)).headers.get('x-middleware-rewrite');

        // On InstantDB, as every deployment was: each page is its own.
        expect(await shown('/calendar')).toBeNull();
        expect((await proxy(new NextRequest('http://localhost:3000/activate'))).headers.get('x-middleware-rewrite')).toBeNull();

        process.env.DATA_BACKEND = 'powersync';
        try {
            expect(await shown('/')).toBe('http://localhost:3000/sync');
            expect(await shown('/calendar')).toBe('http://localhost:3000/sync/calendar');
            expect(await shown('/task-series/abc')).toBe('http://localhost:3000/sync/task-series/abc');
            // Already there, or not a page at all: left alone.
            expect(await shown('/sync/settings')).toBeNull();
            expect(await shown('/api/client-config')).toBeNull();
            expect(await shown('/@powersync/worker.js')).toBeNull();
            // An unactivated device still gets nothing, but the activation page, which is the new app's too.
            expect((await proxy(new NextRequest('http://localhost:3000/calendar'))).status).toBe(404);
            expect((await proxy(new NextRequest('http://localhost:3000/activate'))).headers.get('x-middleware-rewrite')).toBe('http://localhost:3000/sync/activate');
        } finally {
            delete process.env.DATA_BACKEND;
        }
    });

    it('has no browser keep a page of the app on PowerSync that was left, which would go on holding the local database', async () => {
        const kept = async (path: string) => (await proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: VALID_COOKIE } }))).headers.get('cache-control');

        expect([await kept('/sync/messages'), await kept('/messages')]).toEqual(['no-store', null]);
        process.env.DATA_BACKEND = 'powersync';
        try {
            expect([await kept('/'), await kept('/messages'), await kept('/@powersync/worker.js')]).toEqual(['no-store', 'no-store', null]);
        } finally {
            delete process.env.DATA_BACKEND;
        }
    });
});
