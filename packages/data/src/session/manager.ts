import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { createConnector, type UploadBody } from '../powersync/connector';
import { hasArrived, untilArrived } from '../powersync/arrival';
import type { Device } from '../powersync/device';
import type { DevicePlatform, InstallationConfig } from './platform';
import { LOGIN_IDLE_MS, loginRule, MARKER_IDLE_MS, SHARED } from './login-rule';
import { principalKey, type Principal } from './principal';

// Who is signed in on this device, and whose local database is whose
// (docs/powersync-migration.md, "One database per person").
//
// A database belongs to one principal. The interface is given one at a time: the signed-in person's. When someone
// else takes over, the database left behind is closed to the interface; if it still holds changes that have not
// been sent, it goes on sending them in the background, as the person who made them. Then its session is ended.
//
// What it holds is kept for their next login, which shows it at once and is only sent what has changed since. Nothing
// opens it until then but their PIN, which the server checks, and it syncs nothing. It is emptied when they have not
// come back for a long time, are no longer in the family or no longer a parent, or the server itself ended the session.
//
// The device goes back to whoever it rests on when someone who logged in over them is logged out. Whom a device rests
// on, and how long a login lasts, is `loginRule`'s to say.
//
// With nobody logged in, a device rests on the shared session, and someone may be picked to check off chores. That
// is not a login: it is kept on this device alone, asks nothing of the server, and only says who made a change.

/** Why a sign-in did not happen, as the server put it. */
export class SignInError extends Error {
    constructor(readonly code: string, message: string, readonly retryAfterSeconds: number | null = null) {
        super(message);
        this.name = 'SignInError';
    }
}

type HeldState =
    /** In use, or resting until its person comes back. */
    | 'active'
    /** Its person has left. It is only finishing sending what it holds. */
    | 'draining'
    /** Its session has ended with changes still unsent. They wait for its person to sign in again. */
    | 'waiting'
    /** Its person has logged out with nothing unsent. It has no session, and what it holds is there for their next login. */
    | 'kept';

interface HeldSession {
    principal: Principal;
    token: string;
    state: HeldState;
    /** When its person logged out, for one that is kept. */
    keptSince?: number;
}

/** How long what someone was sent stays on a device they do not come back to. */
const KEPT_MS = 60 * 24 * 60 * 60_000;

interface StoredState {
    installationId: string;
    dataGeneration: number;
    /** Whose database the interface is showing. */
    current: string | null;
    /** Whose database is kept when someone else is signed in over them. */
    resting: string | null;
    sessions: Record<string, HeldSession>;
    /** When the login began and how long it lasts with the screen left alone. `null` if it lasts until they log out. */
    login: Ending | null;
    /** Who is picked to check off chores, and since when. Only while the device shows the shared session. */
    marker: { memberId: string; since: number } | null;
    /** Sessions to end on the server when it can next be reached. */
    toEnd: string[];
    /** Databases made under data that has since been replaced, which still hold changes that were never sent. */
    stranded: StrandedDatabase[];
}

/** What ends by itself: this long after it began, or after the screen was last touched if that was later. */
export interface Ending {
    idleMs: number;
    /** Milliseconds since the epoch. */
    since: number;
}

interface StrandedDatabase {
    fileName: string;
    principal: Principal;
    count: number;
}

/** Changes that have not been sent and cannot be until their person signs in on this device again. */
export interface WaitingChanges {
    principal: Principal;
    count: number;
}

export interface SessionSnapshot {
    /** The signed-in person and their database, or `null` when nobody is signed in. */
    device: Device | null;
    /** True when the signed-in person stepped in over someone else, whom the device goes back to when they sign out. */
    steppedIn: boolean;
    /** Whom the device goes back to when the login ends. `null` when that is nobody yet. */
    restsOn: Principal | null;
    /** Who is picked to check off chores. Only ever someone while nobody is logged in. */
    marker: string | null;
    /** When the login, or the pick, ends by itself. `null` when it does not. */
    ends: Ending | null;
    /** Changes that will be sent when the person who made them signs in on this device again. */
    waiting: readonly WaitingChanges[];
    /**
     * Changes that can no longer be sent at all: the data they were made against has been replaced, at a cutover
     * or a restore. They are shown so that they can be made again by hand, and then discarded.
     */
    stranded: readonly WaitingChanges[];
}

