'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getPhotoUrl } from '@/lib/photo-urls';
import { cn } from '@/lib/utils';
import type { FamilyMember } from '@/lib/data';

// The family's names, for saying who is checking off chores: above the day's list, beside a chore that asks, and in
// the person button's menu. They are in the family's own order and never move. The one picked is marked where it is.

/** How one name is drawn. It takes the same room picked or not, so the ones after it stay put. */
export const nameClass = ({ picked, owner = false }: { picked: boolean; owner?: boolean }) =>
    cn(
        'inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-3 text-sm outline-none transition-colors',
        'focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2',
        picked
            ? 'border-slate-900 bg-slate-900 text-white ring-2 ring-slate-900 ring-offset-2 ring-offset-background'
            : 'border-slate-300 bg-background text-foreground hover:bg-slate-50',
        owner && !picked && 'border-amber-500 ring-2 ring-amber-300'
    );

export function NameFace({ member, name, picked }: { member: FamilyMember; name: string; picked: boolean }) {
    return (
        <>
            <span className="relative">
                <Avatar className="h-7 w-7">
                    <AvatarImage src={getPhotoUrl(member.photoUrls ?? undefined, '64')} alt="" />
                    <AvatarFallback className="text-xs text-foreground">{name.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                {picked ? (
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-slate-900 bg-green-500 text-white">
                        <Check className="h-2.5 w-2.5" strokeWidth={4} aria-hidden />
                    </span>
                ) : null}
            </span>
            {name}
        </>
    );
}

interface NamesProps {
    label: string;
    members: readonly FamilyMember[];
    names: ReadonlyMap<string, string>;
    picked: string | null;
    /** Whose the chore is, outlined among the others. */
    ownerId?: string | null;
    onPick: (member: FamilyMember) => void;
    /** On a phone, one line that scrolls sideways in place of several. */
    oneLineOnPhone?: boolean;
}

export function Names({ label, members, names, picked, ownerId = null, onPick, oneLineOnPhone = false }: NamesProps) {
    const line = useRef<HTMLDivElement>(null);

    // Where the names are one long line, it moves just far enough to show the one picked. Only the line moves, not the page.
    useEffect(() => {
        const row = line.current;
        const chip = picked ? row?.querySelector<HTMLElement>('[aria-pressed="true"]') : null;
        if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
        const start = chip.offsetLeft - row.offsetLeft - 8;
        const end = start + chip.offsetWidth + 16;
        if (start < row.scrollLeft) row.scrollLeft = start;
        else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
    }, [picked, members]);

    return (
        <div
            ref={line}
            role="group"
            aria-label={label}
            data-testid="names"
            className={cn('flex flex-wrap gap-2 p-1', oneLineOnPhone && 'max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-2')}
        >
            {members.map((member) => {
                const isPicked = member.id === picked;
                const isOwner = member.id === ownerId;
                return (
                    <button
                        key={member.id}
                        type="button"
                        aria-pressed={isPicked}
                        data-member-id={member.id}
                        data-owner={isOwner || undefined}
                        onClick={() => onPick(member)}
                        className={nameClass({ picked: isPicked, owner: isOwner })}
                    >
                        <NameFace member={member} name={names.get(member.id) ?? member.name} picked={isPicked} />
                    </button>
                );
            })}
        </div>
    );
}

/** The line above the names, with what ends it at the far side. */
export function NamesHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-2">
            <p className="min-w-0 font-medium">{children}</p>
            {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
    );
}
