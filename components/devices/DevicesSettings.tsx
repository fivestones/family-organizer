'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Laptop, Pencil, ShieldCheck, Smartphone, Tablet, Trash2, X } from 'lucide-react';
import { CLIENT_BUILD, type DeviceList, type ListedDevice } from '@family-organizer/data/session/check-in';
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { momentDayName } from '@/lib/data';
import { cn } from '@/lib/utils';

// Every phone, tablet and browser the household has let in: what each is called, when it was last seen, whether it has
// sent everything, and a way to shut one out. The settings page of the app on either backend shows it, and gives it
// what differs between them: how a parent's request is made, and the family's names.

const A_MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_MS = 60_000;

export interface DevicesSettingsProps {
    /** The headers that say a parent is asking. */
    headers: () => Record<string, string>;
    nameOf: (familyMemberId: string) => string | undefined;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function ago(moment: string, now: number): string {
    const minutes = Math.round((now - new Date(moment).getTime()) / 60_000);
    if (minutes < 2) return 'just now';
    const [value, unit] = minutes < 60 ? [minutes, 'minute' as const] : minutes < 36 * 60 ? [Math.round(minutes / 60), 'hour' as const] : [Math.round(minutes / 1440), 'day' as const];
    return new Intl.RelativeTimeFormat('en-US').format(-value, unit);
}

const titleOf = (device: ListedDevice) => device.name ?? device.describedAs ?? (device.kind === 'phone' ? 'A phone' : 'A browser');

/** What a parent should know about a device, and whether there is anything to do about it. */
export function conditionOf(device: ListedDevice, now: number): { label: string; detail: string | null; good: boolean } {
    if (device.unsentCount > 0) {
        return { label: `${plural(device.unsentCount, 'change')} not sent`, detail: device.oldestUnsentAt ? `The oldest is from ${ago(device.oldestUnsentAt, now)}. Open the app there while it is online.` : 'Open the app there while it is online.', good: false };
    }
    if (!device.reportedAt || (device.build ?? 0) < CLIENT_BUILD) {
        return { label: 'Needs an update', detail: device.kind === 'phone' ? 'Install the new version of the app on it.' : 'Open the app there and reload the page.', good: false };
    }
    return { label: 'Up to date', detail: null, good: true };
}

function DeviceIcon({ device }: { device: ListedDevice }) {
    const Icon = /iPad|tablet/i.test(device.describedAs ?? '') ? Tablet : device.kind === 'phone' || /phone/i.test(device.describedAs ?? '') ? Smartphone : Laptop;
    return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon className="h-5 w-5" aria-hidden />
        </span>
    );
}

function DeviceRow({ device, now, nameOf, busy, onRename, onRemove }: {
    device: ListedDevice; now: number; nameOf: DevicesSettingsProps['nameOf']; busy: boolean;
    onRename: (name: string) => Promise<boolean>; onRemove: () => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const condition = conditionOf(device, now);
    const person = device.familyMemberId ? nameOf(device.familyMemberId) : undefined;
    const title = titleOf(device);
    const facts = [device.name ? device.describedAs : null, device.isThisOne ? 'In use now' : `Seen ${ago(device.lastSeenAt, now)}`, person ? `${person} logged in` : null].filter(Boolean);

    return (
        <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" data-testid="device">
            <DeviceIcon device={device} />
            <div className="min-w-0 flex-1 space-y-1">
                {draft === null ? (
                    <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 break-words font-medium leading-tight">{title}</span>
                        {device.isThisOne ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-700">This device</span> : null}
                        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', condition.good ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800')}>{condition.label}</span>
                    </div>
                ) : (
                    <form
                        className="flex max-w-md items-center gap-1"
                        onSubmit={async (event) => {
                            event.preventDefault();
                            if (await onRename(draft)) setDraft(null);
                        }}
                    >
                        <Input
                            autoFocus
                            aria-label={`Name for ${title}`}
                            className="h-8"
                            maxLength={60}
                            placeholder={device.describedAs ?? 'Kitchen iPad'}
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
                        />
                        <Button type="submit" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Save the name" disabled={busy}>
                            <Check className="h-4 w-4" aria-hidden />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Keep the old name" onClick={() => setDraft(null)}>
                            <X className="h-4 w-4" aria-hidden />
                        </Button>
                    </form>
                )}
                <p className="text-sm text-muted-foreground">{facts.join(' · ')}</p>
                {condition.detail ? <p className="text-sm text-amber-700 dark:text-amber-500">{condition.detail}</p> : null}
            </div>
            {draft === null ? (
                <div className="flex shrink-0 items-center">
                    <Button size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground" aria-label={`Rename ${title}`} onClick={() => setDraft(device.name ?? '')}>
                        <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                    {device.isThisOne ? null : (
                        <Button size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground hover:text-destructive" aria-label={`Remove ${title}`} onClick={onRemove}>
                            <Trash2 className="h-4 w-4" aria-hidden />
                        </Button>
                    )}
                </div>
            ) : null}
        </li>
    );
}

type Asking = { about: 'device'; device: ListedDevice } | { about: 'others' };

