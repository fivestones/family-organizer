'use client';

import { useEffect, type ReactNode } from 'react';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCurrentMember } from '../session';
import { useCheckingOff } from './CheckingOff';

/**
 * A page that is someone's own. Being picked to check off chores doesn't open it: whoever it is logs in, and the dialog
 * comes up by itself as a parent's page has it.
 */
export function LogInFirst({ why, title, children }: { why: string; title: string; children: ReactNode }) {
    const isLoggedIn = useCurrentMember() !== null;
    const { askToLogIn } = useCheckingOff();

    useEffect(() => {
        if (!isLoggedIn) askToLogIn({ why });
    }, [askToLogIn, isLoggedIn, why]);

    if (isLoggedIn) return <>{children}</>;
    return (
        <div className="flex h-[60vh] flex-col items-center justify-center space-y-4 px-4 text-center" data-testid="log-in-first">
            <LogIn className="h-16 w-16 text-muted-foreground/50" aria-hidden />
            <h2 className="text-2xl font-bold">{title}</h2>
            <p className="max-w-md text-muted-foreground">Nobody is logged in on this device. Log in to {why}.</p>
            <Button variant="outline" onClick={() => askToLogIn({ why })}>
                Log in
            </Button>
        </div>
    );
}
