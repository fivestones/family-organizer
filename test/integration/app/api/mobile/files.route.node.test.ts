import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Principal } from '@family-organizer/data';
import { SESSION_TOKEN_HEADER } from '@family-organizer/data/session/platform';
import { createSession } from '@/lib/server/sessions';
import { DANA, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// The phone's file routes: who may list what the family has stored, what may be uploaded, and how a file is sent.

const mocks = vi.hoisted(() => ({ send: vi.fn(), createPresignedPost: vi.fn(), verifyToken: vi.fn(), member: vi.fn() }));
vi.mock('@aws-sdk/client-s3', async (original) => ({
    ...(await original<typeof import('@aws-sdk/client-s3')>()),
    S3Client: vi.fn(function MockS3Client(this: { send: unknown }) {
        this.send = mocks.send;
    }),
}));
vi.mock('@aws-sdk/s3-presigned-post', () => ({ createPresignedPost: mocks.createPresignedPost }));
vi.mock('@/lib/instant-admin', () => ({
    getInstantAdminDb: () => ({ auth: { verifyToken: mocks.verifyToken, getUserFromRequest: async () => null } }),
    getFamilyMemberById: mocks.member,
}));

import { GET as list } from '@/app/api/mobile/files/route';
import { POST as presign } from '@/app/api/mobile/files/presign/route';
import { POST as finalize } from '@/app/api/mobile/files/finalize/route';
import { GET as content } from '@/app/api/mobile/files/content/[filename]/route';

// SHA-256('test-device-key')
const DEVICE = { cookie: 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6' };
const get = (headers: Record<string, string> = {}) => new NextRequest('http://localhost:3000/api/mobile/files', { headers });
const post = (body: unknown) => new NextRequest('http://localhost:3000/api/mobile/files/x', { method: 'POST', headers: DEVICE, body: JSON.stringify(body) });

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(process.env, { DEVICE_ACCESS_KEY: 'test-device-key', S3_ENDPOINT: 'https://internal-s3.example.test', NEXT_PUBLIC_S3_ENDPOINT: 'https://s3.example.test', S3_ACCESS_KEY_ID: 'akid', S3_SECRET_ACCESS_KEY: 'secret', S3_BUCKET_NAME: 'family-files' });
    mocks.send.mockResolvedValue({ Contents: [{ Key: 'a.png', LastModified: new Date('2026-01-01T00:00:00Z'), Size: 5 }] });
    mocks.createPresignedPost.mockResolvedValue({ url: 'https://s3.example.test/family-files', fields: {} });
});

describe('listing the family\'s files', () => {
    it('is not for a device alone', async () => {
        expect((await list(get())).status).toBe(401);
        expect((await list(get(DEVICE))).status).toBe(401);
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it('is a parent\'s, in the app on InstantDB', async () => {
        mocks.verifyToken.mockImplementation(async (token: string) => ({ familyMemberId: token }));
        mocks.member.mockImplementation(async (id: string) => ({ id, role: id === 'parent-1' ? 'parent' : 'child' }));
        expect((await list(get({ ...DEVICE, 'x-instant-auth-token': 'kid-1' }))).status).toBe(403);
        expect(mocks.send).not.toHaveBeenCalled();

        const answer = await list(get({ ...DEVICE, 'x-instant-auth-token': 'parent-1' }));
        expect(answer.status).toBe(200);
        expect(await answer.json()).toEqual({ files: [{ key: 'a.png', size: 5, lastModified: '2026-01-01T00:00:00.000Z' }] });
    });

    it('reads every page the store has', async () => {
        mocks.verifyToken.mockResolvedValue({ familyMemberId: 'parent-1' });
        mocks.member.mockResolvedValue({ id: 'parent-1', role: 'parent' });
        const asked: unknown[] = [];
        mocks.send.mockImplementation(async (command: { input: { ContinuationToken?: string } }) => {
            asked.push(command.input);
            const page = Number(command.input.ContinuationToken ?? 0);
            return { Contents: [{ Key: `${page}.png`, Size: 1 }], IsTruncated: page < 2, NextContinuationToken: page < 2 ? String(page + 1) : undefined };
        });
        const answer = await list(get({ ...DEVICE, 'x-instant-auth-token': 'parent-1' }));
        expect((await answer.json()).files.map((file: { key: string }) => file.key)).toEqual(['0.png', '1.png', '2.png']);
        expect(asked).toHaveLength(3);
    });

    describe('in the app on PowerSync', () => {
        let database: TestDatabase;
        beforeEach(async () => {
            database = await createTestDatabase();
            await seedFamily(database);
        });
        afterEach(() => database.close());
        const as = async (principal: Principal) => list(get({ ...DEVICE, [SESSION_TOKEN_HEADER]: (await createSession(database.db, principal)).token }));

        it('is a parent\'s too', async () => {
            expect((await as({ type: 'kid', familyMemberId: ELI })).status).toBe(403);
            expect((await as({ type: 'kid', familyMemberId: null })).status).toBe(403);
            expect((await list(get({ ...DEVICE, [SESSION_TOKEN_HEADER]: 'nobody' }))).status).toBe(401);
            expect(mocks.send).not.toHaveBeenCalled();
            expect((await as({ type: 'parent', familyMemberId: DANA })).status).toBe(200);
        });
    });
});

describe('uploading from the phone', () => {
    it('signs a form for exactly the type that was asked for', async () => {
        expect((await presign(post({ filename: 'a.png', contentType: 'image/png', scope: 'task-attachment' }))).status).toBe(200);
        expect(mocks.createPresignedPost.mock.calls[0]![1]).toMatchObject({ Conditions: expect.arrayContaining([['eq', '$Content-Type', 'image/png']]), Fields: { 'Content-Type': 'image/png' } });
    });

    it('refuses a web page, an SVG, and part of a type', async () => {
        for (const contentType of ['text/html', 'image/svg+xml', 'image/svg+xml;charset=utf-8', 'image/']) {
            expect((await presign(post({ filename: 'a', contentType, scope: 'task-attachment' }))).status, contentType).toBe(400);
        }
        expect(mocks.createPresignedPost).not.toHaveBeenCalled();
    });

    it('describes only a file that was uploaded through it', async () => {
        const answer = await finalize(post({ objectKey: 'backups/family.sql' }));
        expect(answer.status).toBe(400);
        expect(mocks.send).not.toHaveBeenCalled();
    });
});

describe('a file sent by the app itself', () => {
    const open = async (ContentType: string | undefined, key = 'file') => {
        mocks.send.mockResolvedValue({ Body: { transformToWebStream: () => new Blob(['x']).stream() }, ContentType });
        return content(new NextRequest(`http://localhost:3000/api/mobile/files/content/${key}`, { headers: DEVICE }), { params: Promise.resolve({ filename: key }) });
    };

    it('is never guessed at, and never runs', async () => {
        const answer = await open('image/png');
        expect(answer.headers.get('content-type')).toBe('image/png');
        expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
        expect(answer.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
        expect(answer.headers.get('content-disposition')).toBeNull();
    });

    it('is downloaded when it is a page', async () => {
        expect((await open('text/html')).headers.get('content-disposition')).toBe('attachment');
        expect((await open(undefined)).headers.get('content-disposition')).toBe('attachment');
    });
});
