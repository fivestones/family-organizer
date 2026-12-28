import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { createSession, drainSession } from '@/lib/server/sessions';
import { DANA, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The file actions asked under one of the app's own sessions: who may ask is known from Postgres, and so is
// which files something still points at.

const mocks = vi.hoisted(() => ({ cookies: vi.fn(), revalidatePath: vi.fn(), S3Client: vi.fn(), s3Send: vi.fn(), ListObjectsV2Command: vi.fn(), DeleteObjectsCommand: vi.fn(), createPresignedPost: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: mocks.cookies }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@aws-sdk/client-s3', () => ({ S3Client: mocks.S3Client, ListObjectsV2Command: mocks.ListObjectsV2Command, DeleteObjectsCommand: mocks.DeleteObjectsCommand }));
vi.mock('@aws-sdk/s3-presigned-post', () => ({ createPresignedPost: mocks.createPresignedPost }));

// SHA-256('test-device-key')
const DEVICE_COOKIE = 'dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OLD = new Date('2026-01-01T00:00:00Z');

let database: TestDatabase;
beforeEach(async () => {
    vi.clearAllMocks();
    Object.assign(process.env, { DEVICE_ACCESS_KEY: 'test-device-key', S3_ENDPOINT: 'https://internal-s3.example.test', NEXT_PUBLIC_S3_ENDPOINT: 'https://public-s3.example.test', S3_ACCESS_KEY_ID: 'akid', S3_SECRET_ACCESS_KEY: 'secret', S3_BUCKET_NAME: 'family-files' });
    mocks.cookies.mockResolvedValue({ get: () => ({ value: DEVICE_COOKIE }) });
    mocks.S3Client.mockImplementation(function MockS3Client(this: { send: unknown }) {
        this.send = mocks.s3Send;
    });
    mocks.ListObjectsV2Command.mockImplementation(function Command(this: { input: unknown }, input: unknown) {
        this.input = input;
    });
    mocks.DeleteObjectsCommand.mockImplementation(function Command(this: { input: unknown }, input: unknown) {
        this.input = input;
    });
    mocks.createPresignedPost.mockResolvedValue({ url: 'https://public-s3.example.test/family-files', fields: { policy: 'x' } });
    database = await createTestDatabase();
    await seedFamily(database);
});
afterEach(() => database.close());

const token = async (principal: Principal) => (await createSession(database.db, principal)).token;

describe('the file actions under a session', () => {
    it('are a parent\'s', async () => {
        mocks.s3Send.mockResolvedValue({ Contents: [{ Key: 'a.png', LastModified: OLD, Size: 123 }] });
        const { getFiles } = await import('@/app/actions');

        expect((await getFiles(await token({ type: 'parent', familyMemberId: DANA }))).map((file) => file.key)).toEqual(['a.png']);

        await expect(getFiles(await token({ type: 'kid', familyMemberId: ELI }))).rejects.toThrow('Parent access required');
        await expect(getFiles(await token({ type: 'kid', familyMemberId: null }))).rejects.toThrow('not linked to a family member');
        const signedOut = await createSession(database.db, { type: 'parent', familyMemberId: DANA });
        await drainSession(database.db, signedOut.session.id);
        await expect(getFiles(signedOut.token)).rejects.toThrow('can only finish sending');
        await expect(getFiles('made-up')).rejects.toThrow('This session has ended');

        // A session is no use on a device that is not let in.
        mocks.cookies.mockResolvedValue({ get: () => undefined });
        await expect(getFiles(await token({ type: 'parent', familyMemberId: DANA }))).rejects.toThrow('Unauthorized device');
    });

    it('list every page the store has, and say so when it cannot be read', async () => {
        const parent = await token({ type: 'parent', familyMemberId: DANA });
        const { getFiles } = await import('@/app/actions');
        mocks.s3Send.mockImplementation(async ({ input }: { input: { ContinuationToken?: string } }) =>
            input.ContinuationToken ? { Contents: [{ Key: 'last.png', Size: 1 }] } : { Contents: [{ Key: 'first.png', Size: 1 }], IsTruncated: true, NextContinuationToken: 'more' }
        );
        expect((await getFiles(parent)).map((file) => file.key)).toEqual(['first.png', 'last.png']);
        mocks.s3Send.mockRejectedValue(new Error('the store is down'));
        await expect(getFiles(parent)).rejects.toThrow('Failed to list files');
    });

    it('sign an upload for one file of one type, under a name of its own', async () => {
        const kid = await token({ type: 'kid', familyMemberId: ELI });
        const { getPresignedUploadUrl } = await import('@/app/actions');

        expect((await getPresignedUploadUrl('image/png', '../family photos/My Photo.png', kid)).key).toMatch(/^[0-9a-f-]+-My-Photo\.png$/);
        expect(mocks.createPresignedPost).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({
                Bucket: 'family-files',
                Conditions: expect.arrayContaining([['content-length-range', 0, 10485760], ['eq', '$Content-Type', 'image/png']]),
                Fields: { 'Content-Type': 'image/png' },
            })
        );
        expect((await getPresignedUploadUrl('application/pdf', 'worksheet.pdf', kid, 'task-attachment')).key).toMatch(/^task-attachment\/[0-9a-f-]+-worksheet\.pdf$/);

        mocks.createPresignedPost.mockRejectedValueOnce(new Error('signer exploded'));
        await expect(getPresignedUploadUrl('image/png', 'photo.png', kid)).rejects.toThrow('Failed to generate upload signature');
    });

    it('sign nothing that has no name, could run as a page, or belongs nowhere', async () => {
        const kid = await token({ type: 'kid', familyMemberId: ELI });
        const { getPresignedUploadUrl } = await import('@/app/actions');
        for (const type of ['', 'text/html', 'image/svg+xml', 'image/svg+xml;charset=utf-8']) await expect(getPresignedUploadUrl(type, 'page', kid)).rejects.toThrow('Invalid content type');
        await expect(getPresignedUploadUrl('image/png', '', kid)).rejects.toThrow('Invalid file name');
        await expect(getPresignedUploadUrl('application/pdf', 'worksheet.pdf', kid, 'unknown' as never)).rejects.toThrow('Invalid upload scope');
        expect(mocks.createPresignedPost).not.toHaveBeenCalled();
    });

    it('sweep away only what nothing points at and has been there a while, once a parent has seen how much', async () => {
        await database.sql.exec(`
            INSERT INTO task_series (id, name) VALUES ('${id(100)}', 'Reading');
            INSERT INTO tasks (id, task_series_id, title, sort_order) VALUES ('${id(101)}', '${id(100)}', 'Chapter one', 1);
            INSERT INTO task_attachments (id, task_id, name, type, url) VALUES ('${id(110)}', '${id(101)}', 'sheet.pdf', 'application/pdf', 'task-attachment/referenced.pdf');
            INSERT INTO task_updates (id, task_id, from_state, to_state, scheduled_for) VALUES ('${id(120)}', '${id(101)}', 'not_started', 'needs_review', '2026-03-09');
            INSERT INTO task_update_attachments (id, update_id, name, type, url, thumbnail_url) VALUES ('${id(121)}', '${id(120)}', 'photo.jpg', 'image/jpeg', '/files/task-update%2Freferenced.jpg', 'task-update/thumb.jpg');
            INSERT INTO task_response_fields (id, task_id, type, label) VALUES ('${id(130)}', '${id(101)}', 'file', 'Your work');
            INSERT INTO task_response_field_values (id, update_id, field_id, file_url) VALUES ('${id(131)}', '${id(120)}', '${id(130)}', 'task-response/answer.txt');
            INSERT INTO history_events (id, occurred_at, domain, action_type, summary) VALUES ('${id(140)}', now(), 'tasks', 'task_note', 'A note');
            INSERT INTO history_event_attachments (id, history_event_id, name, type, url) VALUES ('${id(141)}', '${id(140)}', 'note.txt', 'text/plain', 'task-response/history-only.txt');
        `);
        const held: Record<string, string[]> = {
            'task-attachment/': ['task-attachment/referenced.pdf', 'task-attachment/orphan.pdf', 'task-attachment/recent.pdf'],
            'task-update/': ['task-update/referenced.jpg', 'task-update/thumb.jpg'],
            'task-response/': ['task-response/answer.txt', 'task-response/history-only.txt', 'task-response/orphan.txt'],
        };
        mocks.s3Send.mockImplementation(async (command: { input?: { Prefix?: string; Delete?: unknown } }) => {
            if (command.input?.Delete) return {};
            return { Contents: (held[command.input?.Prefix ?? ''] ?? []).map((Key) => ({ Key, LastModified: Key.includes('recent') ? new Date() : OLD, Size: 100 })) };
        });
        const { sweepOrphanedTaskUploads } = await import('@/app/actions');

        const parent = await token({ type: 'parent', familyMemberId: DANA });
        expect(await sweepOrphanedTaskUploads({ execute: false }, parent)).toMatchObject({ managedObjects: 8, managedBytes: 800, graceProtectedObjects: 1, orphanedObjects: 2, orphanedBytes: 200, deletedObjects: 0 });
        expect(mocks.DeleteObjectsCommand).not.toHaveBeenCalled();

        const result = await sweepOrphanedTaskUploads({ execute: true }, parent);
        expect(result).toMatchObject({ managedObjects: 8, referencedObjects: 5, orphanedObjects: 2, deletedObjects: 2 });
        expect(mocks.DeleteObjectsCommand).toHaveBeenCalledWith({ Bucket: 'family-files', Delete: { Objects: [{ Key: 'task-attachment/orphan.pdf' }, { Key: 'task-response/orphan.txt' }], Quiet: true } });
    });
});
