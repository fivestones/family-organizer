'use client';

import dynamic from 'next/dynamic';
import { useSelectedLayoutSegments } from 'next/navigation';
import { Toaster } from '@/components/ui/toaster';

// The PowerSync client runs SQLite in the browser and has nothing to do on the server, so the frame, and every
// page inside it, is loaded there only.
const PowerSyncApp = dynamic(() => import('./PowerSyncApp'), { ssr: false });

export function PowerSyncFrame({ children }: { children: React.ReactNode }) {
    // The activation page is for a device not yet let in, which has no session to start the app with.
    const segments = useSelectedLayoutSegments();
    if (segments?.[0] === 'activate') {
        return (
            <div className="h-full bg-background text-foreground">
                {children}
                <Toaster />
            </div>
        );
    }
    return <PowerSyncApp>{children}</PowerSyncApp>;
}