const STORAGE_KEY = 'family-organizer.sessions';

const emptyState = (config: InstallationConfig): StoredState => ({
    installationId: config.installationId,
    dataGeneration: config.dataGeneration,
    current: null,
    resting: null,
    sessions: {},
    login: null,
    marker: null,
    toEnd: [],
    stranded: [],
});

/** The name embeds the installation and its data generation, so a database is never opened against other data. */
const fileNameFor = (state: Pick<StoredState, 'installationId' | 'dataGeneration'>, key: string) => `family-${state.installationId}-g${state.dataGeneration}-${key}.db`;

async function pendingChanges(db: AbstractPowerSyncDatabase): Promise<number> {
    const rows = await db.getAll<{ changes: number }>('SELECT count(DISTINCT tx_id) AS changes FROM ps_crud');
    return rows[0]?.changes ?? 0;
}

export class SessionManager {
    private state: StoredState;
    private readonly open = new Map<string, AbstractPowerSyncDatabase>();
    /** Of those, the ones that are syncing. */
    private readonly connected = new Set<string>();
    /** Opened for someone who has only been picked to log in. */
    private prepared: string | null = null;
    private ending: Promise<void> | null = null;
    /** Databases that are not shown and are still sending what they hold, with what stops each. */
    private readonly sending = new Map<string, () => void>();
    private readonly listeners = new Set<() => void>();
    private snapshot: SessionSnapshot = { device: null, steppedIn: false, restsOn: null, marker: null, ends: null, waiting: [], stranded: [] };
    private queue: Promise<unknown> = Promise.resolve();

    private constructor(private readonly platform: DevicePlatform, private readonly config: InstallationConfig, state: StoredState) {
        this.state = state;
    }

    /**
     * Picks up where the device left off: the person who was signed in, and anything still being sent for others.
     * `remembered` is for a device that last ran the app before the manager kept that itself: whether the person on it
     * had asked to be.
     */
    static async start(platform: DevicePlatform, config: InstallationConfig, { remembered = false }: { remembered?: boolean } = {}): Promise<SessionManager> {
        const stored = await platform.storage.get(STORAGE_KEY);
        let state: StoredState | null = null;
        try {
            state = stored ? (JSON.parse(stored) as StoredState) : null;
        } catch {
            state = null;
        }
        const manager = new SessionManager(platform, config, emptyState(config));
        if (state && (state.installationId !== config.installationId || state.dataGeneration !== config.dataGeneration)) {
            // The data under the app has been replaced. Nothing made under the old data may be opened against the new.
            manager.state.stranded = await manager.retire(state);
            await manager.save();
            state = null;
        }
        if (state) {
            manager.state = { ...emptyState(config), ...state };
            const someone = state.current && state.sessions[state.current]?.principal.familyMemberId;
            if (state.login === undefined && someone && !(remembered && state.current === state.resting)) {
                manager.state.login = { idleMs: LOGIN_IDLE_MS, since: platform.now().getTime() };
                if (state.current === state.resting) manager.state.resting = null;
            }
        }
        // The person's own database is shown first. What is owed to the server and to anyone else comes after, and nobody
        // looking at the app waits for it.
        await manager.enqueue(() => manager.refresh());
        void manager.endSessionsOwed();
        void manager.enqueue(async () => {
            for (const [key, held] of Object.entries(manager.state.sessions)) if (held.state === 'draining') manager.sendInBackground(key);
            await manager.sendWhileResting();
            await manager.emptyOutdated();
            if (await manager.findSharedView()) manager.show({});
        });
        return manager;
    }

    getSnapshot = (): SessionSnapshot => this.snapshot;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /**
     * Someone is about to log in. Their database is opened while they type their PIN, which takes a browser longer than
     * anything else it does for a login itself.
     */
    prepare(principal: Principal): void {
        void this.enqueue(async () => {
            const key = principalKey(principal);
            if (key === this.prepared || this.open.has(key)) return;
            await this.closePrepared(key);
            await this.database(key);
            this.prepared = key;
        }).catch(() => undefined);
    }

