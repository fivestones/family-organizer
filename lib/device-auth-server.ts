import 'server-only';

import { createHmac, createHash, randomUUID, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';
import { DEVICE_AUTH_COOKIE_NAME, DEVICE_TOKEN_COOKIE_NAME } from '@/lib/device-auth';
import { getDb, isPostgresConfigured } from '@/lib/server/db';
import { admitDevice, exchangeDeviceToken, findDeviceByToken, isRemovedDevice, PHONE_TOKEN_PREFIX, removeDevice, sharedAccessStillWorks, type KnownDevice } from '@/lib/server/devices';

// Whether a request comes from one of the household's devices.
//
// With Postgres, each device shows a token of its own that the server looks up (lib/server/devices.ts). Without it, and
// for a while with it, a browser shows a cookie worked out from the activation key, the same for all, and a phone a
// token this server signed.

/** Synchronous SHA-256 hex digest using Node.js crypto (server/Node runtime only). */
function sha256hexSync(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

/** Returns the expected cookie token for the configured DEVICE_ACCESS_KEY, or null if unconfigured. */
function getExpectedCookieToken(): string | null {
    const key = process.env.DEVICE_ACCESS_KEY;
    return key ? sha256hexSync(key) : null;
}

const MOBILE_DEVICE_SESSION_TOKEN_VERSION = 'v1';
const DEFAULT_MOBILE_DEVICE_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type MobileDevicePlatform = 'ios' | 'android';

export interface MobileDeviceSessionClaims {
    sid: string;
    /** The session this one was given in exchange for, which ends when this one is first used. */
    prev?: string;
    platform: MobileDevicePlatform;
    deviceName?: string;
    appVersion?: string;
    iat: number;
    exp: number;
}

interface SessionRecord {
    sessionId: string;
    expiresAt: number;
    platform: MobileDevicePlatform;
    deviceName?: string;
    appVersion?: string;
    createdAt: number;
    lastSeenAt: number;
    revokedAt?: number;
}

declare global {
    // eslint-disable-next-line no-var
    var __familyOrganizerMobileDeviceSessions: Map<string, SessionRecord> | undefined;
}

function getSessionStore(): Map<string, SessionRecord> {
    if (!globalThis.__familyOrganizerMobileDeviceSessions) {
        globalThis.__familyOrganizerMobileDeviceSessions = new Map<string, SessionRecord>();
    }
    return globalThis.__familyOrganizerMobileDeviceSessions;
}

function getMobileDeviceSessionSecret(): string {
    const secret = process.env.MOBILE_DEVICE_SESSION_SECRET || process.env.DEVICE_ACCESS_KEY;
    if (!secret) {
        throw new Error('Mobile device sessions are not configured');
    }
    return secret;
}

function getMobileDeviceSessionTtlSeconds(): number {
    const raw = process.env.MOBILE_DEVICE_SESSION_TTL_SECONDS;
    if (!raw) return DEFAULT_MOBILE_DEVICE_SESSION_TTL_SECONDS;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MOBILE_DEVICE_SESSION_TTL_SECONDS;
    return Math.floor(parsed);
}

function encodeBase64Url(value: string): string {
    return Buffer.from(value, 'utf8').toString('base64url');
}

function decodeBase64Url(value: string): string | null {
    try {
        return Buffer.from(value, 'base64url').toString('utf8');
    } catch {
        return null;
    }
}

function signPayload(payloadBase64Url: string): string {
    return createHmac('sha256', getMobileDeviceSessionSecret()).update(payloadBase64Url).digest('base64url');
}

function verifySignature(payloadBase64Url: string, signatureBase64Url: string): boolean {
    const expected = Buffer.from(signPayload(payloadBase64Url), 'utf8');
    const provided = Buffer.from(signatureBase64Url, 'utf8');
    if (expected.length !== provided.length) return false;
    return timingSafeEqual(expected, provided);
}

type VerifyDeviceSessionOptions = {
    allowExpired?: boolean;
    allowRevoked?: boolean;
};

type VerifyDeviceSessionResult =
    | { ok: true; claims: MobileDeviceSessionClaims }
    | {
          ok: false;
          error:
              | 'missing'
              | 'malformed'
              | 'invalid_signature'
              | 'invalid_payload'
              | 'unsupported_version'
              | 'expired'
              | 'revoked';
      };

function parseMobileDeviceSessionClaims(payload: unknown): MobileDeviceSessionClaims | null {
    if (!payload || typeof payload !== 'object') return null;
    const value = payload as Record<string, unknown>;
    if (typeof value.sid !== 'string' || !value.sid) return null;
    if (value.platform !== 'ios' && value.platform !== 'android') return null;
    if (typeof value.iat !== 'number' || !Number.isFinite(value.iat)) return null;
    if (typeof value.exp !== 'number' || !Number.isFinite(value.exp)) return null;

    return {
        sid: value.sid,
        ...(typeof value.prev === 'string' && value.prev ? { prev: value.prev } : {}),
        platform: value.platform,
        deviceName: typeof value.deviceName === 'string' ? value.deviceName : undefined,
        appVersion: typeof value.appVersion === 'string' ? value.appVersion : undefined,
        iat: value.iat,
        exp: value.exp,
    };
}

function verifyMobileDeviceSessionTokenInternal(
    token: string | null | undefined,
    options: VerifyDeviceSessionOptions = {}
): VerifyDeviceSessionResult {
    if (!token) return { ok: false, error: 'missing' };

    const parts = token.split('.');
    if (parts.length !== 3) return { ok: false, error: 'malformed' };

    const [version, payloadBase64Url, signatureBase64Url] = parts;
    if (version !== MOBILE_DEVICE_SESSION_TOKEN_VERSION) {
        return { ok: false, error: 'unsupported_version' };
    }

    if (!verifySignature(payloadBase64Url, signatureBase64Url)) {
        return { ok: false, error: 'invalid_signature' };
    }

    const payloadJson = decodeBase64Url(payloadBase64Url);
    if (!payloadJson) return { ok: false, error: 'invalid_payload' };

    let parsedPayload: unknown;
    try {
        parsedPayload = JSON.parse(payloadJson);
    } catch {
        return { ok: false, error: 'invalid_payload' };
    }

    const claims = parseMobileDeviceSessionClaims(parsedPayload);
    if (!claims) return { ok: false, error: 'invalid_payload' };

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!options.allowExpired && claims.exp <= nowSeconds) {
        return { ok: false, error: 'expired' };
    }

    const existingRecord = getSessionStore().get(claims.sid);
    if (existingRecord?.revokedAt && !options.allowRevoked) {
        return { ok: false, error: 'revoked' };
    }

    if (existingRecord && !existingRecord.revokedAt) {
        existingRecord.lastSeenAt = Date.now();
    }
    // The device has this token, so it is done with the one it exchanged for it.
    if (claims.prev && !options.allowRevoked) revokeMobileDeviceSessionById(claims.prev);

    return { ok: true, claims };
}

export function verifyMobileDeviceSessionToken(token: string | null | undefined): VerifyDeviceSessionResult {
    return verifyMobileDeviceSessionTokenInternal(token);
}

export function issueMobileDeviceSessionToken(input: {
    platform: MobileDevicePlatform;
    deviceName?: string;
    appVersion?: string;
    sessionId?: string;
    previousSessionId?: string;
    ttlSeconds?: number;
}) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const ttlSeconds = input.ttlSeconds ?? getMobileDeviceSessionTtlSeconds();
    const sessionId = input.sessionId || randomUUID();
    const claims: MobileDeviceSessionClaims = {
        sid: sessionId,
        ...(input.previousSessionId ? { prev: input.previousSessionId } : {}),
        platform: input.platform,
        iat: nowSeconds,
        exp: nowSeconds + ttlSeconds,
        ...(input.deviceName ? { deviceName: input.deviceName } : {}),
        ...(input.appVersion ? { appVersion: input.appVersion } : {}),
    };

    const payloadBase64Url = encodeBase64Url(JSON.stringify(claims));
    const signatureBase64Url = signPayload(payloadBase64Url);
    const token = `${MOBILE_DEVICE_SESSION_TOKEN_VERSION}.${payloadBase64Url}.${signatureBase64Url}`;

    getSessionStore().set(sessionId, {
        sessionId,
        expiresAt: claims.exp * 1000,
        platform: claims.platform,
        deviceName: claims.deviceName,
        appVersion: claims.appVersion,
        createdAt: claims.iat * 1000,
        lastSeenAt: Date.now(),
    });

    return {
        token,
        sessionId,
        expiresAt: new Date(claims.exp * 1000).toISOString(),
        claims,
    };
}

