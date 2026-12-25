import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { describe, expect, it } from 'vitest';
import { createMobilePresignedUpload, createSignedDownloadUrlForS3Object, getS3ObjectBuffer, getS3ObjectHead, listS3Files } from '@/lib/s3-file-service';

// The app's file storage, VersityGW, as docker-compose.yml runs it, with the app's own code for signing, uploading,
// reading and deleting. The server reaches the store at one address and signs links for devices at another, as a
// deployment does. Run with `npm run test:sync:live`, which starts the store in Docker first.

const envFile = path.join(process.cwd(), '.migration', 'sync-test', 'env');
if (!existsSync(envFile)) throw new Error('The test stack is not running. Use `npm run test:sync:live`.');
for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match) process.env[match[1]] = match[2];
}

const bucket = () => process.env.S3_BUCKET_NAME!;
const credentials = () => ({ accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! });
const client = (endpoint: string) => new S3Client({ region: 'us-east-1', endpoint, credentials: credentials(), forcePathStyle: true });

// A one-pixel PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Sends a file as a browser does with a signed upload form: the signed fields, then the file. */
async function postForm(url: string, fields: Record<string, string>, file: Blob, overrides: Record<string, string> = {}) {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...fields, ...overrides })) form.append(name, value);
    form.append('file', file);
    return fetch(url, { method: 'POST', body: form });
}

