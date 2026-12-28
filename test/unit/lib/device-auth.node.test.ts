import { afterEach, describe, expect, it } from 'vitest';
import { DEVICE_AUTH_COOKIE_NAME, getDeviceTokenCookieOptions, getParentDomain } from '@/lib/device-auth';

describe('device auth helpers', () => {
    afterEach(() => {
        delete process.env.DEVICE_AUTH_COOKIE_DOMAIN;
    });

    it('exports stable cookie name', () => {
        expect(DEVICE_AUTH_COOKIE_NAME).toBe('activation_token');
    });

    describe('getParentDomain', () => {
        it('returns the dot-prefixed parent domain for subdomain deployments', () => {
            expect(getParentDomain('fam.domain.com')).toBe('.domain.com');
            expect(getParentDomain('app.example.co')).toBe('.example.co');
            expect(getParentDomain('sub.app.domain.com')).toBe('.domain.com');
        });

        it('returns undefined for root-domain deployments', () => {
            expect(getParentDomain('family-organizer.com')).toBeUndefined();
            expect(getParentDomain('example.com')).toBeUndefined();
        });

        it('returns undefined for localhost', () => {
            expect(getParentDomain('localhost')).toBeUndefined();
            expect(getParentDomain('localhost:3000')).toBeUndefined();
            expect(getParentDomain('app.localhost:3000')).toBeUndefined();
        });

        it('returns undefined for IPv4 and IPv6 hosts', () => {
            expect(getParentDomain('192.168.1.20')).toBeUndefined();
            expect(getParentDomain('192.168.1.20:3000')).toBeUndefined();
            expect(getParentDomain('[2001:db8::1]:3000')).toBeUndefined();
            expect(getParentDomain('2001:db8::1')).toBeUndefined();
        });

        it('does not mistake a common multi-part public suffix for a parent domain', () => {
            expect(getParentDomain('family.example.co.uk')).toBe('.example.co.uk');
            expect(getParentDomain('example.co.uk')).toBeUndefined();
        });
    });

    it('gives a browser its token for this address alone, unless a domain is set', () => {
        expect(getDeviceTokenCookieOptions()).toMatchObject({ httpOnly: true, sameSite: 'lax' });
        expect(getDeviceTokenCookieOptions()).not.toHaveProperty('domain');
        process.env.DEVICE_AUTH_COOKIE_DOMAIN = 'family.example.co.uk';
        expect(getDeviceTokenCookieOptions().domain).toBe('.family.example.co.uk');
    });
});
