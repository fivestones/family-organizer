import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { createPowerSyncChoresBackend } from '@family-organizer/data/powersync/chores';
import { setWritesPaused, WritesPausedError } from '@family-organizer/data/session/freeze';
import { SessionManager, SignInError } from '@family-organizer/data/session/manager';
import type { InstallationConfig } from '@family-organizer/data/session/platform';
import { DANA, DISHES, ELI, FAY, PINS, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';
import { createTestPlatform, type TestPlatform } from '@/test/utils/session-platform';

// Who is signed in on a device, and whose local database is whose. The databases are real, the server is the app's
// real routes on a real Postgres, and the device can be cut off from it.

const DAY = '2026-03-09';
const NOBODY = { device: null, steppedIn: false, restsOn: null, marker: null, ends: null };
const SHARED_KID = { type: 'kid', familyMemberId: null };

let server: TestDatabase;
let platform: TestPlatform;
let config: InstallationConfig;
let manager: SessionManager;

beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    const installation = (await server.sql.query<{ id: string }>(`SELECT id FROM installation`)).rows[0];
    config = { installationId: installation.id, dataGeneration: 1, powersyncUrl: '/powersync' };
    platform = createTestPlatform();
    manager = await SessionManager.start(platform, config);
});
afterEach(async () => {
    await manager.stop();
    await platform.dispose();
    await server.close();
});

const file = (key: string, generation = 1) => `family-${config.installationId}-g${generation}-${key}.db`;
const who = () => manager.getSnapshot().device?.principal ?? null;
const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const sessionStates = async () => Object.fromEntries((await onServer(`SELECT principal_type || coalesce('-' || family_member_id, '-shared') AS who, state FROM auth_sessions ORDER BY created_at`)).map((row) => [row.who, row.state]));

async function until(condition: () => Promise<boolean> | boolean, what: string): Promise<void> {
    const started = Date.now();
    while (!(await condition())) {
        if (Date.now() - started > 5000) throw new Error(`Timed out waiting until ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

/** What the family stream would have brought: enough for a chore to be completed. */
/** In one transaction, so that the device's own sending never sees these rows as changes made here. */
async function deliverChores(db: AbstractPowerSyncDatabase): Promise<void> {
    await db.writeTransaction(async (transaction) => {
        await transaction.execute(`INSERT OR REPLACE INTO chores (id, title, timing_mode) VALUES (?, 'Dishes', 'anytime')`, [DISHES]);
        await transaction.execute(`INSERT OR REPLACE INTO chore_versions (id, chore_id, effective_from, start_date, is_ended, is_up_for_grabs) VALUES (?, ?, '2026-01-01', '2026-01-01', 0, 0)`, [`${DISHES}.2026-01-01`, DISHES]);
        await transaction.execute(`DELETE FROM ps_crud`);
    });
}

const completeDishes = (memberId: string, markedBy: string | null = null) => createPowerSyncChoresBackend(manager.getSnapshot().device!).completeChore({ choreId: DISHES, memberId, day: DAY, markedBy });

describe('signing in', () => {
    it('starts with nobody', () => {
        expect(manager.getSnapshot()).toEqual({ ...NOBODY, waiting: [], stranded: [] });
    });

    it('gives a kid a database of their own, named for the installation and for them', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });

        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`)]);
        expect(await sessionStates()).toEqual({ [`kid-${ELI}`]: 'active' });
    });

    it('gives the shared kid session one too', async () => {
        await manager.signIn();
        expect(who()).toEqual({ type: 'kid', familyMemberId: null });
        expect(platform.openFiles()).toEqual([file('kid-shared')]);
    });

    it('changes nothing when the PIN is wrong', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await expect(manager.signIn({ familyMemberId: FAY, pin: '0000' })).rejects.toMatchObject({ name: 'SignInError', code: 'incorrect_pin' });
        await expect(manager.signIn({ familyMemberId: FAY, pin: '0000' })).rejects.toBeInstanceOf(SignInError);
        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
    });

    it('tells whoever is listening when the person changes', async () => {
        const seen: Array<string | null> = [];
        manager.subscribe(() => seen.push(who()?.familyMemberId ?? null));
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.signOut();
        expect(seen).toEqual([ELI, null]);
    });

    it('is remembered: the device starts again as the same person, with no server to ask', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.stop();
        platform.setOnline(false);
        platform.requests.length = 0;

        manager = await SessionManager.start(platform, config);

        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
        expect(platform.requests).toEqual([]);
    });
});

