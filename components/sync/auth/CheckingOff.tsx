'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { membersOnLogin, type FamilyMember } from '@/lib/data';
import { shortNames } from '../family/short-names';
import { useSession } from '../session';
import { LoginModal } from './LoginModal';
import { Names } from './Names';

// Who is doing something on this device. With someone logged in it is them. With nobody logged in, a chore asks who is
// checking it off, beside where it was tapped, and whatever needs a login opens the login dialog for whoever is picked
// (docs/chore-walkthroughs/large-families/implementation-plan.md, "9. Checking off chores with nobody logged in").

export const WHO_IS_CHECKING_OFF = 'Who’s checking off chores?';

export interface AskAbout {
    /** What was tapped: "Feed the dog". */
    title: string;
    /** What it is: a chore unless said otherwise. */
    kind?: 'chore' | 'task' | 'series' | 'countdown';
    /** Whose it is, who is outlined among the names. */
    ownerId?: string | null;
}

export interface LogInFor {
    /** What it is for, after "log in to": "discuss this". */
    why?: string;
    /** Whom to ask, if not whoever is picked. `null` starts from everyone. */
    who?: FamilyMember | null;
    /** What to go on with once someone is in. By then the page they were on has been drawn afresh for them. */
    then?: () => void | Promise<void>;
}

interface CheckingOff {
    /** Everyone the names show, in the family's order. */
    members: FamilyMember[];
    names: ReadonlyMap<string, string>;
    /**
     * Who is doing this. Answers at once with whoever is logged in or picked, and otherwise asks beside what was just
     * tapped. The one picked stays picked. `null` if the names are closed with nobody picked.
     */
    askWho: (about: AskAbout) => Promise<FamilyMember | null>;
    askToLogIn: (login?: LogInFor) => void;
}

const CheckingOffContext = createContext<CheckingOff | null>(null);

export function useCheckingOff(): CheckingOff {
    const value = useContext(CheckingOffContext);
    if (!value) throw new Error('This has to be inside CheckingOffProvider.');
    return value;
}

interface Asking extends AskAbout {
    anchor: { current: HTMLElement };
    answer: (member: FamilyMember | null) => void;
}

export function CheckingOffProvider({ children }: { children: ReactNode }) {
    const session = useSession();
    const { family } = session;
    const members = useMemo(() => membersOnLogin(family), [family]);
    const names = useMemo(() => shortNames(family), [family]);
    const [asking, setAsking] = useState<Asking | null>(null);
    const [login, setLogin] = useState<LogInFor>({});
    const [isLoggingIn, setIsLoggingIn] = useState(false);

    // Read at the moment of asking, since what asks may have been drawn before the last pick.
    const latest = useRef({ session, asking });
    latest.current = { session, asking };

    // What was tapped last, for the names to open beside. A tap on a label is passed on to its checkbox, which may have
    // no size of its own.
    const tapped = useRef<HTMLElement | null>(null);
    const returnTo = useRef<HTMLElement | null>(null);
    useEffect(() => {
        const note = (event: MouseEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            tapped.current = target?.closest<HTMLElement>('label') ?? target?.closest<HTMLElement>('button, a, [role="checkbox"], li') ?? null;
        };
        window.addEventListener('click', note, true);
        return () => window.removeEventListener('click', note, true);
    }, []);

    const settle = useCallback((member: FamilyMember | null) => {
        const { asking: open, session: now } = latest.current;
        if (!open) return;
        if (member) now.manager.pick(member.id);
        latest.current.asking = null;
        setAsking(null);
        open.answer(member);
    }, []);
    useEffect(() => () => latest.current.asking?.answer(null), []);

    const askWho = useCallback(
        async (about: AskAbout): Promise<FamilyMember | null> => {
            const { session: now, asking: open } = latest.current;
            if (now.member) return now.member;
            const picked = now.manager.getSnapshot().marker;
            const marker = picked ? now.family.find((member) => member.id === picked) : null;
            if (marker) return marker;
            const anchor = tapped.current ?? document.body;
            returnTo.current = anchor;
            settle(null);
            // The same thing tapped again puts its names away.
            if (open && open.anchor.current === anchor) return null;
            return new Promise((answer) => {
                const next = { ...about, anchor: { current: anchor }, answer };
                latest.current.asking = next;
                setAsking(next);
            });
        },
        [settle]
    );
    const askToLogIn = useCallback((next: LogInFor = {}) => {
        setLogin({ ...next, who: next.who === undefined ? latest.current.session.marker : next.who });
        setIsLoggingIn(true);
    }, []);

    // Someone picked in another tab answers for the names that are open in this one.
    const { marker } = session;
    useEffect(() => {
        if (marker) settle(marker);
    }, [marker, settle]);

    const value = useMemo(() => ({ members, names, askWho, askToLogIn }), [members, names, askWho, askToLogIn]);
    const ownerName = asking?.ownerId ? names.get(asking.ownerId) : null;
    const question = asking?.kind === 'countdown' ? 'Who’s starting this?' : asking?.kind === 'series' ? 'Who’s getting ahead?' : 'Who’s checking this off?';

    return (
        <CheckingOffContext.Provider value={value}>
            {children}
            <Popover open={asking !== null} onOpenChange={(open) => !open && settle(null)}>
                {asking ? <PopoverAnchor virtualRef={asking.anchor} /> : null}
                <PopoverContent
                    align="start"
                    collisionPadding={12}
                    aria-label={question}
                    data-testid="ask-who"
                    className="max-h-[var(--radix-popover-content-available-height)] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl p-3 shadow-xl"
                    onInteractOutside={(event) => {
                        // Left to the tap itself, which puts them away.
                        if (asking && event.target instanceof Node && asking.anchor.current.contains(event.target)) event.preventDefault();
                    }}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        const from = returnTo.current;
                        (from instanceof HTMLLabelElement ? from.control : from)?.focus({ preventScroll: true });
                    }}
                >
                    <p className="font-medium">{question}</p>
                    {asking ? (
                        <p className="mb-2 text-sm text-muted-foreground">
                            {ownerName ? `${asking.title} is ${ownerName}’s ${asking.kind ?? 'chore'}.` : asking.title}
                        </p>
                    ) : null}
                    <Names label={question} members={members} names={names} picked={null} ownerId={asking?.ownerId} onPick={settle} />
                </PopoverContent>
            </Popover>
            <LoginModal isOpen={isLoggingIn} onClose={() => setIsLoggingIn(false)} who={login.who} why={login.why} onLoggedIn={login.then} />
        </CheckingOffContext.Provider>
    );
}
