import { currentDevice } from '../powersync/current';
import { askServer } from '../powersync/server';

// Message threads are made by the server, which decides who is in them. A device asks, and the thread reaches it
// by sync.

/** What a thread can be about, for a thread that belongs to a page. */
export type LinkedThreadDomain = 'tasks' | 'chores' | 'calendar' | 'finance';

export type OpenThreadInput =
    | { threadType: 'family' | 'parents_only' }
    | { threadType: 'direct' | 'group'; participantIds: readonly string[]; title?: string | null }
    | { threadType: 'linked'; linkedDomain: LinkedThreadDomain; linkedEntityId: string; title: string };

/** Opens a thread, making it if it is not there yet. Answers with its id. Needs a connection. */
export async function openThread(input: OpenThreadInput): Promise<string> {
    const answer = await askServer<{ threadId?: unknown }>(currentDevice(), '/api/messages/threads', { method: 'POST', body: input });
    if (typeof answer?.threadId !== 'string') throw new Error('The thread could not be opened.');
    return answer.threadId;
}
