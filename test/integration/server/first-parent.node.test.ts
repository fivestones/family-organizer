import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, POST } from '@/app/api/sync/first-parent/route';
import { verifySignIn } from '@/lib/server/sign-in';
import { deviceRequest, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

const path = '/api/sync/first-parent';
const code = '0123456789abcdef0123456789abcdef';
const input = { name: '  Morgan  ', pin: '0426', code };
const submit = (body: unknown = input) => POST(deviceRequest(path, { body }));
const status = async () => (await GET(deviceRequest(path))).json();

let database: TestDatabase;
beforeEach(async () => {
    database = await createTestDatabase();
    await database.sql.query(
        "UPDATE installation SET backend = 'powersync', setup_code_hash = $1, setup_code_expires_at = now() + interval '30 minutes'",
        [createHash('sha256').update(code).digest('hex')]
    );
});
afterEach(() => database.close());

describe('first parent on PowerSync', () => {
    it('requires device activation and reports only server status', async () => {
        expect((await GET(deviceRequest(path, { activated: false }))).status).toBe(401);
        expect((await POST(deviceRequest(path, { activated: false, body: input }))).status).toBe(401);
        expect(await status()).toEqual({ status: 'open' });
        await database.sql.exec("UPDATE installation SET backend = 'instant'");
        expect(await status()).toEqual({ status: 'unavailable' });
        expect((await submit()).status).toBe(409);
    });

    it('rejects malformed requests, incorrect codes, expired codes and frozen writes without provisioning anyone', async () => {
        for (const body of ['{', { ...input, name: ' ' }, { ...input, pin: 1234 }, { ...input, pin: 'xyz9' }, { ...input, code: '' }]) {
            expect((await submit(body)).status).toBe(400);
        }
        expect((await submit({ ...input, code: 'a'.repeat(32) })).status).toBe(403);
        await database.sql.exec('UPDATE installation SET writes_frozen = true');
        expect(await status()).toEqual({ status: 'frozen' });
        expect((await submit()).status).toBe(409);
        await database.sql.exec("UPDATE installation SET writes_frozen = false, setup_code_expires_at = now() - interval '1 second'");
        expect((await submit()).status).toBe(403);
        expect((await database.sql.query('SELECT id FROM family_members')).rows).toEqual([]);
    });

    it('creates one PIN-protected parent and Savings, consumes proof and stays closed after deletion', async () => {
        const response = await submit();
        expect(response.status).toBe(200);
        const { familyMemberId } = await response.json();
        expect(await verifySignIn(database.db, familyMemberId, '0426')).toMatchObject({ ok: true, principal: { type: 'parent', familyMemberId } });
        expect(await verifySignIn(database.db, familyMemberId, '9999')).toMatchObject({ ok: false });
        expect((await database.sql.query(`SELECT m.name, m.has_pin, e.name AS envelope, t.transaction_type
            FROM family_members m JOIN allowance_envelopes e ON m.default_envelope_id = e.id
            JOIN allowance_transactions t ON t.envelope_id = e.id`)).rows).toEqual([
            { name: 'Morgan', has_pin: true, envelope: 'Savings', transaction_type: 'init' },
        ]);
        expect((await database.sql.query('SELECT setup_code_hash, setup_code_expires_at FROM installation')).rows).toEqual([
            { setup_code_hash: null, setup_code_expires_at: null },
        ]);
        expect(await status()).toEqual({ status: 'initialized' });
        expect((await submit()).status).toBe(409);
        await database.sql.exec('DELETE FROM family_members');
        expect(await status()).toEqual({ status: 'recovery' });
        expect((await submit()).status).toBe(409);
    });

    it('closes setup on direct roster imports even with a previously issued code and no parent remaining', async () => {
        await seedFamily(database);
        expect(await status()).toEqual({ status: 'initialized' });
        await database.sql.exec("DELETE FROM family_members WHERE role = 'parent'");
        expect(await status()).toEqual({ status: 'recovery' });
        expect((await submit()).status).toBe(409);
        await database.sql.exec('DELETE FROM family_members');
        expect(await status()).toEqual({ status: 'recovery' });
    });

    it('rolls back the profile and code consumption together if the opening transaction fails', async () => {
        await database.sql.exec("ALTER TABLE allowance_transactions ADD CONSTRAINT fail_opening CHECK (transaction_type <> 'init')");
        await expect(submit()).rejects.toThrow(/fail_opening/);
        expect(await status()).toEqual({ status: 'open' });
        expect((await database.sql.query('SELECT id FROM allowance_envelopes')).rows).toEqual([]);
        await database.sql.exec('ALTER TABLE allowance_transactions DROP CONSTRAINT fail_opening');
        expect((await submit()).status).toBe(200);
    });
});
