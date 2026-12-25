import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as getConfig } from '@/app/api/client-config/route';
import { POST as activate } from '@/app/api/device-activate/route';
import { POST as activatePhone } from '@/app/api/mobile/device-activate/route';
import { POST as refresh } from '@/app/api/mobile/device-session/refresh/route';
import { POST as revoke } from '@/app/api/mobile/device-session/revoke/route';
import { describeBrowser } from '@/lib/device-description';
import { getDeviceAuthContextFromNextRequest, issueMobileDeviceSessionToken } from '@/lib/device-auth-server';
import { setDbForTests, type AppDatabase } from '@/lib/server/db';
import { admitDevice, nameDevice, removeDevice } from '@/lib/server/devices';
import { proxy } from '@/proxy';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

const KEY = 'test-device-key';
const SHARED = `activation_token=${createHash('sha256').update(KEY).digest('hex')}`;
const IPAD_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';

const at = (path: string, headers: Record<string, string> = {}) => new NextRequest(`http://localhost:3000${path}`, { headers });
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    new NextRequest(`http://localhost:3000${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

let test: TestDatabase;
beforeEach(async () => {
    process.env.DEVICE_ACCESS_KEY = KEY;
    test = await createTestDatabase();
});
afterEach(async () => {
    vi.restoreAllMocks();
    await test.close();
});

const rows = async (query: string) => (await test.sql.query<Record<string, any>>(query)).rows;

/** Activates a browser and returns the cookie it was given. */
async function newBrowser(userAgent = IPAD_SAFARI): Promise<{ cookie: string; id: string }> {
    const response = await activate(post('/api/device-activate', { key: KEY }, { 'user-agent': userAgent }));
    const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    const context = await getDeviceAuthContextFromNextRequest(at('/', { cookie }));
    return { cookie, id: (context as { deviceId: string }).deviceId };
}

/** What the gate answers for a page, and a route that checks for itself. */
const answers = async (headers: Record<string, string>) => [(await proxy(at('/', headers))).status, (await getConfig(at('/api/client-config', headers))).status];
const IN = [200, 200];
const OUT = [404, 401];

describe('a browser', () => {
    it('is given a token of its own, which nothing on the server can be turned back into', async () => {
        const [one, two] = [await newBrowser(), await newBrowser()];
        expect(one.cookie).toMatch(/^device_token=[\w-]{43}$/);
        expect(two.cookie).not.toBe(one.cookie);
        expect(two.id).not.toBe(one.id);
        expect(await answers({ cookie: one.cookie })).toEqual(IN);
        expect(await answers({ cookie: 'device_token=not-one-of-ours' })).toEqual(OUT);
        expect(JSON.stringify(await rows('SELECT * FROM devices, device_tokens'))).not.toContain(one.cookie.split('=')[1]);
    });

    it('that is removed is shut out alone, even with what every device used to share', async () => {
        const [lost, kept] = [await newBrowser(), await newBrowser()];
        expect(await removeDevice(test.db, lost.id)).toBe(true);
        expect(await answers({ cookie: lost.cookie })).toEqual(OUT);
        expect(await answers({ cookie: `${lost.cookie}; ${SHARED}` })).toEqual(OUT);
        expect(await answers({ cookie: kept.cookie })).toEqual(IN);
        // Once is enough, and a device that was never there cannot be removed.
        expect([await removeDevice(test.db, lost.id), await removeDevice(test.db, 'nonsense')]).toEqual([false, false]);
        // With the key it comes back, as a new device.
        expect((await newBrowser()).id).not.toBe(lost.id);
    });

    it('with only what every device used to share is let in until that ends', async () => {
        const own = await newBrowser();
        expect(await answers({ cookie: SHARED })).toEqual(IN);
        await test.sql.query("UPDATE installation SET shared_access_until = now() - interval '1 second'");
        expect(await answers({ cookie: SHARED })).toEqual(OUT);
        expect(await answers({ cookie: own.cookie })).toEqual(IN);
    });

    it('asking from two tabs at once is one device, and each tab gets in', async () => {
        const id = '7d6f9d1e-0a55-4bb8-9d2c-3f6f3a0f0001';
        const [a, b] = await Promise.all([admitDevice(test.db, { kind: 'browser', id }), admitDevice(test.db, { kind: 'browser', id })]);
        expect([a!.deviceId, b!.deviceId]).toEqual([id, id]);
        for (const { token } of [a!, b!]) expect(await answers({ cookie: `device_token=${token}` })).toEqual(IN);
        // One that never keeps its token does not fill the table with them.
        for (let time = 0; time < 9; time += 1) await admitDevice(test.db, { kind: 'browser', id });
        expect((await rows('SELECT count(*)::int AS tokens FROM device_tokens'))[0]!.tokens).toBeLessThanOrEqual(6);
        await removeDevice(test.db, id);
        expect(await admitDevice(test.db, { kind: 'browser', id })).toBeNull();
    });

    it('goes by the name a parent gives it, or by what it says of itself', async () => {
        const { id } = await newBrowser();
        const named = async () => (await rows(`SELECT name, described_as FROM devices WHERE id = '${id}'`))[0];
        expect(await named()).toEqual({ name: null, described_as: 'Safari on a Mac' });
        await nameDevice(test.db, id, '  Kitchen iPad ');
        expect((await named())!.name).toBe('Kitchen iPad');
        await nameDevice(test.db, id, '   ');
        expect((await named())!.name).toBeNull();
    });
});

describe('a phone', () => {
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
    const exchange = async (token: string) => {
        const response = await refresh(post('/api/mobile/device-session/refresh', {}, bearer(token)));
        return { status: response.status, ...(await response.json()) };
    };
    const newPhone = async () => (await (await activatePhone(post('/api/mobile/device-activate', { accessKey: KEY, platform: 'ios', deviceName: 'Test iPhone' }))).json()).deviceSessionToken as string;
    const opens = async (token: string) => (await getConfig(at('/api/client-config', bearer(token)))).status;

    it('keeps its token until the one it is exchanged for is used', async () => {
        const first = await newPhone();
        const lost = await exchange(first);
        // The answer never arrived, so it asks again with the only token it has.
        const second = await exchange(first);
        expect([lost.status, second.status]).toEqual([200, 200]);
        expect(await opens(second.deviceSessionToken)).toBe(200);
        expect(await opens(first)).toBe(401);
        expect(await rows('SELECT described_as, kind FROM devices')).toEqual([{ described_as: 'Test iPhone', kind: 'phone' }]);
    });

    it('with a signed token from before is given one of its own, and stays one device', async () => {
        const signed = issueMobileDeviceSessionToken({ platform: 'ios', deviceName: 'Old iPhone' });
        expect(await opens(signed.token)).toBe(200);
        const [a, b] = [await exchange(signed.token), await exchange(signed.token)];
        expect(a.deviceSessionToken).toMatch(/^v2\./);
        expect([a.sessionId, b.sessionId]).toEqual([signed.sessionId, signed.sessionId]);
        await removeDevice(test.db, signed.sessionId);
        expect([await opens(a.deviceSessionToken), await opens(b.deviceSessionToken), await opens(signed.token)]).toEqual([401, 401, 401]);
        expect(await exchange(signed.token)).toMatchObject({ status: 401, reason: 'removed' });
    });

    it('that is removed, has run out, or was never let in is told which', async () => {
        const [removed, old] = [await newPhone(), await newPhone()];
        await test.sql.query(`UPDATE devices SET removed_at = now() WHERE id = (SELECT device_id FROM device_tokens WHERE token_hash = '${createHash('sha256').update(removed).digest('hex')}')`);
        await test.sql.query(`UPDATE device_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = '${createHash('sha256').update(old).digest('hex')}'`);
        expect((await exchange(old)).reason).toBe('expired');
        expect((await exchange(removed)).reason).toBe('removed');
        expect((await exchange('v2.never')).reason).toBe('invalid_signature');
    });

    it('can end its own access', async () => {
        const token = await newPhone();
        expect((await revoke(post('/api/mobile/device-session/revoke', {}, bearer(token)))).status).toBe(200);
        expect(await opens(token)).toBe(401);
        expect((await revoke(post('/api/mobile/device-session/revoke', {}, bearer(token)))).status).toBe(401);
    });
});

describe('when the database cannot be reached', () => {
    it('devices already seen stay in, and strangers stay out', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const [seen, unseen] = [await newBrowser(), (await admitDevice(test.db, { kind: 'browser' }))!];
        const removed = await newBrowser();
        await removeDevice(test.db, removed.id);
        await proxy(at('/', { cookie: removed.cookie }));

        setDbForTests({ selectFrom: () => { throw new Error('connection refused'); } } as unknown as AppDatabase);
        const status = async (cookie: string) => (await proxy(at('/', { cookie }))).status;
        expect([await status(seen.cookie), await status(SHARED)]).toEqual([200, 200]);
        expect([await status(`device_token=${unseen.token}`), await status(removed.cookie), await status('device_token=guess')]).toEqual([404, 404, 404]);
        setDbForTests(test.db);
    });
});

describe('what a browser says of itself', () => {
    it.each([
        [IPAD_SAFARI, {}, 'Safari on a Mac'],
        [IPAD_SAFARI, { touch: true }, 'Safari on an iPad'],
        [IPAD_SAFARI, { touch: true, installed: true }, 'Home screen app on an iPad'],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15', {}, 'Firefox on an iPhone'],
        ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', {}, 'Edge on a Windows computer'],
        ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', {}, 'Chrome on an Android phone'],
        ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', {}, 'Firefox on a Linux computer'],
        [null, {}, 'A browser'],
    ])('%s %o', (userAgent, hints, words) => {
        expect(describeBrowser(userAgent, hints)).toBe(words);
    });
});