describe('what a device has not sent', () => {
    it('is counted for its report, and nothing is added to it while changes are paused', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);
        expect(await manager.countUnsent()).toBe(0);
        platform.setOnline(false);
        setWritesPaused(true);
        try {
            await expect(completeDishes(ELI)).rejects.toBeInstanceOf(WritesPausedError);
            expect(await manager.countUnsent()).toBe(0);
        } finally {
            setWritesPaused(false);
        }
        await completeDishes(ELI);
        expect(await manager.countUnsent()).toBe(1);
    });
});

describe('a second tab of the same browser', () => {
    it('follows the first: the person belongs to the browser, not to a tab', async () => {
        const secondTab = await SessionManager.start(platform, config);
        try {
            await manager.signIn({ familyMemberId: ELI, remember: true });
            await secondTab.reload();
            expect(secondTab.getSnapshot().device?.principal).toEqual({ type: 'kid', familyMemberId: ELI });

            await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
            await secondTab.reload();
            expect(secondTab.getSnapshot()).toMatchObject({ device: { principal: { type: 'parent', familyMemberId: DANA } }, steppedIn: true });

            await manager.signOut();
            await secondTab.reload();
            expect(secondTab.getSnapshot()).toMatchObject({ device: { principal: { type: 'kid', familyMemberId: ELI } }, steppedIn: false });
        } finally {
            await secondTab.stop();
        }
    });

    it('sees at once what the first tab wrote, through the database they share', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);
        const secondTab = await SessionManager.start(platform, config);
        try {
            platform.setOnline(false);
            await completeDishes(ELI);
            expect(await secondTab.getSnapshot().device!.db.getAll(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
        } finally {
            await secondTab.stop();
        }
    });
});

describe('a server that does not answer', () => {
    /** Neither an answer nor a refusal, as on a network that is there and lets nothing through. */
    const stall = (stalls: (path: string, method: string) => boolean) => {
        const request = platform.request;
        platform.request = (path, init) => (stalls(path, init?.method ?? 'GET') ? new Promise(() => undefined) : request(path, init));
    };

    it('does not hold up the person whose device it is when the app opens', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        platform.setOnline(false);
        await manager.signOut();
        await manager.stop();
        platform.setOnline(true);
        stall(() => true);

        // Dana's session is still to be ended, which is asked of the server, and Eli is here without it.
        manager = await SessionManager.start(platform, config);

        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
    });

    it('does not hold up the next login while it is told that the last is over', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        stall((path, method) => method === 'DELETE');

        await manager.signOut();
        await manager.signIn({ familyMemberId: FAY, pin: PINS[FAY] });

        expect(who()).toEqual({ type: 'kid', familyMemberId: FAY });
    });
});

