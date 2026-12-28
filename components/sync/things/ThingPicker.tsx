'use client';

import { useRef, useState, type ReactNode } from 'react';
import { CircleSlash, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { PAGE_POINTERS, pointerAt, useDiscussed, useThings, useThingsNamed, useTodaysThings, type Pointer, type Thing } from '@/lib/data';
import { ThingIcon } from './ThingLabel';

/** As much of what is on today as is listed before anything is searched for. */
const MOST_TODAY = 30;

interface ThingPickerProps {
    title: string;
    /** The conversation it is for: what it was about lately comes first, and then what those in it have on today. */
    threadId: string;
    people: readonly string[];
    /** Whether "nothing in particular" can be chosen. */
    offersNothing?: boolean;
    onPick: (pointer: Pointer | null) => void;
    onClose: () => void;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section aria-label={title}>
            <h3 className="px-2.5 pb-1 pt-3 text-[13px] font-semibold text-[#5E5E5E]">{title}</h3>
            {children}
        </section>
    );
}

const ROW = 'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2C6BED]';

/** "Something in the app": what was talked about lately, what is on today, whole pages, and a search over everything's names. */
export function ThingPicker({ title, threadId, people, offersNothing = false, onPick, onClose }: ThingPickerProps) {
    const [words, setWords] = useState('');
    const field = useRef<HTMLInputElement>(null);
    const { today } = useFamilyDay();
    const { data: discussed } = useDiscussed(threadId);
    const todays = useTodaysThings(people, today);
    const { data: found, isLoading } = useThingsNamed(words);
    const thingOf = useThings([...discussed.lately, ...todays]);
    const lately = discussed.lately.slice(0, 5).map(thingOf).filter(({ opens }) => opens);
    const others = todays.filter(({ address }) => !lately.some((each) => each.address === address)).slice(0, MOST_TODAY).map(thingOf);
    const isSearching = words.trim() !== '';

    const row = (thing: Thing) => (
        <button key={thing.address} type="button" onClick={() => onPick(pointerAt(thing))} className={ROW}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E3ECFD] text-[#2C6BED]">
                <ThingIcon thing={thing} />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-[#1B1B1B]">{thing.name}</span>
                {thing.under ? <span className="block truncate text-xs text-[#5E5E5E]">{thing.under}</span> : null}
            </span>
        </button>
    );

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    // On a touch screen the keyboard would cover what there is to choose from.
                    if (window.matchMedia('(pointer: fine)').matches) field.current?.focus();
                }}
                className="flex h-[min(36rem,85vh)] max-w-md flex-col gap-0 overflow-hidden rounded-2xl bg-white p-0"
            >
                <DialogHeader className="px-5 pb-3 pt-5 text-left">
                    <DialogTitle className="text-lg text-[#1B1B1B]">{title}</DialogTitle>
                    <DialogDescription className="sr-only">Choose something in the app, or search for it by name.</DialogDescription>
                    <span className="relative mt-2 block">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#5E5E5E]" aria-hidden />
                        <input
                            ref={field}
                            value={words}
                            onChange={(event) => setWords(event.target.value)}
                            placeholder="Search chores, events, tasks and files"
                            aria-label="Search chores, events, tasks and files"
                            className="h-9 w-full rounded-lg bg-[#F0F0F0] pl-9 pr-3 text-base text-[#1B1B1B] outline-none placeholder:text-[#6E6E6E] focus:ring-2 focus:ring-[#2C6BED] sm:text-sm"
                        />
                    </span>
                </DialogHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
                    {isSearching ? (
                        found.length > 0 ? (
                            found.map(row)
                        ) : isLoading ? null : (
                            <p className="px-2.5 py-8 text-center text-sm text-[#5E5E5E]">Nothing here is called “{words.trim()}”.</p>
                        )
                    ) : (
                        <>
                            {offersNothing ? (
                                <button type="button" onClick={() => onPick(null)} className={ROW}>
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F0F0F0] text-[#5E5E5E]">
                                        <CircleSlash className="h-4 w-4" aria-hidden />
                                    </span>
                                    <span className="text-sm font-medium text-[#1B1B1B]">Nothing in particular</span>
                                </button>
                            ) : null}
                            {lately.length > 0 ? <Group title="Talked about lately">{lately.map(row)}</Group> : null}
                            {others.length > 0 ? <Group title="On today">{others.map(row)}</Group> : null}
                            <Group title="A whole page">{PAGE_POINTERS.map(thingOf).map(row)}</Group>
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
