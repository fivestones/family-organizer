import { existsSync } from 'node:fs';
import { envFile, stackSettings } from '../../scripts/powersync/test-slot.mjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { toggleChoreNotDone } from '@family-organizer/data';
import { bindDevice } from '@family-organizer/data/powersync';
import { SessionManager } from '@family-organizer/data/session/manager';
import type { InstallationConfig } from '@family-organizer/data/session/platform';
import { getDb, type AppDatabase } from '@/lib/server/db';
import { connectCalendarAccount, runCalendarSync, updateCalendarSyncSettings, type CalDavClient } from '@/lib/server/calendar-sync';
import { executeFinanceRequest, FinanceError } from '@/lib/server/finance';
import { readDataHealth } from '@/lib/server/health';
import * as messaging from '@/lib/server/messaging';
import { hashPinServer } from '@/lib/server/pin';
import { createSession } from '@/lib/server/sessions';
import { verifySignIn } from '@/lib/server/sign-in';
import { FREE_KEY_TRIES, tryActivationKey } from '@/lib/server/activation';
import { applyUpload } from '@/lib/server/upload';
import { DANA, DISHES, ELI, FAY, LAUNDRY, PINS, seedFamily } from '@/test/utils/family-fixture';
import { createTestPlatform, type TestPlatform } from '@/test/utils/session-platform';
import { sql } from 'kysely';
import { choresOn, settingsOn } from '@/test/utils/on-device';

// The whole path, with nothing stood in for: real devices, the app's real routes, a real Postgres and the real
// PowerSync service between them. Run with `npm run test:sync:live`, which starts the service in Docker first.

if (!existsSync(envFile)) throw new Error('The sync test stack is not running. Use `npm run test:sync:live`.');
Object.assign(process.env, stackSettings());

const DAY = '2026-03-09';
let db: AppDatabase;
let config: InstallationConfig;
const devices: Array<{ platform: TestPlatform; manager: SessionManager }> = [];

const serverRows = async <Row = Record<string, any>>(text: string) => (await sql.raw<Row>(text).execute(db)).rows;
const query = { query: async (text: string, params: unknown[] = []) => ({ rows: (await sql.raw(text.replace(/\$(\d+)/g, (_, n) => `'${String(params[Number(n) - 1]).replace(/'/g, "''")}'`)).execute(db)).rows }) };

async function until(condition: () => Promise<boolean> | boolean, what: string, timeoutMs = 15_000): Promise<number> {
    const started = Date.now();
    while (!(await condition())) {
        if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting until ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return Date.now() - started;
}

/** A device, started with nobody signed in. */
async function device() {
    const platform = createTestPlatform({ syncUrl: process.env.POWERSYNC_URL });
    const manager = await SessionManager.start(platform, config);
    devices.push({ platform, manager });
    return { platform, manager, db: () => manager.getSnapshot().device!.db, device: () => manager.getSnapshot().device! };
}

/**
 * Waits until a device holds the family this test seeded. A first sync alone is not enough to wait for: the sync
 * service may still be a moment behind the rows a test has just put into Postgres.
 */
const synced = async (database: AbstractPowerSyncDatabase) => {
    await database.waitForFirstSync();
    await until(async () => (await database.getAll<{ name: string }>(`SELECT name FROM family_members ORDER BY sort_order`)).map((row) => row.name).join() === 'Dana,Eli,Fay', 'the device holds the seeded family');
    return database;
};
const has = async (database: AbstractPowerSyncDatabase, text: string, parameters: unknown[] = []) => (await database.getAll(text, parameters as any[])).length > 0;

beforeAll(async () => {
    db = getDb();
    // These tests empty the tables they use. They are for the throwaway stack and nothing else.
    const rows = await sql<{ members: number }>`SELECT count(*)::int AS members FROM family_members WHERE name NOT IN ('Dana', 'Eli', 'Fay')`.execute(db);
    if (rows.rows[0]!.members > 0) throw new Error('This database holds a family that is not the test fixture. Refusing to run against it.');
    const installation = await db.selectFrom('installation').selectAll().executeTakeFirstOrThrow();
    config = { installationId: installation.id, dataGeneration: installation.data_generation, powersyncUrl: process.env.POWERSYNC_URL! };
});
afterAll(() => db.destroy());

beforeEach(async () => {
    await sql.raw(`UPDATE family_members SET default_envelope_id = NULL`).execute(db);
    for (const table of ['maintenance_runs', 'write_refusals', 'sync_uploads', 'auth_sessions', 'calendar_sync_accounts', 'calendar_items', 'calendar_tags', 'message_threads', 'dashboard_configs', 'family_dashboard_layouts', 'content_attachments', 'family_rules', 'content_categories', 'announcements', 'exchange_rates', 'allowance_transactions', 'envelope_balances', 'allowance_envelopes', 'task_series', 'grade_types', 'history_event_members', 'history_events', 'countdown_runs', 'routine_marker_statuses', 'routine_steps', 'routines', 'chore_completions', 'chores', 'family_members', 'unit_definitions', 'settings']) {
        await sql.raw(`DELETE FROM ${table}`).execute(db);
    }
    await seedFamily({ sql: query } as any);
});
afterEach(async () => {
    for (const { platform, manager } of devices.splice(0)) {
        await manager.stop();
        await platform.dispose();
    }
});

describe('what a device is sent', () => {
    it('is the family\'s data, with whether each person has a PIN and never the PIN', async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const local = await synced(kid.db());

        expect(await local.getAll(`SELECT name, role, has_pin FROM family_members ORDER BY sort_order`)).toEqual([
            { name: 'Dana', role: 'parent', has_pin: 1 }, { name: 'Eli', role: 'child', has_pin: 0 }, { name: 'Fay', role: 'child', has_pin: 1 },
        ]);
        expect((await local.getAll<{ title: string }>(`SELECT title FROM chores ORDER BY title`)).map((row) => row.title)).toEqual(['Dishes', 'Laundry']);
        expect(await local.getAll(`SELECT id, assignee_ids FROM chore_versions ORDER BY id`)).toEqual([DISHES, LAUNDRY].map((choreId) => ({ id: `${choreId}.2026-01-01`, assignee_ids: JSON.stringify([ELI, FAY]) })));
        const columns = (await local.getAll<{ name: string }>(`SELECT name FROM pragma_table_info('family_members')`)).map((row) => row.name);
        expect(columns).not.toContain('pin_hash');
    });

    it('is what every page needs first, then the family\'s days, and its history last', async () => {
        await sql.raw(`INSERT INTO history_events (id, occurred_at, domain, action_type, summary) SELECT gen_random_uuid(), now(), 'system', 'test', 'Something ' || n FROM generate_series(1, 1500) n`).execute(db);
        await sql.raw(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title) VALUES ('00000000-0000-4000-8000-0000000000f1', 'family', 'family', 'family', 'Family')`).execute(db);
        await sql.raw(`INSERT INTO message_thread_members (thread_id, family_member_id) VALUES ('00000000-0000-4000-8000-0000000000f1', '${DANA}')`).execute(db);
        // The sync service is a moment behind Postgres. A device that has it all says when it has caught up.
        const before = await device();
        await before.manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        await until(async () => (await before.db().getAll(`SELECT 1 FROM history_events`)).length === 1500 && has(before.db(), `SELECT 1 FROM message_threads`), 'a first device has it all');
        // Within one process, two databases of the same name take turns to sync.
        await before.manager.stop();

        const parent = await device();
        const parts: string[] = [];
        const opening = parent.platform.openDatabase;
        parent.platform.openDatabase = (name) => {
            const opened = opening(name);
            opened.registerListener({
                statusChanged: (status) => {
                    const here = [1, 2, 3].filter((part) => status.statusForPriority(part)?.hasSynced).join('');
                    if (parts.at(-1) !== here) parts.push(here);
                },
            });
            return opened;
        };
        parent.platform.loginWaitMs = 10_000;
        await parent.manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });

        // She is shown her database once it holds the first part, whatever else has come by then.
        expect(await has(parent.db(), `SELECT 1 FROM message_threads`)).toBe(true);
        expect(await has(parent.db(), `SELECT 1 FROM family_members WHERE id = ?`, [DANA])).toBe(true);
        await parent.db().waitForFirstSync();
        expect(parts.filter(Boolean)).toEqual(['1', '12', '123']);
    });

    it('follows a change made on the server: a PIN set there shows as set here', async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const local = await synced(kid.db());

        await db.updateTable('family_members').set({ pin_hash: hashPinServer('9999') }).where('id', '=', ELI).execute();

        await until(() => has(local, `SELECT 1 FROM family_members WHERE id = ? AND has_pin = 1`, [ELI]), 'the device sees the PIN is set');
    });
});

describe('the health report', () => {
    it('sees the sync service connected to the database, and close behind it', async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        await synced(kid.db());

        const health = await readDataHealth(db);
        expect(health.postgres).toBe('ok');
        expect(health.replication?.state).toBe('streaming');
        expect(health.replication?.lagBytes).toBeLessThan(16 * 1024 * 1024);
        // Nothing has backed this throwaway database up, and the report says so.
        expect(health.attention).toEqual(['No backup has been made. Schedule scripts/powersync/nightly.sh.']);
    });
});

describe('routines and the countdown', () => {
    it('reach a device with keys made of two parts, and a kid\'s own run goes up with its list of skipped chores', async () => {
        const ROUTINE = '00000000-0000-4000-8000-000000000080';
        const RUN = '00000000-0000-4000-8000-000000000090';
        await sql.raw(`INSERT INTO routines (id, name, on_step_overrun) VALUES ('${ROUTINE}', 'Evening', 'advance')`).execute(db);
        await sql.raw(`INSERT INTO routine_steps (routine_id, chore_id, position) VALUES ('${ROUTINE}', '${DISHES}', 0), ('${ROUTINE}', '${LAUNDRY}', 1)`).execute(db);
        await sql.raw(`INSERT INTO routine_marker_statuses (day, marker_key, started_at, started_by) VALUES ('${DAY}', 'dinner', '2026-03-09T18:00:00Z', '${DANA}')`).execute(db);
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const local = await synced(kid.db());

        expect(await local.getAll(`SELECT id, routine_id, chore_id FROM routine_steps ORDER BY position`)).toEqual([
            { id: `${ROUTINE}.${DISHES}`, routine_id: ROUTINE, chore_id: DISHES }, { id: `${ROUTINE}.${LAUNDRY}`, routine_id: ROUTINE, chore_id: LAUNDRY },
        ]);
        expect(await local.getAll(`SELECT id, day, marker_key, started_at, started_by FROM routine_marker_statuses`)).toEqual([
            { id: `${DAY}.dinner`, day: DAY, marker_key: 'dinner', started_at: '2026-03-09T18:00:00.000Z', started_by: DANA },
        ]);

        // No mutation for a run exists yet, so this is written as one would write it: the row, and the transaction's name.
        await local.writeTransaction(async (transaction) => {
            await transaction.execute(
                `INSERT INTO countdown_runs (id, family_member_id, day, routine_id, status, skipped_chore_ids, started_at, step_extension_secs, step_extension_count) VALUES (?, ?, ?, ?, 'running', ?, ?, 0, 0)`,
                [RUN, ELI, DAY, ROUTINE, JSON.stringify([LAUNDRY]), '2026-03-09T15:00:00.000Z']
            );
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'startCountdown')`, ['00000000-0000-4000-8000-0000000000aa']);
        });

        await until(async () => (await serverRows(`SELECT 1 FROM countdown_runs`)).length === 1, 'the run has reached the server');
        expect(await serverRows(`SELECT family_member_id, day, routine_id, status, skipped_chore_ids FROM countdown_runs`)).toEqual([
            { family_member_id: ELI, day: DAY, routine_id: ROUTINE, status: 'running', skipped_chore_ids: [LAUNDRY] },
        ]);
        // And comes back as the server holds it, the list as JSON text.
        await until(() => has(local, `SELECT 1 FROM countdown_runs WHERE skipped_chore_ids = ?`, [JSON.stringify([LAUNDRY])]), 'the device holds the run as the server sent it');
    });
});