describe('someone about to log in', () => {
    it('has their database opened while they type their PIN, and it is the one they then get', async () => {
        manager.prepare({ type: 'parent', familyMemberId: DANA });
        await until(() => platform.openFiles().length === 1, 'the database is open');
        expect(who()).toBeNull();
        expect(platform.syncingFiles()).toEqual([]);

        const opened: string[] = [];
        const openDatabase = platform.openDatabase;
        platform.openDatabase = (name) => {
            opened.push(name);
            return openDatabase(name);
        };
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });

        expect(who()).toEqual({ type: 'parent', familyMemberId: DANA });
        expect(opened).not.toContain(file(`parent-${DANA}`));
        expect(platform.syncingFiles()).toEqual([file(`parent-${DANA}`)]);
    });

    it('leaves nothing open when it is someone else who does', async () => {
        manager.prepare({ type: 'parent', familyMemberId: DANA });
        manager.prepare({ type: 'kid', familyMemberId: FAY });
        await until(() => platform.openFiles().join() === file(`kid-${FAY}`), 'only the last one picked is open');

        await manager.signIn({ familyMemberId: ELI, remember: true });

        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`)]);
    });

    it('takes over from whoever is here once their database has something in it, or after a moment without', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        platform.loginWaitMs = 300;
        const seen: Array<[string | null | undefined, boolean]> = [];
        manager.subscribe(() => seen.push([who()?.familyMemberId, platform.syncingFiles().includes(file(`parent-${DANA}`))]));

        const started = Date.now();
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });

        // Nothing fills it here, so this is the moment without. It was syncing by the time she was shown.
        expect(Date.now() - started).toBeGreaterThanOrEqual(300);
        expect(seen[0]).toEqual([DANA, true]);
    });
});

describe('a different kid signing in', () => {
    it('becomes the person the device rests on, and the first kid\'s session is ended, with what they were sent kept for their next login', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);

        await manager.signIn({ familyMemberId: FAY, pin: PINS[FAY], remember: true });

        expect(who()).toEqual({ type: 'kid', familyMemberId: FAY });
        expect(platform.openFiles()).toEqual([file(`kid-${FAY}`)]);
        await until(async () => (await sessionStates())[`kid-${ELI}`] === 'ended', 'the server has been told that the first kid is done');
        expect((await sessionStates())[`kid-${FAY}`]).toBe('active');
        expect((await platform.storage.get('family-organizer.sessions'))!).toContain('"state":"kept"');

        await manager.signIn({ familyMemberId: ELI, remember: true });
        expect(await manager.getSnapshot().device!.db.getAll(`SELECT title FROM chores`)).toEqual([{ title: 'Dishes' }]);
        expect(platform.syncingFiles()).toEqual([file(`kid-${ELI}`)]);
        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
    });
});

describe('what is kept of someone who has logged out', () => {
    /** Everyone the sync service would have sent, once it has sent all of the first part. */
    const deliverFamily = async (people: Array<[string, string]>) => {
        const { db } = manager.getSnapshot().device!;
        for (const [id, role] of people) await db.execute(`INSERT OR REPLACE INTO family_members (id, name, role) VALUES (?, 'Someone', ?)`, [id, role]);
        await db.execute(`DELETE FROM ps_crud`);
        await db.execute(`INSERT OR REPLACE INTO ps_sync_state (priority, last_synced_at) VALUES (2147483647, unixepoch())`);
    };
    const holds = async (key: string) => {
        const db = await platform.peek(file(key));
        const rows = await db.getAll(`SELECT 1 FROM chores`);
        await db.close();
        return rows.length;
    };
    beforeEach(async () => {
        await manager.signIn();
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        await deliverChores(manager.getSnapshot().device!.db);
        await manager.signOut();
    });

    it('opens to nothing but their PIN, holds no session, and is there when the app is opened again', async () => {
        await until(async () => (await sessionStates())[`parent-${DANA}`] === 'ended', 'the parent\'s session has ended');
        const stored = JSON.parse((await platform.storage.get('family-organizer.sessions'))!);
        expect(stored.sessions[`parent-${DANA}`]).toEqual({ principal: { type: 'parent', familyMemberId: DANA }, token: '', state: 'kept', keptSince: Date.parse('2026-03-09T12:00:00.000Z') });
        await manager.stop();
        manager = await SessionManager.start(platform, config);
        expect(platform.openFiles()).toEqual([file('kid-shared')]);
        await expect(manager.signIn({ familyMemberId: DANA, pin: '0000' })).rejects.toThrow(SignInError);
        expect(who()).toEqual(SHARED_KID);
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        expect(await manager.getSnapshot().device!.db.getAll(`SELECT title FROM chores`)).toEqual([{ title: 'Dishes' }]);
    });

    it('is closed again when they are picked and then do not log in', async () => {
        manager.prepare({ type: 'parent', familyMemberId: DANA });
        await until(() => platform.openFiles().includes(file(`parent-${DANA}`)), 'their database is open');
        await manager.signIn({ familyMemberId: ELI });
        expect(platform.openFiles()).toEqual([file('kid-shared'), file(`kid-${ELI}`)].sort());
        expect(await holds(`parent-${DANA}`)).toBe(1);
    });

    it('is emptied once they are no longer a parent, or no longer in the family', async () => {
        await deliverFamily([[DANA, 'parent'], [ELI, 'child']]);
        await manager.signIn({ familyMemberId: ELI });
        await manager.signOut();
        expect(await holds(`parent-${DANA}`)).toBe(1);

        await deliverFamily([[DANA, 'child'], [ELI, 'child']]);
        await manager.signIn();
        expect(await holds(`parent-${DANA}`)).toBe(0);
        expect(JSON.parse((await platform.storage.get('family-organizer.sessions'))!).sessions[`parent-${DANA}`]).toBeUndefined();
    });

    it('is emptied when they have not been back for two months', async () => {
        await manager.stop();
        platform.setNow('2026-05-20T12:00:00.000Z');
        manager = await SessionManager.start(platform, config);
        await until(async () => !(await platform.storage.get('family-organizer.sessions'))!.includes(DANA), 'theirs has been emptied');
        expect(await holds(`parent-${DANA}`)).toBe(0);
    });
});

describe('a parent stepping in on a child\'s device', () => {
    beforeEach(async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
    });

    it('gets a database of their own, and the kid\'s is kept, no longer syncing', async () => {
        expect(who()).toEqual({ type: 'parent', familyMemberId: DANA });
        expect(platform.syncingFiles()).toEqual([file(`parent-${DANA}`)]);
        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`), file(`parent-${DANA}`)]);
        expect(await sessionStates()).toEqual({ [`kid-${ELI}`]: 'active', [`parent-${DANA}`]: 'active' });
    });

    it('is signed out back to the kid, with no network', async () => {
        platform.setOnline(false);
        // Nor can a browser always open a database without one.
        const openDatabase = platform.openDatabase;
        platform.openDatabase = () => {
            throw new Error('No worker to open it with.');
        };

        await manager.signOut();

        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`)]);
        expect(platform.syncingFiles()).toEqual([file(`kid-${ELI}`)]);
        platform.openDatabase = openDatabase;
    });

    it('has their session ended on the server as soon as it can be told', async () => {
        platform.setOnline(false);
        await manager.signOut();
        expect((await sessionStates())[`parent-${DANA}`]).toBe('active');

        platform.setOnline(true);
        await manager.reconnected();

        expect(await sessionStates()).toEqual({ [`kid-${ELI}`]: 'active', [`parent-${DANA}`]: 'ended' });
    });

    it('leaves nothing of theirs in the kid\'s database, and what they changed offline is sent as them', async () => {
        const parentDb = manager.getSnapshot().device!.db;
        await deliverChores(parentDb);
        platform.setOnline(false);
        // The parent checks off Eli's dishes, and is signed out before the device is back online.
        await completeDishes(ELI, DANA);
        await manager.signOut();

        const kidDb = manager.getSnapshot().device!.db;
        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
        expect(await kidDb.getAll(`SELECT 1 FROM chore_completions`)).toEqual([]);
        expect((await kidDb.getUploadQueueStats()).count).toBe(0);
        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);

        platform.setOnline(true);
        await until(async () => (await onServer(`SELECT 1 FROM chore_completions`)).length === 1, 'the parent\'s change has reached the server');

        expect(await onServer(`SELECT completed_by, marked_by FROM chore_completions`)).toEqual([{ completed_by: ELI, marked_by: DANA }]);
        expect(await onServer(`SELECT principal, mutation, outcome FROM sync_uploads`)).toEqual([{ principal: `parent-${DANA}`, mutation: 'completeChore', outcome: { ok: true } }]);
        // Once it has all been sent, the parent's session is ended, and what they were sent stays for their next login.
        await until(async () => (await sessionStates())[`parent-${DANA}`] === 'ended', 'the parent\'s session has ended');
        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`)]);
    });

    it('has their session narrowed to draining while something of theirs is still being sent', async () => {
        await deliverChores(manager.getSnapshot().device!.db);
        // The server is reachable but not taking writes, so the change cannot go yet.
        await server.sql.query(`UPDATE installation SET writes_frozen = true`);
        await completeDishes(ELI, DANA);

        await manager.signOut();

        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });
        expect((await sessionStates())[`parent-${DANA}`]).toBe('draining');

        await server.sql.query(`UPDATE installation SET writes_frozen = false`);
        await until(async () => (await sessionStates())[`parent-${DANA}`] === 'ended', 'the parent\'s session has ended');
        expect(await onServer(`SELECT marked_by FROM chore_completions`)).toEqual([{ marked_by: DANA }]);
    });
});