    /**
     * Signs someone in, or with no family member takes the shared session. `remember` makes the device theirs.
     * Otherwise they are only using it, and it goes back to whoever it rests on when they are done.
     *
     * Whoever was here stays on the screen until the next person's database holds what every page needs, so that the
     * screen changes once, to a page with something on it. One kept from their last login does already.
     */
    signIn(input: { familyMemberId?: string | null; pin?: string | null; remember?: boolean } = {}): Promise<void> {
        return this.enqueue(async () => {
            const { principal, token } = await this.openSession(input);
            const before = [this.state.current, this.state.resting];
            const rule = loginRule({ who: principal, remember: input.remember === true, restsOn: this.principalOf(this.state.resting) });
            const key = await this.hold(principal, token);
            await this.closePrepared(key);
            await this.connect(key);
            if (this.platform.loginWaitMs) await untilArrived(await this.database(key), 1, this.platform.loginWaitMs);
            const restsKey = principalKey(rule.restsOn);
            const resting = restsKey === key || this.state.sessions[restsKey]?.state === 'active' ? restsKey : await this.takeSharedSession();

            this.state.current = key;
            this.state.resting = resting;
            this.state.login = rule.idleMs === null ? null : { idleMs: rule.idleMs, since: this.platform.now().getTime() };
            this.state.marker = null;
            this.stopSending(key);
            await this.save();
            // The interface is given the new person before the last one's database is closed under it.
            await this.refresh();
            for (const left of Array.from(new Set(before))) if (left && left !== key && left !== resting) await this.leave(left);
            await this.sendWhileResting();
            await this.emptyOutdated();
            void this.endSessionsOwed();
        });
    }

    /**
     * Signs the current person out. The device goes back to whoever it rests on, whose database is still here, so
     * this works with no network. If it rests on nobody else, nobody is signed in.
     */
    signOut(): Promise<void> {
        return this.enqueue(() => this.endLogin(null));
    }

    /**
     * Signs the current person out to the shared view and picks who is checking off chores there, as one step, so that
     * nothing the next person does is taken for the last one's. Only where the device rests on the shared view.
     */
    handOver(memberId: string): Promise<void> {
        return this.enqueue(async () => {
            if (this.state.resting === principalKey(SHARED)) await this.endLogin(memberId);
        });
    }

    /**
     * Picks who is checking off chores, or with `null` nobody. Only the shared session has one: anyone else is
     * themselves. It is shown at once and kept afterward, so nothing the manager is in the middle of holds it up.
     */
    pick(memberId: string | null): void {
        if (this.state.current !== principalKey(SHARED)) return;
        this.state.marker = memberId ? { memberId, since: this.platform.now().getTime() } : null;
        this.show({});
        void this.enqueue(() => this.save());
    }

    /**
     * Another tab of this browser has changed who is signed in. The person belongs to the browser, not to a tab,
     * so this tab follows: it reads what the other tab stored and shows the same person.
     */
    reload(): Promise<void> {
        return this.enqueue(async () => {
            const stored = await this.platform.storage.get(STORAGE_KEY);
            if (!stored) return;
            let next: StoredState;
            try {
                next = { ...emptyState(this.config), ...(JSON.parse(stored) as StoredState) };
            } catch {
                return;
            }
            if (next.installationId !== this.state.installationId || next.dataGeneration !== this.state.dataGeneration) return;
            const previous = this.state;
            this.state = next;
            for (const key of Array.from(this.open.keys())) {
                const held = next.sessions[key];
                // Closed when it is no longer this tab's to show, to send from or to go back to, or when its session has
                // been replaced.
                const stillNeeded = held && (key === next.current || key === next.resting || held.state === 'draining') && held.token === previous.sessions[key]?.token;
                if (!stillNeeded) {
                    this.stopSending(key);
                    await this.closeDatabase(key);
                } else if (key !== next.current && held.state === 'active' && !this.sending.has(key)) {
                    await this.rest(key);
                }
            }
            if (next.current) this.stopSending(next.current);
            for (const [key, held] of Object.entries(next.sessions)) if (held.state === 'draining') this.sendInBackground(key);
            await this.refresh();
        });
    }