describe('a task series', () => {
    it('reaches a kid whole, and what the kid hands in goes up, while a task of their own invention is refused', async () => {
        const n = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
        const [SERIES, TASK, FIELD, UPDATE, ANSWER, FILE] = [n(130), n(131), n(150), n(160), n(180), n(170)];
        await sql.raw(`INSERT INTO task_series (id, name, family_member_id, chore_id, start_date, work_ahead_allowed) VALUES ('${SERIES}', 'Maths', '${ELI}', '${DISHES}', '${DAY}', true)`).execute(db);
        await sql.raw(`INSERT INTO tasks (id, task_series_id, title, sort_order, specific_time) VALUES ('${TASK}', '${SERIES}', 'Exercises', 0, '16:30')`).execute(db);
        await sql.raw(`INSERT INTO task_response_fields (id, task_id, type, label, required) VALUES ('${FIELD}', '${TASK}', 'rich_text', 'Your answers', true)`).execute(db);
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const local = await synced(kid.db());
        await until(() => has(local, `SELECT 1 FROM task_response_fields`), 'the device holds the series');

        expect(await local.getAll(`SELECT name, family_member_id, chore_id, start_date, work_ahead_allowed, pull_forward_count FROM task_series`)).toEqual([
            { name: 'Maths', family_member_id: ELI, chore_id: DISHES, start_date: DAY, work_ahead_allowed: 1, pull_forward_count: 0 },
        ]);
        expect(await local.getAll(`SELECT title, workflow_state, specific_time, is_day_break FROM tasks`)).toEqual([{ title: 'Exercises', workflow_state: 'not_started', specific_time: '16:30:00.000', is_day_break: 0 }]);
        expect(await local.getAll(`SELECT type, label, required FROM task_response_fields`)).toEqual([{ type: 'rich_text', label: 'Your answers', required: 1 }]);

        // No mutation for handing a task in exists yet, so this is written as one would write it.
        await local.writeTransaction(async (transaction) => {
            await transaction.execute(`UPDATE tasks SET workflow_state = 'needs_review', last_active_state = 'in_progress', updated_at = ? WHERE id = ?`, ['2026-03-09T16:40:00.000Z', TASK]);
            await transaction.execute(
                `INSERT INTO task_updates (id, task_id, actor_id, affected_person_id, from_state, to_state, note, is_draft, scheduled_for, created_at, updated_at) VALUES (?, ?, ?, ?, 'in_progress', 'needs_review', 'Done!', 0, ?, ?, ?)`,
                [UPDATE, TASK, ELI, ELI, DAY, '2026-03-09T16:40:00.000Z', '2026-03-09T16:40:00.000Z']
            );
            await transaction.execute(`INSERT INTO task_response_field_values (id, update_id, field_id, rich_text_content, created_at, updated_at) VALUES (?, ?, ?, '<p>1, 3, 5</p>', ?, ?)`, [ANSWER, UPDATE, FIELD, '2026-03-09T16:40:00.000Z', '2026-03-09T16:40:00.000Z']);
            await transaction.execute(
                `INSERT INTO task_update_attachments (id, update_id, name, type, url, size_bytes, waveform_peaks, created_at, updated_at) VALUES (?, ?, 'page.jpg', 'image/jpeg', 'updates/page.jpg', 90210, ?, ?, ?)`,
                [FILE, UPDATE, JSON.stringify([0.1, 0.9]), '2026-03-09T16:40:00.000Z', '2026-03-09T16:40:00.000Z']
            );
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'handInTask')`, [n(0xab)]);
        });

        await until(async () => (await serverRows(`SELECT 1 FROM task_update_attachments`)).length === 1, 'what was handed in has reached the server');
        expect(await serverRows(`SELECT workflow_state, last_active_state FROM tasks`)).toEqual([{ workflow_state: 'needs_review', last_active_state: 'in_progress' }]);
        expect(await serverRows(`SELECT task_id, actor_id, to_state, scheduled_for, is_draft FROM task_updates`)).toEqual([{ task_id: TASK, actor_id: ELI, to_state: 'needs_review', scheduled_for: DAY, is_draft: false }]);
        expect(await serverRows(`SELECT update_id, field_id, rich_text_content FROM task_response_field_values`)).toEqual([{ update_id: UPDATE, field_id: FIELD, rich_text_content: '<p>1, 3, 5</p>' }]);
        expect(await serverRows(`SELECT size_bytes, waveform_peaks FROM task_update_attachments`)).toEqual([{ size_bytes: 90210, waveform_peaks: [0.1, 0.9] }]);

        // A kid does not add a task to a series. The device takes it, the server refuses it, and it is gone again.
        await local.writeTransaction(async (transaction) => {
            await transaction.execute(`INSERT INTO tasks (id, task_series_id, title, sort_order) VALUES (?, ?, 'No homework', 1)`, [n(139), SERIES]);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'addTask')`, [n(0xac)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM write_refusals WHERE table_name = 'tasks' AND reason = 'not_allowed'`)).length === 1, 'the server has refused the task');
        await until(async () => !(await has(local, `SELECT 1 FROM tasks WHERE id = ?`, [n(139)])), 'the device has let the task go');
        expect(await serverRows(`SELECT count(*)::int AS tasks FROM tasks`)).toEqual([{ tasks: 1 }]);
    });
});

describe('money', () => {
    it('reaches a device to be read, takes a new name and a new default from its owner, and puts back a balance changed on the device', async () => {
        const n = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
        const [SAVINGS, SPENDING, ENTRY] = [n(200), n(201), n(210)];
        await sql.raw(`INSERT INTO allowance_envelopes (id, family_member_id, name) VALUES ('${SAVINGS}', '${ELI}', 'Savings'), ('${SPENDING}', '${ELI}', 'Spending')`).execute(db);
        await sql.raw(`INSERT INTO envelope_balances (envelope_id, currency, amount) VALUES ('${SAVINGS}', 'USD', 12.505)`).execute(db);
        await sql.raw(`INSERT INTO allowance_transactions (id, envelope_id, destination_envelope_id, transaction_type, amount, currency, description, created_by, created_at) VALUES ('${ENTRY}', '${SAVINGS}', '${SAVINGS}', 'deposit', 12.505, 'USD', 'Birthday', '${DANA}', '2026-03-09T09:00:00Z')`).execute(db);
        await sql.raw(`UPDATE family_members SET default_envelope_id = '${SAVINGS}' WHERE id = '${ELI}'`).execute(db);
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const local = await synced(kid.db());
        await until(() => has(local, `SELECT 1 FROM allowance_transactions`), 'the device holds the ledger');

        // A balance is known by its envelope and its currency, and an amount keeps its part of a cent.
        expect(await local.getAll(`SELECT id, envelope_id, currency, amount FROM envelope_balances`)).toEqual([{ id: `${SAVINGS}.USD`, envelope_id: SAVINGS, currency: 'USD', amount: 12.505 }]);
        expect(await local.getAll(`SELECT envelope_id, transaction_type, amount, created_by, created_at FROM allowance_transactions`)).toEqual([
            { envelope_id: SAVINGS, transaction_type: 'deposit', amount: 12.505, created_by: DANA, created_at: '2026-03-09T09:00:00.000Z' },
        ]);
        expect(await local.getAll(`SELECT default_envelope_id FROM family_members WHERE id = ?`, [ELI])).toEqual([{ default_envelope_id: SAVINGS }]);

        // What is the kid's to change goes up: what the other envelope is called, and that it is now the default.
        await local.writeTransaction(async (transaction) => {
            await transaction.execute(`UPDATE allowance_envelopes SET name = 'Bike' WHERE id = ?`, [SPENDING]);
            await transaction.execute(`UPDATE family_members SET default_envelope_id = ? WHERE id = ?`, [SPENDING, ELI]);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'setDefaultEnvelope')`, [n(0xad)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM family_members WHERE id = '${ELI}' AND default_envelope_id = '${SPENDING}'`)).length === 1, 'the new default has reached the server');
        expect(await serverRows(`SELECT name FROM allowance_envelopes WHERE id = '${SPENDING}'`)).toEqual([{ name: 'Bike' }]);

        // What is not: a kid who gives themselves a thousand dollars on their own device has it put back.
        await local.writeTransaction(async (transaction) => {
            await transaction.execute(`UPDATE envelope_balances SET amount = 1000 WHERE envelope_id = ?`, [SAVINGS]);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'tamper')`, [n(0xae)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM write_refusals WHERE table_name = 'envelope_balances'`)).length === 1, 'the server has refused the balance');
        await until(() => has(local, `SELECT 1 FROM envelope_balances WHERE amount = 12.505`), 'the device holds the real balance again');
        expect(await serverRows(`SELECT amount FROM envelope_balances`)).toEqual([{ amount: 12.505 }]);
    });
});

describe('what the family posts, and the dashboards', () => {
    it('take a rule and its first version from a parent in one transaction, and a kid\'s own dashboard under the kid\'s id', async () => {
        const n = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
        const [RULE, FIRST, LAYOUT, WIDGET] = [n(320), n(321), n(340), n(341)];
        await sql.raw(`INSERT INTO family_dashboard_layouts (id, breakpoint_key, label, min_width, max_width, is_default) VALUES ('${LAYOUT}', 'phone-portrait', 'Phone', 0, 480, true)`).execute(db);
        await sql.raw(`INSERT INTO family_dashboard_widgets (id, layout_id, widget_type, x, y, w, h, z, config) VALUES ('${WIDGET}', '${LAYOUT}', 'clock', 0, 0.5, 2, 1.25, 3, '{"format":"24h"}')`).execute(db);
        const parent = await device();
        await parent.manager.signIn({ familyMemberId: DANA, pin: '2468' });
        const parentDb = await synced(parent.db());
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const kidDb = await synced(kid.db());
        await until(() => has(kidDb, `SELECT 1 FROM family_dashboard_widgets`), 'the kid\'s device holds the dashboard');
        expect(await kidDb.getAll(`SELECT widget_type, y, h, z, config FROM family_dashboard_widgets`)).toEqual([{ widget_type: 'clock', y: 0.5, h: 1.25, z: 3, config: '{"format": "24h"}' }]);

        // The rule names its version and the version names its rule. They are written, and sent, together.
        await parentDb.writeTransaction(async (transaction) => {
            await transaction.execute(`INSERT INTO family_rules (id, title, sort_order, is_archived, active_version_id, created_at, updated_at) VALUES (?, 'Screens', 1, 0, ?, ?, ?)`, [RULE, FIRST, '2026-03-09T12:00:00.000Z', '2026-03-09T12:00:00.000Z']);
            await transaction.execute(`INSERT INTO family_rule_versions (id, rule_id, version_number, rich_text_content, created_by, created_at) VALUES (?, ?, 1, '<p>One hour a day.</p>', ?, ?)`, [FIRST, RULE, DANA, '2026-03-09T12:00:00.000Z']);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'createRule')`, [n(0xaf)]);
        });
        await until(() => has(kidDb, `SELECT 1 FROM family_rules r JOIN family_rule_versions v ON v.id = r.active_version_id WHERE v.rule_id = r.id`), 'the kid\'s device holds the rule with its words');
        expect(await serverRows(`SELECT r.title, v.version_number, v.created_by FROM family_rules r JOIN family_rule_versions v ON v.id = r.active_version_id`)).toEqual([{ title: 'Screens', version_number: 1, created_by: DANA }]);

        // A kid's own arrangement is a row known by the kid's id.
        await kidDb.writeTransaction(async (transaction) => {
            await transaction.execute(`INSERT INTO dashboard_configs (id, widget_order, disabled_widgets, updated_at) VALUES (?, ?, ?, ?)`, [ELI, JSON.stringify(['chores', 'balance']), JSON.stringify(['weather']), '2026-03-09T12:05:00.000Z']);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'arrangeDashboard')`, [n(0xb0)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM dashboard_configs`)).length === 1, 'the arrangement has reached the server');
        expect(await serverRows(`SELECT family_member_id, widget_order, disabled_widgets FROM dashboard_configs`)).toEqual([{ family_member_id: ELI, widget_order: ['chores', 'balance'], disabled_widgets: ['weather'] }]);
        await until(() => has(parentDb, `SELECT 1 FROM dashboard_configs WHERE id = ?`, [ELI]), 'the parent\'s device holds the kid\'s arrangement');
    });
});

