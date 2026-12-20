'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, House, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSession } from '../session';
import { setRememberedOnThisBrowser } from './sign-in-timing';

const endpoint = '/api/sync/first-parent';
type Status = 'checking' | 'open' | 'initialized' | 'recovery' | 'frozen' | 'offline' | 'unavailable';

// An empty local roster can just mean that the first sync hasn't finished. Only the server may offer setup.
export function FirstParentSetup({ hasParent, children }: { hasParent: boolean; children: ReactNode }) {
    const { manager } = useSession();
    const router = useRouter();
    const [status, setStatus] = useState<Status>('checking');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [online, setOnline] = useState(() => navigator.onLine);

    useEffect(() => {
        if (hasParent) return;
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, [hasParent]);

    useEffect(() => {
        if (hasParent || !online) return;
        const controller = new AbortController();
        async function check() {
            try {
                const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
                const body = response.ok ? await response.json() : null;
                if (!controller.signal.aborted) setStatus(body?.status ?? 'unavailable');
            } catch {
                if (!controller.signal.aborted) setStatus('offline');
            }
        }
        void check();
        return () => controller.abort();
    }, [hasParent, online]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving || !online) return;
        const form = new FormData(event.currentTarget);
        const pin = String(form.get('pin'));
        if (pin !== form.get('confirm')) {
            setError('The PINs don’t match. Enter the same PIN twice.');
            return;
        }
        setSaving(true);
        setError('');
        let created = false;
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: form.get('name'), code: form.get('code'), pin }),
            });
            const result = await response.json();
            if (!response.ok) {
                if (response.status === 409) setStatus(result.code);
                setError(result.error || 'Could not create the parent. Please try again.');
                return;
            }
            created = true;
            await manager.signIn({ familyMemberId: result.familyMemberId, pin });
            setRememberedOnThisBrowser(false);
            // Stay in the page. Unloading it while the new parent's database is still being written left that
            // database unable to open again in WebKit, after a later reload and sign-out.
            router.replace('/settings');
        } catch {
            setError(created ? 'Your profile is ready. Reload and sign in with your PIN.' : 'Connection interrupted. Reload to check whether your profile was saved.');
        } finally {
            setSaving(false);
        }
    }

    if (!saving && (hasParent || status === 'initialized')) return <>{children}</>;
    if (status === 'recovery') {
        return (
            <>
                <p role="alert" className="bg-amber-50 p-4 text-center text-sm text-amber-950">
                    This household has no parent profile. Ask the server owner to restore parent access from a backup.
                </p>
                {children}
            </>
        );
    }
    if (status !== 'open') {
        const checking = online && status === 'checking';
        return (
            <main className="grid h-full place-content-center justify-items-center gap-4 p-6 text-center">
                <p role="status">
                    {checking ? 'Checking your household…' : !online || status === 'offline' ? 'Connect to the server to check your household.'
                        : status === 'frozen' ? 'Changes are paused. Try again when the server allows changes.' : 'Could not check your household.'}
                </p>
                {checking ? <Loader2 className="size-5 animate-spin" /> : <Button onClick={() => window.location.reload()}>Retry</Button>}
            </main>
        );
    }

    return (
        <main className="h-full overflow-y-auto bg-muted/40 px-4 py-6 sm:py-12">
            <section className="mx-auto max-w-md rounded-2xl border bg-card p-6 text-card-foreground shadow-sm sm:p-8">
                <div className="mb-6 flex items-center gap-2 text-sm font-semibold">
                    <span className="rounded-xl bg-teal-700 p-2 text-white"><House className="size-5" aria-hidden /></span>
                    Family Organizer
                </div>
                <h1 className="text-2xl font-semibold tracking-tight">Create first parent</h1>
                <p className="mt-2 text-sm text-muted-foreground">Set up your profile to add family members and start assigning chores.</p>
                <form className="mt-6 space-y-5" onSubmit={submit}>
                    <div className="space-y-2">
                        <Label htmlFor="setup-name">Your name</Label>
                        <Input id="setup-name" name="name" autoComplete="given-name" maxLength={100} required />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="setup-code">One-time setup code</Label>
                        <Input id="setup-code" name="code" type="password" autoComplete="off" aria-describedby="code-help" required />
                        <p id="code-help" className="text-xs leading-relaxed text-muted-foreground">
                            Use the code from the server owner. Your device activation key is separate.
                        </p>
                        <details className="text-xs text-muted-foreground">
                            <summary className="cursor-pointer font-medium text-foreground">How do I get a code?</summary>
                            <p className="my-2">On the server, run this in the project directory. The code expires in 30 minutes.</p>
                            <code className="block break-words rounded-lg bg-muted p-3">docker compose exec family-organizer node scripts/powersync/first-parent-code.mjs</code>
                        </details>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        {['pin', 'confirm'].map((field) => (
                            <div key={field} className="space-y-2">
                                <Label htmlFor={field}>{field === 'pin' ? 'Parent PIN' : 'Confirm PIN'}</Label>
                                <Input id={field} name={field} type="password" inputMode="numeric" autoComplete="new-password"
                                    pattern="[0-9]{4,6}" maxLength={6} required aria-describedby="pin-help" />
                            </div>
                        ))}
                    </div>
                    <p id="pin-help" className="flex gap-2 text-xs text-muted-foreground">
                        <ShieldCheck className="size-4 shrink-0" aria-hidden /> Use 4 to 6 digits. You’ll need this PIN to sign in.
                    </p>
                    {(!online || error) && <p role="alert" className="text-sm text-destructive">{online ? error : 'Connect to the server to finish setup.'}</p>}
                    <Button type="submit" disabled={!online || saving} className="w-full gap-2">
                        {saving ? <>Creating profile… <Loader2 className="size-4 animate-spin" /></> : <>Create parent and continue <ArrowRight className="size-4" /></>}
                    </Button>
                </form>
            </section>
        </main>
    );
}