/** The delete the app's file manager makes. */
async function deleteKeys(keys: string[]) {
    await client(process.env.S3_ENDPOINT!).send(new DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
}

describe('file storage', () => {
    it('stores an image sent with a signed form, and returns it from a signed link', async () => {
        const upload = await createMobilePresignedUpload({ contentType: 'image/png', fileName: 'dot.png', scope: 'profile-photo' });
        expect(new URL(upload.uploadUrl).host).toBe(new URL(process.env.NEXT_PUBLIC_S3_ENDPOINT!).host);

        const sent = await postForm(upload.uploadUrl, upload.fields, new Blob([PNG], { type: 'image/png' }));
        expect(sent.status, await sent.clone().text()).toBeLessThan(300);

        const link = await createSignedDownloadUrlForS3Object(upload.objectKey);
        const read = await fetch(link);
        expect(read.status).toBe(200);
        expect(read.headers.get('content-type')).toBe('image/png');
        expect(Buffer.from(await read.arrayBuffer()).equals(PNG)).toBe(true);

        const head = await getS3ObjectHead(upload.objectKey);
        expect(head.ContentLength).toBe(PNG.length);
        expect(head.ContentType).toBe('image/png');
        expect((await getS3ObjectBuffer(upload.objectKey)).equals(PNG)).toBe(true);

        await deleteKeys([upload.objectKey]);
    });

    it('keeps a file under a path, as the web keeps task attachments and photos', async () => {
        // The call the web's upload action makes for a key with a folder in it.
        const key = `task-attachment/${crypto.randomUUID()}-notes.pdf`;
        const { url, fields } = await createPresignedPost(client(process.env.NEXT_PUBLIC_S3_ENDPOINT!), {
            Bucket: bucket(),
            Key: key,
            Conditions: [
                ['content-length-range', 0, 10 * 1024 * 1024],
                ['eq', '$Content-Type', 'application/pdf'],
            ],
            Fields: { 'Content-Type': 'application/pdf' },
            Expires: 600,
        });
        const sent = await postForm(url, fields, new Blob(['%PDF-1.4 a document'], { type: 'application/pdf' }));
        expect(sent.status, await sent.clone().text()).toBeLessThan(300);

        expect((await listS3Files()).map((file) => file.key)).toContain(key);
        const link = await createSignedDownloadUrlForS3Object(key);
        const read = await fetch(link);
        expect(read.status).toBe(200);
        expect(read.headers.get('content-type')).toBe('application/pdf');
        expect(await read.text()).toBe('%PDF-1.4 a document');

        await deleteKeys([key]);
        expect((await listS3Files()).map((file) => file.key)).not.toContain(key);
        // A link made before it went opens nothing, and no link is made for it now.
        expect((await fetch(link)).status).toBe(404);
        await expect(createSignedDownloadUrlForS3Object(key)).rejects.toThrow();
    });

    it('refuses an upload larger than the form allows', async () => {
        const upload = await createMobilePresignedUpload({ contentType: 'image/png', fileName: 'big.png', scope: 'profile-photo' });
        const sent = await postForm(upload.uploadUrl, upload.fields, new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/png' }));
        expect(sent.status).toBeGreaterThanOrEqual(400);
        expect((await listS3Files()).map((file) => file.key)).not.toContain(upload.objectKey);
    });

    it('refuses an upload of another type than the form was signed for', async () => {
        const upload = await createMobilePresignedUpload({ contentType: 'image/png', fileName: 'dot.png', scope: 'profile-photo' });
        const sent = await postForm(upload.uploadUrl, upload.fields, new Blob(['<html></html>'], { type: 'text/html' }), { 'Content-Type': 'text/html' });
        expect(sent.status).toBeGreaterThanOrEqual(400);
        expect((await listS3Files()).map((file) => file.key)).not.toContain(upload.objectKey);
    });

    it('downloads a file no page should show, as its link says, and shows the rest', async () => {
        const headers: Record<string, string | null> = {};
        for (const [name, type] of [['data.json', 'application/json'], ['dot.png', 'image/png'], ['notes.txt', 'text/plain']]) {
            const upload = await createMobilePresignedUpload({ contentType: type!, fileName: name!, scope: 'file-manager' });
            expect((await postForm(upload.uploadUrl, upload.fields, new Blob(['{}'], { type }))).status).toBeLessThan(300);
            const read = await fetch(await createSignedDownloadUrlForS3Object(upload.objectKey));
            expect(read.status).toBe(200);
            expect(await read.text()).toBe('{}');
            headers[name!] = read.headers.get('content-disposition');
            await deleteKeys([upload.objectKey]);
        }
        expect(headers).toEqual({ 'data.json': 'attachment', 'dot.png': null, 'notes.txt': null });
    });

    it('lists more files than the store gives at once', async () => {
        const store = client(process.env.S3_ENDPOINT!);
        const keys = Array.from({ length: 1005 }, (_, n) => `task-response/${crypto.randomUUID()}-${n}.txt`);
        for (let start = 0; start < keys.length; start += 50) {
            await Promise.all(keys.slice(start, start + 50).map((Key) => store.send(new PutObjectCommand({ Bucket: bucket(), Key, Body: 'x', ContentType: 'text/plain' }))));
        }
        const listed = new Set((await listS3Files()).map((file) => file.key));
        expect(keys.filter((key) => !listed.has(key))).toEqual([]);
        for (let start = 0; start < keys.length; start += 500) await deleteKeys(keys.slice(start, start + 500));
    });

    it('gives nothing to a link that is not signed, or whose signature has been changed', async () => {
        const upload = await createMobilePresignedUpload({ contentType: 'image/png', fileName: 'dot.png', scope: 'profile-photo' });
        expect((await postForm(upload.uploadUrl, upload.fields, new Blob([PNG], { type: 'image/png' }))).status).toBeLessThan(300);

        const link = new URL(await createSignedDownloadUrlForS3Object(upload.objectKey));
        const unsigned = `${link.origin}${link.pathname}`;
        expect((await fetch(unsigned)).status).toBe(403);

        const signature = link.searchParams.get('X-Amz-Signature')!;
        link.searchParams.set('X-Amz-Signature', `${signature.slice(0, -1)}${signature.endsWith('0') ? '1' : '0'}`);
        expect((await fetch(link)).status).toBe(403);

        await deleteKeys([upload.objectKey]);
    });
});
