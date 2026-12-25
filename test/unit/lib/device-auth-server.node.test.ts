import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    issueMobileDeviceSessionToken,
    refreshMobileDeviceSessionToken,
    revokeMobileDeviceSessionToken,
    verifyMobileDeviceSessionToken,
} from '@/lib/device-auth-server';

vi.mock('server-only', () => ({}));

const REVOKED = { ok: false, error: 'revoked' };
const works = (token: string) => verifyMobileDeviceSessionToken(token).ok;
function refresh(token: string): string {
    const result = refreshMobileDeviceSessionToken(token);
    if (!('token' in result)) throw new Error('The token was refused.');
    return result.token;
}

beforeEach(() => {
    vi.stubEnv('DEVICE_ACCESS_KEY', 'a key for tests');
    globalThis.__familyOrganizerMobileDeviceSessions = undefined;
});
afterEach(() => vi.unstubAllEnvs());

describe('exchanging a device token', () => {
    it('ends the old token when the new one is first used', () => {
        const old = issueMobileDeviceSessionToken({ platform: 'ios', deviceName: 'iPhone' }).token;
        const next = refresh(old);
        expect(works(old)).toBe(true);
        expect(works(next)).toBe(true);
        expect(verifyMobileDeviceSessionToken(old)).toEqual(REVOKED);
        expect(refreshMobileDeviceSessionToken(old)).toEqual(REVOKED);
    });

    it('leaves a device whose answer was lost with a token that still works, as often as that happens', () => {
        const old = issueMobileDeviceSessionToken({ platform: 'ios' }).token;
        refresh(old);
        refresh(old);
        const arrived = refresh(old);
        expect(works(arrived)).toBe(true);
        expect(verifyMobileDeviceSessionToken(old)).toEqual(REVOKED);
        expect(works(refresh(arrived))).toBe(true);
    });

    it('does not depend on what the server remembers, which a restart clears', () => {
        const old = issueMobileDeviceSessionToken({ platform: 'ios' }).token;
        const next = refresh(old);
        globalThis.__familyOrganizerMobileDeviceSessions = undefined;
        expect(works(next)).toBe(true);
        expect(verifyMobileDeviceSessionToken(old)).toEqual(REVOKED);
    });

    it('still ends a token at once when the device is signed out', () => {
        const { token } = issueMobileDeviceSessionToken({ platform: 'ios' });
        expect(revokeMobileDeviceSessionToken(token).ok).toBe(true);
        expect(verifyMobileDeviceSessionToken(token)).toEqual(REVOKED);
    });
});
