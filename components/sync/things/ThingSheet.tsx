'use client';

import { useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { usePathname, useRouter } from 'next/navigation';
import { useCurrentMember } from '@/components/sync/session';
import { hrefOfMessages } from '@/components/sync/messages/place';
import { useThings, type Pointer, type Thing } from '@/lib/data';
import { hideThing, setWayBack, showThing, useOpenThing } from './store';
import { ThingPanel } from './ThingPanel';

type ThingSheetProps = React.ComponentProps<typeof ThingPanel>;

/** A thing over the page: at its right where there is room for both, and over all of it where there is not. */
export function ThingSheet(props: ThingSheetProps) {
    return (
        <Dialog.Root open onOpenChange={(isOpen) => !isOpen && props.onClose()}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30 animate-in fade-in-0" />
                <Dialog.Content
                    aria-describedby={undefined}
                    onOpenAutoFocus={(event) => event.preventDefault()}
                    className="fixed inset-y-0 right-0 z-50 w-full bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl outline-none duration-200 animate-in slide-in-from-right sm:max-w-[460px]"
                >
                    <Dialog.Title className="sr-only">{props.pointer.name}</Dialog.Title>
                    <ThingPanel {...props} />
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

/** What the way back to a thing is called. */
const calledFrom = ({ kind, id, name }: Thing) => (kind !== 'all' ? name : ({ tasks: 'Tasks', chores: 'Chores', calendar: 'the calendar', money: 'Finance' } as Record<string, string>)[id] ?? name);

/** The one thing that is open over whichever page this is. */
export function OpenThingHost() {
    const open = useOpenThing();
    const pathname = usePathname();
    const memberId = useCurrentMember()?.id ?? null;
    // It goes with the page it was opened over. One that was asked for on another page waits for that.
    useEffect(() => {
        if (open && open.on !== pathname) hideThing();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- As the page changes.
    }, [pathname]);
    // And with whoever had it open. With nobody logged in it stays, for whoever is logging in to talk about it.
    useEffect(() => (memberId ? hideThing : undefined), [memberId]);
    return open?.on === pathname ? <OpenThing pointer={open.pointer} toDiscuss={open.toDiscuss} /> : null;
}

function OpenThing({ pointer, toDiscuss }: { pointer: Pointer; toDiscuss: boolean }) {
    const router = useRouter();
    const memberId = useCurrentMember()?.id ?? null;
    const thing = useThings([pointer])(pointer);
    return (
        <ThingSheet
            pointer={pointer}
            toDiscuss={toDiscuss}
            onOpenThing={(next) => showThing(next)}
            onShow={(threadId, messageId) => {
                if (memberId) setWayBack({ memberId, href: `${window.location.pathname}${window.location.search}`, name: calledFrom(thing), on: '/messages', reopens: pointer });
                router.push(hrefOfMessages({ threadId, messageId }));
            }}
            onLeave={(href) => {
                hideThing();
                router.push(href);
            }}
            onClose={hideThing}
        />
    );
}