/**
 * Exchanges a device's token for a new one. The old one goes on working until the new one is used: if this answer never
 * reaches the device, the old token is all it has, and ending it here would leave the device to be activated again.
 */
export function refreshMobileDeviceSessionToken(token: string | null | undefined) {
    const verification = verifyMobileDeviceSessionToken(token);
    if (!verification.ok) {
        return verification as Extract<VerifyDeviceSessionResult, { ok: false }>;
    }

    const next = issueMobileDeviceSessionToken({
        previousSessionId: verification.claims.sid,
        platform: verification.claims.platform,
        deviceName: verification.claims.deviceName,
        appVersion: verification.claims.appVersion,
    });

    return {
        ok: true as const,
        ...next,
        previousSessionId: verification.claims.sid,
    };
}

export function revokeMobileDeviceSessionToken(token: string | null | undefined) {
    const verification = verifyMobileDeviceSessionTokenInternal(token, { allowExpired: true, allowRevoked: true });
    if (!verification.ok) {
        return verification as Extract<VerifyDeviceSessionResult, { ok: false }>;
    }
    revokeMobileDeviceSessionById(verification.claims.sid);
    return { ok: true as const, claims: verification.claims };
}

function revokeMobileDeviceSessionById(sessionId: string) {
    const store = getSessionStore();
    const existing = store.get(sessionId);
    if (existing) {
        existing.revokedAt ??= Date.now();
        return;
    }

    store.set(sessionId, {
        sessionId,
        expiresAt: Date.now(),
        platform: 'ios',
        createdAt: Date.now(),
        lastSeenAt: Date.now(),
        revokedAt: Date.now(),
    });
}

