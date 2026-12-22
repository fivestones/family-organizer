import type { Principal } from './principal';

// How long a login lasts and whom the device goes back to after it. The whole of what "Remember me" means is here:
// nothing else reads the checkbox, so another rule, or a setting for each device, is a change to this file alone.

const MINUTE_MS = 60_000;

/** How long someone who did not ask to be remembered stays logged in once the screen is left alone. */
export const LOGIN_IDLE_MS = 15 * MINUTE_MS;
/** How long whoever is picked to check off chores stays picked once the screen is left alone. */
export const MARKER_IDLE_MS = 3 * MINUTE_MS;

/** The session a device has when nobody is logged in on it. */
export const SHARED: Principal = { type: 'kid', familyMemberId: null };

export interface LoginInput {
    who: Principal;
    /** Whether they checked "Remember me". */
    remember: boolean;
    /** Whom the device rests on now, if it rests on anyone. */
    restsOn: Principal | null;
}

export interface LoginRule {
    /** Whom the device rests on from here: the person it goes back to when the login ends. */
    restsOn: Principal;
    /** How long the login lasts with the screen left alone. `null` when it lasts until they log out. */
    idleMs: number | null;
}

export function loginRule({ who, remember, restsOn }: LoginInput): LoginRule {
    // Nobody in particular: the shared view, which is what a device rests on until it is someone's.
    if (who.familyMemberId === null) return { restsOn: SHARED, idleMs: null };
    // It is their device.
    if (remember) return { restsOn: who, idleMs: null };
    // They are only using it. A child's device goes back to the child. A parent's goes to the shared view: a device
    // never returns to a parent without their PIN. Someone the device was resting on has asked it to forget them.
    const theirs = restsOn?.type === 'kid' && restsOn.familyMemberId !== who.familyMemberId;
    return { restsOn: theirs ? restsOn : SHARED, idleMs: LOGIN_IDLE_MS };
}