describe('a session that ends with changes unsent', () => {
    beforeEach(async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);
        platform.setOnline(false);
        await completeDishes(ELI);
        // While the device is away, the session is ended on the server: revoked, or simply expired.
        await server.sql.query(`UPDATE auth_sessions SET state = 'ended', ended_at = now()`);
        platform.setOnline(true);
        await until(() => manager.getSnapshot().waiting.length === 1, 'the device has learned its session ended');
    });

    it('signs the person out and keeps what they had not sent, saying whose it is', async () => {
        expect(manager.getSnapshot()).toEqual({ ...NOBODY, waiting: [{ principal: { type: 'kid', familyMemberId: ELI }, count: 1 }], stranded: [] });
        expect(await manager.countUnsent()).toBe(1);
        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);
    });

    it('sends it when that person signs in again, under their new session', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });

        await until(async () => (await onServer(`SELECT 1 FROM chore_completions`)).length === 1, 'the kept change has reached the server');
        expect(await onServer(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
        expect(manager.getSnapshot().waiting).toEqual([]);
    });

    it('does not send it as anyone else who signs in meanwhile', async () => {
        await manager.signIn({ familyMemberId: FAY, pin: PINS[FAY] });
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);
        expect(manager.getSnapshot().waiting).toEqual([{ principal: { type: 'kid', familyMemberId: ELI }, count: 1 }]);
    });

    it('can be thrown away, once someone has decided to', async () => {
        await manager.discardWaiting({ type: 'kid', familyMemberId: ELI });
        expect(manager.getSnapshot().waiting).toEqual([]);
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);
    });
});