export function extractBearerTokenFromAuthorizationHeader(headerValue: string | null | undefined): string | null {
    if (!headerValue || typeof headerValue !== 'string') return null;
    const [scheme, ...rest] = headerValue.trim().split(/\s+/);
    if (!scheme || scheme.toLowerCase() !== 'bearer' || rest.length === 0) return null;
    return rest.join(' ').trim() || null;
}

export type DeviceAuthContext =
    | {
          authorized: true;
          source: 'cookie' | 'bearer';
          /** Which device it is. Null for one that has only what every device used to share. */
          deviceId: string | null;
          platform: MobileDevicePlatform | null;
          deviceName: string | null;
      }
    | { authorized: false; reason: string };

/** What a request shows to say which device it is from. */
export interface ShownByDevice {
    ownCookie: string | undefined;
    sharedCookie: string | undefined;
    bearer: string | null;
}

export const shownByRequest = (request: Pick<NextRequest, 'cookies' | 'headers'>): ShownByDevice => ({
    ownCookie: request.cookies.get(DEVICE_TOKEN_COOKIE_NAME)?.value,
    sharedCookie: request.cookies.get(DEVICE_AUTH_COOKIE_NAME)?.value,
    bearer: extractBearerTokenFromAuthorizationHeader(request.headers.get('authorization')),
});

const refused = (reason: string): DeviceAuthContext => ({ authorized: false, reason });

/** What every device used to show: the shared cookie, or a phone's signed token. */
function recognizeShared(shown: ShownByDevice): { context: DeviceAuthContext; phoneId: string | null } {
    const expected = getExpectedCookieToken();
    if (expected && shown.sharedCookie === expected) return { context: { authorized: true, source: 'cookie', deviceId: null, platform: null, deviceName: null }, phoneId: null };
    const session = verifyMobileDeviceSessionToken(shown.bearer);
    if (!session.ok) return { context: refused((session as Extract<VerifyDeviceSessionResult, { ok: false }>).error), phoneId: null };
    return { context: { authorized: true, source: 'bearer', deviceId: null, platform: session.claims.platform, deviceName: session.claims.deviceName ?? null }, phoneId: session.claims.sid };
}

const known = (device: KnownDevice): DeviceAuthContext => ({
    authorized: true,
    source: device.kind === 'phone' ? 'bearer' : 'cookie',
    deviceId: device.id,
    platform: device.kind === 'phone' ? 'ios' : null,
    deviceName: device.describedAs,
});

// Devices this server has let in since it started, by the hash of their token. Asked only when the database cannot be:
// while the app is on InstantDB it needs nothing else from Postgres, so losing Postgres must not turn everyone away.
const seenHolder = globalThis as typeof globalThis & { __familyOrganizerDevicesSeen?: Map<string, KnownDevice> };
const seen = () => (seenHolder.__familyOrganizerDevicesSeen ??= new Map());

