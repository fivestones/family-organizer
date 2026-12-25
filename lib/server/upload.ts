import 'server-only';

import { sql, type RawBuilder, type Transaction } from 'kysely';
import { checkOperation, isUuid, judge, MAX_OPERATIONS, policyFor, type CheckedOperation, type DeviceOperation, type Judged, type RefusalReason, type Row } from '@family-organizer/data/policy';
import { principalKey } from '@family-organizer/data/session/principal';
import type { Database } from '@/db/types';
import type { AppDatabase } from './db';
import { writesAreFrozen } from './installation';
import type { Session } from './sessions';

// Applying what a device uploads (docs/powersync-migration.md, "Writes: the upload endpoint").
//
// A device sends one of its local transactions at a time. What it calls each write is a hint: every write is
// judged against the row as Postgres holds it, under a lock, by the shared write rules. A transaction is applied
// wholly or not at all, and exactly once: its outcome is recorded with it, under the id its mutation gave it, and a
// retry is answered from the record.

export interface UploadedTransaction {
    /**
     * The id the mutation gave the transaction when it made it. A device's own numbering starts again when its
     * database is emptied, so it cannot be what tells one transaction from another; a random id can.
     */
    uploadId: string;
    /** The data generation the device's database belongs to. */
    dataGeneration: number;
    /** The name of the mutation that made it, so a refusal can say what was refused. */
    mutation: string | null;
    operations: DeviceOperation[];
    /** Set when it is a transaction, but one that can never be applied. It is refused, so that the device moves on. */
    refuse?: RefusalReason;
}

export type UploadOutcome = { ok: true } | { ok: false; reason: RefusalReason; table: string | null; rowId: string | null };

export interface UploadResult {
    outcome: UploadOutcome;
    /** True when this transaction had been uploaded before and the answer is the one it was given then. */
    replayed: boolean;
}

/**
 * How long the record of an upload is kept. A device that was applied but never heard so retries, and the record
 * is what answers it without applying it again; a device silent for longer than this is treated as new.
 */
export const UPLOAD_RECORD_DAYS = 90;
const DAY_MS = 86_400_000;

/** Removes the records of uploads, and of requests to move money, too old to be sent again. Returns how many uploads went. */
export async function pruneUploads(db: AppDatabase, now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - UPLOAD_RECORD_DAYS * DAY_MS).toISOString();
    await db.deleteFrom('finance_requests').where('received_at', '<', cutoff).execute();
    const result = await db.deleteFrom('sync_uploads').where('received_at', '<', cutoff).executeTakeFirst();
    return Number(result.numDeletedRows ?? 0);
}

let lastPruneAt = 0;
/**
 * Prunes at most once a day for each running server, on the back of an upload: with no uploads there is nothing
 * to prune. It is never waited for, and a failure is left for the next day.
 */
export function pruneUploadsOccasionally(db: AppDatabase, now: Date = new Date()): void {
    if (now.getTime() - lastPruneAt < DAY_MS) return;
    lastPruneAt = now.getTime();
    void pruneUploads(db, now).catch(() => {});
}
/** For tests: forget when the last prune was. */
export function __resetUploadPruningForTests(): void {
    lastPruneAt = 0;
}

/** The server is not taking writes just now. The device keeps what it has and tries again. */
export class WritesFrozenError extends Error {}
/** The data under the app has been replaced since the device's database was made. */
export class GenerationChangedError extends Error {}

class Refused extends Error {
    constructor(readonly reason: RefusalReason, readonly table: string | null, readonly rowId: string | null) {
        super(`refused: ${reason}`);
    }
}

/**
 * Reads a request body as an uploaded transaction, or `null` when it is not one.
 *
 * A device sends its oldest transaction until it is answered for, and everything after it waits. So one that can be
 * told from another but not applied is still taken, to be refused: turned away as an error it would be sent for ever.
 */
