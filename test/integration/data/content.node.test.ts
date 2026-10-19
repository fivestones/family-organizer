import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    advanceContentQueue,
    archiveFamilyRule,
    createFamilyRule,
    expireAnnouncements,
    makeContentQueueItemLive,
    removeContentCategory,
    requeueContentQueueItem,
    restoreAnnouncement,
    reviseFamilyRule,
    saveAnnouncement,
    saveContentCategory,
    saveContentQueueItem,
    type Principal,
} from '@family-organizer/data';
import { readAnnouncements, readContentQueues, readFamilyRules, toAnnouncements, toContentQueues, toFamilyRules } from '@family-organizer/data/content/reads';
import { WriteRefusedError } from '@family-organizer/data/powersync/mutate';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, ELI, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// What the family posts, on a device: written by a parent with its files, reaching the server, and read back.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const eli: Principal = { type: 'kid', familyMemberId: ELI };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const file = (n: number) => ({ id: id(n), name: `file-${n}.png`, type: 'image/png', url: `/files/general/file-${n}.png`, width: 64, height: 64 });

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const onServer = async <Row = Record<string, any>>(text: string, params: unknown[] = []) => (await server.sql.query<Row>(text, params as any[])).rows;
const announcementsOn = async (device: TestDevice) => toAnnouncements(await readAnnouncements(device.device.db));
const queuesOn = async (device: TestDevice) => toContentQueues(await readContentQueues(device.device.db));
const rulesOn = async (device: TestDevice) => toFamilyRules(await readFamilyRules(device.device.db));

describe('announcements', () => {
    it('are made with their files, keep only the files left on them, and come down when their time is up', async () => {
        const device = await home.deviceFor(parent, { now: '2026-03-09T12:00:00.000Z' });
        const announcementId = await saveAnnouncement({ title: 'Fair', richTextContent: '<p>Saturday</p>', linkUrl: '', expiresAt: '2026-03-08T23:59:59.000Z', attachments: [file(1), file(2)] });
        await saveAnnouncement({ id: announcementId, title: 'Fair', richTextContent: '<p>Saturday</p>', linkUrl: '', expiresAt: '2026-03-08T23:59:59.000Z', attachments: [file(2)] });
        expect((await announcementsOn(device))[0]).toMatchObject({ title: 'Fair', linkUrl: null, isActive: true, createdBy: DANA, attachments: [{ id: id(2), width: 64 }] });

        expect(await expireAnnouncements()).toBe(1);
        expect((await announcementsOn(device))[0]).toMatchObject({ isActive: false, archivedAt: '2026-03-09T12:00:00.000Z' });
        await restoreAnnouncement(announcementId);
        expect((await announcementsOn(device))[0]).toMatchObject({ isActive: true, expiresAt: null });

        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT id FROM content_attachments`)).toEqual([{ id: id(2) }]);
        expect(await onServer(`SELECT archived_at, expires_at FROM announcements`)).toEqual([{ archived_at: null, expires_at: null }]);
    });
});

describe('a content queue', () => {
    it('takes items in turn, shows one now, moves on and puts one back last', async () => {
        const device = await home.deviceFor(parent, { now: '2026-03-09T12:00:00.000Z' });
        const categoryId = await saveContentCategory({ name: 'Verse', slug: 'verse', defaultDurationMs: 3_600_000, loopWhenEmpty: false });
        const first = await saveContentQueueItem({ categoryId, title: 'One', richTextContent: '', linkUrl: '', durationMs: 0, sortOrder: 1, attachments: [file(3)] });
        const second = await saveContentQueueItem({ categoryId, title: 'Two', richTextContent: '', linkUrl: '', durationMs: 7_200_000, sortOrder: 2, attachments: [] });

        await makeContentQueueItemLive(first);
        expect(await advanceContentQueue(categoryId)).toBe(false);
        expect(await advanceContentQueue(categoryId, { force: true })).toBe(true);
        let [queue] = await queuesOn(device);
        expect(queue?.items.map((item) => [item.title, item.status, item.durationMs])).toEqual([['One', 'archived', null], ['Two', 'live', 7_200_000]]);
        expect(queue?.items[1]?.liveUntil).toBe('2026-03-09T14:00:00.000Z');

        await requeueContentQueueItem(first);
        [queue] = await queuesOn(device);
        expect(queue?.items.find((item) => item.id === first)).toMatchObject({ status: 'queued', sortOrder: 3, archivedAt: null, liveAt: null, attachments: [{ id: id(3) }] });
        await home.sync(device);
        expect(await onServer(`SELECT title, status FROM content_queue_items ORDER BY sort_order`)).toEqual([{ title: 'Two', status: 'live' }, { title: 'One', status: 'queued' }]);
        expect(second).toBeTruthy();

        await removeContentCategory(categoryId);
        expect(await queuesOn(device)).toEqual([]);
        await home.sync(device);
        expect(await onServer(`SELECT count(*)::int AS n FROM content_attachments`)).toEqual([{ n: 0 }]);
    });
});

describe('a house rule', () => {
    it('is made with its first version, written again as a new one that keeps its files, and archived', async () => {
        const device = await home.deviceFor(parent);
        const ruleId = await createFamilyRule({ title: 'Rule A', richTextContent: '<p>Version one</p>' });
        const second = await reviseFamilyRule({ ruleId, richTextContent: '<p>Version two</p>', editNote: 'Note two', attachments: [file(4)] });
        const third = await reviseFamilyRule({ ruleId, richTextContent: '<p>Version three</p>', editNote: '', attachments: [file(4), file(5)] });

        const [rule] = await rulesOn(device);
        expect(rule).toMatchObject({ title: 'Rule A', isArchived: false, activeVersionId: third });
        expect(rule?.versions.map((version) => [version.versionNumber, version.editNote, version.attachments.length])).toEqual([[1, 'Initial version', 0], [2, 'Note two', 1], [3, null, 2]]);
        expect(rule?.versions[2]?.previousVersionId).toBe(second);
        expect(rule?.versions[1]?.attachments[0]?.id).toBe(id(4));
        expect(rule?.versions[2]?.attachments.map((attachment) => attachment.url).sort()).toEqual(['/files/general/file-4.png', '/files/general/file-5.png']);

        await archiveFamilyRule(ruleId);
        expect(await home.sync(device)).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
        expect(await onServer(`SELECT is_archived, active_version_id FROM family_rules`)).toEqual([{ is_archived: true, active_version_id: third }]);
        expect(await onServer(`SELECT count(*)::int AS n FROM content_attachments WHERE rule_version_id IS NOT NULL`)).toEqual([{ n: 3 }]);
    });
});

describe('what the family posts', () => {
    it('is a parent\'s to change', async () => {
        await home.deviceFor(eli);
        await expect(saveAnnouncement({ title: 'Mine', richTextContent: '', linkUrl: '', expiresAt: null, attachments: [] })).rejects.toBeInstanceOf(WriteRefusedError);
        await expect(createFamilyRule({ title: 'Mine', richTextContent: '<p>x</p>' })).rejects.toBeInstanceOf(WriteRefusedError);
    });
});
