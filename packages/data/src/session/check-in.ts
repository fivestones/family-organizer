// What a device and the server say to each other about the app itself: which backend it runs on, whether changes are
// paused, and what the device has not sent (docs/powersync-migration.md, "The cutover protocol"). The web and the phone
// both use this, on InstantDB and on PowerSync, so nothing here depends on any of the four.

/**
 * The build of the app a device is running, counted up by hand. Raise it when a build must be told from the ones before
 * it, as when the server is to require it (`scripts/powersync/installation.mjs require-build`).
 */
export const CLIENT_BUILD = 1;

export const CHECK_IN_PATH = '/api/devices/check-in';

/** On every answer from the app's routes: what the server says of itself, for a device to notice when it changes. */
export const INSTALLATION_HEADER = 'x-family-installation';

export type Backend = 'instant' | 'powersync';

/** What the server says. A deployment with no Postgres has no more to say than that it is on InstantDB. */
export type ServerSays =
    | { backend: 'instant'; installationId?: undefined }
    | {
          backend: Backend;
          installationId: string;
          dataGeneration: number;
          writesFrozen: boolean;
          minClientBuild: number;
          /** Where devices reach the PowerSync service: a path on the app's own address unless overridden. */
          powersyncUrl: string;
      };

/** What a device says when it checks in. */
export interface DeviceReport {
    build: number;
    backend: Backend;
    /** Who is logged in. The server takes a session's word over this where there is one. */
    familyMemberId: string | null;
    /** Changes made on this device that the server has not confirmed. */
    unsentCount: number;
    oldestUnsentAt: string | null;
    /** An id a browser made for itself, so that its tabs are one device when they are first given a token. */
    browserId?: string;
    /** What only the page can tell of its browser. */
    touch?: boolean;
    installed?: boolean;
}

/** One device as a parent sees it (`GET /api/devices`). */
export interface ListedDevice {
    id: string;
    kind: 'browser' | 'phone';
    /** What a parent named it, if one did. */
    name: string | null;
    /** What it says of itself, such as "Safari on an iPad". */
    describedAs: string | null;
    isThisOne: boolean;
    activatedAt: string;
    lastSeenAt: string;
    /** When it last checked in. Null for one whose build does not. */
    reportedAt: string | null;
    build: number | null;
    backend: Backend | null;
    familyMemberId: string | null;
    unsentCount: number;
    oldestUnsentAt: string | null;
}

export interface DeviceList {
    devices: ListedDevice[];
    /** Until when a device let in before each had a token of its own may still come in without being listed. */
    sharedAccessUntil: string | null;
}

/** What a running app was started on. The generation is null on InstantDB, which has none. */
export interface RunningOn {
    build: number;
    backend: Backend;
    dataGeneration: number | null;
}

/**
 * What a device has to do about what the server says.
 *
 * `update`: this build is too old. `restart`: the data is somewhere else now, or is other data. `frozen`: carry on
 * showing what there is, and change nothing.
 */
export type Verdict = 'carry-on' | 'frozen' | 'update' | 'restart';

export function judge(running: RunningOn, says: ServerSays): Verdict {
    if (says.installationId !== undefined && says.minClientBuild > running.build) return 'update';
    if (says.backend !== running.backend) return 'restart';
    if (says.installationId === undefined) return 'carry-on';
    if (running.dataGeneration !== null && says.dataGeneration !== running.dataGeneration) return 'restart';
    return says.writesFrozen ? 'frozen' : 'carry-on';
}

export const installationHeader = (says: Extract<ServerSays, { installationId: string }>) =>
    [says.backend, says.dataGeneration, says.minClientBuild, says.writesFrozen ? 'frozen' : 'open'].join('/');

/** What a person is told when a change is refused because the server is not taking any. */
export const WRITES_FROZEN_MESSAGE = 'Changes are paused for a moment. Try again shortly.';
