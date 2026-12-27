'use client';

import { useState } from 'react';
import { ArrowLeft, Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Face, type People } from './people';

/**
 * Who a new message is to. One person is a conversation with them, the one there already is if there is one, and several
 * are a group, which may have a name.
 */
export function NewMessage({ people, onStart, onClose }: { people: People; onStart: (to: string[], name: string) => Promise<void>; onClose: () => void }) {
    const [to, setTo] = useState<string[]>([]);
    const [name, setName] = useState('');
    const [isStarting, setStarting] = useState(false);
    const others = people.ids.filter((id) => id !== people.me);
    const isGroup = to.length > 1;
    const start = async () => {
        setStarting(true);
        await onStart(to, isGroup ? name.trim() : '');
        setStarting(false);
    };

    return (
        <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
                event.preventDefault();
                if (to.length > 0 && !isStarting) void start();
            }}
        >
            <div className="flex h-14 shrink-0 items-center gap-1 px-4">
                <button type="button" aria-label="Back to all messages" onClick={onClose} className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full text-[#1B1B1B] outline-none hover:bg-[#E9E9E9] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                    <ArrowLeft className="h-5 w-5" />
                </button>
                <h1 className="text-xl font-bold text-[#1B1B1B]">New message</h1>
            </div>
            <p className="px-4 pb-2 text-[13px] text-[#5E5E5E]">Choose one person, or several for a group.</p>
            <div role="group" aria-label="Who it is to" className="min-h-0 flex-1 overflow-y-auto px-2">
                {others.map((id) => {
                    const isIn = to.includes(id);
                    return (
                        <button
                            key={id}
                            type="button"
                            role="checkbox"
                            aria-checked={isIn}
                            aria-label={people.called(id)}
                            onClick={() => setTo(isIn ? to.filter((one) => one !== id) : [...to, id])}
                            className="flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left outline-none hover:bg-[#E9E9E9] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2C6BED]"
                        >
                            <Face id={id} people={people} className="h-9 w-9 text-sm" />
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#1B1B1B]">{people.called(id)}</span>
                            <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', isIn ? 'border-[#2C6BED] bg-[#2C6BED] text-white' : 'border-[#B9B9B9]')} aria-hidden>
                                {isIn ? <Check className="h-3 w-3" strokeWidth={4} /> : null}
                            </span>
                        </button>
                    );
                })}
                {others.length === 0 ? <p className="px-2.5 py-6 text-sm text-[#5E5E5E]">There is nobody else in the family yet.</p> : null}
            </div>
            <div className="shrink-0 space-y-3 border-t border-[#E3E3E3] p-4">
                {isGroup ? (
                    <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Group name (optional)"
                        aria-label="Group name (optional)"
                        className="h-10 w-full rounded-lg bg-white px-3 text-base text-[#1B1B1B] outline-none ring-1 ring-[#D0D0D0] placeholder:text-[#6E6E6E] focus:ring-2 focus:ring-[#2C6BED] sm:text-sm"
                    />
                ) : null}
                <button
                    type="submit"
                    disabled={to.length === 0 || isStarting}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#2C6BED] px-4 text-sm font-semibold text-white outline-none hover:bg-[#1851B4] focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-2 disabled:bg-[#DCDCDC] disabled:text-[#6E6E6E]"
                >
                    {isStarting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {isGroup ? `Start a group of ${to.length + 1}` : to.length === 1 ? `Message ${people.called(to[0])}` : 'Choose who it’s to'}
                </button>
            </div>
        </form>
    );
}
