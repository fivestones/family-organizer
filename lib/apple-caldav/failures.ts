/** A calendar that could not be brought in, and why. */
export interface CalendarFailure {
    name: string;
    reason: string;
    /** What Apple's server answered with, when it answered. */
    status?: unknown;
}

const PASSWORD_REFUSED = 'Apple did not accept the app-specific password. Make a new one in your Apple account and enter it here.';

/** Why, for a person: a refusal by its number means nothing to them. */
function reasonOf(failure: CalendarFailure): string {
    if (failure.status === 404 || failure.status === 410) return 'it is no longer in the Apple account';
    if (failure.status === 403) return 'the Apple account may not read it';
    if (typeof failure.status === 'number' && (failure.status === 429 || failure.status >= 500)) return `Apple is not answering just now (${failure.status})`;
    return failure.reason;
}

/** Names each calendar that could not be brought in. A refused password is said once, for them all. */
export function describeCalendarFailures(failures: readonly CalendarFailure[]): string {
    if (failures.some((failure) => failure.status === 401)) return PASSWORD_REFUSED;
    return failures.map((failure) => `"${failure.name}" could not be imported: ${reasonOf(failure)}.`).join(' ').replace(/\.\.(?=\s|$)/g, '.');
}

/** What to say when the whole run failed, which may be before any calendar was asked. */
export const describeRunFailure = (error: unknown): string =>
    (error as { status?: unknown })?.status === 401 ? PASSWORD_REFUSED : String((error as Error)?.message || 'Sync failed');
