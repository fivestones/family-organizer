'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoginModal } from './auth/LoginModal';
import { useIsParent } from './session';

/**
 * The old app's parent gate: a parent sees what it holds; anyone else is told the page is a parent's and offered
 * the sign-in dialog, which opens by itself. Who is signed in is known from the first render, so there is nothing
 * to wait for.
 */
export function ParentOnly({ children }: { children: React.ReactNode }) {
    const isParentMode = useIsParent();
    const [isLoginOpen, setIsLoginOpen] = useState(false);

    useEffect(() => {
        if (!isParentMode) setIsLoginOpen(true);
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
            <Button onClick={() => setIsLoginOpen(true)} variant="outline">
                Open Login
            </Button>

            <LoginModal isOpen={isLoginOpen} onClose={() => setIsLoginOpen(false)} />
        </div>
    );
}
