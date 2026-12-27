'use client';

import { newId, useOutbox as useMessageOutbox, type Outbox as MessageOutbox, type OutboxFiles, type OutgoingMessage } from '@/lib/data';
import { useToast } from '@/components/ui/use-toast';
import { uploadFilesToS3 } from '@/lib/file-uploads';
import { sessionToken } from '@/lib/powersync/session-token';

/** A file picked for a message, with where this browser can show it from until it is sent. */
export interface PickedFile {
    id: string;
    file: File;
    url: string;
}

export const pickFiles = (files: Iterable<File>): PickedFile[] => Array.from(files, (file) => ({ id: newId(), file, url: URL.createObjectURL(file) }));
export const letGo = (files: readonly PickedFile[]) => files.forEach(({ url }) => URL.revokeObjectURL(url));

export type Outgoing = OutgoingMessage<PickedFile>;
export type Outbox = MessageOutbox<PickedFile>;

const FILES: OutboxFiles<PickedFile> = {
    upload: (files) => uploadFilesToS3(files.map(({ file }) => file), newId, 'general', sessionToken),
    show: ({ id, file, url }) => ({ id, name: file.name, type: file.type, url, sizeBytes: file.size }),
};

export function useOutbox(me: string): Outbox {
    const { toast } = useToast();
    return useMessageOutbox(me, FILES, (error) => toast({ title: 'Message not sent', description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' }));
}
