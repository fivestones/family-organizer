'use client';

import { useState, type FormEvent } from 'react';
import { Check, Loader2, Pencil, UserPlus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { addToGroup, renameGroup, type MessageThread, type ThreadInWords } from '@/lib/data';
import { cn } from '@/lib/utils';
import { Section } from './MessageDetails';
import { Face, type People } from './people';

const main = 'flex h-9 items-center justify-center gap-2 rounded-full bg-[#2C6BED] px-4 text-sm font-semibold text-white outline-none hover:bg-[#1851B4] focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-2 disabled:bg-[#DCDCDC] disabled:text-[#6E6E6E]';
const quiet = 'h-9 rounded-full px-3 text-sm font-medium text-[#2C6BED] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';

interface ThreadPeopleProps {
    thread: MessageThread;
    words: ThreadInWords;
    people: People;
    /** Those who have it open. */
    online: ReadonlySet<string>;
    attempt: (what: string, change: () => Promise<unknown>) => Promise<boolean>;
    onClose: () => void;
}

/** Who is in a thread. Anyone in a group can name it here, and add people to it. */
export function ThreadPeople({ thread, words, people, online, attempt, onClose }: ThreadPeopleProps) {
    // The name being written, and those chosen to be added, while either is being done.
    const [name, setName] = useState<string | null>(null);
    const [adding, setAdding] = useState<readonly string[] | null>(null);
    const [isBusy, setBusy] = useState(false);
    const roleOf = new Map(thread.members.map(({ familyMemberId, memberRole }) => [familyMemberId, memberRole]));
    const inIt = people.ids.filter((id) => roleOf.has(id));
    const outside = people.ids.filter((id) => !roleOf.has(id));
    const canChange = thread.threadType === 'group' && thread.membership !== null;
    // One that nobody named is called by its people, whose names are under it.
    const isNamed = words.people !== '';

    const change = async (what: string, make: () => Promise<unknown>, end: () => void) => {
        setBusy(true);
        if (await attempt(what, make)) end();
        setBusy(false);
    };
    const rename = (event: FormEvent) => {
        event.preventDefault();
        void change('Unable to rename the group', () => renameGroup(thread.id, name?.trim() ?? ''), () => setName(null));
    };
    const add = () => void change('Unable to add to the group', () => addToGroup(thread.id, adding ?? []), () => setAdding(null));

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-h-[85vh] max-w-sm overflow-y-auto">
                <DialogHeader className="text-left">
                    <DialogTitle className="flex items-center gap-1 pr-6">
                        <span className="min-w-0">{words.name}</span>
                        {canChange && name === null ? (
                            <button type="button" aria-label={isNamed ? 'Rename the group' : 'Name the group'} title={isNamed ? 'Rename the group' : 'Name the group'} onClick={() => setName(isNamed ? words.name : '')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5E5E5E] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                                <Pencil className="h-4 w-4" />
                            </button>
                        ) : null}
                    </DialogTitle>
                    <DialogDescription>
                        {inIt.length} {inIt.length === 1 ? 'person' : 'people'}
                    </DialogDescription>
                </DialogHeader>

                {name !== null ? (
                    <form onSubmit={rename} className="space-y-2">
                        <input
                            autoFocus
                            value={name}
                            maxLength={200}
                            onChange={(event) => setName(event.target.value)}
                            placeholder="Group name"
                            aria-label="Group name"
                            className="h-10 w-full rounded-lg bg-[#F0F0F0] px-3 text-base text-[#1B1B1B] outline-none placeholder:text-[#6E6E6E] focus:ring-2 focus:ring-[#2C6BED]"
                        />
                        <div className="flex items-center justify-end gap-1">
                            {isNamed ? <span className="mr-auto text-xs text-[#5E5E5E]">Leave it empty to go by its people.</span> : null}
                            <button type="button" onClick={() => setName(null)} className={quiet}>
                                Cancel
                            </button>
                            <button type="submit" disabled={isBusy} className={main}>
                                {isBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                                Save
                            </button>
                        </div>
                    </form>
                ) : null}

                <Section
                    title="In this conversation"
                    ids={inIt}
                    people={people}
                    note={(id) => <span className="text-xs text-[#5E5E5E]">{[roleOf.get(id) === 'watcher' && 'Watching', online.has(id) && 'Here now'].filter(Boolean).join(' · ')}</span>}
                />

                {canChange && outside.length > 0 && adding === null ? (
                    <button type="button" onClick={() => setAdding([])} className="flex items-center gap-3 rounded-lg py-1 text-sm font-medium text-[#2C6BED] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E3ECFD]">
                            <UserPlus className="h-4 w-4" aria-hidden />
                        </span>
                        Add people
                    </button>
                ) : null}
                {adding !== null ? (
                    <section aria-label="Add people" className="space-y-2 rounded-xl bg-[#F6F6F6] p-3">
                        {outside.map((id) => {
                            const isChosen = adding.includes(id);
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    role="checkbox"
                                    aria-checked={isChosen}
                                    aria-label={people.called(id)}
                                    onClick={() => setAdding(isChosen ? adding.filter((one) => one !== id) : [...adding, id])}
                                    className="flex w-full items-center gap-3 rounded-lg p-1 text-left text-sm outline-none hover:bg-[#E9E9E9] focus-visible:ring-2 focus-visible:ring-[#2C6BED]"
                                >
                                    <Face id={id} people={people} className="h-8 w-8 text-sm" />
                                    <span className="min-w-0 flex-1 truncate">{people.called(id)}</span>
                                    <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', isChosen ? 'border-[#2C6BED] bg-[#2C6BED] text-white' : 'border-[#B9B9B9]')} aria-hidden>
                                        {isChosen ? <Check className="h-3 w-3" strokeWidth={4} /> : null}
                                    </span>
                                </button>
                            );
                        })}
                        <p className="text-xs text-[#5E5E5E]">They will see everything already said here.</p>
                        <div className="flex justify-end gap-1">
                            <button type="button" onClick={() => setAdding(null)} className={quiet}>
                                Cancel
                            </button>
                            <button type="button" onClick={add} disabled={isBusy || adding.length === 0} className={main}>
                                {isBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                                {adding.length === 1 ? `Add ${people.called(adding[0])}` : adding.length === 0 ? 'Add' : `Add ${adding.length} people`}
                            </button>
                        </div>
                    </section>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
