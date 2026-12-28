import { isAddress, type Address, type FilterStep, type MessageFilter } from '@/lib/data';

/** Where someone is in Messages, as its address says it: a link leads there, and so does the browser's Back. */
export interface MessagesPlace {
    threadId: string | null;
    messageId?: string | null;
    /** What is open beside the conversation. */
    thing?: Address | null;
    /** What the conversation is narrowed to. */
    filter?: MessageFilter | null;
}

const isStep = (text: string | null): text is FilterStep => text === 'all' || text === 'anything' || isAddress(text);

export function hrefOfMessages({ threadId, messageId, thing, filter }: MessagesPlace): string {
    const params = new URLSearchParams();
    if (threadId) params.set('threadId', threadId);
    if (threadId && messageId) params.set('message', messageId);
    if (threadId && thing) params.set('thing', thing);
    if (threadId && filter) {
        params.set('show', filter.step);
        if (filter.thing && filter.thing !== filter.step) params.set('of', filter.thing);
        if (!filter.withInside) params.set('inside', 'no');
        if (filter.authorId) params.set('from', filter.authorId);
        if (!filter.isAlone) params.set('among', 'all');
    }
    const query = params.toString();
    return query ? `/messages?${query}` : '/messages';
}

export function placeFrom(params: URLSearchParams | { get: (name: string) => string | null } | null): MessagesPlace {
    const read = (name: string) => params?.get(name) ?? null;
    const [thing, step, of] = [read('thing'), read('show'), read('of')];
    const from = isAddress(of) ? of : isAddress(step) ? step : null;
    const filter = isStep(step) ? { thing: from, step, withInside: read('inside') !== 'no', authorId: read('from'), isAlone: read('among') !== 'all' } : null;
    return { threadId: read('threadId'), messageId: read('message'), thing: isAddress(thing) ? thing : null, filter };
}
