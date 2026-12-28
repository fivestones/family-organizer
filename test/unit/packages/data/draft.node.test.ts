import { describe, expect, it } from 'vitest';
import { aboutDraft, answerWith, EMPTY_DRAFT, keptDraft, pointDraft, readDraft, writeIn, type Address, type Pointer } from '@family-organizer/data';

const to = (n: number, name: string): Pointer => ({ address: `task:00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Address, name, within: [] });
const [LAB, ESSAY] = [to(1, 'Lab report'), to(2, 'Essay')];
const NOTHING_OFFERED = { pointer: null, offered: [] };

describe('what a half-written message is about', () => {
    it('is what the conversation says until its first letter, and from then on what its writer saw', () => {
        expect(aboutDraft(EMPTY_DRAFT, { pointer: LAB, offered: [] }, []).pointer).toBe(LAB);
        const begun = writeIn(EMPTY_DRAFT, 'I', LAB);
        // A message about something else comes in as they write.
        expect(aboutDraft(begun, { pointer: ESSAY, offered: [] }, []).pointer).toBe(LAB);
        expect(aboutDraft(writeIn(begun, 'I think', ESSAY), { pointer: ESSAY, offered: [] }, []).pointer).toBe(LAB);
        // One begun about nothing stays about nothing too.
        expect(aboutDraft(writeIn(EMPTY_DRAFT, 'Hi', null), { pointer: ESSAY, offered: [] }, []).pointer).toBeNull();
        // With every letter gone it is decided afresh.
        expect(aboutDraft(writeIn(begun, '', ESSAY), { pointer: ESSAY, offered: [] }, []).pointer).toBe(ESSAY);
    });

    it('is what its writer chose, also with nothing written, and with the thing taken off it is offered again', () => {
        const chosen = pointDraft(EMPTY_DRAFT, ESSAY);
        expect(aboutDraft(writeIn(writeIn(chosen, 'a', LAB), '', LAB), { pointer: LAB, offered: [] }, []).pointer).toBe(ESSAY);
        expect(aboutDraft(pointDraft(chosen, null), { pointer: LAB, offered: [] }, [LAB, ESSAY])).toEqual({ pointer: null, offered: [LAB, ESSAY] });
        expect(aboutDraft(pointDraft(chosen, null), NOTHING_OFFERED, [])).toEqual(NOTHING_OFFERED);
    });

    it('is decided afresh for a message that answers another, or no longer does', () => {
        const answering = answerWith(writeIn(pointDraft(EMPTY_DRAFT, ESSAY), 'Yes', null), 'message-1');
        expect(answering).toEqual({ text: 'Yes', replyToId: 'message-1' });
        expect(answerWith(answering, null)).toEqual({ text: 'Yes' });
        expect(writeIn(answering, '', LAB)).toEqual({ text: '', replyToId: 'message-1' });
    });
});

describe('a half-written message on the device', () => {
    it('comes back as it was', () => {
        const draft = answerWith({ text: 'Half of' }, 'message-1');
        for (const each of [draft, pointDraft(draft, LAB), pointDraft(draft, null), writeIn(EMPTY_DRAFT, 'So', LAB)]) expect(readDraft(keptDraft(each))).toEqual(each);
    });

    it('is not kept with nothing in it, and can be one that was kept as its words alone', () => {
        expect(keptDraft(EMPTY_DRAFT)).toBeNull();
        expect(keptDraft(pointDraft(EMPTY_DRAFT, LAB))).toBeNull();
        expect(readDraft(null)).toEqual(EMPTY_DRAFT);
        expect(readDraft('Can I swap')).toEqual({ text: 'Can I swap' });
        expect(readDraft('12')).toEqual({ text: '12' });
        expect(readDraft('null')).toEqual({ text: 'null' });
        // What it was about is not to be made out, so it is about nothing.
        expect(readDraft(JSON.stringify({ text: 'Hi', about: { address: 'nonsense' } }))).toEqual({ text: 'Hi', about: null });
    });
});