describe('when the data under the app has been replaced', () => {
    it('opens nothing made under the old data, and shows what had not been sent so it can be made again', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);
        platform.setOnline(false);
        await completeDishes(ELI);
        await manager.stop();

        // A restore, or the cutover: a new generation of the data.
        manager = await SessionManager.start(platform, { ...config, dataGeneration: 2 });

        expect(manager.getSnapshot()).toEqual({ ...NOBODY, waiting: [], stranded: [{ principal: { type: 'kid', familyMemberId: ELI }, count: 1 }] });
        expect(await manager.countUnsent()).toBe(1);
        expect(platform.openFiles()).toEqual([]);

        // Signing in again is under the new generation, in a new database, with none of the old in it.
        platform.setOnline(true);
        await manager.signIn({ familyMemberId: ELI, remember: true });
        expect(platform.openFiles()).toEqual([file(`kid-${ELI}`, 2)]);
        expect(await manager.getSnapshot().device!.db.getAll(`SELECT 1 FROM chore_completions`)).toEqual([]);
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);

        await manager.discardStranded();
        expect(manager.getSnapshot().stranded).toEqual([]);
    });

    it('simply empties an old database that held nothing unsent', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await deliverChores(manager.getSnapshot().device!.db);
        await manager.stop();

        manager = await SessionManager.start(platform, { ...config, dataGeneration: 2 });

        expect(manager.getSnapshot().stranded).toEqual([]);
        const old = await platform.peek(file(`kid-${ELI}`, 1));
        expect(await old.getAll(`SELECT 1 FROM chores`)).toEqual([]);
        await old.close();
    });
});

describe('a login by someone who does not ask to be remembered', () => {
    beforeEach(async () => {
        await manager.signIn();
        await manager.signIn({ familyMemberId: ELI });
    });

    it('is over the shared view, and ends 15 minutes after the screen is left alone', async () => {
        expect(manager.getSnapshot()).toMatchObject({ steppedIn: true, restsOn: SHARED_KID, ends: { idleMs: 15 * 60_000, since: Date.parse('2026-03-09T12:00:00.000Z') } });
        expect(await sessionStates()).toEqual({ 'kid-shared': 'active', [`kid-${ELI}`]: 'active' });
    });

    it('goes back to the shared view with no network, and to nobody in particular', async () => {
        platform.setOnline(false);
        await manager.signOut();
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: SHARED_KID }, steppedIn: false, marker: null, ends: null });
        expect(platform.openFiles()).toEqual([file('kid-shared')]);
    });

    it('is still theirs, with the same time left, when the app is opened again', async () => {
        await manager.stop();
        platform.setNow('2026-03-09T12:10:00.000Z');
        manager = await SessionManager.start(platform, config);
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: ELI } }, ends: { since: Date.parse('2026-03-09T12:00:00.000Z') } });
    });

    it('gives way to the next login, which rests on the shared view too', async () => {
        await manager.signIn({ familyMemberId: FAY, pin: PINS[FAY] });
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: FAY } }, restsOn: SHARED_KID });
        expect(await sessionStates()).toEqual({ 'kid-shared': 'active', [`kid-${ELI}`]: 'ended', [`kid-${FAY}`]: 'active' });
    });
});