    /** The server can be reached again: tell it about the sessions this device finished with while it could not. */
    reconnected(): Promise<void> {
        const told = this.endSessionsOwed();
        return this.enqueue(async () => {
            if (await this.findSharedView()) this.show({});
        }).then(() => told);
    }

    /** Every change on this device that the server has not taken, whoever made it, for what the device reports. */
    countUnsent(): Promise<number> {
        return this.enqueue(async () => {
            const asleep = [...this.snapshot.waiting, ...this.snapshot.stranded].reduce((sum, { count }) => sum + count, 0);
            let awake = 0;
            for (const [key, db] of Array.from(this.open)) if (this.state.sessions[key]?.state !== 'waiting') awake += await pendingChanges(db);
            return asleep + awake;
        });
    }

    /** Throws away changes that were waiting for someone to sign in. A parent's decision, made after seeing them. */
    discardWaiting(principal: Principal): Promise<void> {
        return this.enqueue(async () => {
            const key = principalKey(principal);
            if (this.state.sessions[key]?.state !== 'waiting') return;
            await this.empty(key);
            delete this.state.sessions[key];
            await this.save();
            await this.refresh();
        });
    }

    /** Throws away changes that were made against data that has since been replaced, once they have been seen. */
    discardStranded(): Promise<void> {
        return this.enqueue(async () => {
            for (const { fileName } of this.state.stranded) {
                const db = this.platform.openDatabase(fileName);
                await db.init();
                await db.disconnectAndClear();
                await db.close();
            }
            this.state.stranded = [];
            await this.save();
            await this.refresh();
        });
    }

    /** Stops everything. The databases and the stored sessions stay as they are for the next start. */
    async stop(): Promise<void> {
        await this.enqueue(async () => {
            for (const stop of Array.from(this.sending.values())) stop();
            this.sending.clear();
            for (const key of Array.from(this.open.keys())) await this.closeDatabase(key);
        });
    }

    // ---- What follows runs one step at a time, in the order it was asked for ----

    private enqueue<Result>(step: () => Promise<Result>): Promise<Result> {
        const next = this.queue.then(step, step);
        this.queue = next.catch(() => undefined);
        return next;
    }

    private save(): Promise<void> {
        return this.platform.storage.set(STORAGE_KEY, JSON.stringify(this.state));
    }

    private principalOf(key: string | null): Principal | null {
        return (key && this.state.sessions[key]?.principal) || null;
    }

    /** Asks the server for a session: a family member's, or with none named the shared one. */
    private async openSession(input: { familyMemberId?: string | null; pin?: string | null }): Promise<{ principal: Principal; token: string }> {
        const response = await this.platform.request('/api/auth/sessions', { method: 'POST', body: { familyMemberId: input.familyMemberId ?? undefined, pin: input.pin ?? undefined } });
        const body = await response.json();
        if (response.status !== 200) throw new SignInError(String(body?.code ?? 'sign_in_failed'), String(body?.error ?? 'Could not sign in'), body?.retryAfterSeconds ?? null);
        const { principalType, familyMemberId } = body.session;
        return { principal: principalType === 'parent' ? { type: 'parent', familyMemberId } : { type: 'kid', familyMemberId: familyMemberId ?? null }, token: body.token };
    }

    /**
     * Holds a session the server has opened. An earlier one of the same person's may still be here: resting, draining,
     * or waiting with changes that could not be sent. The new one takes its place, and whatever their database holds
     * is now sent under it. A database kept from their last login has no session.
     */
    private async hold(principal: Principal, token: string): Promise<string> {
        const key = principalKey(principal);
        const earlier = this.state.sessions[key];
        const isInUse = earlier !== undefined && earlier.state !== 'kept';
        if (isInUse && earlier.token !== token) this.state.toEnd.push(earlier.token);
        this.stopSending(key);
        // Closed, so that it is opened again connected under the new session.
        if (isInUse) await this.closeDatabase(key);
        this.state.sessions[key] = { principal, token, state: 'active' };
        return key;
    }

