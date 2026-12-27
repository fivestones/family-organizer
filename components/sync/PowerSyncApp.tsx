'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CloudOff } from 'lucide-react';
import Link from 'next/link';
import { bindDevice } from '@family-organizer/data/powersync';
import { CLIENT_BUILD } from '@family-organizer/data/session/check-in';
import { SessionManager, type SessionSnapshot } from '@family-organizer/data/session/manager';
import { SESSION_TOKEN_HEADER, type InstallationConfig } from '@family-organizer/data/session/platform';
import { InstallationWatch } from '@family-organizer/data/session/watch';
import { MainNav } from '@/components/MainNav';
import { useFamilyDay } from './useFamilyDay';
import { AppNotice } from '@/components/devices/AppNotice';
import { LeftoverChanges } from '@/components/devices/LeftoverChanges';
import DebugTimeWidget from '@/components/debug/DebugTimeWidget';
import { PwaServiceWorkerRegistration } from '@/components/PwaServiceWorkerRegistration';
import { ThemedHeader, ThemedMain } from '@/components/ThemedAppShell';
import { Button } from '@/components/ui/button';
import { Toaster } from './Toaster';
import { dayName, isRunAbandoned, principalKey, useFamilyMembers, useRunningStep, useSetting, type Principal } from '@/lib/data';
import { sendReport } from '@/lib/check-in-client';
import { DashboardThemeProvider, useActiveDashboardTheme } from '@/lib/freeform-dashboard/DashboardThemeContext';
import { createWebPlatform, missingBrowserFeatures, type StorageMode } from '@/lib/powersync/web-platform';
import { cn } from '@/lib/utils';
import DashboardRouteViewPill from '@/components/dashboard/DashboardRouteViewPill';
import CalendarHeaderControls from './calendar/CalendarHeaderControls';
import DashboardEditButton from './freeform-dashboard/DashboardEditButton';
import { MessageNotificationBridge } from './messages/MessageNotificationBridge';
import { OutboxProvider } from './messages/outbox';
import { CheckingOffProvider } from './auth/CheckingOff';
import { FirstParentSetup } from './auth/FirstParentSetup';
import { useIdle } from './auth/useIdle';
import { UserMenu } from './auth/UserMenu';
import { DeclinedProvider } from './declined';
import { WithdrawalsNotice } from './money/Withdrawals';
import { NepaliDatesNotice } from './NepaliDates';
import { RefusalList } from './RefusalList';
import { SessionProvider } from './session';
import { SyncBadge } from './SyncBadge';
import { useOfflineStart } from './useOfflineStart';
import { Waiting } from './Waiting';

// The frame of the app on PowerSync: it starts the session manager, signs this device in, points the data layer at
// the signed-in person's local database, and draws the header every page shares. A page is what it is given to
// show (docs/powersync-migration.md, "How the app gets there").

type Started =
    | { phase: 'ready'; manager: SessionManager; storageMode: StorageMode; watch: InstallationWatch }
    | { phase: 'unsupported'; missing: string[] }
    | { phase: 'elsewhere' }
    | { phase: 'failed'; message: string };

const CONFIG_KEY = 'family-organizer.client-config';

type PowerSyncConfig = InstallationConfig & { backend: 'powersync' };
type ClientConfig = PowerSyncConfig | { backend: 'instant' };
/** `isOld` once the server is known to say something else by now. */
type KeptConfig = ClientConfig & { isOld?: true };

const runsOnPowerSync = (config: ClientConfig | null): config is PowerSyncConfig => config?.backend === 'powersync' && 'installationId' in config;
/** What about a deployment decides which database is opened, and where it syncs. */
const whichData = (config: ClientConfig | null) => (runsOnPowerSync(config) ? [config.installationId, config.dataGeneration, config.powersyncUrl].join(' ') : String(config?.backend));

function keptConfig(): KeptConfig | null {
    try {
        const kept = window.localStorage.getItem(CONFIG_KEY);
        return kept ? JSON.parse(kept) : null;
    } catch {
        return null;
    }
}

function keep(config: KeptConfig): void {
    try {
        window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    } catch {
        // A browser that keeps nothing asks every time.
    }
}

