import { checkedPointer, type Pointer } from '../things/address';
import type { NextPointer } from './pointing';

// A half-written message, as the device keeps it: its words, what it is about, and the message it answers.

export interface Draft {
    text: string;
    /** What it is about, or `null` for nothing in particular. Not there while the conversation decides (`pointerForNext`). */
    about?: Pointer | null;
    /** Whether its writer said what it is about. Otherwise it is what the conversation gave when they began, and goes with the words. */
    isChosen?: boolean;
    replyToId?: string;
}

export const EMPTY_DRAFT: Draft = { text: '' };

/** The words changed. From its first letter, what a message is about stays as its writer saw it, whatever comes in meanwhile. */
export function writeIn(draft: Draft, text: string, about: Pointer | null): Draft {
    if (text.trim() === '' && !draft.isChosen) return { text, ...(draft.replyToId ? { replyToId: draft.replyToId } : {}) };
    return { ...draft, text, about: draft.about === undefined ? about : draft.about };
}

/** Its writer says what it is about, or that it is about nothing. */
export const pointDraft = (draft: Draft, about: Pointer | null): Draft => ({ ...draft, about, isChosen: true });

/** Its writer answers a message, or stops answering one. What it is about is then decided afresh. */
export const answerWith = (draft: Draft, replyToId: string | null): Draft => ({ text: draft.text, ...(replyToId ? { replyToId } : {}) });

/** What a draft will be about if it is sent as it is, and what to offer where that is nothing. */
export function aboutDraft(draft: Draft, next: NextPointer, lately: readonly Pointer[]): NextPointer {
    if (draft.about === undefined) return next;
    if (draft.about) return { pointer: draft.about, offered: [] };
    return { pointer: null, offered: next.offered.length > 0 ? next.offered : lately.slice(0, 3) };
}

/** For the device to keep, or `null` where there is nothing worth keeping. */
export const keptDraft = (draft: Draft): string | null => (draft.text.trim() || draft.replyToId ? JSON.stringify(draft) : null);

/** From what the device kept. One kept as nothing but its words is one too. */
export function readDraft(kept: string | null): Draft {
    if (!kept) return EMPTY_DRAFT;
    try {
        const { text, about, isChosen, replyToId } = JSON.parse(kept) as Partial<Draft>;
        if (typeof text !== 'string') return { text: kept };
        return {
            text,
            ...(about !== undefined ? { about: checkedPointer(about) } : {}),
            ...(isChosen === true ? { isChosen } : {}),
            ...(typeof replyToId === 'string' ? { replyToId } : {}),
        };
    } catch {
        return { text: kept };
    }
}
