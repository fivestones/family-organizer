import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const tokenRouteMocks = vi.hoisted(() => ({
    getFamilyMemberById: vi.fn(),
    isInstantFamilyAuthConfigured: vi.fn(),
    mintFamilyMemberToken: vi.fn(),
    verifyFamilyMemberCredentials: vi.fn(),
}));

vi.mock('@/lib/instant-admin', () => ({
    getFamilyMemberById: tokenRouteMocks.getFamilyMemberById,
    isInstantFamilyAuthConfigured: tokenRouteMocks.isInstantFamilyAuthConfigured,
    mintFamilyMemberToken: tokenRouteMocks.mintFamilyMemberToken,
    verifyFamilyMemberCredentials: tokenRouteMocks.verifyFamilyMemberCredentials,
}));

import { POST } from '@/app/api/instant-auth-token/route';
import { __resetPinTriesForTests } from '@/lib/pin-tries';

describe('POST /api/instant-auth-token', () => {
    beforeEach(() => {
        __resetPinTriesForTests();
        process.env.DEVICE_ACCESS_KEY = 'test-device-key';
        tokenRouteMocks.isInstantFamilyAuthConfigured.mockReturnValue(true);
        tokenRouteMocks.getFamilyMemberById.mockResolvedValue({
            id: 'child-1',
            name: 'Ava',
            role: 'child',
        });
        tokenRouteMocks.verifyFamilyMemberCredentials.mockResolvedValue(undefined);
        tokenRouteMocks.mintFamilyMemberToken.mockResolvedValue({
            token: 'member-token',
            principalType: 'kid',
            member: {
                id: 'child-1',
                role: 'child',
            },
        });
    });

    it('rejects requests without a valid device cookie', async () => {
        const response = await POST(
            new NextRequest('http://localhost:3000/api/instant-auth-token', {
                method: 'POST',
                body: JSON.stringify({ familyMemberId: 'child-1', pin: '' }),
            })
        );
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: 'Unauthorized device', reason: 'missing' });
    });

    it('returns 503 when instant admin auth is not configured', async () => {
        tokenRouteMocks.isInstantFamilyAuthConfigured.mockReturnValue(false);
        const response = await POST(
            new NextRequest('http://localhost:3000/api/instant-auth-token', {
                method: 'POST',
                headers: { cookie: 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6' },
                body: JSON.stringify({ familyMemberId: 'child-1', pin: '' }),
            })
        );

        expect(response.status).toBe(503);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({
            error: 'Instant family auth is not configured',
            code: 'family_token_auth_not_configured',
        });
    });

    it('mints and returns a family-member auth token for authorized devices', async () => {
        const response = await POST(
            new NextRequest('http://localhost:3000/api/instant-auth-token', {
                method: 'POST',
                headers: { cookie: 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6' },
                body: JSON.stringify({ familyMemberId: 'child-1', pin: '1234' }),
            })
        );

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({
            token: 'member-token',
            principalType: 'kid',
            familyMemberId: 'child-1',
            familyMemberRole: 'child',
        });
        expect(tokenRouteMocks.verifyFamilyMemberCredentials).toHaveBeenCalledWith('child-1', '1234');
        expect(tokenRouteMocks.mintFamilyMemberToken).toHaveBeenCalledWith('child-1');
    });

    it('accepts a mobile bearer device session token', async () => {
        const { issueMobileDeviceSessionToken } = await import('@/lib/device-auth-server');
        const session = issueMobileDeviceSessionToken({ platform: 'ios', deviceName: 'Test iPhone' });

        const response = await POST(
            new NextRequest('http://localhost:3000/api/instant-auth-token', {
                method: 'POST',
                headers: { authorization: `Bearer ${session.token}` },
                body: JSON.stringify({ familyMemberId: 'child-1', pin: '' }),
            })
        );

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            token: 'member-token',
            principalType: 'kid',
            familyMemberId: 'child-1',
            familyMemberRole: 'child',
        });
    });

    const tryPin = (familyMemberId: string, pin: string) =>
        POST(
            new NextRequest('http://localhost:3000/api/instant-auth-token', {
                method: 'POST',
                headers: { cookie: 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6' },
                body: JSON.stringify({ familyMemberId, pin }),
            })
        );

    it.each(['parent', 'child'])('stops looking at a %s\'s PIN after three wrong ones, and does not count a blank one', async (role) => {
        tokenRouteMocks.getFamilyMemberById.mockResolvedValue({ id: 'member-1', name: 'Pat', role, pinHash: 'scrypt$v1$salt$hash' });
        tokenRouteMocks.verifyFamilyMemberCredentials.mockRejectedValue(new Error('PIN is required'));
        for (let n = 0; n < 5; n += 1) expect((await tryPin('member-1', '')).status).toBe(400);

        tokenRouteMocks.verifyFamilyMemberCredentials.mockReset().mockRejectedValue(new Error('Incorrect PIN'));
        for (let n = 0; n < 3; n += 1) expect((await tryPin('member-1', '0000')).status).toBe(403);
        const response = await tryPin('member-1', '0000');
        expect(response.status).toBe(429);
        expect(response.headers.get('Retry-After')).toBe('60');
        expect(await response.json()).toEqual({ error: 'Too many wrong PINs. Try again in a minute.' });
        expect(tokenRouteMocks.verifyFamilyMemberCredentials).toHaveBeenCalledTimes(3);
    });

    it('starts the count again after a right PIN', async () => {
        tokenRouteMocks.getFamilyMemberById.mockResolvedValue({ id: 'child-1', name: 'Ava', role: 'child', pinHash: 'scrypt$v1$salt$hash' });
        for (let round = 0; round < 2; round += 1) {
            tokenRouteMocks.verifyFamilyMemberCredentials.mockRejectedValue(new Error('Incorrect PIN'));
            for (let n = 0; n < 2; n += 1) expect((await tryPin('child-1', '0000')).status).toBe(403);
            tokenRouteMocks.verifyFamilyMemberCredentials.mockResolvedValue(undefined);
            expect((await tryPin('child-1', '1357')).status).toBe(200);
        }
    });
});