describe('a device that was a parent\'s', () => {
    beforeEach(() => manager.signIn({ familyMemberId: DANA, pin: PINS[DANA], remember: true }));

    it('does not go back to the parent when a child who logged in on it is done', async () => {
        await manager.signIn({ familyMemberId: ELI });
        expect(await sessionStates()).toEqual({ [`parent-${DANA}`]: 'ended', [`kid-${ELI}`]: 'active', 'kid-shared': 'active' });

        platform.setOnline(false);
        await manager.signOut();
        expect(who()).toEqual(SHARED_KID);
    });

    it('goes back to nobody if the shared session could not be had, and asks for it when it can', async () => {
        const { request } = platform;
        let asked = 0;
        // The connection drops between the child's login and the request for the shared session.
        platform.request = async (path, init) => {
            if (path === '/api/auth/sessions' && ++asked === 2) throw new Error('The server cannot be reached.');
            return request(path, init);
        };
        await manager.signIn({ familyMemberId: ELI });
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: ELI } }, restsOn: null, steppedIn: false, ends: { idleMs: 15 * 60_000 } });

        await manager.reconnected();
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: ELI } }, restsOn: SHARED_KID, steppedIn: true });
    });
});

describe('picking who is checking off chores', () => {
    beforeEach(() => manager.signIn());

    it('is no login: it asks the server nothing, works offline, and ends after 3 minutes', () => {
        platform.setOnline(false);
        platform.requests.length = 0;
        manager.pick(FAY);
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: SHARED_KID }, marker: FAY, ends: { idleMs: 3 * 60_000, since: Date.parse('2026-03-09T12:00:00.000Z') } });
        expect(manager.getSnapshot().device!.actor()).toBe(FAY);
        expect(platform.requests).toEqual([]);

        manager.pick(null);
        expect(manager.getSnapshot()).toMatchObject({ marker: null, ends: null });
        expect(manager.getSnapshot().device!.actor()).toBeNull();
    });

    it('says who checked a chore off, for someone with a PIN too, once the device is back online', async () => {
        await deliverChores(manager.getSnapshot().device!.db);
        platform.setOnline(false);
        await expect(completeDishes(ELI)).rejects.toThrow('Pick who is checking off chores first.');
        manager.pick(FAY);
        await completeDishes(ELI, FAY);

        platform.setOnline(true);
        await until(async () => (await onServer(`SELECT 1 FROM chore_completions`)).length === 1, 'the checkoff has reached the server');
        expect(await onServer(`SELECT completed_by, marked_by FROM chore_completions`)).toEqual([{ completed_by: ELI, marked_by: FAY }]);
        expect(await onServer(`SELECT action_type, actor_id FROM history_events`)).toEqual([{ action_type: 'chore_marked_done', actor_id: FAY }]);
        expect(await onServer(`SELECT principal, outcome FROM sync_uploads`)).toEqual([{ principal: 'kid-shared', outcome: { ok: true } }]);
    });

    it('is kept when the app is opened again, and every tab has the same one', async () => {
        const secondTab = await SessionManager.start(platform, config);
        try {
            manager.pick(FAY);
            await manager.reconnected();
            await secondTab.reload();
            expect(secondTab.getSnapshot().marker).toBe(FAY);
        } finally {
            await secondTab.stop();
        }
        await manager.stop();
        manager = await SessionManager.start(platform, config);
        expect(manager.getSnapshot().marker).toBe(FAY);
    });

    it('is over when someone logs in, and there is nobody to pick while they are', async () => {
        manager.pick(FAY);
        await manager.signIn({ familyMemberId: ELI });
        expect(manager.getSnapshot().marker).toBeNull();
        manager.pick(FAY);
        expect(manager.getSnapshot().marker).toBeNull();
        expect(manager.getSnapshot().device!.actor()).toBe(ELI);
    });

    it('takes over from someone logged in as one step, with no network', async () => {
        await manager.signIn({ familyMemberId: ELI });
        platform.setOnline(false);
        const seen: Array<[string | null, string | null]> = [];
        manager.subscribe(() => seen.push([who()?.familyMemberId ?? null, manager.getSnapshot().marker]));
        await manager.handOver(FAY);
        // Never the shared view with nobody picked.
        expect(seen).toEqual([[null, FAY]]);
    });

    it('does not take over a child\'s own device', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        await manager.handOver(FAY);
        expect(who()).toEqual({ type: 'parent', familyMemberId: DANA });
    });
});

