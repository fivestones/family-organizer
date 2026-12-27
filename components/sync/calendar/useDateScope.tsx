'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { DateScope } from '@/lib/data';

// Asks which dates of a repeating event a change is for.

export type ScopedAction = 'edit' | 'drag' | 'delete';

const ACTIONS: Record<ScopedAction, { title: string; verb: string }> = {
    edit: { title: 'Edit Repeating Event', verb: 'Change' },
    drag: { title: 'Move Repeating Event', verb: 'Move' },
    delete: { title: 'Delete Repeating Event', verb: 'Delete' },
};
export const SCOPE_NAMES: Record<DateScope, string> = { single: 'Only this event', following: 'This and following events', all: 'All events' };
const DATES: Record<DateScope, string> = { single: 'this one date', following: 'this date and every one after it', all: 'every date, past ones too' };

interface Question {
    action: ScopedAction;
    scopes: DateScope[];
    answer: (scope: DateScope | 'cancel') => void;
}

/**
 * `ask` gives the dates chosen among `scopes`, at once when there is nothing to choose between: `null` for an event
 * that happens once. Draw `dialog` where it is used.
 */
export function useDateScope() {
    const [question, setQuestion] = useState<Question | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const waiting = useRef<Question | null>(null);

    const answer = useCallback((scope: DateScope | 'cancel') => {
        setIsOpen(false);
        waiting.current?.answer(scope);
        waiting.current = null;
    }, []);
    useEffect(() => () => waiting.current?.answer('cancel'), []);

    const ask = useCallback(
        (action: ScopedAction, scopes: DateScope[]) =>
            new Promise<DateScope | null | 'cancel'>((resolve) => {
                if (scopes.length < 2) return resolve(scopes[0] ?? null);
                waiting.current?.answer('cancel');
                waiting.current = { action, scopes, answer: resolve };
                setQuestion(waiting.current);
                setIsOpen(true);
            }),
        []
    );

    const { title, verb } = ACTIONS[question?.action ?? 'edit'];
    const dialog = (
        <Dialog open={isOpen} onOpenChange={(open) => !open && answer('cancel')}>
            <DialogContent className="sm:max-w-[420px]">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>This event is on more than one date. Which of them is this for?</DialogDescription>
                </DialogHeader>
                <div className="grid gap-2">
                    {question?.scopes.map((scope) => (
                        <button
                            key={scope}
                            type="button"
                            onClick={() => answer(scope)}
                            aria-label={SCOPE_NAMES[scope]}
                            className="rounded-lg border border-border bg-background px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <span className="block text-sm font-semibold text-foreground">{SCOPE_NAMES[scope]}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{`${verb} ${DATES[scope]}.`}</span>
                        </button>
                    ))}
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => answer('cancel')}>
                        Cancel
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
    return { ask, dialog };
}
