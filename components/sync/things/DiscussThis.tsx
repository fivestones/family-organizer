'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { MessageCircle } from 'lucide-react';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { useCurrentMember } from '@/components/sync/session';
import { Button } from '@/components/ui/button';
import { useDiscussedCounts, type Pointer } from '@/lib/data';
import { cn } from '@/lib/utils';
import { showThing } from './store';

const Counts = createContext<ReadonlyMap<string, number>>(new Map());

/** Counts the messages about each thing once, for every list that shows how many there are. */
export function DiscussedCounts({ children }: { children: ReactNode }) {
    return <Counts.Provider value={useDiscussedCounts().data}>{children}</Counts.Provider>;
}

/** How many messages are about something, or about anything in it. */
export const useDiscussedCount = (address: string) => useContext(Counts).get(address) ?? 0;

/** Opens a thing to talk about it. A message is someone's own, so a name alone is not enough: it opens once they are in. */
export function useDiscuss(pointer: Pointer) {
    const isLoggedIn = useCurrentMember() !== null;
    const { askToLogIn } = useCheckingOff();
    const discuss = () => showThing(pointer, { toDiscuss: true });
    return () => (isLoggedIn ? discuss() : askToLogIn({ why: 'discuss this', then: discuss }));
}

const inWords = (count: number) => `${count} message${count === 1 ? '' : 's'}`;

/** On a page, or in the details of something: what is said about it, and the place to say more. */
export function DiscussThis({ pointer, variant = 'outline', size = 'sm', className }: { pointer: Pointer; variant?: 'outline' | 'ghost'; size?: 'sm' | 'default'; className?: string }) {
    const discuss = useDiscuss(pointer);
    const count = useDiscussedCount(pointer.address);
    return (
        <Button type="button" variant={variant} size={size} onClick={discuss} className={className}>
            <MessageCircle className="mr-2 h-4 w-4" />
            Discuss this
            {count > 0 ? (
                <span className="ml-2 rounded-full bg-[#2C6BED] px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums text-white" aria-label={inWords(count)}>
                    {count}
                </span>
            ) : null}
        </Button>
    );
}

/** On a row of a list, once there are messages about what is on it. */
export function DiscussedCount({ pointer, className }: { pointer: Pointer; className?: string }) {
    const discuss = useDiscuss(pointer);
    const count = useDiscussedCount(pointer.address);
    if (count === 0) return null;
    return (
        <button
            type="button"
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                discuss();
            }}
            aria-label={`${inWords(count)} about ${pointer.name}`}
            className={cn('inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E3ECFD] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1851B4] outline-none hover:bg-[#C5D8FA] focus-visible:ring-2 focus-visible:ring-[#2C6BED]', className)}
        >
            <MessageCircle className="h-3 w-3" aria-hidden />
            {count}
        </button>
    );
}