    /** A shared session for the device to rest on, or `null` if the server cannot be asked for one now. */
    private async takeSharedSession(): Promise<string | null> {
        try {
            const { principal, token } = await this.openSession({});
            return await this.hold(principal, token);
        } catch {
            return null;
        }
    }

    /** A login that ends by itself needs somewhere to go back to. Answers whether one was found that was missing. */
    private async findSharedView(): Promise<boolean> {
        if (!this.state.current || this.state.resting) return false;
        this.state.resting = await this.takeSharedSession();
        if (!this.state.resting) return false;
        await this.save();
        return true;
    }

    /** Ends the login and goes back to whoever the device rests on, with someone picked if that is the shared view. */
    private async endLogin(next: string | null): Promise<void> {
        const leaving = this.state.current;
        if (!leaving) return;
        const back = this.state.resting !== leaving ? this.state.resting : null;
        this.state.current = back;
        if (!back) this.state.resting = null;
        this.state.login = null;
        this.state.marker = next && back === principalKey(SHARED) ? { memberId: next, since: this.platform.now().getTime() } : null;
        if (back) this.stopSending(back);
        await this.save();
        await this.refresh();
        await this.leave(leaving);
    }

    private async database(key: string): Promise<AbstractPowerSyncDatabase> {
        let db = this.open.get(key);
        if (!db) {
            db = this.platform.openDatabase(fileNameFor(this.state, key));
            await db.init();
            this.open.set(key, db);
        }
        return db;
    }

    private async closeDatabase(key: string): Promise<void> {
        const db = this.open.get(key);
        if (!db) return;
        this.open.delete(key);
        this.connected.delete(key);
        if (this.prepared === key) this.prepared = null;
        await db.close();
    }

    /** Closes what was opened for someone who then did not log in. */
    private async closePrepared(except: string): Promise<void> {
        const key = this.prepared;
        this.prepared = null;
        if (key && key !== except && (this.state.sessions[key]?.state ?? 'kept') === 'kept') await this.closeDatabase(key);
    }

    /** How many changes a database is still waiting to send: one for each mutation, however many rows it wrote. */
    private async pendingCount(key: string): Promise<number> {
        return pendingChanges(await this.database(key));
    }

    /** Starts a database syncing under its own person's session, if it isn't yet. */
    private async connect(key: string): Promise<void> {
        const held = this.state.sessions[key];
        if (!held) return;
        const db = await this.database(key);
        if (this.connected.has(key)) return;
        this.connected.add(key);
        const sessionToken = held.token;
        const connector = createConnector({
            dataGeneration: this.state.dataGeneration,
            fetchCredentials: async () => {
                const response = await this.platform.request('/api/sync/token', { sessionToken });
                if (response.status === 401) void this.sessionEnded(key, sessionToken);
                if (response.status !== 200) throw new Error(`No sync token (${response.status}).`);
                return { endpoint: this.platform.resolveUrl(this.config.powersyncUrl), token: (await response.json()).token };
            },
            upload: async (body: UploadBody) => {
                const response = await this.platform.request('/api/sync/upload', { method: 'POST', body, sessionToken });
                // Applied or refused, the server has answered for this transaction and it must not be sent again.
                if (response.status === 200) return;
                if (response.status === 401) void this.sessionEnded(key, sessionToken);
                throw new Error(`The upload was not taken (${response.status}).`);
            },
        });
        // Not waited for. Where a browser lets only one tab hold the connection, a second tab's turn does not come
        // until the first lets go, and the app must not wait on that to show what the shared database already holds.
        void this.platform.connect(db, connector).catch(() => undefined);
    }