export function DevicesSettings({ headers, nameOf }: DevicesSettingsProps) {
    const { toast } = useToast();
    const [list, setList] = useState<DeviceList | null>(null);
    // A deployment that keeps no list has nothing to show here. Until the server has said, neither is known.
    const [state, setState] = useState<'loading' | 'ready' | 'none' | 'failed'>('loading');
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState<Asking | null>(null);
    const [showOld, setShowOld] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    const headersNow = useRef(headers);
    headersNow.current = headers;

    const ask = useCallback(async (path: string, init: { method?: string; body?: unknown } = {}) => {
        const response = await fetch(`/api/devices${path}`, {
            method: init.method ?? 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: { ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headersNow.current() },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
        const answer = await response.json().catch(() => ({}));
        if (response.ok) return answer as DeviceList;
        throw Object.assign(new Error(answer.error || 'The server did not answer.'), { code: answer.code });
    }, []);

    const load = useCallback(async () => {
        try {
            setList(await ask(''));
            setState('ready');
            setNow(Date.now());
        } catch (error) {
            // What is on screen stays there: the next minute may go better.
            setState((before) => (before === 'ready' ? before : (error as { code?: string }).code === 'postgres_not_configured' ? 'none' : 'failed'));
        }
    }, [ask]);

    useEffect(() => {
        void load();
        const timer = window.setInterval(() => document.visibilityState === 'visible' && void load(), REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [load]);

    /** Makes a change, shows the list as it then is, and says so if it did not work. */
    const change = async (path: string, init: { method: string; body?: unknown }, done?: string): Promise<boolean> => {
        setBusy(true);
        try {
            setList(await ask(path, init));
            setNow(Date.now());
            if (done) toast({ title: done });
            return true;
        } catch (error) {
            toast({ title: 'That did not work', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
            return false;
        } finally {
            setBusy(false);
        }
    };

    const [recent, old] = useMemo(() => {
        const devices = [...(list?.devices ?? [])].sort((a, b) => Number(b.isThisOne) - Number(a.isThisOne));
        const isRecent = (device: ListedDevice) => device.isThisOne || now - new Date(device.lastSeenAt).getTime() < A_MONTH_MS;
        return [devices.filter(isRecent), devices.filter((device) => !isRecent(device))];
    }, [list, now]);

    if (state === 'none') return null;

    const row = (device: ListedDevice) => (
        <DeviceRow
            key={device.id}
            device={device}
            now={now}
            nameOf={nameOf}
            busy={busy}
            onRename={(name) => change(`/${device.id}`, { method: 'PUT', body: { name } })}
            onRemove={() => setAsking({ about: 'device', device })}
        />
    );
    const waiting = recent.filter((device) => !conditionOf(device, now).good).length;
    const about = asking?.about === 'device' ? asking.device : null;

    return (
        <Card data-testid="devices-settings">
            <CardHeader>
                <CardTitle>Devices</CardTitle>
                <CardDescription>
                    Every phone, tablet and browser that can open Family Organizer.
                    {state === 'ready' && recent.length > 0 ? ` ${waiting === 0 ? 'All of them are up to date.' : `${waiting === 1 ? 'One needs' : `${waiting} need`} a look.`}` : ''}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {state === 'loading' ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
                {state === 'failed' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">The list of devices could not be loaded.</p>
                        <Button variant="outline" size="sm" onClick={() => void load()}>
                            Try again
                        </Button>
                    </div>
                ) : null}
                {state === 'ready' && recent.length === 0 ? <p className="text-sm text-muted-foreground">No device has checked in yet. Each does the next time it opens the app.</p> : null}
                {recent.length ? <ul className="divide-y">{recent.map(row)}</ul> : null}

                {old.length ? (
                    <div className="border-t pt-3">
                        <button type="button" className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground" aria-expanded={showOld} onClick={() => setShowOld((shown) => !shown)}>
                            <ChevronDown className={cn('h-4 w-4 transition-transform', showOld ? '' : '-rotate-90')} aria-hidden />
                            Not seen in a month ({old.length})
                        </button>
                        {showOld ? <ul className="mt-3 divide-y">{old.map(row)}</ul> : null}
                    </div>
                ) : null}

                {list?.sharedAccessUntil ? (
                    <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid="shared-access">
                        <p className="text-sm text-muted-foreground">
                            A device that was let in before this list existed can still come in, and joins the list when it does. That ends on {momentDayName(list.sharedAccessUntil, 'full')}.
                        </p>
                        <Button variant="outline" size="sm" className="shrink-0" disabled={busy} onClick={() => setAsking({ about: 'others' })}>
                            <ShieldCheck className="mr-2 h-4 w-4" aria-hidden />
                            End it now
                        </Button>
                    </div>
                ) : null}
            </CardContent>

            <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{about ? `Remove ${titleOf(about)}?` : 'Let in only the devices on this list?'}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {about
                                ? `It is shut out right away, and needs the activation key to come back.${about.unsentCount > 0 ? ` The ${plural(about.unsentCount, 'change')} it has not sent will be lost.` : ''}`
                                : 'Any other device needs the activation key the next time it is opened, and what it has not sent will be lost. Open the app once on each device you use before you do this.'}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className={about ? buttonVariants({ variant: 'destructive' }) : undefined}
                            onClick={() => void (about ? change(`/${about.id}`, { method: 'DELETE' }, `${titleOf(about)} was removed`) : change('/shared-access', { method: 'DELETE' }, 'Only the devices on the list are let in now'))}
                        >
                            {about ? 'Remove' : 'Only these devices'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