export function parseUpload(body: unknown): UploadedTransaction | null {
    if (!body || typeof body !== 'object') return null;
    const { uploadId, dataGeneration, mutation, operations } = body as Record<string, unknown>;
    if (typeof uploadId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(uploadId)) return null;
    if (typeof dataGeneration !== 'number' || !Number.isSafeInteger(dataGeneration)) return null;
    const named = typeof mutation === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(mutation);
    const upload = { uploadId, dataGeneration, mutation: named ? (mutation as string) : null };
    if (Array.isArray(operations) && operations.length > MAX_OPERATIONS) return { ...upload, operations: [], refuse: 'too_large' };
    if (!Array.isArray(operations) || operations.length === 0 || (mutation != null && !named)) return { ...upload, operations: [], refuse: 'invalid' };
    return { ...upload, operations: operations as DeviceOperation[] };
}

type Trx = Transaction<Database>;

// Every name below comes from the write rules' own lists, looked up by what the device sent. Nothing a device
// sends is ever put into a statement as a name.
const whereKey = (key: Readonly<Record<string, string>>) => sql.join(Object.entries(key).map(([column, value]) => sql`${sql.ref(column)} = ${value}`), sql` AND `);

/** A value as a statement takes it. A document and a list of days are sent as text and cast. */
function valueFor(operation: CheckedOperation, column: string, value: unknown): RawBuilder<unknown> {
    if (value === null || value === undefined) return sql`NULL`;
    const kind = policyFor(operation.table).columns[column]?.kind;
    if (kind === 'json') return sql`${JSON.stringify(value)}::jsonb`;
    if (kind === 'days') return sql`${`{${(value as string[]).join(',')}}`}::date[]`;
    if (kind === 'uuids') return sql`${`{${(value as string[]).join(',')}}`}::uuid[]`;
    // Text may hold a comma or a brace, so a list of it is handed over as JSON and unpacked by the database.
    if (kind === 'texts') return sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(value)}::jsonb))`;
    return sql`${value}`;
}

async function readForUpdate(trx: Trx, table: CheckedOperation['table'], key: Readonly<Record<string, string>>): Promise<Row | null> {
    const result = await sql<Row>`SELECT * FROM ${sql.table(table)} WHERE ${whereKey(key)} FOR UPDATE`.execute(trx);
    return result.rows[0] ?? null;
}

async function judgeAgainst(trx: Trx, session: Session, operation: CheckedOperation, current: Row | null): Promise<Judged> {
    const marker = operation.table === 'chore_completions' && current?.not_done === true ? current.marked_by : null;
    const notDoneByParent = marker ? (await trx.selectFrom('family_members').select('role').where('id', '=', marker as string).executeTakeFirst())?.role === 'parent' : false;
    return judge(session.principal, operation, current, { notDoneByParent });
}

/**
 * What a write is, and of which row. One that would put a row where another already stands is about the one that
 * stands: a chore's record that came from InstantDB has an id of its own, which no device works out.
 */
async function judgeOperation(trx: Trx, session: Session, operation: CheckedOperation): Promise<{ operation: CheckedOperation; judged: Judged }> {
    const judged = await judgeAgainst(trx, session, operation, await readForUpdate(trx, operation.table, operation.key));
    const { place, key } = policyFor(operation.table);
    if (!place || !(judged.action === 'insert' || (judged.action === 'update' && judged.changed.some((column) => place.includes(column))))) return { operation, judged };
    const wanted = place.map((column) => [column, judged.row[column]]);
    if (wanted.some(([, value]) => typeof value !== 'string')) return { operation, judged };
    const standing = await readForUpdate(trx, operation.table, Object.fromEntries(wanted));
    if (!standing) return { operation, judged };
    const there = { ...operation, key: Object.fromEntries(key.map((column) => [column, String(standing[column])])) };
    return { operation: there, judged: await judgeAgainst(trx, session, there, standing) };
}

async function applyOperation(trx: Trx, session: Session, sent: CheckedOperation): Promise<void> {
    // Twice at most: an insert that finds the row was created under it is judged again, as the update it now is.
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const { operation, judged } = await judgeOperation(trx, session, sent);
        if (judged.action === 'refuse') throw new Refused(judged.reason, operation.table, operation.id);
        if (judged.action === 'skip') return;

        const table = sql.table(operation.table);
        if (judged.action === 'delete') {
            await sql`DELETE FROM ${table} WHERE ${whereKey(operation.key)}`.execute(trx);
            return;
        }
        if (judged.action === 'update') {
            const assignments = judged.changed.map((column) => sql`${sql.ref(column)} = ${valueFor(operation, column, judged.row[column])}`);
            await sql`UPDATE ${table} SET ${sql.join(assignments)} WHERE ${whereKey(operation.key)}`.execute(trx);
            return;
        }
        const columns = Object.keys(judged.row);
        const inserted = await sql`
            INSERT INTO ${table} (${sql.join(columns.map((column) => sql.ref(column)))})
            VALUES (${sql.join(columns.map((column) => valueFor(operation, column, judged.row[column])))})
            ON CONFLICT ${policyFor(operation.table).place ? sql`` : sql`(${sql.join(Object.keys(operation.key).map((column) => sql.ref(column)))})`} DO NOTHING
            RETURNING 1 AS inserted
        `.execute(trx);
        if (inserted.rows.length > 0) return;
    }
    throw new Refused('conflict', sent.table, sent.id);
}

/**
 * A checkoff that is taken back must still be the one that was there when someone did so. A device may send it hours
 * later, when the chore has been checked off again, or when what this device had checked off turned out to be done
 * already. `undoChore` takes back the checkoff someone has just made themself, so it must be theirs too.
 */
async function ensureSameCheckoff(trx: Trx, session: Session, upload: UploadedTransaction): Promise<void> {
    const isUndo = upload.mutation === 'undoChore';
    if (!isUndo && upload.mutation !== 'reopenChore') return;
    const row = upload.operations.find((operation) => operation?.table === 'chore_completions');
    const history = upload.operations.find((operation) => operation?.table === 'history_events');
    const raw = history?.data?.metadata;
    let metadata;
    try {
        metadata = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        throw new Refused('invalid', 'history_events', history?.id ?? null);
    }
    const expected = isUndo ? metadata?.undo : metadata?.reopened;
    // A device on an older build does not say which checkoff it means.
    if (!isUndo && !expected) return;
    if (!row || !expected || !isUuid(row.id) || row.id !== expected.id || !Number.isFinite(Date.parse(expected.at))) throw new Refused('invalid', 'chore_completions', row?.id ?? null);
    const current = await trx.selectFrom('chore_completions').select(['completed_at', 'marked_by']).where('id', '=', row.id).forUpdate().executeTakeFirst();
    // Someone else has taken it back already, which is what this one asks for.
    if (!isUndo && current && !current.completed_at) return;
    const isTheSame = current?.completed_at && new Date(current.completed_at).getTime() === Date.parse(expected.at);
    // With nobody logged in, whoever picked their name is the one the history names.
    const undoneBy = session.principal.familyMemberId ?? history?.data?.actor_id;
    if (!isTheSame || (isUndo && (!undoneBy || current.marked_by !== undoneBy))) throw new Refused('conflict', 'chore_completions', row.id);
}

/** What Postgres refused, as a reason. Anything that is not the write's own fault is left to be retried. */
function refusalFromDatabase(error: unknown, operation: CheckedOperation): Refused | null {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
    // A row another device changed first: something it points at has gone, or its place is already taken.
    if (code === '23503' || code === '23505') return new Refused('conflict', operation.table, operation.id);
    // The write itself cannot be held: an empty value where one is required, a failed check, a malformed value.
    if (code.startsWith('23') || code.startsWith('22')) return new Refused('invalid', operation.table, operation.id);
    return null;
}

async function claim(trx: Trx, session: Session, upload: UploadedTransaction, outcome: UploadOutcome | null): Promise<UploadResult | null> {
    const claimed = await trx
        .insertInto('sync_uploads')
        .values({
            upload_id: upload.uploadId,
            session_id: session.id,
            principal: principalKey(session.principal),
            mutation: upload.mutation,
            outcome: outcome ? sql`${JSON.stringify(outcome)}::jsonb` : null,
        })
        .onConflict((conflict) => conflict.column('upload_id').doNothing())
        .returning('upload_id')
        .executeTakeFirst();
    if (claimed) return null;
    // Uploaded before. Postgres has already waited for that attempt to finish, so its outcome is settled.
    const earlier = await trx
        .selectFrom('sync_uploads')
        .select('outcome')
        .where('upload_id', '=', upload.uploadId)
        .executeTakeFirstOrThrow();
    if (!earlier.outcome) throw new Error('An upload is on record with no outcome.');
    return { outcome: earlier.outcome as UploadOutcome, replayed: true };
}

/** Whether a write could take a parent away from the family: a removal, or a change of role. */
const mayTakeAParentAway = (operation: DeviceOperation) => operation?.table === 'family_members' && (operation.op === 'DELETE' || operation.data?.role !== undefined);

/** The family's parents, held so that two devices cannot each take away the other's last one. */
async function parentsForUpdate(trx: Trx): Promise<number> {
    return (await trx.selectFrom('family_members').select('id').where('role', '=', 'parent').orderBy('id').forUpdate().execute()).length;
}

/**
 * Applies one uploaded transaction, or answers from the record if it has been applied before.
 * A refusal is not an error: it is the answer, it is recorded, and the person who made the write is told.
 */
export async function applyUpload(db: AppDatabase, session: Session, upload: UploadedTransaction): Promise<UploadResult> {
    if (await writesAreFrozen(db, session.principal.familyMemberId)) throw new WritesFrozenError();
    const installation = await db.selectFrom('installation').select('data_generation').executeTakeFirstOrThrow();
    if (installation.data_generation !== upload.dataGeneration) throw new GenerationChangedError();

    let refused: Refused;
    try {
        return await db.transaction().execute(async (trx) => {
            const replay = await claim(trx, session, upload, null);
            if (replay) return replay;
            if (upload.refuse) throw new Refused(upload.refuse, null, null);
            await ensureSameCheckoff(trx, session, upload);
            const mustKeepAParent = upload.operations.some(mayTakeAParentAway) && (await parentsForUpdate(trx)) > 0;
            let last: CheckedOperation | null = null;
            for (const raw of upload.operations) {
                const checked = checkOperation(raw);
                if (!checked.valid) {
                    throw new Refused(checked.reason, typeof raw?.table === 'string' ? raw.table.slice(0, 64) : null, typeof raw?.id === 'string' ? raw.id.slice(0, 200) : null);
                }
                try {
                    await applyOperation(trx, session, checked.operation);
                } catch (error) {
                    throw refusalFromDatabase(error, checked.operation) ?? error;
                }
                last = checked.operation;
            }
            // With no parent left, nobody could change anything again. A device asks this first, so here it is a race.
            if (mustKeepAParent && (await parentsForUpdate(trx)) === 0) throw new Refused('conflict', 'family_members', last?.id ?? null);
            // Where two rows name each other, as a rule and its first version do, the database puts its check off
            // to the end of the transaction. It is made now, so that a failure is a refusal like any other and
            // not an error at commit that the device would retry for ever.
            if (last) {
                try {
                    await sql`SET CONSTRAINTS ALL IMMEDIATE`.execute(trx);
                } catch (error) {
                    throw refusalFromDatabase(error, last) ?? error;
                }
            }
            const outcome: UploadOutcome = { ok: true };
            await trx
                .updateTable('sync_uploads')
                .set({ outcome: sql`${JSON.stringify(outcome)}::jsonb` })
                .where('upload_id', '=', upload.uploadId)
                .execute();
            return { outcome, replayed: false };
        });
    } catch (error) {
        if (!(error instanceof Refused)) throw error;
        refused = error;
    }

    // Everything the transaction wrote has been undone. What remains is to record that it was refused, so a retry
    // gets the same answer, and to tell the person.
    const outcome: UploadOutcome = { ok: false, reason: refused.reason, table: refused.table, rowId: refused.rowId };
    return db.transaction().execute(async (trx) => {
        const replay = await claim(trx, session, upload, outcome);
        if (replay) return replay;
        await trx
            .insertInto('write_refusals')
            .values({
                family_member_id: session.principal.familyMemberId,
                principal_type: session.principal.type,
                mutation: upload.mutation,
                reason: refused.reason,
                table_name: refused.table,
                row_id: refused.rowId,
            })
            .execute();
        return { outcome, replayed: false };
    });
}