describe('messages', () => {
    const n = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
    const [WITH_ELI, WITH_FAY, HELLO, SECRET, PHOTO] = [n(400), n(401), n(410), n(411), n(420)];
    beforeEach(async () => {
        await sql.raw(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title, created_by) VALUES
            ('${WITH_ELI}', 'direct', 'members', 'direct:${DANA}:${ELI}', 'Dana and Eli', '${DANA}'), ('${WITH_FAY}', 'direct', 'members', 'direct:${DANA}:${FAY}', 'Dana and Fay', '${DANA}')`).execute(db);
        await sql.raw(`INSERT INTO message_thread_members (thread_id, family_member_id, member_role) VALUES
            ('${WITH_ELI}', '${DANA}', 'owner'), ('${WITH_ELI}', '${ELI}', 'member'), ('${WITH_FAY}', '${DANA}', 'owner'), ('${WITH_FAY}', '${FAY}', 'member')`).execute(db);
        await sql.raw(`INSERT INTO messages (id, thread_id, author_id, body, created_at) VALUES
            ('${HELLO}', '${WITH_ELI}', '${DANA}', 'Dinner at six', '2026-03-09T12:00:00Z'), ('${SECRET}', '${WITH_FAY}', '${DANA}', 'About the surprise', '2026-03-09T12:01:00Z')`).execute(db);
        await sql.raw(`INSERT INTO message_attachments (id, message_id, name, type, url) VALUES ('${PHOTO}', '${SECRET}', 'cake.jpg', 'image/jpeg', 'messages/cake.jpg')`).execute(db);
        await sql.raw(`INSERT INTO message_reactions (message_id, family_member_id, emoji) VALUES ('${HELLO}', '${ELI}', '👍'), ('${SECRET}', '${FAY}', '🎂')`).execute(db);
        await sql.raw(`INSERT INTO message_acknowledgements (message_id, family_member_id, kind) VALUES ('${SECRET}', '${FAY}', 'seen')`).execute(db);
    });
    const held = async (database: AbstractPowerSyncDatabase) => ({
        threads: (await database.getAll<{ title: string }>(`SELECT title FROM message_threads ORDER BY title`)).map((row) => row.title),
        members: (await database.getAll(`SELECT 1 FROM message_thread_members`)).length,
        messages: (await database.getAll<{ body: string }>(`SELECT body FROM messages ORDER BY created_at`)).map((row) => row.body),
        files: (await database.getAll(`SELECT 1 FROM message_attachments`)).length,
        reactions: (await database.getAll<{ emoji: string }>(`SELECT emoji FROM message_reactions ORDER BY emoji`)).map((row) => row.emoji),
        seen: (await database.getAll(`SELECT 1 FROM message_acknowledgements`)).length,
    });

    it('reach the people in a thread and nobody else, a parent everything, and the shared kid session nothing', async () => {
        const eli = await device();
        await eli.manager.signIn({ familyMemberId: ELI });
        const eliDb = await synced(eli.db());
        await until(() => has(eliDb, `SELECT 1 FROM message_reactions`), 'Eli\'s device holds his thread');
        expect(await held(eliDb)).toEqual({ threads: ['Dana and Eli'], members: 2, messages: ['Dinner at six'], files: 0, reactions: ['👍'], seen: 0 });

        const dana = await device();
        await dana.manager.signIn({ familyMemberId: DANA, pin: '2468' });
        const danaDb = await synced(dana.db());
        await until(async () => (await held(danaDb)).seen === 1, 'the parent\'s device holds every thread');
        expect(await held(danaDb)).toEqual({ threads: ['Dana and Eli', 'Dana and Fay'], members: 4, messages: ['Dinner at six', 'About the surprise'], files: 1, reactions: ['🎂', '👍'], seen: 1 });

        const shared = await device();
        await shared.manager.signIn();
        const sharedDb = await synced(shared.db());
        expect(await held(sharedDb)).toEqual({ threads: [], members: 0, messages: [], files: 0, reactions: [], seen: 0 });
    });

    it('follow who is in a thread: someone added is sent what was said, and someone removed loses it', async () => {
        const eli = await device();
        await eli.manager.signIn({ familyMemberId: ELI });
        const eliDb = await synced(eli.db());
        await until(() => has(eliDb, `SELECT 1 FROM messages`), 'Eli\'s device holds his thread');

        await sql.raw(`INSERT INTO message_thread_members (thread_id, family_member_id) VALUES ('${WITH_FAY}', '${ELI}')`).execute(db);
        await until(async () => (await held(eliDb)).files === 1, 'Eli has been sent the thread he was added to, with its file');
        expect(await held(eliDb)).toMatchObject({ threads: ['Dana and Eli', 'Dana and Fay'], messages: ['Dinner at six', 'About the surprise'], reactions: ['🎂', '👍'], seen: 1 });

        await sql.raw(`DELETE FROM message_thread_members WHERE thread_id = '${WITH_FAY}' AND family_member_id = '${ELI}'`).execute(db);
        await until(async () => (await held(eliDb)).messages.length === 1, 'Eli has lost the thread he was removed from');
        expect(await held(eliDb)).toEqual({ threads: ['Dana and Eli'], members: 2, messages: ['Dinner at six'], files: 0, reactions: ['👍'], seen: 0 });
    });

    it('reach someone in many long conversations, with everything done with each message', async () => {
        const [many, threads] = [5000, 100];
        await sql.raw(`INSERT INTO messages (id, thread_id, author_id, body, created_at) SELECT gen_random_uuid(), '${WITH_ELI}', '${DANA}', 'One of many', '2026-03-09T12:00:00Z'::timestamptz + n * interval '1 second' FROM generate_series(1, ${many}) AS n`).execute(db);
        await sql.raw(`INSERT INTO message_reactions (message_id, family_member_id, emoji) SELECT id, '${DANA}', '🎉' FROM messages WHERE body = 'One of many'`).execute(db);
        await sql.raw(`INSERT INTO message_threads (id, thread_type, visibility, thread_key, title) SELECT id, 'group', 'members', 'group:' || id, 'One of many' FROM (SELECT gen_random_uuid() AS id FROM generate_series(1, ${threads})) AS made`).execute(db);
        await sql.raw(`INSERT INTO message_thread_members (thread_id, family_member_id) SELECT id, '${ELI}' FROM message_threads WHERE title = 'One of many'`).execute(db);
        const eli = await device();
        await eli.manager.signIn({ familyMemberId: ELI });
        const eliDb = await synced(eli.db());
        const count = async (text: string) => (await eliDb.getAll<{ n: number }>(`SELECT count(*) AS n FROM ${text}`))[0]!.n;
        await until(async () => (await count(`message_reactions WHERE emoji = '🎉'`)) === many, 'Eli\'s device has every reaction', 30_000);
        expect([await count('messages'), await count('message_threads'), await count('message_reactions')]).toEqual([many + 1, threads + 1, many + 1]);
    }, 60_000);

    it('are never written by a device: a message made on one is refused and gone again', async () => {
        const eli = await device();
        await eli.manager.signIn({ familyMemberId: ELI });
        const eliDb = await synced(eli.db());
        await until(() => has(eliDb, `SELECT 1 FROM messages`), 'Eli\'s device holds his thread');

        await eliDb.writeTransaction(async (transaction) => {
            await transaction.execute(`INSERT INTO messages (id, thread_id, author_id, body, created_at, updated_at) VALUES (?, ?, ?, 'From Dana, honest', ?, ?)`, [n(412), WITH_ELI, DANA, '2026-03-09T12:05:00.000Z', '2026-03-09T12:05:00.000Z']);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'tamper')`, [n(0xb1)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM write_refusals WHERE table_name = 'messages'`)).length === 1, 'the server has refused the message');
        await until(async () => (await held(eliDb)).messages.length === 1, 'the device has let the message go');
        expect(await serverRows(`SELECT count(*)::int AS messages FROM messages`)).toEqual([{ messages: 2 }]);
    });
});

describe('the calendar', () => {
    it('reaches a kid with an event\'s days or instants and its occurrences, takes a parent\'s new event, and keeps the import\'s own notes on the server', async () => {
        const n = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
        const [LESSON, ACCOUNT, CALENDAR, SPORTS, TAG] = [n(511), n(520), n(521), n(510), n(500)];
        await sql.raw(`INSERT INTO calendar_items (id, title, starts_at, ends_at, time_zone, rrule, exdates, alarms, source_type, source_read_only, source_sync_status, source_calendar_name, source_external_id) VALUES
            ('${LESSON}', 'Piano lesson', '2026-03-09T10:15:00Z', '2026-03-09T11:00:00Z', 'Asia/Kathmandu', 'FREQ=WEEKLY;BYDAY=MO', '{2026-03-16T16:00:00}', '[{"action":"DISPLAY","trigger":"-PT15M"}]', 'apple-caldav', true, 'active', 'Family', 'apple:account:home:ABC-123:single')`).execute(db);
        await sql.raw(`INSERT INTO calendar_item_members (calendar_item_id, family_member_id) VALUES ('${LESSON}', '${ELI}')`).execute(db);
        await sql.raw(`INSERT INTO calendar_sync_accounts (id, provider, account_label, username, password_ciphertext, password_key_version, status) VALUES ('${ACCOUNT}', 'apple-caldav', 'Dana', 'dana@example.org', 'v1:ciphertext', 'v1', 'active')`).execute(db);
        await sql.raw(`INSERT INTO calendar_sync_calendars (id, account_id, remote_calendar_id, display_name, is_enabled) VALUES ('${CALENDAR}', '${ACCOUNT}', 'home', 'Family', true)`).execute(db);
        await sql.raw(`INSERT INTO calendar_item_sync_state (calendar_item_id, calendar_id, remote_etag, raw_hash) VALUES ('${LESSON}', '${CALENDAR}', '"e1"', 'h1')`).execute(db);
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        const kidDb = await synced(kid.db());
        await until(() => has(kidDb, `SELECT 1 FROM calendar_item_members`), 'the kid\'s device holds the calendar');

        // A list reaches a device as JSON text, and a timed event has no days.
        expect(await kidDb.getAll(`SELECT title, start_date, starts_at, ends_at, time_zone, rrule, exdates, rdates, source_read_only, source_sync_status FROM calendar_items`)).toEqual([{
            title: 'Piano lesson', start_date: null, starts_at: '2026-03-09T10:15:00.000Z', ends_at: '2026-03-09T11:00:00.000Z', time_zone: 'Asia/Kathmandu', rrule: 'FREQ=WEEKLY;BYDAY=MO',
            exdates: '["2026-03-16T16:00:00"]', rdates: '[]', source_read_only: 1, source_sync_status: 'active',
        }]);

        // The import seeing the event again touches only its own notes, and a device is sent nothing for it.
        const before = await kidDb.getAll(`SELECT * FROM calendar_items`);
        await sql.raw(`UPDATE calendar_item_sync_state SET last_seen_at = now() WHERE calendar_item_id = '${LESSON}'`).execute(db);

        const parent = await device();
        await parent.manager.signIn({ familyMemberId: DANA, pin: '2468' });
        const parentDb = await synced(parent.db());
        await parentDb.writeTransaction(async (transaction) => {
            await transaction.execute(`INSERT INTO calendar_tags (id, name, created_at, updated_at) VALUES (?, 'School', ?, ?)`, [TAG, '2026-03-09T12:00:00.000Z', '2026-03-09T12:00:00.000Z']);
            await transaction.execute(
                `INSERT INTO calendar_items (id, title, start_date, end_date, status, transparency, exdates, rdates, sequence, source_read_only, created_at, updated_at) VALUES (?, 'Sports day', '2026-03-13', '2026-03-14', 'confirmed', 'transparent', '[]', ?, 0, 0, ?, ?)`,
                [SPORTS, JSON.stringify(['2026-03-20']), '2026-03-09T12:00:00.000Z', '2026-03-09T12:00:00.000Z']
            );
            await transaction.execute(`INSERT INTO calendar_item_members (id, calendar_item_id, family_member_id) VALUES (?, ?, ?)`, [`${SPORTS}.${ELI}`, SPORTS, ELI]);
            await transaction.execute(`INSERT INTO calendar_item_tags (id, calendar_item_id, tag_id) VALUES (?, ?, ?)`, [`${SPORTS}.${TAG}`, SPORTS, TAG]);
            await transaction.execute(`INSERT INTO local_transactions (id, mutation) VALUES (?, 'createEvent')`, [n(0xb2)]);
        });
        await until(async () => (await serverRows(`SELECT 1 FROM calendar_item_tags`)).length === 1, 'the event has reached the server');
        expect(await serverRows(`SELECT start_date, end_date, starts_at, rdates, exdates FROM calendar_items WHERE id = '${SPORTS}'`)).toEqual([{ start_date: '2026-03-13', end_date: '2026-03-14', starts_at: null, rdates: ['2026-03-20'], exdates: [] }]);
        await until(() => has(kidDb, `SELECT 1 FROM calendar_item_tags t JOIN calendar_tags g ON g.id = t.tag_id WHERE t.calendar_item_id = ? AND g.name = 'School'`, [SPORTS]), 'the kid\'s device holds the new event with its tag');

        // By now anything sent for the lesson would have arrived: its row on the kid's device is as it was.
        expect((await kidDb.getAll(`SELECT * FROM calendar_items WHERE id = ?`, [LESSON]))).toEqual(before);
        expect((await kidDb.getAll<{ name: string }>(`SELECT name FROM sqlite_master WHERE name LIKE '%calendar_item_sync_state%' OR name LIKE '%calendar_sync%' OR name LIKE '%shortcut%' OR name LIKE '%push_devices%'`)).map((row) => row.name)).toEqual([]);
    });
});

describe('a completion', () => {
    it('made on one device appears in Postgres and on another device', async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        await synced(kid.db());
        const parent = await device();
        await parent.manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        const parentDb = await synced(parent.db());

        await choresOn(kid.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY });

        const took = await until(() => has(parentDb, `SELECT 1 FROM chore_completions WHERE chore_id = ? AND completed_by = ?`, [DISHES, ELI]), 'the other device has the completion');
        expect(await serverRows(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
        expect(await has(parentDb, `SELECT 1 FROM history_events WHERE action_type = 'chore_marked_done'`)).toBe(true);
        console.log(`one device to another: ${took} ms`);
    });

    it('made with no network is sent when the device is back', async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        await synced(kid.db());
        kid.platform.setOnline(false);

        await choresOn(kid.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY });
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(await serverRows(`SELECT 1 FROM chore_completions`)).toEqual([]);

        kid.platform.setOnline(true);
        await until(async () => (await serverRows(`SELECT 1 FROM chore_completions`)).length === 1, 'the completion has reached the server');
    });
});

describe('two kids claiming one chore with no network', () => {
    it('leaves it with the first to return, and tells the second on their own device', async () => {
        const eli = await device();
        await eli.manager.signIn({ familyMemberId: ELI });
        await synced(eli.db());
        const fay = await device();
        await fay.manager.signIn({ familyMemberId: FAY, pin: PINS[FAY] });
        await synced(fay.db());
        eli.platform.setOnline(false);
        fay.platform.setOnline(false);

        const first = await choresOn(eli.device()).completeChore({ choreId: LAUNDRY, memberId: ELI, day: DAY });
        const second = await choresOn(fay.device()).completeChore({ choreId: LAUNDRY, memberId: FAY, day: DAY });
        expect([first.status, second.status]).toEqual(['completed', 'completed']);

        eli.platform.setOnline(true);
        await until(async () => (await serverRows(`SELECT 1 FROM chore_completions`)).length === 1, 'the first claim has reached the server');
        fay.platform.setOnline(true);

        // Fay's device learns it was refused, and what it shows goes back to what is true.
        await until(() => has(fay.db(), `SELECT 1 FROM write_refusals WHERE reason = 'already_claimed' AND mutation = 'completeChore'`), 'the second device has the refusal');
        await until(() => has(fay.db(), `SELECT 1 FROM chore_completions WHERE completed_by = ?`, [ELI]), 'the second device shows the first kid\'s claim');
        expect(await fay.db().getAll(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
        expect(await serverRows(`SELECT completed_by FROM chore_completions`)).toEqual([{ completed_by: ELI }]);
        // The refusal is Fay's. Eli's device is not sent it.
        expect(await eli.db().getAll(`SELECT 1 FROM write_refusals`)).toEqual([]);
    });
});

describe('one person\'s chore recorded on two devices with no network', () => {
    const offline = async () => {
        const kid = await device();
        await kid.manager.signIn({ familyMemberId: ELI });
        await synced(kid.db());
        const parent = await device();
        await parent.manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        await synced(parent.db());
        kid.platform.setOnline(false);
        parent.platform.setOnline(false);
        return { kid, parent };
    };
    const shows = (on: Awaited<ReturnType<typeof device>>, where: string) => has(on.db(), `SELECT 1 FROM chore_completions WHERE completed_by = ? AND ${where}`, [ELI]);

    it('is done once, and both devices come to show the first', async () => {
        const { kid, parent } = await offline();
        kid.platform.setNow('2026-03-09T10:00:00.000Z');
        parent.platform.setNow('2026-03-09T11:00:00.000Z');
        await choresOn(kid.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY });
        await choresOn(parent.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY, markedBy: DANA });

        kid.platform.setOnline(true);
        await until(async () => (await serverRows(`SELECT 1 FROM chore_completions`)).length === 1, 'the first has reached the server');
        parent.platform.setOnline(true);

        await until(() => shows(parent, `marked_by IS NULL AND completed_at LIKE '2026-03-09_10:00:00%'`), 'the parent\'s device shows the kid\'s own');
        expect(await serverRows(`SELECT marked_by FROM chore_completions`)).toEqual([{ marked_by: null }]);
        expect(await serverRows(`SELECT 1 FROM write_refusals`)).toEqual([]);
        // Unchecked from what sync delivered, the server still knows it for the same checkoff.
        await choresOn(parent.device()).reopenChore({ choreId: DISHES, memberId: ELI, day: DAY, markedBy: DANA });
        await until(() => shows(kid, 'completed_at IS NULL'), 'the kid\'s device shows it unchecked');
        expect(await serverRows(`SELECT 1 FROM write_refusals`)).toEqual([]);
    });

    it('stays not done when a parent said so first, and the kid is told', async () => {
        const { kid, parent } = await offline();
        await choresOn(kid.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY });
        bindDevice(parent.device());
        await toggleChoreNotDone({ choreId: DISHES, memberId: ELI, day: DAY });

        parent.platform.setOnline(true);
        await until(async () => (await serverRows(`SELECT 1 FROM chore_completions WHERE not_done`)).length === 1, 'the parent\'s mark has reached the server');
        kid.platform.setOnline(true);

        await until(() => has(kid.db(), `SELECT 1 FROM write_refusals WHERE reason = 'marked_not_done'`), 'the kid\'s device has the refusal');
        await until(() => shows(kid, 'not_done = 1 AND completed_at IS NULL'), 'the kid\'s device shows it as not done');
        // Knowing that, the kid may check it off.
        await choresOn(kid.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY });
        await until(() => shows(parent, 'completed_at IS NOT NULL'), 'the parent\'s device shows it done');
    });
});

describe('two uploads that reach the server at the same moment', () => {
    // The in-process Postgres the other tests use has one connection and cannot run two transactions at once.
    // Here there are two, so this is where a race for one row is run for real.
    it('for the same up-for-grabs chore: one holds it and the other is refused, every time', async () => {
        const eli = (await createSession(db, { type: 'kid', familyMemberId: ELI })).session;
        const fay = (await createSession(db, { type: 'kid', familyMemberId: FAY })).session;
        const claim = (who: string, round: number) => ({
            uploadId: `race-${round}-${who.slice(-4)}-0000000000`,
            dataGeneration: config.dataGeneration,
            mutation: 'completeChore',
            operations: [{ op: 'PUT' as const, table: 'chore_completions', id: `00000000-0000-4000-8000-0000000009${String(round).padStart(2, '0')}`, data: { chore_id: LAUNDRY, completed_by: who, date_due: `2026-04-${String(round + 1).padStart(2, '0')}`, completed_at: '2026-04-01T10:00:00.000Z', not_done: 0, allowance_awarded: 0 } }],
        });

        for (let round = 0; round < 20; round += 1) {
            const [first, second] = await Promise.all([applyUpload(db, eli, claim(ELI, round)), applyUpload(db, fay, claim(FAY, round))]);
            const outcomes = [first.outcome, second.outcome];
            expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
            expect(outcomes.find((outcome) => !outcome.ok)).toMatchObject({ ok: false, reason: 'already_claimed' });
        }
        // Twenty days, twenty completions: never two for one day, never none.
        expect(await serverRows(`SELECT count(*)::int AS n, count(DISTINCT date_due)::int AS days FROM chore_completions`)).toEqual([{ n: 20, days: 20 }]);
        expect(await serverRows(`SELECT count(*)::int AS n FROM write_refusals WHERE reason = 'already_claimed'`)).toEqual([{ n: 20 }]);
    });

    it('for the same transaction sent twice at once: it is applied once', async () => {
        const eli = (await createSession(db, { type: 'kid', familyMemberId: ELI })).session;
        const upload = {
            uploadId: 'race-same-transaction-0001',
            dataGeneration: config.dataGeneration,
            mutation: 'completeChore',
            operations: [{ op: 'PUT' as const, table: 'chore_completions', id: '00000000-0000-4000-8000-000000000950', data: { chore_id: DISHES, completed_by: ELI, date_due: '2026-05-01', completed_at: '2026-05-01T10:00:00.000Z', not_done: 0, allowance_awarded: 0 } }],
        };

        const results = await Promise.all([applyUpload(db, eli, upload), applyUpload(db, eli, upload), applyUpload(db, eli, upload)]);

        expect(results.map((result) => result.outcome)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
        expect(results.filter((result) => !result.replayed)).toHaveLength(1);
        expect(await serverRows(`SELECT count(*)::int AS n FROM chore_completions`)).toEqual([{ n: 1 }]);
    });
});

describe('a PIN tried by many at the same moment', () => {
    it('is looked at three times, and not again until the wait is over', async () => {
        const said = await Promise.all(Array.from({ length: 200 }, (_, n) => verifySignIn(db, DANA, String(3000 + n))));
        const count = (reason: string) => said.filter((result) => !result.ok && result.reason === reason).length;

        expect([count('incorrect_pin'), count('too_many_tries')]).toEqual([3, 197]);
        expect(await verifySignIn(db, DANA, PINS[DANA])).toMatchObject({ ok: false, reason: 'too_many_tries' });
        expect(await verifySignIn(db, FAY, PINS[FAY])).toMatchObject({ ok: true });
    });
});

describe('an activation key tried by many at the same moment', () => {
    it('is looked at ten times, and not again until the wait is over', async () => {
        const [key, start] = ['the-household-key', new Date('2026-03-10T12:00:00.000Z')];
        const said = await Promise.all(Array.from({ length: 200 }, (_, n) => tryActivationKey(`guess-${n}`, key, start)));
        const count = (reason: string) => said.filter((result) => !result.ok && result.reason === reason).length;

        expect([count('incorrect_key'), count('too_many_tries')]).toEqual([FREE_KEY_TRIES, 200 - FREE_KEY_TRIES]);
        expect(await tryActivationKey(key, key, start)).toMatchObject({ ok: false, reason: 'too_many_tries' });
        expect(await tryActivationKey(key, key, new Date(start.getTime() + 60_000))).toEqual({ ok: true });
    });
});

describe('two parents who each make the other a child', () => {
    it('leave one of them a parent', async () => {
        const SAM = '00000000-0000-4000-8000-000000000990';
        for (let round = 0; round < 10; round += 1) {
            await serverRows(`UPDATE family_members SET role = 'parent' WHERE id = '${DANA}'`);
            await serverRows(`INSERT INTO family_members (id, name, role, sort_order) VALUES ('${SAM}', 'Dana', 'parent', 9) ON CONFLICT (id) DO UPDATE SET role = 'parent'`);
            const [dana, sam] = await Promise.all([DANA, SAM].map(async (familyMemberId) => (await createSession(db, { type: 'parent', familyMemberId })).session));
            const demoting = (who: string, by: typeof dana) =>
                applyUpload(db, by!, { uploadId: `upload-demote-${round}-${who}`, dataGeneration: config.dataGeneration, mutation: 'updateFamilyMember', operations: [{ op: 'PATCH', table: 'family_members', id: who, data: { role: 'child' } }] });

            const outcomes = (await Promise.all([demoting(SAM, dana), demoting(DANA, sam)])).map(({ outcome }) => outcome.ok);
            expect(outcomes.sort()).toEqual([false, true]);
            expect(await serverRows(`SELECT count(*)::int AS n FROM family_members WHERE role = 'parent'`)).toEqual([{ n: 1 }]);
        }
    });
});

describe('money asked for by several at the same moment', () => {
    const parent = { type: 'parent' as const, familyMemberId: DANA };
    type Request = Parameters<typeof executeFinanceRequest>[2];
    const ask = (request: Request) => executeFinanceRequest(db, parent, { requestId: crypto.randomUUID(), ...request } as Request);
    /** Whether each went through. One that did not must have been turned down for a reason, never broken. */
    const settled = async (requests: Promise<unknown>[]) =>
        (await Promise.allSettled(requests)).map((result) => {
            if (result.status === 'rejected' && !(result.reason instanceof FinanceError)) throw result.reason;
            return result.status === 'fulfilled';
        });
    const held = async (envelopeId: string) => Number((await serverRows(`SELECT COALESCE(sum(amount), 0)::double precision AS total FROM envelope_balances WHERE envelope_id = '${envelopeId}'`))[0].total);
    const everyBalanceMatchesItsLedger = async () => {
        for (const memberId of [ELI, FAY]) expect(await ask({ operation: 'reconcile', familyMemberId: memberId })).toEqual({ fixedEnvelopeIds: [], unverifiableEnvelopeIds: [] });
    };

    it('never pays out more than an envelope holds', async () => {
        const savings = (await ask({ operation: 'create-initial', familyMemberId: ELI })) as string;
        await ask({ operation: 'deposit', envelopeId: savings, amount: 10, currency: 'USD' });

        const went = await settled(Array.from({ length: 20 }, () => ask({ operation: 'withdraw', envelopeId: savings, amount: 1, currency: 'USD' })));

        expect(went.filter(Boolean)).toHaveLength(10);
        expect(await held(savings)).toBe(0);
        expect(await serverRows(`SELECT count(*)::int AS n FROM allowance_transactions WHERE transaction_type = 'withdrawal'`)).toEqual([{ n: 10 }]);
        await everyBalanceMatchesItsLedger();
    });

    it('moves money once for one request, however many times it arrives at the same moment', async () => {
        const savings = (await ask({ operation: 'create-initial', familyMemberId: ELI })) as string;
        const deposit = { operation: 'deposit', requestId: crypto.randomUUID(), envelopeId: savings, amount: 10, currency: 'USD' } as const;

        const answers = await Promise.all(Array.from({ length: 10 }, () => ask(deposit)));

        expect(new Set(answers).size).toBe(1);
        expect(await held(savings)).toBe(10);
        expect(await serverRows(`SELECT count(*)::int AS n FROM allowance_transactions WHERE transaction_type = 'deposit'`)).toEqual([{ n: 1 }]);
        await everyBalanceMatchesItsLedger();
    });

    it('moves money both ways between two envelopes without either waiting on the other for ever', async () => {
        const elis = (await ask({ operation: 'create-initial', familyMemberId: ELI })) as string;
        const fays = (await ask({ operation: 'create-initial', familyMemberId: FAY })) as string;
        await ask({ operation: 'deposit', envelopeId: elis, amount: 50, currency: 'USD' });
        await ask({ operation: 'deposit', envelopeId: fays, amount: 50, currency: 'USD' });

        const went = await settled(
            Array.from({ length: 30 }, (_, turn) =>
                ask({ operation: 'transfer-person', sourceEnvelopeId: turn % 2 ? elis : fays, destinationEnvelopeId: turn % 2 ? fays : elis, amount: 1 + (turn % 3), currency: 'USD' })
            )
        );

        expect(went.every(Boolean)).toBe(true);
        expect((await held(elis)) + (await held(fays))).toBe(100);
        await everyBalanceMatchesItsLedger();
    });

    it('pays an allowance period once, however many parents ask at once, and makes a first envelope once', async () => {
        await serverRows(
            `INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, rrule, start_date, payout_delay_days, created_at, request_id) SELECT gen_random_uuid(), id, 1, '2026-03-01', 7, 'USD', 'FREQ=WEEKLY;BYDAY=SU', '2026-03-01', 0, now(), gen_random_uuid() FROM family_members WHERE id = '${ELI}'`
        );
        await serverRows(`UPDATE chore_versions SET reward_type = 'weight', weight = 1 WHERE chore_id = '${DISHES}'`);
        await serverRows(
            `INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ('00000000-0000-4000-8000-000000000960', '${DISHES}', '${ELI}', '2026-03-02', '2026-03-02T09:00:00Z')`
        );
        const period = { periodStart: '2026-03-01', periodEnd: '2026-03-07', basis: -1, expected: { USD: 1 }, outcome: 'paid' as const };
        const retried = '00000000-0000-4000-8000-000000000961';
        const taps = Array.from({ length: 6 }, (_, turn) => (turn < 3 ? retried : `00000000-0000-4000-8000-00000000097${turn}`));

        const went = await settled(taps.map((requestId) => ask({ operation: 'allowance-settle', memberId: ELI, requestId, periods: [period] })));
        const envelopes = await Promise.all(Array.from({ length: 6 }, () => ask({ operation: 'create-initial', familyMemberId: FAY })));

        // The three sends of one request are answered alike; any other tap finds the period settled, or was first.
        expect(went.filter(Boolean).length).toBeGreaterThanOrEqual(1);
        expect(await serverRows(`SELECT count(*)::int AS n FROM allowance_settlements`)).toEqual([{ n: 1 }]);
        expect(await serverRows(`SELECT count(*)::int AS n FROM allowance_envelopes WHERE family_member_id = '${ELI}'`)).toEqual([{ n: 1 }]);
        expect(await serverRows(`SELECT amount FROM envelope_balances`)).toEqual([{ amount: 1 }]);
        expect(new Set(envelopes).size).toBe(1);
        expect(await serverRows(`SELECT count(*)::int AS n FROM allowance_envelopes WHERE family_member_id = '${FAY}'`)).toEqual([{ n: 1 }]);
    });

    it('loses nothing when an envelope is archived while money is on its way in', async () => {
        const savings = (await ask({ operation: 'create-initial', familyMemberId: ELI })) as string;
        const spending = (await ask({ operation: 'create-envelope', familyMemberId: ELI, name: 'Spending', isDefault: false })) as string;

        const went = await settled([
            ...Array.from({ length: 8 }, () => ask({ operation: 'deposit', envelopeId: spending, amount: 2, currency: 'USD' })),
            ask({ operation: 'archive', envelopeId: spending, transferToEnvelopeId: savings }),
            ...Array.from({ length: 8 }, () => ask({ operation: 'deposit', envelopeId: spending, amount: 2, currency: 'USD' })),
        ]);

        // Every deposit that was taken is in the envelope that remains; every other was turned down.
        const deposits = went.filter((ok, index) => ok && index !== 8).length;
        expect(went[8]).toBe(true);
        expect(await held(spending)).toBe(0);
        expect(await held(savings)).toBe(deposits * 2);
        await everyBalanceMatchesItsLedger();
    });
});

describe('messages asked for by several at the same moment', () => {
    it('make one thread for two people and send one message for one word, whoever gets there first', async () => {
        const eli = await messaging.messagingActor(db, { type: 'kid', familyMemberId: ELI });
        const fay = await messaging.messagingActor(db, { type: 'kid', familyMemberId: FAY });

        const opened = await Promise.all(Array.from({ length: 8 }, (_, turn) => messaging.createThread(db, turn % 2 ? eli : fay, { threadType: 'direct', participantIds: [ELI, FAY] })));
        expect(new Set(opened.map((thread) => thread.threadId)).size).toBe(1);
        expect(opened.filter((thread) => thread.created)).toHaveLength(1);
        expect(await serverRows(`SELECT count(*)::int AS n FROM message_thread_members`)).toEqual([{ n: 2 }]);

        const threadId = opened[0].threadId;
        const sent = await Promise.all(Array.from({ length: 8 }, () => messaging.sendMessage(db, eli, { threadId, body: 'On my way', clientNonce: 'eli-on-my-way' })));
        expect(new Set(sent.map((message) => message.messageId)).size).toBe(1);
        expect(sent.filter((message) => !message.alreadySent)).toHaveLength(1);

        // Everyone talking at once: every message is kept, and the thread names the newest of them.
        await Promise.all(Array.from({ length: 12 }, (_, turn) => messaging.sendMessage(db, turn % 2 ? eli : fay, { threadId, body: `Message ${turn}` })));
        expect(await serverRows(`SELECT count(*)::int AS n FROM messages`)).toEqual([{ n: 13 }]);
        expect(await serverRows(`SELECT (SELECT max(created_at) FROM messages) = latest_message_at AS newest FROM message_threads WHERE id = '${threadId}'`)).toEqual([{ newest: true }]);
    });

    it('give people who ask for their conversation at once the same one, and remove a message while others answer it', async () => {
        const [dana, eli, fay] = [
            await messaging.messagingActor(db, { type: 'parent', familyMemberId: DANA }),
            await messaging.messagingActor(db, { type: 'kid', familyMemberId: ELI }),
            await messaging.messagingActor(db, { type: 'kid', familyMemberId: FAY }),
        ];
        // A fourth, or the three would be the whole family and have its thread.
        await serverRows(`INSERT INTO family_members (id, name, role, sort_order) VALUES ('00000000-0000-4000-8000-0000000000aa', 'Gus', 'child', 9)`);
        const between = { threadType: 'between' as const, participantIds: [DANA, ELI, FAY] };
        const opened = await Promise.all(Array.from({ length: 9 }, (_, turn) => messaging.createThread(db, [dana, eli, fay][turn % 3], between)));
        const threadId = opened[0].threadId;
        expect(new Set(opened.map((thread) => thread.threadId)).size).toBe(1);
        expect(await serverRows(`SELECT count(*)::int AS n FROM message_thread_members WHERE thread_id = '${threadId}'`)).toEqual([{ n: 3 }]);

        // Taking a message back and answering it each need the thread and the message. Neither waits on the other for ever.
        for (let round = 0; round < 5; round += 1) {
            const { messageId } = await messaging.sendMessage(db, eli, { threadId, body: `Round ${round}` });
            await Promise.all([
                ...Array.from({ length: 6 }, (_, turn) => messaging.sendMessage(db, fay, { threadId, body: `Answer ${round}.${turn}`, replyToMessageId: messageId })),
                messaging.removeMessage(db, dana, { messageId }),
            ]);
        }
        expect(await serverRows(`SELECT count(*)::int AS n FROM messages WHERE deleted_at IS NULL`)).toEqual([{ n: 30 }]);
        expect(await serverRows(`SELECT latest_message_preview LIKE 'Answer 4.%' AS newest FROM message_threads WHERE id = '${threadId}'`)).toEqual([{ newest: true }]);
    });
});

describe('the calendar import asked to run twice at the same moment', () => {
    it('runs once: the second is told one is already running, and may run when it has finished', async () => {
        process.env.CALDAV_CREDENTIAL_ENCRYPTION_KEY = 'a-test-key-for-calendar-passwords';
        const home = 'https://caldav.example/1/calendars/home/';
        const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:dentist', 'DTSTAMP:20260301T000000Z', 'DTSTART:20260310T150000Z', 'DTEND:20260310T160000Z', 'SUMMARY:Dentist', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
        const client: CalDavClient = {
            discover: (async () => ({ principalUrl: 'https://caldav.example/1/principal/', calendarHomeUrl: 'https://caldav.example/1/calendars/', calendars: [{ remoteCalendarId: 'home', remoteUrl: home, displayName: 'Home', ctag: 'c1', syncToken: 't1' }] })) as any,
            // Slow enough that the second request arrives while the first is still asking.
            fetchEvents: (async () => {
                await new Promise((resolve) => setTimeout(resolve, 400));
                return { mode: 'full', events: [{ href: `${home}dentist.ics`, etag: 'e1', ics }], deletedHrefs: [], nextSyncToken: 't2' };
            }) as any,
            fetchMetadata: (async () => ({ ctag: 'c1', syncToken: 't1' })) as any,
        };
        const now = new Date('2026-03-09T12:00:00.000Z');
        const { accountId } = await connectCalendarAccount(db, { username: 'dana@example.com', appSpecificPassword: 'abcd-efgh-ijkl-mnop' }, { client, now });
        await updateCalendarSyncSettings(db, { accountId, selectedCalendarIds: ['home'], enabled: true }, now);

        const both = await Promise.all([runCalendarSync(db, { trigger: 'manual' }, { client, now }), runCalendarSync(db, { trigger: 'manual' }, { client, now })]);

        expect(both.filter((result) => result.skipped && result.reason === 'already_running')).toHaveLength(1);
        expect(both.filter((result) => !result.skipped)).toHaveLength(1);
        expect(await serverRows(`SELECT count(*)::int AS events FROM calendar_items`)).toEqual([{ events: 1 }]);
        expect(await serverRows(`SELECT count(*)::int AS runs FROM calendar_sync_runs`)).toEqual([{ runs: 1 }]);
        // The lock went with the run.
        expect(await runCalendarSync(db, { trigger: 'manual' }, { client, now })).toMatchObject({ skipped: false, eventsUnchanged: 1 });
    });
});

describe('a parent on a shared device', () => {
    it('is sent what a kid is not, in a database of their own, and their offline change goes up as theirs after they are signed out', async () => {
        const shared = await device();
        await shared.manager.signIn({ familyMemberId: ELI, remember: true });
        await synced(shared.db());
        await shared.manager.signIn({ familyMemberId: DANA, pin: PINS[DANA] });
        await synced(shared.db());
        shared.platform.setOnline(false);

        await choresOn(shared.device()).completeChore({ choreId: DISHES, memberId: ELI, day: DAY, markedBy: DANA });
        await settingsOn(shared.device()).save('dashboardTheme', 'dark');
        await shared.manager.signOut();

        expect(shared.manager.getSnapshot().device!.principal).toEqual({ type: 'kid', familyMemberId: ELI });
        expect(await shared.db().getAll(`SELECT 1 FROM chore_completions`)).toEqual([]);

        shared.platform.setOnline(true);
        await until(async () => (await serverRows(`SELECT 1 FROM sync_uploads`)).length === 2, 'both of the parent\'s changes have reached the server');
        expect(await serverRows(`SELECT DISTINCT principal FROM sync_uploads`)).toEqual([{ principal: `parent-${DANA}` }]);
        expect(await serverRows(`SELECT marked_by FROM chore_completions`)).toEqual([{ marked_by: DANA }]);
        // The kid's own database is then sent the result, as any device would be.
        await until(() => has(shared.db(), `SELECT 1 FROM chore_completions WHERE marked_by = ?`, [DANA]), 'the kid\'s database has the completion');
        await until(() => has(shared.db(), `SELECT 1 FROM settings WHERE id = 'dashboardTheme' AND value = '"dark"'`), 'the kid\'s database has the setting');
        await until(async () => (await serverRows(`SELECT state FROM auth_sessions WHERE principal_type = 'parent'`))[0].state === 'ended', 'the parent\'s session has ended');
    });
});
