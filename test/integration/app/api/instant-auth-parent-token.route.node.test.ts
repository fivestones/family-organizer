import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const parentRouteMocks = vi.hoisted(() => ({
    getFamilyMemberById: vi.fn(),
    isInstantFamilyAuthConfigured: vi.fn(),
    mintFamilyMemberToken: vi.fn(),
    verifyFamilyMemberCredentials: vi.fn(),
}));

vi.mock('@/lib/instant-admin', () => ({
    getFamilyMemberById: parentRouteMocks.getFamilyMemberById,
    isInstantFamilyAuthConfigured: parentRouteMocks.isInstantFamilyAuthConfigured,
    mintFamilyMemberToken: parentRouteMocks.mintFamilyMemberToken,
    verifyFamilyMemberCredentials: parentRouteMocks.verifyFamilyMemberCredentials,
}));

import { POST } from '@/app/api/instant-auth-parent-token/route';
import { __resetPinTriesForTests } from '@/lib/pin-tries';

describe('POST /api/instant-auth-parent-token', () => {
    beforeEach(() => {
        __resetPinTriesForTests();
        process.env.DEVICE_ACCESS_KEY = 'test-device-key';
        parentRouteMocks.isInstantFamilyAuthConfigured.mockReturnValue(true);
        parentRouteMocks.getFamilyMemberById.mockResolvedValue(null);
        parentRouteMocks.verifyFamilyMemberCredentials.mockResolvedValue(undefined);
        parentRouteMocks.mintFamilyMemberToken.mockResolvedValue({
            token: 'parent-token',
            principalType: 'parent',
            member: {
                id: 'parent-1',
                role: 'parent',
            },
        });
    });

    function makeRequest(body: unknown, cookie = true) {
        return new NextRequest('http://localhost:3000/api/instant-auth-parent-token', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                ...(cookie ? { cookie: 'activation_token=dbf8307f327810a7080ea7a691ee058251dbc4b4eb030adce9d1a880cb07fcd6' } : {}),
            },
            body: JSON.stringify(body),
        });
    }

    it('rejects unauthorized devices', async () => {
        const response = await POST(makeRequest({ familyMemberId: 'p1', pin: '1234' }, false));
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: 'Unauthorized device', reason: 'missing' });
    });

    it('rejects missing familyMemberId', async () => {
        const response = await POST(makeRequest({ pin: '1234' }));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: 'familyMemberId is required' });
    });

    it('rejects non-parent family members', async () => {
        parentRouteMocks.getFamilyMemberById.mockResolvedValue({ id: 'child-1', role: 'child' });

        const response = await POST(makeRequest({ familyMemberId: 'child-1', pin: '1234' }));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Selected member is not a parent' });
    });

    it('rejects incorrect parent PINs', async () => {
        parentRouteMocks.getFamilyMemberById.mockResolvedValue({
            id: 'parent-1',
            role: 'parent',
            pinHash: 'expected-hash',
        });
        parentRouteMocks.verifyFamilyMemberCredentials.mockRejectedValue(new Error('Incorrect PIN'));

        const response = await POST(makeRequest({ familyMemberId: 'parent-1', pin: '1234' }));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Incorrect PIN' });
    });

    it('stops looking at PINs after three wrong ones, whatever address they come from, and at a blank one never counts', async () => {
        parentRouteMocks.getFamilyMemberById.mockResolvedValue({ id: 'parent-1', role: 'parent', pinHash: 'expected-hash' });
        parentRouteMocks.verifyFamilyMemberCredentials.mockRejectedValue(new Error('Incorrect PIN'));
        const tryPin = (pin: string, address: string) => {
            const request = makeRequest({ familyMemberId: 'parent-1', pin });
            request.headers.set('x-forwarded-for', address);
            return POST(request);
        };

        const statuses = (await Promise.all(Array.from({ length: 20 }, (_, n) => tryPin(String(1000 + n), `10.0.0.${n}`)))).map((response) => response.status);
        expect(statuses.filter((status) => status === 403)).toHaveLength(3);
        expect(statuses.filter((status) => status === 429)).toHaveLength(17);
        expect(parentRouteMocks.verifyFamilyMemberCredentials).toHaveBeenCalledTimes(3);

        const blocked = await tryPin('1234', '10.0.1.1');
        expect(blocked.headers.get('Retry-After')).toBe('60');
        expect(blocked.headers.get('Cache-Control')).toBe('no-store');
        expect(await blocked.json()).toEqual({ error: 'Too many wrong PINs. Try again in a minute.' });

        parentRouteMocks.verifyFamilyMemberCredentials.mockRejectedValue(new Error('PIN is required'));
        expect((await tryPin(' ', '10.0.1.1')).status).toBe(400);
    });

    it('returns a parent principal token after successful verification', async () => {
        parentRouteMocks.getFamilyMemberById.mockResolvedValue({
            id: 'parent-1',
            role: 'parent',
            pinHash: 'expected-hash',
        });

        const response = await POST(makeRequest({ familyMemberId: 'parent-1', pin: '1234' }));

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({
            token: 'parent-token',
            principalType: 'parent',
            familyMemberId: 'parent-1',
            familyMemberRole: 'parent',
        });
        expect(parentRouteMocks.verifyFamilyMemberCredentials).toHaveBeenCalledWith('parent-1', '1234');
        expect(parentRouteMocks.mintFamilyMemberToken).toHaveBeenCalledWith('parent-1');
    });

    it('accepts a mobile bearer device session token', async () => {
        const { issueMobileDeviceSessionToken } = await import('@/lib/device-auth-server');
        const session = issueMobileDeviceSessionToken({ platform: 'ios', deviceName: 'Parent iPhone' });

        parentRouteMocks.getFamilyMemberById.mockResolvedValue({
            id: 'parent-1',
            role: 'parent',
            pinHash: 'expected-hash',
        });

        const response = await POST(
            new NextRequest('http://localhost:3000/api/instant-auth-parent-token', {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${session.token}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ familyMemberId: 'parent-1', pin: '1234' }),
            })
        );

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            token: 'parent-token',
            principalType: 'parent',
            familyMemberId: 'parent-1',
            familyMemberRole: 'parent',
        });
    });
});
