'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import type { FamilyMember } from '@/lib/data';
import { useSession } from '../session';
import { useCheckingOff, WHO_IS_CHECKING_OFF } from './CheckingOff';
import { Names, NamesHeading } from './Names';

// The gray strip above the day's chores: who is checking them off, and the names to pick from. On someone's own device,
// where they asked to be remembered, it only says who they are.

export function CheckingOffStrip({ children }: { children?: ReactNode }) {
    const { manager, member, marker, snapshot } = useSession();
    const { members, names } = useCheckingOff();
    if (!member && members.length === 0) return null;

    const nameOf = (person: FamilyMember) => names.get(person.id) ?? person.name;
    // A login that ends by itself is on a device someone else may be next at.
    const isShared = member === null || snapshot.ends !== null;
    const restsOnNobody = snapshot.restsOn !== null && snapshot.restsOn.familyMemberId === null;

    const heading = member ? (
        <NamesHeading
            action={
                <>
                    {children}
                    {isShared ? (
                        <Button variant="outline" size="sm" onClick={() => void manager.signOut()}>
                            Log out
                        </Button>
                    ) : null}
                </>
            }
        >
            {isShared ? `${nameOf(member)} is logged in` : `Logged in as ${nameOf(member)}`}
        </NamesHeading>
    ) : (
        <NamesHeading
            action={
                marker ? (
                    <Button variant="outline" size="sm" onClick={() => manager.pick(null)}>
                        Done
                    </Button>
                ) : null
            }
        >
            {marker ? `${nameOf(marker)} is checking off chores` : WHO_IS_CHECKING_OFF}
        </NamesHeading>
    );

    return (
        <section aria-label="Who is checking off chores" data-testid="checking-off" className="rounded-xl bg-muted px-3 py-2 text-sm">
            <div aria-live="polite">{heading}</div>
            {!member || (isShared && restsOnNobody) ? (
                <Names
                    label={WHO_IS_CHECKING_OFF}
                    members={members}
                    names={names}
                    picked={member?.id ?? marker?.id ?? null}
                    oneLineOnPhone
                    onPick={(next) => {
                        if (!member) {
                            manager.pick(next.id);
                            return;
                        }
                        // Someone logged in is logged out before anyone else can check off a chore as them.
                        if (next.id === member.id) return;
                        void manager.handOver(next.id).then(() => toast({ title: `${nameOf(member)} is logged out`, description: `${nameOf(next)} is checking off chores.` }));
                    }}
                />
            ) : null}
        </section>
    );
}
