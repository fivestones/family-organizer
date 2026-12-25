import { describe, expect, it } from 'vitest';
import { isUploadKey, opensInBrowser, uploadableType } from '@/lib/file-types';

const ID = '3f2b8c1e-5d4a-4b6f-9c7e-0a1b2c3d4e5f';

describe('which files may be uploaded', () => {
    it('takes pictures, media and documents, under their bare type', () => {
        for (const type of ['image/png', 'image/heic', 'video/quicktime', 'audio/m4a', 'audio/x-m4a', 'application/pdf', 'text/plain', 'text/markdown', 'application/octet-stream']) {
            expect(uploadableType(type)).toBe(type);
        }
        expect(uploadableType(' Text/Plain; charset=utf-8 ')).toBe('text/plain');
    });

    it('refuses anything that could run as a page, however it is written', () => {
        for (const type of ['text/html', 'TEXT/HTML; charset=utf-8', 'application/xhtml+xml', 'text/xml', 'text/javascript', 'image/svg+xml', 'image/svg+xml;charset=utf-8', 'image/svg']) {
            expect(uploadableType(type), type).toBeNull();
        }
    });

    it('refuses what is not a type', () => {
        for (const type of ['', 'image/', '/png', 'png', 'image/png\r\nx: y', `image/${'a'.repeat(300)}`, null, undefined]) expect(uploadableType(type)).toBeNull();
    });
});

describe('which files a browser may show', () => {
    it('shows pictures, media, PDFs and plain text, and downloads the rest', () => {
        for (const type of ['image/jpeg', 'video/mp4', 'audio/mpeg', 'application/pdf', 'text/plain; charset=utf-8']) expect(opensInBrowser(type), type).toBe(true);
        for (const type of ['text/html', 'image/svg+xml', 'application/json', 'text/csv', 'application/octet-stream', '', undefined]) expect(opensInBrowser(type), String(type)).toBe(false);
    });
});

describe('the address of an upload', () => {
    it('is one the web or the phone was given', () => {
        for (const key of [`${ID}-notes.pdf`, `task-attachment/${ID}-notes.pdf`, `task-update/${ID}-a.png`, `task-response/${ID}-a.png`, `task-attachment--${ID}--My photo.jpg`, `file-manager--${ID}--a.pdf`]) {
            expect(isUploadKey(key), key).toBe(true);
        }
        for (const key of ['notes.pdf', 'backups/family.sql', `other/${ID}-a.png`, `task-attachment/../${ID}-a.png`, `task-attachment/${ID}-a/b.png`, `profile-photo/member-1/${ID}/64.png`, '']) {
            expect(isUploadKey(key), key).toBe(false);
        }
    });
});
