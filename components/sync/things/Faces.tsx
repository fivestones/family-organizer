'use client';

import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Face, type People } from '@/components/sync/messages/people';
import { cn } from '@/lib/utils';

/** As many as stand in the row before the rest are behind a +. */
const IN_THE_ROW = 5;

/** Who the next message goes to. A face that is on gets it. */
export function Faces({ ids, chosen, onChange, people }: { ids: readonly string[]; chosen: ReadonlySet<string>; onChange: (chosen: ReadonlySet<string>) => void; people: People }) {
    const [showsAll, setShowsAll] = useState(false);
    // Those who are on are always in sight, however long ago they last talked.
    const first = [...ids.slice(0, IN_THE_ROW), ...ids.slice(IN_THE_ROW).filter((id) => chosen.has(id))];
    const shown = showsAll ? ids : first;
    const more = ids.length - first.length;
    return (
        <div role="group" aria-label="Who it goes to" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs text-[#5E5E5E]">To</span>
            {shown.map((id) => {
                const isOn = chosen.has(id);
                return (
                    <button
                        key={id}
                        type="button"
                        role="checkbox"
                        aria-checked={isOn}
                        aria-label={people.called(id)}
                        onClick={() => {
                            const next = new Set(Array.from(chosen));
                            if (isOn) next.delete(id);
                            else next.add(id);
                            onChange(next);
                        }}
                        className={cn(
                            'flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-1',
                            isOn ? 'border-[#2C6BED] bg-[#E3ECFD] text-[#1B1B1B]' : 'border-[#D0D0D0] text-[#5E5E5E] hover:bg-[#F0F0F0]'
                        )}
                    >
                        <span className="relative">
                            <Face id={id} people={people} className={cn('h-6 w-6 text-[11px] transition-opacity', !isOn && 'opacity-50')} />
                            {isOn ? (
                                <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[#2C6BED] text-white ring-1 ring-white" aria-hidden>
                                    <Check className="h-2 w-2" strokeWidth={5} />
                                </span>
                            ) : null}
                        </span>
                        <span className="max-w-[8rem] truncate">{people.called(id)}</span>
                    </button>
                );
            })}
            {more > 0 && !showsAll ? (
                <button type="button" aria-label={`${more} more`} title="Everyone" onClick={() => setShowsAll(true)} className="flex h-7 w-7 items-center justify-center rounded-full border border-[#D0D0D0] text-[#5E5E5E] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                    <Plus className="h-4 w-4" />
                </button>
            ) : null}
        </div>
    );
}
