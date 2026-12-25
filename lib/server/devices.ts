import 'server-only';

import { createHash, randomBytes } from 'crypto';
import type { DeviceKind } from '@/db/types';
import type { DeviceList, DeviceReport } from '@family-organizer/data/session/check-in';
import type { AppDatabase } from './db';

// The household's devices, on a deployment with Postgres. Each shows a random token of its own, which exists nowhere
// else: only its hash is stored. Removing a device keeps its row, so that the device is known for one that was removed.

/** Marks a phone's token as one of these, and not the signed kind from before (lib/device-auth-server.ts). */
export const PHONE_TOKEN_PREFIX = 'v2.';

export interface KnownDevice {
    id: string;
    kind: DeviceKind;
    /** What the device says it is, such as "Safari on an iPad". */
    describedAs: string | null;
}

export type FoundDevice = { state: 'known'; device: KnownDevice } | { state: 'removed' } | { state: 'expired' } | { state: 'unknown' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDeviceId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** How stale `last_seen_at` may get before a request bothers to write it. A device that reports in does so itself. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const shortened = (text: string | null | undefined, length: number) => text?.trim().slice(0, length) || null;

export async function findDeviceByToken(db: AppDatabase, token: string, now = new Date()): Promise<FoundDevice> {
    const row = await db
        .selectFrom('device_tokens')
        .innerJoin('devices', 'devices.id', 'device_tokens.device_id')
        .select(['devices.id', 'devices.kind', 'devices.described_as', 'devices.removed_at', 'devices.last_seen_at', 'device_tokens.token_hash', 'device_tokens.expires_at', 'device_tokens.replaces'])
        .where('device_tokens.token_hash', '=', hashToken(token))
        .executeTakeFirst();
    if (!row) return { state: 'unknown' };
    if (row.removed_at) return { state: 'removed' };
    if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return { state: 'expired' };
    // The device has this token, so it is done with the one it exchanged for it.
    if (row.replaces) {
        await db.deleteFrom('device_tokens').where('token_hash', '=', row.replaces).execute();
        await db.updateTable('device_tokens').set({ replaces: null }).where('token_hash', '=', row.token_hash).execute();
    }
    if (now.getTime() - new Date(row.last_seen_at).getTime() > TOUCH_INTERVAL_MS) await db.updateTable('devices').set({ last_seen_at: now }).where('id', '=', row.id).execute();
    return { state: 'known', device: { id: row.id, kind: row.kind, describedAs: row.described_as } };
}

/** Whether a device has been removed, for one that is known by its id and not by a token kept here. */
export async function isRemovedDevice(db: AppDatabase, id: string): Promise<boolean> {
    if (!isDeviceId(id)) return false;
    return (await db.selectFrom('devices').select('id').where('id', '=', id).where('removed_at', 'is not', null).executeTakeFirst()) !== undefined;
}

export async function sharedAccessStillWorks(db: AppDatabase, now = new Date()): Promise<boolean> {
    const row = await db.selectFrom('installation').select('shared_access_until').executeTakeFirstOrThrow();
    return new Date(row.shared_access_until).getTime() > now.getTime();
}

/**
 * Puts a device on the list and gives it a token. A device that came in the shared way may be asking from several tabs
 * at once: it names itself with an id of its own making, and each asking gets a token for that one device.
 */
export async function admitDevice(
    db: AppDatabase,
    input: { kind: DeviceKind; id?: string; describedAs?: string | null; expiresAt?: Date | null },
    now = new Date()
): Promise<{ token: string; deviceId: string } | null> {
    const described_as = shortened(input.describedAs, 128);
    const values = { kind: input.kind, described_as, activated_at: now, last_seen_at: now };
    let deviceId: string;
    if (isDeviceId(input.id)) {
        await db.insertInto('devices').values({ ...values, id: input.id }).onConflict((conflict) => conflict.column('id').doNothing()).execute();
        if (await isRemovedDevice(db, input.id)) return null;
        deviceId = input.id;
        // One that keeps asking is not keeping what it is given, as a browser on an address that is not secure.
        const kept = db.selectFrom('device_tokens').select('token_hash').where('device_id', '=', deviceId).orderBy('created_at', 'desc').limit(5);
        await db.deleteFrom('device_tokens').where('device_id', '=', deviceId).where('token_hash', 'not in', kept).execute();
    } else {
        deviceId = (await db.insertInto('devices').values(values).returning('id').executeTakeFirstOrThrow()).id;
    }
    return { token: await issueToken(db, { deviceId, kind: input.kind, expiresAt: input.expiresAt ?? null }, now), deviceId };
}

async function issueToken(db: AppDatabase, input: { deviceId: string; kind: DeviceKind; expiresAt: Date | null; replaces?: string }, now: Date): Promise<string> {
    await db.deleteFrom('device_tokens').where('expires_at', '<', now.toISOString()).execute();
    const token = `${input.kind === 'phone' ? PHONE_TOKEN_PREFIX : ''}${randomBytes(32).toString('base64url')}`;
    await db
        .insertInto('device_tokens')
        .values({ token_hash: hashToken(token), device_id: input.deviceId, created_at: now, expires_at: input.expiresAt, replaces: input.replaces ? hashToken(input.replaces) : null })
        .execute();
    return token;
}

/**
 * Exchanges a phone's token for a new one. The old one works until the new one is used: if the answer never reaches the
 * phone, the old token is all it has.
 */
export async function exchangeDeviceToken(db: AppDatabase, token: string, expiresAt: Date, now = new Date()): Promise<{ state: 'exchanged'; token: string; deviceId: string } | Exclude<FoundDevice, { state: 'known' }>> {
    const found = await findDeviceByToken(db, token, now);
    if (found.state !== 'known') return found;
    return { state: 'exchanged', deviceId: found.device.id, token: await issueToken(db, { deviceId: found.device.id, kind: found.device.kind, expiresAt, replaces: token }, now) };
}

/** Shuts a device out, whatever it shows from then on. It may be let in again with the activation key, as a new one. */
export async function removeDevice(db: AppDatabase, id: string, now = new Date()): Promise<boolean> {
    if (!isDeviceId(id)) return false;
    const result = await db.updateTable('devices').set({ removed_at: now }).where('id', '=', id).where('removed_at', 'is', null).executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
}

/** Names a device, or with nothing lets it go by what it says of itself again. */
export async function nameDevice(db: AppDatabase, id: string, name: string | null): Promise<boolean> {
    if (!isDeviceId(id)) return false;
    const result = await db.updateTable('devices').set({ name: shortened(name, 60) }).where('id', '=', id).where('removed_at', 'is', null).executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
}

/** Writes down what a device said when it checked in. */
export async function recordCheckIn(db: AppDatabase, id: string, report: DeviceReport & { describedAs?: string | null }, now = new Date()): Promise<void> {
    await db
        .updateTable('devices')
        .set({
            last_seen_at: now,
            reported_at: now,
            client_build: report.build,
            backend: report.backend,
            family_member_id: report.familyMemberId,
            unsent_count: report.unsentCount,
            oldest_unsent_at: report.oldestUnsentAt,
            ...(report.describedAs ? { described_as: shortened(report.describedAs, 128) } : {}),
        })
        .where('id', '=', id)
        .execute();
}

const count = (value: unknown, most: number) => (Number.isInteger(value) && (value as number) >= 0 ? Math.min(value as number, most) : null);

/** What a device sent, if it is a report. Whatever a page may get wrong of itself is left out rather than refused. */
export function parseReport(body: unknown): DeviceReport | null {
    if (!body || typeof body !== 'object') return null;
    const said = body as Record<string, unknown>;
    const [build, unsentCount] = [count(said.build, 1_000_000), count(said.unsentCount, 1_000_000)];
    if (build === null || unsentCount === null || (said.backend !== 'instant' && said.backend !== 'powersync')) return null;
    const oldest = typeof said.oldestUnsentAt === 'string' ? new Date(said.oldestUnsentAt) : null;
    return {
        build,
        backend: said.backend,
        familyMemberId: isDeviceId(said.familyMemberId) ? said.familyMemberId : null,
        unsentCount,
        oldestUnsentAt: unsentCount > 0 && oldest && !Number.isNaN(oldest.getTime()) ? oldest.toISOString() : null,
        ...(isDeviceId(said.browserId) ? { browserId: said.browserId } : {}),
        touch: said.touch === true,
        installed: said.installed === true,
    };
}

/** The devices that may come in, the most recently seen first, and until when others still may. */
export async function listDevices(db: AppDatabase, askedFrom: string | null): Promise<DeviceList> {
    const rows = await db.selectFrom('devices').selectAll().where('removed_at', 'is', null).orderBy('last_seen_at', 'desc').orderBy('id').execute();
    const { shared_access_until } = await db.selectFrom('installation').select('shared_access_until').executeTakeFirstOrThrow();
    return {
        sharedAccessUntil: new Date(shared_access_until).getTime() > Date.now() ? shared_access_until : null,
        devices: rows.map((row) => ({
            id: row.id,
            kind: row.kind,
            name: row.name,
            describedAs: row.described_as,
            isThisOne: row.id === askedFrom,
            activatedAt: row.activated_at,
            lastSeenAt: row.last_seen_at,
            reportedAt: row.reported_at,
            build: row.client_build,
            backend: row.backend,
            familyMemberId: row.family_member_id,
            unsentCount: row.unsent_count,
            oldestUnsentAt: row.oldest_unsent_at,
        })),
    };
}

/** From now on only a device with a token of its own is let in. */
export async function endSharedAccess(db: AppDatabase, now = new Date()): Promise<void> {
    await db.updateTable('installation').set({ shared_access_until: now }).execute();
}
