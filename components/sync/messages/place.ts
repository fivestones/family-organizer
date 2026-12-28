import { isAddress, type Address } from '@/lib/data';

/** Where someone is in Messages, as its address says it: a link leads there, and so does the browser's Back. */
export interface MessagesPlace {
    threadId: string | null;
    messageId?: string | null;
    /** What is open beside the conversation. */
    thing?: Address | null;
}

export function hrefOfMessages({ threadId, messageId, thing }: MessagesPlace): string {
    const params = new URLSearchParams();
    if (threadId) params.set('threadId', threadId);
    if (threadId && messageId) params.set('message', messageId);
    if (threadId && thing) params.set('thing', thing);
    const query = params.toString();
    return query ? `/messages?${query}` : '/messages';
}

export function placeFrom(params: URLSearchParams | { get: (name: string) => string | null } | null): MessagesPlace {
    const thing = params?.get('thing') ?? null;
    return { threadId: params?.get('threadId') ?? null, messageId: params?.get('message') ?? null, thing: isAddress(thing) ? thing : null };
}
