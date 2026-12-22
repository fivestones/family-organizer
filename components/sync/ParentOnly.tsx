'use client';

import React, { useCallback, useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCheckingOff } from './auth/CheckingOff';
import { useIsParent, useSession } from './session';

/**
 * The old app's parent gate: a parent sees what it holds; anyone else is told the page is a parent's and offered
 * the sign-in dialog, which opens by itself. Who is signed in is known from the first render, so there is nothing
 * to wait for.
 */
export function ParentOnly({ children }: { children: React.ReactNode }) {
    const isParentMode = useIsParent();
    const { marker } = useSession();
    const { askToLogIn } = useCheckingOff();
    // A parent who is picked to check off chores is who is asking. A child who is could not see the page anyway.
    const parent = marker?.role === 'parent' ? marker : null;
    const logIn = useCallback(() => askToLogIn({ who: parent, why: 'open this page' }), [askToLogIn, parent]);

    useEffect(() => {
        if (!isParentMode) logIn();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens, and not again at every pick
    }, [isParentMode]);

    if (isParentMode) {
        return <>{children}</>;
    }

    return (
        <div className="flex flex-col items-center justify-center h-[60vh] space-y-4 text-center px-4" data-testid="parent-only">
            <ShieldAlert className="h-16 w-16 text-destructive/50" />
            <h2 className="text-2xl font-bold">Access Restricted</h2>
            <p className="text-muted-foreground max-w-md">
                This area is restricted to parents only. You cannot view this page unless you are logged in as a parent.
            </p>
            <Button onClick={logIn} variant="outline">
                Open Login
            </Button>
        </div>
    );
}
