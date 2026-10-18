import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DeleteObjectsCommand, S3Client } from '@aws-sdk/client-s3';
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
        const read = await fetch(await createSignedDownloadUrlForS3Object(key));
        expect(read.status).toBe(200);
        expect(read.headers.get('content-type')).toBe('application/pdf');
        expect(await read.text()).toBe('%PDF-1.4 a document');

        await deleteKeys([key]);
        expect((await listS3Files()).map((file) => file.key)).not.toContain(key);
        expect((await fetch(await createSignedDownloadUrlForS3Object(key))).status).toBe(404);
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