describe('what whoever the device rests on had not sent', () => {
    it('goes on being sent while someone is logged in over them, and their database is kept', async () => {
        await manager.signIn();
        await deliverChores(manager.getSnapshot().device!.db);
        manager.pick(FAY);
        await server.sql.query(`UPDATE installation SET writes_frozen = true`);
        await completeDishes(FAY, FAY);
        await manager.signIn({ familyMemberId: ELI });
        expect(platform.openFiles()).toEqual([file('kid-shared'), file(`kid-${ELI}`)].sort());
        expect(await onServer(`SELECT 1 FROM chore_completions`)).toEqual([]);

        await server.sql.query(`UPDATE installation SET writes_frozen = false`);
        await until(async () => (await onServer(`SELECT 1 FROM chore_completions`)).length === 1, 'the checkoff has reached the server');
        await until(() => platform.syncingFiles().length === 1, 'the shared database has stopped syncing');
        expect(platform.syncingFiles()).toEqual([file(`kid-${ELI}`)]);
        expect(who()).toEqual({ type: 'kid', familyMemberId: ELI });

        await manager.signOut();
        expect(await manager.getSnapshot().device!.db.getAll(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: FAY }]);
        expect((await sessionStates())['kid-shared']).toBe('active');
    });

    it('is taken up again if the app was closed meanwhile, and if they come back before it is done', async () => {
        await manager.signIn();
        await deliverChores(manager.getSnapshot().device!.db);
        manager.pick(FAY);
        await server.sql.query(`UPDATE installation SET writes_frozen = true`);
        await completeDishes(FAY, FAY);
        await manager.signIn({ familyMemberId: ELI });
        await manager.stop();
        manager = await SessionManager.start(platform, config);
        expect(platform.openFiles()).toHaveLength(2);

        await manager.signOut();
        expect(platform.openFiles()).toEqual([file('kid-shared')]);
        await server.sql.query(`UPDATE installation SET writes_frozen = false`);
        await until(async () => (await onServer(`SELECT 1 FROM chore_completions`)).length === 1, 'the checkoff has reached the server');
        expect(who()).toEqual(SHARED_KID);
    });
});

describe('a device last used before logins kept how long they last', () => {
    const asBefore = async () => {
        await manager.stop();
        const { login, marker, ...state } = JSON.parse((await platform.storage.get('family-organizer.sessions'))!);
        await platform.storage.set('family-organizer.sessions', JSON.stringify(state));
    };

    it('stays the person\'s who had asked to be remembered on it', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await asBefore();
        manager = await SessionManager.start(platform, config, { remembered: true });
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: ELI } }, steppedIn: false, ends: null });
    });

    it('is a shared one otherwise', async () => {
        await manager.signIn({ familyMemberId: ELI, remember: true });
        await asBefore();
        manager = await SessionManager.start(platform, config);
        expect(manager.getSnapshot()).toMatchObject({ device: { principal: { familyMemberId: ELI } }, ends: { idleMs: 15 * 60_000 } });
        // Where it goes back to is asked of the server once they are on the screen.
        await until(() => manager.getSnapshot().restsOn !== null, 'the device has the shared view to go back to');
        expect(manager.getSnapshot().restsOn).toEqual(SHARED_KID);
    });
});
