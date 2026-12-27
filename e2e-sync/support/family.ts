import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { choresSql } from '../../test/utils/chore-seed';
import { appUrl, envFile } from '../../scripts/powersync/test-slot.mjs';

// The invented family the browser tests run against, put straight into the test stack's Postgres.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const DANA = id(1); // parent, PIN 2468
export const ELI = id(2); // kid, no PIN
export const FAY = id(3); // kid, PIN 1357
export const DISHES = id(10);
export const LAUNDRY = id(11); // up for grabs
export const DEVICE_KEY = 'sync-e2e-device-key';
export const APP_URL: string = appUrl;

export const databaseUrl = /^DATABASE_URL=(.+)$/m.exec(readFileSync(envFile, 'utf8'))![1];

/** A PIN hashed as the server hashes one. */
function hashPin(pin: string): string {
    const salt = randomBytes(16);
    const key = scryptSync(pin, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return `scrypt$v1$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function query<Row extends pg.QueryResultRow = Record<string, any>>(text: string, values: unknown[] = []): Promise<Row[]> {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
        return (await client.query<Row>(text, values)).rows;
    } finally {
        await client.end();
    }
}

/** Puts the family back as it starts, and the deployment on PowerSync. */
export async function resetFamily(options: { empty?: boolean } = {}): Promise<void> {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
        await client.query(`UPDATE family_members SET default_envelope_id = NULL`);
        for (const table of ['devices', 'write_refusals', 'sync_uploads', 'auth_sessions', 'allowance_paydays', 'allowance_transactions', 'envelope_balances', 'allowance_envelopes', 'grade_types', 'history_event_members', 'history_events', 'dashboard_configs', 'family_dashboard_widgets', 'family_dashboard_layouts', 'content_attachments', 'content_queue_items', 'content_categories', 'announcements', 'family_rules', 'calendar_item_tags', 'calendar_item_members', 'calendar_items', 'calendar_tags', 'nepali_corrections', 'nepali_years', 'message_acknowledgements', 'message_reactions', 'message_attachments', 'messages', 'message_thread_members', 'message_threads', 'countdown_runs', 'routine_steps', 'routines', 'task_response_field_values', 'task_update_attachments', 'task_updates', 'task_response_fields', 'task_attachments', 'tasks', 'task_series', 'chore_completions', 'chores', 'family_members', 'unit_definitions', 'settings']) {
            await client.query(`DELETE FROM ${table}`);
        }
        await client.query(`UPDATE installation SET backend = 'powersync', writes_frozen = false, writes_open_for = NULL, data_generation = 1, min_client_build = 0,
            shared_access_until = now() + interval '90 days',
            setup_closed_at = NULL, setup_code_hash = NULL, setup_code_expires_at = NULL`);
        if (options.empty) return;
        await client.query(
            `INSERT INTO family_members (id, name, role, sort_order, color, pin_hash) VALUES
                ($1, 'Dana', 'parent', 0, '#0f766e', $4), ($2, 'Eli', 'child', 1, '#2563eb', NULL), ($3, 'Fay', 'child', 2, '#c026d3', $5)`,
            [DANA, ELI, FAY, hashPin('2468'), hashPin('1357')]
        );
        await client.query(
            choresSql([
                { id: DISHES, title: 'Dishes', startDate: '2026-01-01', rrule: 'FREQ=DAILY', people: [ELI, FAY], joint: true, columns: { sort_order: 1 } },
                { id: LAUNDRY, title: 'Laundry', startDate: '2026-01-01', rrule: 'FREQ=DAILY', people: [ELI, FAY], upForGrabs: true, columns: { sort_order: 2 } },
            ])
        );
    } finally {
        await client.end();
    }
}
