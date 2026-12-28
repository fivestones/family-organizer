import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/device-activate/route';
import { POST as activatePhone } from '@/app/api/mobile/device-activate/route';
import { activationKeyConcern } from '@/lib/server/activation';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Letting a device in: with the key typed on the activation page, in a link, or by the phone. Each is given a token of
// its own.
const TOKEN_COOKIE = /^device_token=[\w-]{43};/;
const NOON = new Date('2026-03-10T12:00:00.000Z').getTime();

const json = (url: string, body: unknown) => new NextRequest(`http://localhost:3000${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const typed = (key?: string) => POST(json('/api/device-activate', { key }));
const phone = (accessKey: string) => activatePhone(json('/api/mobile/device-activate', { accessKey, platform: 'ios' }));
const link = (key: string, origin = 'http://localhost:3000') =>
    GET(new NextRequest(`${origin}/api/device-activate?activate=${encodeURIComponent(key)}`, { headers: { host: new URL(origin).host } }));

let database: TestDatabase;
beforeEach(async () => {
    process.env.DEVICE_ACCESS_KEY = 'test-device-key';
    delete process.env.DEVICE_AUTH_COOKIE_DOMAIN;
    database = await createTestDatabase();
});
afterEach(() => database.close());

describe('POST /api/device-activate', () => {
    it('requires a key', async () => {
        const response = await typed();
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: 'Activation key is required' });
    });

    it('rejects invalid keys', async () => {
        const response = await typed('wrong-key');
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Invalid activation key' });
    });

    it('sets the device auth cookie on success', async () => {
        const response = await typed('test-device-key');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
        expect(response.headers.get('set-cookie')).toMatch(TOKEN_COOKIE);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });
});

describe('an activation link', () => {
    it('sets the cookie and opens the app, without the key in the address', async () => {
        const response = await link('test-device-key');
        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe('/');
        expect(response.headers.get('set-cookie')).toMatch(TOKEN_COOKIE);
    });

    it('with a wrong key gets what any unknown device gets', async () => {
        const response = await link('wrong-key');
        expect([response.status, await response.text(), response.headers.get('set-cookie')]).toEqual([404, 'Not Found', null]);
    });

    it('sets a cookie for this address alone, unless a domain is set to share it on', async () => {
        const cookie = async () => (await link('test-device-key', 'http://fam.domain.com')).headers.get('set-cookie');
        expect(await cookie()).not.toContain('Domain=');
        process.env.DEVICE_AUTH_COOKIE_DOMAIN = 'domain.com';
        expect(await cookie()).toContain('Domain=.domain.com');
    });
});

describe('wrong keys', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: NOON }));
    afterEach(() => void vi.useRealTimers());

    it('are counted together whichever way they are given, and then no key is looked at for a while', async () => {
        for (let n = 0; n < 4; n += 1) expect((await typed(`wrong-${n}`)).status).toBe(403);
        for (let n = 0; n < 3; n += 1) expect((await link(`wrong-${n}`)).status).toBe(404);
        for (let n = 0; n < 3; n += 1) expect((await phone(`wrong-${n}`)).status).toBe(403);

        // Not even the right one, or the wait would tell a guesser nothing had changed.
        const waiting = await typed('test-device-key');
        expect([waiting.status, waiting.headers.get('retry-after'), await waiting.json()]).toEqual([429, '60', { error: 'Too many wrong activation keys. Try again in a minute.' }]);
        expect(waiting.headers.get('set-cookie')).toBeNull();
        expect((await phone('test-device-key')).status).toBe(429);
        const linked = await link('test-device-key');
        expect([linked.status, await linked.text()]).toEqual([429, 'Too many wrong activation keys. Try again in a minute.']);

        vi.setSystemTime(NOON + 60_000);
        expect((await typed('still-wrong')).status).toBe(403);
        expect((await typed('test-device-key')).headers.get('retry-after')).toBe('120');

        // A right one starts the count again.
        vi.setSystemTime(NOON + 180_000);
        expect((await phone('test-device-key')).status).toBe(200);
        for (let n = 0; n < 10; n += 1) expect((await typed(`wrong-${n}`)).status).toBe(403);
        expect((await typed('test-device-key')).status).toBe(429);
    });
});

describe('a key short enough to guess', () => {
    it('is pointed out, and a long one is not', () => {
        expect(activationKeyConcern('kitchen')).toContain('short enough to guess');
        expect(activationKeyConcern('0123456789abcdef')).toBeNull();
        expect(activationKeyConcern(undefined)).toBeNull();
    });
});
