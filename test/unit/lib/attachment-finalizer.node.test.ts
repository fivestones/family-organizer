import sharp from 'sharp';
import { isBlurhashValid } from 'blurhash';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = vi.hoisted(() => ({ buffer: Buffer.alloc(0), contentType: 'application/octet-stream' }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/s3-file-service', () => ({
    getS3ObjectHead: async () => ({ ContentType: stored.contentType, ContentLength: stored.buffer.length }),
    getS3ObjectBuffer: async () => stored.buffer,
}));

import { finalizeUploadedAttachment } from '@/lib/attachment-finalizer';

// What is recorded about a file once it is in the store. The pictures are real, and read by the real image library,
// so an update to it that reads one differently is seen here.

const KEY = 'task-attachment/00000000-0000-4000-8000-000000000001-holiday.jpg';
const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#cc3333' } });
const finalize = (more: Record<string, unknown> = {}) => finalizeUploadedAttachment({ objectKey: KEY, fileName: 'holiday.jpg', ...more } as Parameters<typeof finalizeUploadedAttachment>[0]);

beforeEach(() => {
    stored.contentType = 'application/octet-stream';
});

describe('a file that has been uploaded', () => {
    it.each(['jpeg', 'png', 'webp', 'avif'] as const)('has the size and the blurred preview of a %s picture, and the type it really is', async (format) => {
        stored.buffer = await picture(60, 40).toFormat(format).toBuffer();
        const file = await finalize();
        expect(file).toMatchObject({ type: `image/${format}`, kind: 'image', width: 60, height: 40, sizeBytes: stored.buffer.length });
        expect(isBlurhashValid(file.blurhash!).result).toBe(true);
    });

    it('has the size a person sees, for a picture that is stored turned', async () => {
        stored.buffer = await picture(60, 40).jpeg().withMetadata({ orientation: 6 }).toBuffer();
        expect(await finalize()).toMatchObject({ width: 40, height: 60 });
        // One the browser has measured keeps what it said.
        expect(await finalize({ width: 400, height: 600 })).toMatchObject({ width: 400, height: 600 });
    });

    it('is kept, without a size, when it is not a picture or says it is one and cannot be read', async () => {
        stored.buffer = Buffer.from('%PDF-1.4\n%a document\n');
        expect(await finalize()).toMatchObject({ type: 'application/pdf', width: null, height: null, blurhash: null });

        const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        stored.buffer = Buffer.from('not a picture');
        stored.contentType = 'image/png';
        expect(await finalize()).toMatchObject({ kind: 'image', width: null, height: null, blurhash: null });
        silence.mockRestore();
    });
});