    /**
     * Someone has stopped using a database. With nothing left to send its session is ended. With something left, the
     * session is narrowed to draining and the sending goes on in the background.
     */
    private async leave(key: string): Promise<void> {
        const held = this.state.sessions[key];
        if (!held || held.state === 'kept') return;
        if (held.state === 'waiting') {
            await this.closeDatabase(key);
            return;
        }
        if ((await this.pendingCount(key)) === 0) return this.keep(key);
        held.state = 'draining';
        await this.save();
        // Best effort: an active session can upload too, so nothing is lost if the server cannot be told yet.
        await this.platform.request('/api/auth/sessions/current?drain=1', { method: 'DELETE', sessionToken: held.token }).catch(() => undefined);
        this.sendInBackground(key);
    }

    /**
     * What whoever the device rests on has not sent goes on being sent while someone is logged in over them, so that
     * the one who logs in sees it. Once there is nothing left to send, their database only waits.
     */
    private async sendWhileResting(): Promise<void> {
        const { current, resting } = this.state;
        if (!resting || resting === current) return;
        if ((await this.pendingCount(resting)) === 0) await this.rest(resting);
        else this.sendInBackground(resting);
    }

    /**
     * Stops a database syncing and keeps it open. Opening one loads its worker, which a browser may not manage with no
     * network, and a login has to end all the same.
     */
    private async rest(key: string): Promise<void> {
        const db = await this.database(key);
        this.connected.delete(key);
        await db.disconnect();
    }

    /**
     * Keeps a database that is not shown sending until it has nothing left. The session of one its person has left is
     * then ended. The one the device rests on only stops syncing.
     */
    private sendInBackground(key: string): void {
        if (this.sending.has(key)) return;
        let stopped = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        this.sending.set(key, () => {
            stopped = true;
            if (timer) clearTimeout(timer);
        });
        const check = async () => {
            if (stopped) return;
            await this.enqueue(async () => {
                const held = this.state.sessions[key];
                if (stopped || !held || held.state === 'waiting') return;
                if ((await this.pendingCount(key)) > 0) return;
                this.stopSending(key);
                if (held.state === 'active') {
                    await this.rest(key);
                    return;
                }
                await this.keep(key);
                await this.refresh();
            });
            if (!stopped && this.sending.has(key)) timer = setTimeout(() => void check(), 500);
        };
        void this.enqueue(async () => {
            if (!stopped) await this.connect(key);
        }).then(check, check);
    }

    private stopSending(key: string): void {
        this.sending.get(key)?.();
        this.sending.delete(key);
    }

    /** Ends the session of a database with nothing left to send, and keeps what it holds for its person's next login. */
    private async keep(key: string): Promise<void> {
        const held = this.state.sessions[key];
        if (!held) return;
        await this.rest(key);
        await this.closeDatabase(key);
        this.state.toEnd.push(held.token);
        this.state.sessions[key] = { principal: held.principal, token: '', state: 'kept', keptSince: this.platform.now().getTime() };
        await this.save();
        void this.endSessionsOwed();
    }

    /**
     * Empties what is kept for someone who has not been back for a long time, or who is not who they were: no longer in
     * the family, or no longer a parent. The family is asked of the database on the screen, once it knows.
     */
    private async emptyOutdated(): Promise<void> {
        const kept = Object.entries(this.state.sessions).filter(([, { state }]) => state === 'kept');
        const { current } = this.state;
        if (kept.length === 0 || !current) return;
        const db = await this.database(current);
        const roles = hasArrived(db, 1) ? new Map((await db.getAll<{ id: string; role: string | null }>('SELECT id, role FROM family_members')).map(({ id, role }) => [id, role])) : null;
        const isTheSame = ({ familyMemberId, type }: Principal) => !roles || familyMemberId === null || (roles.has(familyMemberId) && (roles.get(familyMemberId) === 'parent') === (type === 'parent'));
        for (const [key, { principal, keptSince = 0 }] of kept) {
            if (key === this.prepared || (isTheSame(principal) && this.platform.now().getTime() - keptSince < KEPT_MS)) continue;
            await this.empty(key);
            delete this.state.sessions[key];
            await this.save();
        }
    }

    /** Takes everything out of a database and closes it. */
    private async empty(key: string): Promise<void> {
        const db = await this.database(key);
        await db.disconnectAndClear();
        await this.closeDatabase(key);
    }