export async function recognizeDevice(shown: ShownByDevice): Promise<DeviceAuthContext> {
    if (!isPostgresConfigured()) return recognizeShared(shown).context;

    const own = shown.ownCookie || (shown.bearer?.startsWith(PHONE_TOKEN_PREFIX) ? shown.bearer : null);
    try {
        const db = getDb();
        if (own) {
            const found = await findDeviceByToken(db, own);
            if (found.state === 'known') {
                seen().set(sha256hexSync(own), found.device);
                return known(found.device);
            }
            seen().delete(sha256hexSync(own));
            // A device that was removed is turned away even if it still has what every device used to share.
            if (found.state === 'removed') return refused('removed');
            if (found.state === 'expired') return refused('expired');
        }
        const shared = recognizeShared(shown);
        if (!shared.context.authorized) return shared.context;
        if (shared.phoneId && (await isRemovedDevice(db, shared.phoneId))) return refused('removed');
        return (await sharedAccessStillWorks(db)) ? shared.context : refused('expired');
    } catch (error) {
        console.error('[devices] the database could not be asked about a device', error);
        const device = own ? seen().get(sha256hexSync(own)) : undefined;
        return device ? known(device) : recognizeShared(shown).context;
    }
}

export const getDeviceAuthContextFromNextRequest = (request: Pick<NextRequest, 'cookies' | 'headers'>): Promise<DeviceAuthContext> => recognizeDevice(shownByRequest(request));

/** The same for a page or a server action, which are given the request's cookies and not the request. */
export const recognizeBrowser = (cookies: { get(name: string): { value: string } | undefined }): Promise<DeviceAuthContext> =>
    recognizeDevice({ ownCookie: cookies.get(DEVICE_TOKEN_COOKIE_NAME)?.value, sharedCookie: cookies.get(DEVICE_AUTH_COOKIE_NAME)?.value, bearer: null });

export interface PhoneAccess {
    token: string;
    sessionId: string;
    expiresAt: string;
}

/** Lets a phone in, after its activation key was right. */
export async function letPhoneIn(input: { deviceName?: string; appVersion?: string }): Promise<PhoneAccess> {
    if (!isPostgresConfigured()) return issueMobileDeviceSessionToken({ platform: 'ios', ...input });
    const expiresAt = new Date(Date.now() + getMobileDeviceSessionTtlSeconds() * 1000);
    const admitted = await admitDevice(getDb(), { kind: 'phone', describedAs: input.deviceName, expiresAt });
    return { token: admitted!.token, sessionId: admitted!.deviceId, expiresAt: expiresAt.toISOString() };
}

/** Exchanges a phone's token for a new one. A signed token from before is exchanged for one of the phone's own. */
export async function refreshPhoneAccess(bearer: string | null): Promise<({ ok: true } & PhoneAccess) | { ok: false; reason: string }> {
    if (!isPostgresConfigured()) {
        const result = refreshMobileDeviceSessionToken(bearer);
        return 'token' in result ? { ok: true, token: result.token, sessionId: result.sessionId, expiresAt: result.expiresAt } : { ok: false, reason: 'error' in result ? result.error : 'unknown' };
    }
    const db = getDb();
    const expiresAt = new Date(Date.now() + getMobileDeviceSessionTtlSeconds() * 1000);
    if (bearer?.startsWith(PHONE_TOKEN_PREFIX)) {
        const exchanged = await exchangeDeviceToken(db, bearer, expiresAt);
        if (exchanged.state !== 'exchanged') return { ok: false, reason: exchanged.state === 'unknown' ? 'invalid_signature' : exchanged.state };
        return { ok: true, token: exchanged.token, sessionId: exchanged.deviceId, expiresAt: expiresAt.toISOString() };
    }
    const shared = await recognizeDevice({ ownCookie: undefined, sharedCookie: undefined, bearer });
    if (!shared.authorized) return { ok: false, reason: 'reason' in shared ? shared.reason : 'unknown' };
    const session = verifyMobileDeviceSessionToken(bearer) as Extract<VerifyDeviceSessionResult, { ok: true }>;
    // The device keeps the id its signed token gave it, so that an answer that is lost and asked for again adds no second one.
    const admitted = await admitDevice(db, { kind: 'phone', id: session.claims.sid, describedAs: session.claims.deviceName, expiresAt });
    return admitted ? { ok: true, token: admitted.token, sessionId: admitted.deviceId, expiresAt: expiresAt.toISOString() } : { ok: false, reason: 'removed' };
}

/** Ends a phone's access at its own request. */
export async function endPhoneAccess(bearer: string | null): Promise<boolean> {
    if (!isPostgresConfigured() || !bearer?.startsWith(PHONE_TOKEN_PREFIX)) return revokeMobileDeviceSessionToken(bearer).ok;
    const found = await findDeviceByToken(getDb(), bearer);
    return found.state === 'known' ? removeDevice(getDb(), found.device.id) : false;
}
