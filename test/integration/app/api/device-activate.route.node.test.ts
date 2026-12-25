import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/device-activate/route';
import { POST as activatePhone } from '@/app/api/mobile/device-activate/route';
import { __resetPinTriesForTests } from '@/lib/pin-tries';
import { activationKeyConcern } from '@/lib/server/activation';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Letting a device in: with the key typed on the activation page, in a link, or by the phone. SHA-256('test-device-key'):
const VALID_COOKIE = 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6';
const NOON = new Date('2026-03-10T12:00:00.000Z').getTime();

const json = (url: string, body: unknown) => new NextRequest(`http://localhost:3000${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const typed = (key?: string) => POST(json('/api/device-activate', { key }));
const phone = (accessKey: string) => activatePhone(json('/api/mobile/device-activate', { accessKey, platform: 'ios' }));
const link = (key: string, origin = 'http://localhost:3000') =>
    GET(new NextRequest(`${origin}/api/device-activate?activate=${encodeURIComponent(key)}`, { headers: { host: new URL(origin).host } }));

beforeEach(() => {
    process.env.DEVICE_ACCESS_KEY = 'test-device-key';
    delete process.env.DEVICE_AUTH_COOKIE_DOMAIN;
    __resetPinTriesForTests();
});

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
        // Cookie value is the SHA-256 hash of the activation key
        expect(response.headers.get('set-cookie')).toContain(VALID_COOKIE);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });
});

describe('an activation link', () => {
    it('sets the cookie and opens the app, without the key in the address', async () => {
        const response = await link('test-device-key');
        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe('/');
        expect(response.headers.get('set-cookie')).toContain(VALID_COOKIE);
    });

    it('with a wrong key gets what any unknown device gets', async () => {
        const response = await link('wrong-key');
        expect([response.status, await response.text(), response.headers.get('set-cookie')]).toEqual([404, 'Not Found', null]);
    });

    it.each([
        ['a subdomain', 'http://fam.domain.com', 'Domain=.domain.com'],
        ['a root domain', 'http://family-organizer.com', null],
        ['an address on the home network', 'http://192.168.1.20:3000', null],
    ])('on %s, sets a cookie that reaches as far as it should', async (_where, origin, domain) => {
        const cookie = (await link('test-device-key', origin)).headers.get('set-cookie') ?? '';
        expect(cookie).toContain(VALID_COOKIE);
        if (domain) expect(cookie).toContain(domain);
        else expect(cookie).not.toContain('Domain=');
    });
});

describe.each(['in memory, on InstantDB', 'in Postgres'])('wrong keys, counted %s', (where) => {
    let database: TestDatabase | undefined;
    beforeEach(async () => {
        if (where === 'in Postgres') database = await createTestDatabase();
        vi.useFakeTimers({ toFake: ['Date'], now: NOON });
    });
    afterEach(async () => {
        vi.useRealTimers();
        await database?.close();
        database = undefined;
    });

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