    /** The server no longer accepts a session. What its database still holds waits for its person to sign in again. */
    private sessionEnded(key: string, token: string): Promise<void> {
        return this.enqueue(async () => {
            const held = this.state.sessions[key];
            if (!held || held.token !== token || held.state === 'waiting') return;
            this.stopSending(key);
            await this.rest(key);
            if ((await this.pendingCount(key)) > 0) {
                held.state = 'waiting';
            } else {
                await this.empty(key);
                delete this.state.sessions[key];
            }
            if (this.state.current === key) Object.assign(this.state, { current: null, login: null, marker: null });
            if (this.state.resting === key) this.state.resting = null;
            await this.closeDatabase(key);
            await this.save();
            await this.refresh();
        });
    }

    /**
     * Tells the server about sessions this device has finished with. Any it cannot reach are kept for next time. It is
     * done beside everything else, and nothing in the queue waits for it: a network that does not answer must not hold
     * up the next login.
     */
    private endSessionsOwed(): Promise<void> {
        this.ending ??= this.tellOfEnded().finally(() => {
            this.ending = null;
        });
        return this.ending;
    }

    private async tellOfEnded(): Promise<void> {
        const tried = new Set<string>();
        for (;;) {
            const token = this.state.toEnd.find((each) => !tried.has(each));
            if (token === undefined) return;
            tried.add(token);
            try {
                await this.platform.request('/api/auth/sessions/current', { method: 'DELETE', sessionToken: token });
            } catch {
                continue;
            }
            this.state.toEnd = this.state.toEnd.filter((each) => each !== token);
            await this.enqueue(() => this.save());
        }
    }

    /** Databases made under data that has since been replaced: emptied if they hold nothing unsent, kept aside if they do. */
    private async retire(old: StoredState): Promise<StrandedDatabase[]> {
        const stranded: StrandedDatabase[] = [...(old.stranded ?? [])];
        for (const [key, held] of Object.entries(old.sessions ?? {})) {
            const fileName = fileNameFor(old, key);
            const db = this.platform.openDatabase(fileName);
            await db.init();
            const count = await pendingChanges(db);
            if (count === 0) await db.disconnectAndClear();
            else stranded.push({ fileName, principal: held.principal, count });
            await db.close();
        }
        return stranded;
    }

    /** Works out what the interface should now be shown, and says so. */
    private async refresh(): Promise<void> {
        const key = this.state.current;
        const held = key ? this.state.sessions[key] : undefined;
        let device: Device | null = null;
        if (key && held && held.state === 'active') {
            const db = await this.database(key);
            await this.connect(key);
            device = this.snapshot.device?.db === db ? this.snapshot.device : {
                db,
                principal: held.principal,
                actor: () => held.principal.familyMemberId ?? this.state.marker?.memberId ?? null,
                createId: this.platform.createId,
                now: this.platform.now,
                sessionToken: held.token,
                request: (path, init) => this.platform.request(path, { ...init, sessionToken: held.token }),
            };
        }
        const waiting: WaitingChanges[] = [];
        for (const [waitingKey, session] of Object.entries(this.state.sessions)) {
            if (session.state !== 'waiting') continue;
            waiting.push({ principal: session.principal, count: await this.pendingCount(waitingKey) });
            await this.closeDatabase(waitingKey);
        }
        this.show({ device, waiting, stranded: this.state.stranded.map(({ principal, count }) => ({ principal, count })) });
    }

    /** Tells the interface what is so now. What it takes a database to find out is given; the rest is in the state. */
    private show(found: Partial<Pick<SessionSnapshot, 'device' | 'waiting' | 'stranded'>>): void {
        const { current, resting, login, marker } = this.state;
        const next = { ...this.snapshot, ...found };
        const shared = next.device !== null && next.device.principal.familyMemberId === null;
        this.snapshot = {
            ...next,
            steppedIn: next.device !== null && resting !== null && resting !== current,
            restsOn: this.principalOf(resting),
            marker: shared ? marker?.memberId ?? null : null,
            ends: !shared ? login : marker && { idleMs: MARKER_IDLE_MS, since: marker.since },
        };
        for (const listener of Array.from(this.listeners)) listener();
    }
}
