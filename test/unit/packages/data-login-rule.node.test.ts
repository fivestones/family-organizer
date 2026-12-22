import { describe, expect, it } from 'vitest';
import type { Principal } from '@family-organizer/data';
import { LOGIN_IDLE_MS, loginRule, SHARED } from '@family-organizer/data/session/login-rule';

// Whom a device rests on after a login, and how long the login lasts: the whole of what "Remember me" means.

const dana: Principal = { type: 'parent', familyMemberId: 'dana' };
const kim: Principal = { type: 'parent', familyMemberId: 'kim' };
const eli: Principal = { type: 'kid', familyMemberId: 'eli' };
const fay: Principal = { type: 'kid', familyMemberId: 'fay' };

describe('a login', () => {
    it('with "Remember me" makes the device theirs until they log out, whoever it was before', () => {
        for (const who of [dana, eli]) for (const restsOn of [null, SHARED, fay, kim]) expect(loginRule({ who, remember: true, restsOn })).toEqual({ restsOn: who, idleMs: null });
    });

    it('without it lasts 15 minutes and goes back to the shared view', () => {
        for (const who of [dana, eli]) for (const restsOn of [null, SHARED]) expect(loginRule({ who, remember: false, restsOn })).toEqual({ restsOn: SHARED, idleMs: LOGIN_IDLE_MS });
        expect(LOGIN_IDLE_MS).toBe(15 * 60 * 1000);
    });

    it('on a child\'s device goes back to that child', () => {
        for (const who of [dana, eli]) expect(loginRule({ who, remember: false, restsOn: fay })).toEqual({ restsOn: fay, idleMs: LOGIN_IDLE_MS });
    });

    it('never goes back to a parent', () => {
        for (const who of [dana, eli]) expect(loginRule({ who, remember: false, restsOn: kim })).toEqual({ restsOn: SHARED, idleMs: LOGIN_IDLE_MS });
    });

    it('by the person the device is, with the box cleared, makes it a shared one', () => {
        for (const who of [dana, eli]) expect(loginRule({ who, remember: false, restsOn: who })).toEqual({ restsOn: SHARED, idleMs: LOGIN_IDLE_MS });
    });

    it('by nobody is the shared view, with no end', () => {
        for (const restsOn of [null, SHARED, eli, dana]) expect(loginRule({ who: SHARED, remember: false, restsOn })).toEqual({ restsOn: SHARED, idleMs: null });
    });
});