/** Asks the server what this deployment runs on, and keeps the answer. `null` when there is none to be had. */
async function askForConfig(): Promise<ClientConfig | null> {
    try {
        const response = await fetch('/api/client-config', { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) return null;
        const config: ClientConfig = await response.json();
        keep(config);
        return config;
    } catch {
        return null;
    }
}

/**
 * What this deployment runs on. The app starts from what the server said last time, so that opening it waits for no
 * network, and the server is asked again meanwhile. An answer that means other data opens the page again, on that.
 */
async function loadConfig(): Promise<ClientConfig | null> {
    const kept = keptConfig();
    if (!runsOnPowerSync(kept) || kept.isOld) return (await askForConfig()) ?? kept;
    void askForConfig().then((said) => {
        // Only if it was kept, or the page would open on the old answer again, and again.
        if (said && whichData(said) !== whichData(kept) && whichData(keptConfig()) === whichData(said)) window.location.reload();
    });
    return kept;
}

// Whether someone had asked to be remembered on this browser, from before the session manager kept that itself. Read
// once, as it takes over, and then gone.
const REMEMBERED_BEFORE_KEY = 'family_organizer_remember_me';
function rememberedBefore(): boolean {
    try {
        return window.localStorage.getItem(REMEMBERED_BEFORE_KEY) === 'true';
    } catch {
        return false;
    }
}
function forgetRememberedBefore(): void {
    try {
        window.localStorage.removeItem(REMEMBERED_BEFORE_KEY);
    } catch {
        // A browser that keeps nothing has nothing to forget.
    }
}

// Started once for the page, not once per render: React runs an effect twice in development, and a database must
// not be opened twice.
let starting: Promise<Started> | null = null;
function start(): Promise<Started> {
    starting ??= (async (): Promise<Started> => {
        try {
            const missing = missingBrowserFeatures();
            if (missing.length) return { phase: 'unsupported', missing };
            const config = await loadConfig();
            if (!config) return { phase: 'failed', message: 'This device is offline and has not been set up yet. Connect it once to get started.' };
            if (!runsOnPowerSync(config)) return { phase: 'elsewhere' };
            const web = await createWebPlatform();
            const manager = await SessionManager.start(web.platform, config, { remembered: rememberedBefore() });
            forgetRememberedBefore();
            web.onOtherTabChanged(() => void manager.reload());
            window.addEventListener('online', () => void manager.reconnected());
            return { phase: 'ready', manager, storageMode: web.storageMode, watch: watchFor(manager, config) };
        } catch (error) {
            return { phase: 'failed', message: error instanceof Error ? error.message : 'The app could not start.' };
        }
    })();
    return starting;
}

/** Tells the server what this device has not sent, for whoever is logged in, and hears what it says of itself. */
function watchFor(manager: SessionManager, config: InstallationConfig): InstallationWatch {
    // A queued change carries no time of its own. This is when the page first saw that there were any.
    let unsentSince: string | null = null;
    const watch = new InstallationWatch({
        running: { build: CLIENT_BUILD, backend: 'powersync', dataGeneration: config.dataGeneration },
        report: async () => {
            const unsentCount = await manager.countUnsent();
            unsentSince = unsentCount === 0 ? null : unsentSince ?? new Date().toISOString();
            return { familyMemberId: manager.getSnapshot().device?.principal.familyMemberId ?? null, unsentCount, oldestUnsentAt: unsentSince };
        },
        send: (report) => {
            const token = manager.getSnapshot().device?.sessionToken;
            return sendReport(report, token ? { [SESSION_TOKEN_HEADER]: token } : {});
        },
    });
    // The page is about to start again, on what the server says now. It asks for that first, or it would open on the old
    // data and then start once more.
    watch.subscribe(() => {
        if (watch.getState().verdict === 'restart') keep({ ...config, backend: 'powersync', isOld: true });
    });
    return watch;
}

function Notice({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'warning' }) {
    return (
        <div className={cn('rounded-xl border px-4 py-3 text-sm', tone === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-950' : 'bg-card text-card-foreground')}>{children}</div>
    );
}

function Centered({ children }: { children: React.ReactNode }) {
    return <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

/**
 * What the device has to say about itself: above whichever page is open and apart from it, so that it stays in sight
 * wherever the page is scrolled to. It takes no room when there is nothing.
 */
function DeviceNotices({ children }: { children: React.ReactNode }) {
    const { activeTheme } = useActiveDashboardTheme();
    return (
        <div className={cn('max-h-[45%] shrink-0 overflow-y-auto overscroll-y-contain', activeTheme && `fd-${activeTheme}`)} style={activeTheme ? { backgroundColor: 'var(--fd-canvas)' } : undefined}>
            <div className="mx-auto w-full max-w-3xl space-y-3 px-4 empty:hidden sm:px-6 [&:not(:empty)]:py-3" data-testid="device-notices">
                {children}
            </div>
        </div>
    );
}

const personName = (principal: Principal, names: ReadonlyMap<string, string>) => (principal.familyMemberId ? names.get(principal.familyMemberId) ?? 'someone' : 'the shared sign-in');

function SignedIn({ manager, snapshot, storageMode, children }: { manager: SessionManager; snapshot: SessionSnapshot; storageMode: StorageMode; children: React.ReactNode }) {
    const device = snapshot.device!;
    const { principal } = device;
    // This frame is client-only. Include the date on the first layout so that mounting it does not
    // change the navigation slot during the first ResizeObserver delivery in WebKit.
    const { today } = useFamilyDay();
    const { data: members } = useFamilyMembers();
    const names = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);

    // A login ends by itself on a device that isn't the person's own, and so does a pick of who is checking off chores.
    // Someone in the middle of their countdown keeps either, however long a step takes. A parent's login doesn't wait.
    const { data: countdown } = useSetting('countdown');
    const inCountdown = principal.type === 'parent' ? null : principal.familyMemberId ?? snapshot.marker;
    const running = useRunningStep(inCountdown, today);
    useIdle(snapshot.ends, {
        held: () => {
            if (inCountdown === null) return false;
            if (running.isLoading || (running.data && running.data.run.familyMemberId !== inCountdown)) return true;
            return running.data !== null && !isRunAbandoned(running.data, countdown, Date.now());
        },
        blocksTouch: principal.familyMemberId !== null,
        end: () => (principal.familyMemberId ? void manager.signOut() : manager.pick(null)),
    });

    const notices = (
        <>
            {storageMode === 'memory' ? (
                <Notice tone="warning">This browser will not let the app keep anything. It works while you are online, and forgets everything when you close it.</Notice>
            ) : null}
            {snapshot.waiting.map((waiting) => (
                <Notice key={principalKey(waiting.principal)} tone="warning">
                    <div className="flex flex-wrap items-center justify-between gap-2" data-testid="waiting-changes">
                        <p>
                            {waiting.count === 1 ? '1 change' : `${waiting.count} changes`} by {personName(waiting.principal, names)} {waiting.count === 1 ? 'is' : 'are'} waiting for them to sign in on this device again.
                        </p>
                        {principal.type === 'parent' ? (
                            <Button variant="outline" size="sm" onClick={() => void manager.discardWaiting(waiting.principal)}>
                                Discard
                            </Button>
                        ) : null}
                    </div>
                </Notice>
            ))}
            {snapshot.stranded.length ? (
                <Notice tone="warning">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p>
                            {snapshot.stranded.reduce((sum, stranded) => sum + stranded.count, 0)} changes made on this device before the family’s data was replaced could not be sent. They will need to be made again.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => void manager.discardStranded()}>
                            Got it
                        </Button>
                    </div>
                </Notice>
            ) : null}
            <NepaliDatesNotice />
            <WithdrawalsNotice />
            <LeftoverChanges onInstant={false} nameOf={(id) => names.get(id)} />
            <RefusalList />
        </>
    );

    const app = (
        <DashboardThemeProvider>
            <div className="flex h-full flex-col">
                <ThemedHeader>
                    <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
                        <Link href="/" className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight transition-opacity hover:opacity-80 sm:text-xl">
                            Family Organizer
                        </Link>
                        {/* Constrain the invisible navigation measurement strip to its slot on narrow screens. */}
                        <MainNav className="h-9 min-w-0 flex-1 [contain:size] [&>div[aria-hidden=true]]:max-w-full [&>div[aria-hidden=true]]:overflow-hidden" />
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                        <CalendarHeaderControls />
                        <DashboardRouteViewPill />
                        <DashboardEditButton />
                        <SyncBadge db={device.db} />
                        <time dateTime={today} className="mr-4 hidden text-sm font-medium sm:inline-block">
                            {dayName(today, 'full', { today })}
                        </time>
                        <UserMenu />
                    </div>
                </ThemedHeader>
                <DeviceNotices>{notices}</DeviceNotices>
                <ThemedMain>{children}</ThemedMain>
            </div>
            <MessageNotificationBridge />
        </DashboardThemeProvider>
    );

    return (
        <SessionProvider manager={manager} snapshot={snapshot}>
            <CheckingOffProvider>
                <OutboxProvider>
                    <DeclinedProvider>
                        {principal.familyMemberId ? app : (
                            <FirstParentSetup hasParent={members.some((member) => member.role === 'parent')}>{app}</FirstParentSetup>
                        )}
                    </DeclinedProvider>
                </OutboxProvider>
            </CheckingOffProvider>
        </SessionProvider>
    );
}

function Ready({ manager, storageMode, children }: { manager: SessionManager; storageMode: StorageMode; children: React.ReactNode }) {
    const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
    const [problem, setProblem] = useState<string | null>(null);
    const device = snapshot.device;

    // With nobody signed in, a device takes the shared sign-in any activated device may have, which is what it
    // needs to be sent the family's roster and offer the list of people.
    useEffect(() => {
        if (device) return undefined;
        let cancelled = false;
        const attempt = () =>
            manager.signIn().then(
                () => !cancelled && setProblem(null),
                () => !cancelled && setProblem('This device is offline and nobody is signed in. It will carry on when it is back online.')
            );
        void attempt();
        window.addEventListener('online', attempt);
        return () => {
            cancelled = true;
            window.removeEventListener('online', attempt);
        };
    }, [manager, device]);

    // The data layer is pointed at this person's database before anything below reads from it, and everything
    // below is mounted afresh when the person changes.
    const personKey = useMemo(() => {
        if (!device) return null;
        bindDevice(device);
        return principalKey(device.principal);
    }, [device]);

    if (!device || !personKey) {
        if (!problem) return <Waiting>Signing in…</Waiting>;
        return (
            <Centered>
                <CloudOff className="h-6 w-6" aria-hidden />
                <p>{problem}</p>
            </Centered>
        );
    }
    return (
        <SignedIn key={personKey} manager={manager} snapshot={snapshot} storageMode={storageMode}>
            {children}
        </SignedIn>
    );
}

export default function PowerSyncApp({ children }: { children: React.ReactNode }) {
    const [started, setStarted] = useState<Started | null>(null);
    const startsOffline = useOfflineStart();
    useEffect(() => {
        let cancelled = false;
        void start().then((result) => !cancelled && setStarted(result));
        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <div className="h-full bg-background text-foreground" data-testid="powersync-app" data-phase={started?.phase ?? 'starting'} data-starts-offline={startsOffline}>
            {!started ? (
                <Waiting>Starting…</Waiting>
            ) : started.phase === 'ready' ? (
                <div className="flex h-full flex-col">
                    <AppNotice watch={started.watch} />
                    <div className="min-h-0 flex-1">
                        <Ready manager={started.manager} storageMode={started.storageMode}>
                            {children}
                        </Ready>
                    </div>
                </div>
            ) : started.phase === 'unsupported' ? (
                <Centered>
                    <p className="text-base font-medium text-foreground">This browser cannot run Family Organizer.</p>
                    <p>It is missing: {started.missing.join(', ')}. A current version of Safari, Firefox or Chrome has all of them.</p>
                </Centered>
            ) : started.phase === 'elsewhere' ? (
                <Centered>
                    <p>This copy of Family Organizer is not running on PowerSync.</p>
                    <a className="font-medium text-sky-700 hover:underline" href="/">
                        Go to the app
                    </a>
                </Centered>
            ) : (
                <Centered>
                    <CloudOff className="h-6 w-6" aria-hidden />
                    <p>{started.message}</p>
                    <Button variant="outline" onClick={() => window.location.reload()}>
                        Try again
                    </Button>
                </Centered>
            )}
            <Toaster />
            <DebugTimeWidget />
            <PwaServiceWorkerRegistration />
        </div>
    );
}
