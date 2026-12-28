'use client';

import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCurrentMember } from '@/components/sync/session';
import { cn } from '@/lib/utils';
import { setWayBack, showThing, useWayBack } from './store';

/** Back to where someone came from to see a thing: "Back to Eli". It stays until they go on to another page. */
export function WayBackButton({ className }: { className?: string }) {
    const router = useRouter();
    const pathname = usePathname();
    const memberId = useCurrentMember()?.id ?? null;
    const wayBack = useWayBack();
    if (!wayBack || wayBack.on !== pathname || wayBack.memberId !== memberId) return null;
    return (
        <button
            type="button"
            onClick={() => {
                setWayBack(null);
                if (wayBack.reopens) showThing(wayBack.reopens, { toDiscuss: true, on: new URL(wayBack.href, window.location.href).pathname });
                router.push(wayBack.href);
            }}
            className={cn(
                'flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full bg-[#1B1B1B] py-2.5 pl-3.5 pr-4 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10 outline-none hover:bg-[#333333] focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-2',
                className
            )}
        >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">Back to {wayBack.name}</span>
        </button>
    );
}

/** The way back at the foot of every page but Messages, which has a place of its own for it. */
export function WayBack() {
    const pathname = usePathname();
    const wayBack = useWayBack();
    useEffect(() => {
        if (wayBack && wayBack.on !== pathname) setWayBack(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- As the page changes, and not as the way back is set, which is just before.
    }, [pathname]);
    if (pathname === '/messages') return null;
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center">
            <WayBackButton className="pointer-events-auto" />
        </div>
    );
}
