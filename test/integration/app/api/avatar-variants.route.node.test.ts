import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const avatarRouteMocks = vi.hoisted(() => ({
    requireRequestFamilyMember: vi.fn(),
    S3Client: vi.fn(),
    PutObjectCommand: vi.fn(),
    DeleteObjectsCommand: vi.fn(),
    requireSession: vi.fn(),
}));

vi.mock('@/lib/request-family-member', () => ({
    requireRequestFamilyMember: avatarRouteMocks.requireRequestFamilyMember,
}));

vi.mock('@aws-sdk/client-s3', () => ({
    S3Client: avatarRouteMocks.S3Client,
    PutObjectCommand: avatarRouteMocks.PutObjectCommand,
    DeleteObjectsCommand: avatarRouteMocks.DeleteObjectsCommand,
}));

vi.mock('@/lib/server/request-session', async (original) => ({ ...(await original<typeof import('@/lib/server/request-session')>()), requireSession: avatarRouteMocks.requireSession }));

import { DELETE, POST } from '@/app/api/avatar-variants/route';

describe('POST /api/avatar-variants authorization', () => {
    beforeEach(() => {
        avatarRouteMocks.requireRequestFamilyMember.mockResolvedValue({
            ok: false,
            status: 403,
            error: 'Parent access required',
        });
    });

    it('requires an authenticated parent before parsing or writing the upload', async () => {
        const request = new NextRequest('http://localhost:3000/api/avatar-variants', {
            method: 'POST',
        });
        const formDataSpy = vi.spyOn(request, 'formData');

        const response = await POST(request);

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Parent access required' });
        expect(avatarRouteMocks.requireRequestFamilyMember).toHaveBeenCalledWith(request, { requireParent: true });
        expect(formDataSpy).not.toHaveBeenCalled();
        expect(avatarRouteMocks.S3Client).not.toHaveBeenCalled();
    });
});

describe('DELETE /api/avatar-variants', () => {
    const KEY = 'profile-photo/member-1a2b/0f0e0d0c-0000-4000-8000-000000000001/64.png';
    const send = vi.fn(async () => ({}));
    const remove = (keys: unknown) => DELETE(new NextRequest('http://localhost:3000/api/avatar-variants', { method: 'DELETE', body: JSON.stringify({ keys }) }));
    const loggedInAs = (type: string) => avatarRouteMocks.requireSession.mockResolvedValue({ ok: true, session: { principal: { type, familyMemberId: 'someone' } } });

    beforeEach(() => {
        vi.clearAllMocks();
        for (const name of ['S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET_NAME']) vi.stubEnv(name, name === 'S3_ENDPOINT' ? 'http://storage.test' : 'test');
        avatarRouteMocks.S3Client.mockImplementation(function client() { return { send }; });
        avatarRouteMocks.DeleteObjectsCommand.mockImplementation(function command(this: { input: unknown }, input: unknown) { this.input = input; });
    });
    afterEach(() => vi.unstubAllEnvs());

    it('removes a photo a parent has replaced', async () => {
        loggedInAs('parent');
        expect((await remove([KEY])).status).toBe(200);
        expect(avatarRouteMocks.DeleteObjectsCommand).toHaveBeenCalledWith({ Bucket: 'test', Delete: { Objects: [{ Key: KEY }], Quiet: true } });
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('removes nothing for a kid, and nothing that is not a photo of someone', async () => {
        loggedInAs('kid');
        expect((await remove([KEY])).status).toBe(403);
        loggedInAs('parent');
        for (const keys of [[], 'all', ['task/homework.pdf'], [KEY, 'profile-photo/../task/homework.pdf'], [KEY, KEY, KEY, KEY]]) expect((await remove(keys)).status).toBe(400);
        expect(send).not.toHaveBeenCalled();
    });
});
