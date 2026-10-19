'use client';

// How long someone stays signed in on a device without touching it, as the old app had it: a parent who stepped in
// on a shared device for a quarter of an hour, anyone else for an hour unless they asked to be remembered on this
// browser.

/** A parent who stepped in on a device that rests on someone else. */
export const SHARED_DEVICE_IDLE_MS = 15 * 60 * 1000;
/** Anyone signed in who did not ask to be remembered. */
export const IDLE_SIGN_OUT_MS = 60 * 60 * 1000;

const REMEMBER_KEY = 'family_organizer_remember_me';

export function isRememberedOnThisBrowser(): boolean {
    try {
        return window.localStorage.getItem(REMEMBER_KEY) === 'true';
    } catch {
        return false;
    }
}

export function setRememberedOnThisBrowser(remember: boolean): void {
    try {
        if (remember) window.localStorage.setItem(REMEMBER_KEY, 'true');
        else window.localStorage.removeItem(REMEMBER_KEY);
    } catch {
        // A browser that keeps nothing forgets it anyway.
    }
}
