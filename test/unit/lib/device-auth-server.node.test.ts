import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { issueMobileDeviceSessionToken, revokeMobileDeviceSessionToken, verifyMobileDeviceSessionToken } from '@/lib/device-auth-server';

vi.mock('server-only', () => ({}));

const REVOKED = { ok: false, error: 'revoked' };

beforeEach(() => {
    vi.stubEnv('DEVICE_ACCESS_KEY', 'a key for tests');
    globalThis.__familyOrganizerMobileDeviceSessions = undefined;
});
afterEach(() => vi.unstubAllEnvs());

describe('a phone’s signed token from before each device had its own', () => {
    it('works until the device is signed out, and then ends at once, though never written down anywhere', () => {
        const { token } = issueMobileDeviceSessionToken({ platform: 'ios' });
        expect(verifyMobileDeviceSessionToken(token).ok).toBe(true);
        expect(revokeMobileDeviceSessionToken(token).ok).toBe(true);
        expect(verifyMobileDeviceSessionToken(token)).toEqual(REVOKED);
    });
});
