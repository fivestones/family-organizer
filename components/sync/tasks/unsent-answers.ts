'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { Answers, TaskResponseValueInput } from '@/lib/data';

// Answers to what a task asks for that have been changed and not saved, kept in this browser for a week so that leaving the
// page does not lose them. They are their writer's: on a shared device they wait for them, and the next child does not see
// them. A task's card and the dialog over it show the same ones.

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const NONE: Answers = {};
const keyOf = (taskId: string, writerId: string | null) => `task-answers:${writerId ?? 'nobody'}:${taskId}`;

const listeners = new Set<() => void>();
/** What was read last for each key, so that the same text gives the same answers. */
const known = new Map<string, { text: string; answers: Answers }>();
/** For a browser that keeps nothing, or has no room: here until the page is closed. */
const unkept = new Map<string, Answers>();

function read(key: string): Answers {
    const held = unkept.get(key);
    if (held) return held;
    try {
        const text = window.localStorage.getItem(key);
        if (!text) return NONE;
        const last = known.get(key);
        if (last?.text === text) return last.answers;
        const { answers, savedAt } = JSON.parse(text) as { answers: Answers; savedAt: number };
        const current = answers && Date.now() - savedAt <= MAX_AGE_MS ? answers : NONE;
        known.set(key, { text, answers: current });
        return current;
    } catch {
        // What cannot be read is as good as gone.
        return NONE;
    }
}

function write(key: string, answers: Answers) {
    const isEmpty = Object.keys(answers).length === 0;
    unkept.delete(key);
    try {
        if (isEmpty) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify({ answers, savedAt: Date.now() }));
    } catch {
        if (!isEmpty) unkept.set(key, answers);
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    // Another tab.
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
}

const isSame = (one: TaskResponseValueInput, other: TaskResponseValueInput | undefined) => one.richTextContent === other?.richTextContent && one.fileUrl === other?.fileUrl;

/** What a writer has changed of a task's answers, by field; a way to change one; and a way to let go of those now saved. */
export function useUnsentAnswers(taskId: string, writerId: string | null) {
    const key = keyOf(taskId, writerId);
    const changed = useSyncExternalStore(subscribe, () => read(key), () => NONE);
    const change = useCallback((fieldId: string, answer: Omit<TaskResponseValueInput, 'fieldId'>) => write(key, { ...read(key), [fieldId]: { ...answer, fieldId } }), [key]);
    /** One that was changed again while it was being saved stays. */
    const letGo = useCallback((saved: Answers) => write(key, Object.fromEntries(Object.entries(read(key)).filter(([fieldId, answer]) => !isSame(answer, saved[fieldId])))), [key]);
    return { changed, change, letGo };
}
