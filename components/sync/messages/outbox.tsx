'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useCurrentMember } from '@/components/sync/session';
import { toast } from '@/components/ui/use-toast';
import { newId, useOutbox as useMessageOutbox, type Outbox as MessageOutbox, type OutboxPlatform, type OutgoingMessage } from '@/lib/data';
import { uploadFilesToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';
import { dropUnsent, loadUnsent, putUnsent } from './unsent';

/** A file picked for a message, with where this browser can show it from until it is sent. */
export interface PickedFile {
    id: string;
    file: File;
    url: string;
    /** What is known of a voice message as it is made. The server is told what the upload finds in it. */
    sound?: { durationSec: number; waveformPeaks: number[] };
}

export const pickFiles = (files: Iterable<File>): PickedFile[] => Array.from(files, (file) => ({ id: newId(), file, url: URL.createObjectURL(file) }));
export const letGo = (files: readonly PickedFile[]) => files.forEach(({ url }) => URL.revokeObjectURL(url));

export type Outgoing = OutgoingMessage<PickedFile>;
export type Outbox = MessageOutbox<PickedFile>;

const BROWSER: OutboxPlatform<PickedFile> = {
    upload: (files) => uploadFilesToS3(files.map(({ file }) => file), newId, 'general', sessionToken),
    show: ({ id, file, url, sound }) => ({ id, name: file.name, type: file.type, url, sizeBytes: file.size, ...sound }),
    keep: { load: loadUnsent, put: putUnsent, drop: dropUnsent },
    isOffline: () => !navigator.onLine,
    onReturn: (tryNow) => {
        const look = () => {
            if (document.visibilityState === 'visible') tryNow();
        };
        window.addEventListener('online', tryNow);
        document.addEventListener('visibilitychange', look);
        return () => {
            window.removeEventListener('online', tryNow);
            document.removeEventListener('visibilitychange', look);
        };
    },
};

const tell = (error: unknown) => toast({ title: 'Message not sent', description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });

const OutboxContext = createContext<Outbox | null>(null);

/** Sends what whoever is logged in writes, whichever page they go on to, and what of it has not gone since they were last here. */
export function OutboxProvider({ children }: { children: ReactNode }) {
    const me = useCurrentMember()?.id ?? null;
    return <OutboxContext.Provider value={useMessageOutbox(me, BROWSER, tell)}>{children}</OutboxContext.Provider>;
}

export function useOutbox(): Outbox {
    const outbox = useContext(OutboxContext);
    if (!outbox) throw new Error('useOutbox is for someone who is logged in.');
    return outbox;
}
