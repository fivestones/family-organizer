// Which files the family may upload, and which of them a page may show. Used by the web, by the phone's routes and by
// the links that open a file.

const UPLOADABLE_DOCUMENTS = new Set([
    'application/epub+zip',
    'application/json',
    'application/msword',
    'application/octet-stream',
    'application/pdf',
    'application/rtf',
    'application/vnd.ms-excel',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'text/csv',
    'text/markdown',
    'text/plain',
    'text/rtf',
]);

/** `Text/Plain; charset=utf-8` is `text/plain`. Null when it is not a type at all. */
function bareType(contentType: string | null | undefined): string | null {
    const type = String(contentType ?? '').split(';', 1)[0]!.trim().toLowerCase();
    return type.length <= 255 && /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(type) ? type : null;
}

/** An SVG is a picture that can hold scripts, so it is treated as a page. */
const isPicture = (type: string) => type.startsWith('image/') && !type.startsWith('image/svg');
const isMedia = (type: string) => isPicture(type) || type.startsWith('video/') || type.startsWith('audio/');

/** The type an upload is stored under, or null when a file of this type may not be uploaded. */
export function uploadableType(contentType: string | null | undefined): string | null {
    const type = bareType(contentType);
    return type && (isMedia(type) || UPLOADABLE_DOCUMENTS.has(type)) ? type : null;
}

/** Whether a browser may show a file of this type by itself. Anything else is downloaded. */
export function opensInBrowser(contentType: string | null | undefined): boolean {
    const type = bareType(contentType);
    return type !== null && (isMedia(type) || type === 'application/pdf' || type === 'text/plain');
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// The web's address is `<scope>/<id>-<name>`, or no scope from the Files page. The phone's is `<scope>--<id>--<name>`.
const UPLOAD_KEY = new RegExp(`^(?:(?:(?:task-attachment|task-update|task-response)/)?${UUID}-|(?:task-attachment|file-manager|profile-photo)--${UUID}--)[^/]+$`, 'i');

/** Whether an address is one the app gives to an upload. */
export const isUploadKey = (key: string) => key.length <= 1024 && UPLOAD_KEY.test(key);
