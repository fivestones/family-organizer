import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { CLIENT_BUILD, INSTALLATION_HEADER, installationHeader, judge, type DeviceList, type ServerSays } from '@family-organizer/data/session/check-in';
import { GET as list } from '@/app/api/devices/route';
import { POST as checkIn } from '@/app/api/devices/check-in/route';
import { DELETE as remove, PUT as rename } from '@/app/api/devices/[deviceId]/route';
import { DELETE as endShared } from '@/app/api/devices/shared-access/route';
import { recognizeBrowser } from '@/lib/device-auth-server';
import { lastReadConfig, writesAreFrozen } from '@/lib/server/installation';
import { SESSION_TOKEN_HEADER } from '@/lib/server/request-session';
import { createSession } from '@/lib/server/sessions';
import { setDbForTests, type AppDatabase } from '@/lib/server/db';
import { proxy } from '@/proxy';
import { runInstallationCommand } from '@/scripts/powersync/installation.mjs';
import { DANA, deviceRequest, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

const BROWSER_ID = '7d6f9d1e-0a55-4bb8-9d2c-3f6f3a0f0001';
const report = (more: object = {}) => ({ build: CLIENT_BUILD, backend: 'instant', familyMemberId: null, unsentCount: 0, oldestUnsentAt: null, browserId: BROWSER_ID, ...more });

let test: TestDatabase;
beforeEach(async () => {
    test = await createTestDatabase();
    await seedFamily(test);
});
afterEach(async () => {
    vi.restoreAllMocks();
    await test.close();
});

const run = (...args: string[]): Promise<string> => runInstallationCommand(test.sql, args as never);
const sessionOf = async (type: 'parent' | 'kid', familyMemberId: string) => (await createSession(test.db, { type, familyMemberId } as never)).token;
const row = async () => (await test.sql.query<Record<string, unknown>>('SELECT * FROM devices')).rows[0]!;

/** A device from before, checking in for the first time: what it is told, and the cookie it is given. */
async function firstCheckIn(more: object = {}, sessionToken: string | null = null) {
    const response = await checkIn(deviceRequest('/api/devices/check-in', { body: report(more), sessionToken }));
    return { status: response.status, says: (await response.json()) as ServerSays, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? null };
}
const from = (cookie: string, url: string, init: { method?: string; body?: unknown; sessionToken?: string } = {}) =>
    new NextRequest(`http://localhost:3000${url}`, {
        method: init.method ?? 'GET',
        headers: { cookie, ...(init.sessionToken ? { [SESSION_TOKEN_HEADER]: init.sessionToken } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

describe('checking in', () => {
    it('gives a device from before a token of its own, and writes down what it said', async () => {
        const { says, cookie } = await firstCheckIn({ familyMemberId: ELI, unsentCount: 3, oldestUnsentAt: '2026-03-10T08:00:00.000Z', touch: true });
        expect(says).toMatchObject({ backend: 'instant', dataGeneration: 1, writesFrozen: false, minClientBuild: 0 });
        expect(await row()).toMatchObject({ id: BROWSER_ID, kind: 'browser', client_build: CLIENT_BUILD, backend: 'instant', family_member_id: ELI, unsent_count: 3, oldest_unsent_at: '2026-03-10T08:00:00.000Z' });

        // Later it comes in with that, is given no other, and is still one device.
        const again = await checkIn(from(cookie!, '/api/devices/check-in', { method: 'POST', body: report() }));
        expect([again.status, again.headers.get('set-cookie')]).toEqual([200, null]);
        expect((await test.sql.query('SELECT id FROM devices')).rows).toHaveLength(1);
        expect(await row()).toMatchObject({ unsent_count: 0, oldest_unsent_at: null });
    });

    it('goes by the session for who is logged in, and not by what the device says', async () => {
        await firstCheckIn({ familyMemberId: DANA, backend: 'powersync' }, await sessionOf('kid', ELI));
        expect((await row()).family_member_id).toBe(ELI);
    });

    it('is for activated devices, and for reports', async () => {
        expect((await checkIn(deviceRequest('/api/devices/check-in', { body: report(), activated: false }))).status).toBe(401);
        for (const nonsense of [{}, report({ build: -1 }), report({ backend: 'other' }), report({ unsentCount: 'many' })]) {
            expect((await checkIn(deviceRequest('/api/devices/check-in', { body: nonsense }))).status).toBe(400);
        }
    });

    it('with no Postgres has nothing more to hear than that it is on InstantDB', async () => {
        setDbForTests(null);
        vi.stubEnv('DATABASE_URL', '');
        expect(await firstCheckIn()).toEqual({ status: 200, says: { backend: 'instant' }, cookie: null });
        vi.unstubAllEnvs();
        setDbForTests(test.db);
    });
});

describe('the devices a parent sees', () => {
    const listed = async (response: Response) => (await response.json()) as DeviceList;

    it('are named and removed from another device, and never from the one in hand', async () => {
        const parent = await sessionOf('parent', DANA);
        const { cookie } = await firstCheckIn();
        const other = await firstCheckIn({ browserId: '7d6f9d1e-0a55-4bb8-9d2c-3f6f3a0f0002' });
        const { devices } = await listed(await list(from(cookie!, '/api/devices', { sessionToken: parent })));
        expect(devices.map(({ id, isThisOne }) => [id.slice(-1), isThisOne]).sort()).toEqual([['1', true], ['2', false]]);

        const params = (deviceId: string) => ({ params: Promise.resolve({ deviceId }) });
        const target = devices.find((device) => !device.isThisOne)!.id;
        const renamed = await listed(await rename(from(cookie!, '/', { method: 'PUT', body: { name: 'Hall iPad' }, sessionToken: parent }), params(target)));
        expect(renamed.devices.find(({ id }) => id === target)!.name).toBe('Hall iPad');

        expect((await remove(from(cookie!, '/', { method: 'DELETE', sessionToken: parent }), params(BROWSER_ID))).status).toBe(400);
        const left = await listed(await remove(from(cookie!, '/', { method: 'DELETE', sessionToken: parent }), params(target)));
        expect(left.devices.map(({ id }) => id)).toEqual([BROWSER_ID]);
        const turnedAway = await checkIn(from(other.cookie!, '/api/devices/check-in', { method: 'POST', body: report() }));
        expect([turnedAway.status, (await turnedAway.json()).code]).toEqual([401, 'device_removed']);
        // It gives up what every device used to share too, or it could come back with that.
        expect(turnedAway.headers.getSetCookie()).toEqual([expect.stringMatching(/^activation_token=; Path=\/; Max-Age=0/)]);
        expect((await remove(from(cookie!, '/', { method: 'DELETE', sessionToken: parent }), params(target))).status).toBe(404);
    });

    it('are not for a child to see or change', async () => {
        const { cookie } = await firstCheckIn();
        const child = await sessionOf('kid', ELI);
        const params = { params: Promise.resolve({ deviceId: BROWSER_ID }) };
        const asked = [
            await list(from(cookie!, '/api/devices', { sessionToken: child })),
            await rename(from(cookie!, '/', { method: 'PUT', body: { name: 'Mine' }, sessionToken: child }), params),
            await remove(from(cookie!, '/', { method: 'DELETE', sessionToken: child }), params),
            await endShared(from(cookie!, '/', { method: 'DELETE', sessionToken: child })),
        ];
        expect(asked.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    });

    it('can be made the only ones let in, by a device that is one of them', async () => {
        const parent = await sessionOf('parent', DANA);
        // The one asking would shut itself out.
        expect((await endShared(deviceRequest('/api/devices/shared-access', { method: 'DELETE', sessionToken: parent }))).status).toBe(409);
        const { cookie } = await firstCheckIn();
        expect((await listed(await list(from(cookie!, '/', { sessionToken: parent })))).sharedAccessUntil).not.toBeNull();
        expect((await listed(await endShared(from(cookie!, '/', { method: 'DELETE', sessionToken: parent })))).sharedAccessUntil).toBeNull();
        expect((await recognizeBrowser(from(cookie!, '/').cookies)).authorized).toBe(true);
        expect((await recognizeBrowser(deviceRequest('/').cookies)).authorized).toBe(false);
    });
});

describe('while changes are paused', () => {
    const gate = async (method: string, path: string, sessionToken?: string) => {
        const response = await proxy(deviceRequest(path, { method, sessionToken }));
        return response.headers.get('x-middleware-next') === '1' ? 'in' : response.status;
    };

    it('the gate refuses every change on either backend, and serves what changes nothing', async () => {
        const kid = await sessionOf('kid', ELI);
        const changes = [
            ['POST', '/api/finance/mutations'], ['POST', '/api/messages/messages'], ['PUT', '/api/auth/pin'], ['POST', '/api/avatar-variants'], ['POST', '/api/content/queue/advance'],
            ['POST', '/api/mobile/files/finalize'], ['POST', '/api/mobile/shortcuts/chore-create'], ['POST', '/api/calendar-sync/apple/settings'],
        ] as const;
        const others = [
            ['GET', '/api/messages/messages'], ['POST', '/api/auth/sessions'], ['POST', '/api/instant-auth-kid-token'], ['POST', '/api/mobile/device-session/refresh'],
            ['POST', '/api/devices/check-in'], ['GET', '/api/sync/token'], ['POST', '/api/mobile/instant-auth-parent-token'],
        ] as const;
        for (const [method, path] of [...changes, ...others]) expect([path, await gate(method, path)]).toEqual([path, 'in']);
        await run('freeze');
        for (const [method, path] of changes) for (const session of [undefined, kid]) expect([path, await gate(method, path, session)]).toEqual([path, 503]);
        for (const [method, path] of others) expect([path, await gate(method, path)]).toEqual([path, 'in']);
        await run('thaw');
        for (const [method, path] of changes) expect([path, await gate(method, path)]).toEqual([path, 'in']);
    });

    it('one person can be let through, to try it before everyone is', async () => {
        const [parent, kid] = [await sessionOf('parent', DANA), await sessionOf('kid', ELI)];
        await expect(run('open-for', DANA)).rejects.toThrow('not frozen');
        await run('freeze');
        await expect(run('open-for', BROWSER_ID)).rejects.toThrow('Nobody');
        await run('open-for', DANA);
        expect([await gate('POST', '/api/finance/mutations', parent), await gate('POST', '/api/finance/mutations', kid), await gate('POST', '/api/finance/mutations')]).toEqual(['in', 503, 503]);
        expect([await writesAreFrozen(test.db, DANA), await writesAreFrozen(test.db, ELI), await writesAreFrozen(test.db)]).toEqual([false, true, true]);
        const told = async (sessionToken: string) => ((await firstCheckIn({}, sessionToken)).says as { writesFrozen: boolean }).writesFrozen;
        expect([await told(parent), await told(kid)]).toEqual([false, true]);
        // Freezing again is for everyone.
        await run('freeze');
        expect(await gate('POST', '/api/finance/mutations', parent)).toBe(503);
    });

    it('losing the database does not lift it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await run('freeze');
        await lastReadConfig();
        setDbForTests({ selectFrom: () => { throw new Error('connection refused'); } } as unknown as AppDatabase);
        expect(await gate('POST', '/api/finance/mutations')).toBe(503);
        setDbForTests(test.db);
    });

    it('every answer from a route says what the server says of itself', async () => {
        const header = async (path: string) => (await proxy(deviceRequest(path))).headers.get(INSTALLATION_HEADER);
        expect(await header('/api/client-config')).toBe('instant/1/0/open');
        await run('freeze');
        await run('backend', 'powersync');
        await run('new-generation');
        await run('require-build', '4');
        expect(await header('/api/exchange-rates')).toBe('powersync/2/4/frozen');
        expect([await header('/'), await header('/api/health')]).toEqual([null, null]);
    });
});

describe('what a device does about what it is told', () => {
    const says = (more: object = {}) => ({ backend: 'powersync', installationId: 'x', dataGeneration: 3, writesFrozen: false, minClientBuild: 0, powersyncUrl: '/powersync', ...more }) as Extract<ServerSays, { installationId: string }>;
    const running = { build: 5, backend: 'powersync', dataGeneration: 3 } as const;
    it.each([
        ['carries on', says(), 'carry-on'],
        ['changes nothing while writes are frozen', says({ writesFrozen: true }), 'frozen'],
        ['needs an update when it is too old, before anything else', says({ minClientBuild: 6, writesFrozen: true, backend: 'instant' }), 'update'],
        ['starts again when the data is replaced', says({ dataGeneration: 4, writesFrozen: true }), 'restart'],
        ['starts again when the family has moved', says({ backend: 'instant' }), 'restart'],
        ['starts again on a server that has no Postgres', { backend: 'instant' } as ServerSays, 'restart'],
    ])('%s', (_, said, verdict) => {
        expect(judge(running, said)).toBe(verdict);
        expect(typeof installationHeader(says())).toBe('string');
    });
    it('on InstantDB has no generation of its own to compare', () => {
        expect(judge({ build: 5, backend: 'instant', dataGeneration: null }, says({ backend: 'instant', dataGeneration: 9 }))).toBe('carry-on');
    });
});

describe('the installation script', () => {
    it('shows what stands between here and every device being ready', async () => {
        await firstCheckIn({ unsentCount: 2 });
        await test.sql.query("INSERT INTO devices (kind) VALUES ('phone')");
        await run('require-build', '9');
        const shown = await run();
        for (const line of ['backend: instant', 'changes: open', 'devices seen in the last month: 2', '1 device on a build that does not check in', '1 device on a build too old to be let in', '2 changes not sent yet, on 1 device', 'others may still come in']) {
            expect(shown).toContain(line);
        }
    });

    it('does nothing with what it does not understand', async () => {
        const before = await run();
        for (const args of [['frieze'], ['backend'], ['backend', 'mysql'], ['require-build', 'two'], ['open-for', 'Dana'], ['freeze', 'now', 'please'], ['toString']]) await expect(run(...args)).rejects.toThrow('Usage');
        expect(await run()).toBe(before);
    });
});
