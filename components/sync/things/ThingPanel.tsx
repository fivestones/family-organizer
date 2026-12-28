'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { AttachmentCollection } from '@/components/attachments/AttachmentCollection';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { useOutbox } from '@/components/sync/messages/outbox';
import { usePeople } from '@/components/sync/messages/people';
import { useServerNow } from '@/components/sync/messages/useServerNow';
import { useCurrentMember } from '@/components/sync/session';
import { SeriesTasks } from '@/components/sync/tasks/SeriesTasks';
import { TaskView, useSeries } from '@/components/sync/tasks/TaskView';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { pointerToTask, useThings, type Day, type FamilyMember, type Pointer, type Thing, type ThingKind } from '@/lib/data';
import { ChoreView } from './ChoreView';
import { useDiscussedCount } from './DiscussThis';
import { EventView } from './EventView';
import { pageOf } from './places';
import { showThing } from './store';
import { ThingIcon } from './ThingLabel';
import { ThingBox, useThingTalk, type ShowMessage } from './ThingMessages';

interface ViewProps {
    id: string;
    /** Of one time of it. */
    day?: Day;
    onOpenThing: (pointer: Pointer) => void;
}

function SeriesView({ id, onOpenThing }: ViewProps) {
    const { entry } = useSeries(({ series }) => series.id === id, [id]);
    if (!entry) return null;
    return (
        <div className="space-y-4">
            {entry.series.description ? <p className="whitespace-pre-wrap text-sm text-slate-700">{entry.series.description}</p> : null}
            <SeriesTasks tasks={entry.tasks} onOpen={(task) => onOpenThing(pointerToTask(task))} />
        </div>
    );
}

function FileView({ id }: ViewProps) {
    const { entry } = useSeries(({ tasks }) => tasks.some(({ attachments }) => attachments.some((file) => file.id === id)), [id]);
    const file = entry?.tasks.flatMap(({ attachments }) => attachments).find((each) => each.id === id);
    return file ? <AttachmentCollection attachments={[file]} /> : null;
}

/** What each kind of thing opens as. A whole page has nothing to it but what is said about it. */
const VIEWS: Partial<Record<ThingKind, (props: ViewProps) => ReactNode>> = {
    task: ({ id }) => <TaskView taskId={id} />,
    task_file: FileView,
    series: SeriesView,
    chore: ChoreView,
    chore_on: ChoreView,
    event: EventView,
    event_on: EventView,
};

interface ThingPanelProps {
    pointer: Pointer;
    /** Opened to talk about it: its messages come into view, under what it is. */
    toDiscuss: boolean;
    onOpenThing: (pointer: Pointer) => void;
    onShow: ShowMessage;
    /** Goes to the page it is on. */
    onLeave: (href: string) => void;
    onClose: () => void;
}

/** Something in the app, beside what it was opened from: what it is, as on its own page, and everything said about it. */
export function ThingPanel({ pointer, toDiscuss, onOpenThing, onShow, onLeave, onClose }: ThingPanelProps) {
    const me = useCurrentMember();
    const { askToLogIn } = useCheckingOff();
    const pathname = usePathname();
    const thing = useThings([pointer])(pointer);
    const page = pageOf(thing);
    const View = thing.kind && thing.opens ? VIEWS[thing.kind] : undefined;
    const button = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1B1B1B] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';
    const details = View ? (
        <div className="bg-gradient-to-b from-slate-50 to-white p-4" key={thing.address}>
            <View id={thing.id} day={thing.day} onOpenThing={onOpenThing} />
        </div>
    ) : null;

    return (
        <div data-testid="thing-panel" className="flex h-full min-h-0 flex-col bg-white">
            <header className="shrink-0 border-b border-[#E9E9E9] px-4 py-2.5">
                <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E3ECFD] text-[#2C6BED]">
                        <ThingIcon thing={thing} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h2 className="line-clamp-2 text-[15px] font-semibold leading-5 text-[#1B1B1B]">{thing.name}</h2>
                        {thing.under ? <p className="truncate text-xs leading-4 text-[#5E5E5E]">{thing.under}</p> : null}
                    </div>
                    <button type="button" aria-label="Close" onClick={onClose} className={button}>
                        <X className="h-5 w-5" />
                    </button>
                </div>
                {page && !page.startsWith(`${pathname}?`) && page !== pathname ? (
                    <button
                        type="button"
                        onClick={() => onLeave(page)}
                        className="ml-12 mt-1 inline-flex max-w-[calc(100%-3rem)] items-center gap-1 rounded text-[13px] font-medium text-[#2C6BED] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[#2C6BED]"
                    >
                        <span className="truncate">{thing.goThere}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    </button>
                ) : null}
            </header>
            {me ? (
                <Talk key={thing.address} me={me} thing={thing} details={details} toDiscuss={toDiscuss} onShow={onShow} onOpenThing={onOpenThing} />
            ) : (
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {details}
                    <div className="p-4 text-center">
                        <Button type="button" variant="outline" size="sm" onClick={() => askToLogIn({ why: 'discuss this', then: () => showThing(pointer, { toDiscuss: true }) })}>
                            Log in to discuss this
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}

/** What the messages are about, where the thing is one time of something: this time, or every time. */
function Which({ time, whole, isWhole, onChange }: { time: Thing; whole: Pointer; isWhole: boolean; onChange: (isWhole: boolean) => void }) {
    const counts = [useDiscussedCount(time.address), useDiscussedCount(whole.address)];
    const choice = (name: string, count: number, isOn: boolean, choose: () => void) => (
        <button
            type="button"
            role="radio"
            aria-checked={isOn}
            onClick={choose}
            className={cn('flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#2C6BED]', isOn ? 'bg-white text-[#1B1B1B] shadow-sm' : 'text-[#5E5E5E] hover:text-[#1B1B1B]')}
        >
            {name}
            {count > 0 ? <span className="tabular-nums text-[#5E5E5E]">{count}</span> : null}
        </button>
    );
    return (
        <div role="radiogroup" aria-label="Messages about" className="flex rounded-full bg-[#F0F0F0] p-0.5">
            {choice('This time', counts[0], !isWhole, () => onChange(false))}
            {choice('Every time', counts[1], isWhole, () => onChange(true))}
        </div>
    );
}

/** The thing with its messages under it, and the box for the next one, which stays in sight. */
function Talk({ me, thing: opened, details, toDiscuss, onShow, onOpenThing }: { me: FamilyMember; thing: Thing; details: ReactNode; toDiscuss: boolean; onShow: ShowMessage; onOpenThing: (pointer: Pointer) => void }) {
    const people = usePeople(me.id);
    const outbox = useOutbox();
    const now = useServerNow();
    const { toast } = useToast();
    const isParent = me.role === 'parent';
    const [isWhole, setWhole] = useState(false);
    const whole = useThings(opened.everyTime ? [opened.everyTime] : []);
    // One time of something stays in view while everything said about it is read.
    const thing = isWhole && opened.everyTime ? whole(opened.everyTime) : opened;
    const place = useRef<HTMLDivElement>(null);
    const end = useRef<HTMLDivElement>(null);
    const { count, messages } = useThingTalk({ thing, people, isParent, outbox, now, onShow, onOpenThing });

    const attempt = useCallback(
        async (what: string, change: () => Promise<unknown>) => {
            try {
                await change();
                return true;
            } catch (error) {
                toast({ title: what, description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });
                return false;
            }
        },
        [toast]
    );
    // To the latest, as in a conversation. Whoever opened it to look at it starts at its top. The view over the messages
    // grows as it is read, so this holds until they scroll.
    const holdsEnd = useRef(toDiscuss);
    useEffect(() => {
        const box = place.current;
        if (!box) return undefined;
        const toEnd = () => {
            if (holdsEnd.current) end.current?.scrollIntoView({ block: 'end' });
        };
        const letGo = () => {
            holdsEnd.current = false;
        };
        toEnd();
        const watch = new ResizeObserver(toEnd);
        Array.from(box.children).forEach((each) => watch.observe(each));
        box.addEventListener('wheel', letGo, { passive: true });
        box.addEventListener('touchmove', letGo, { passive: true });
        return () => {
            watch.disconnect();
            box.removeEventListener('wheel', letGo);
            box.removeEventListener('touchmove', letGo);
        };
    }, []);

    return (
        <>
            <div ref={place} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div>{details}</div>
                <div className={details ? 'border-t border-[#E9E9E9]' : undefined}>
                    <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3">
                        <h3 className="text-[13px] font-semibold text-[#1B1B1B]">
                            Messages{count > 0 ? <span className="ml-1.5 font-normal tabular-nums text-[#5E5E5E]">{count}</span> : null}
                        </h3>
                        {opened.everyTime ? <Which time={opened} whole={opened.everyTime} isWhole={isWhole} onChange={setWhole} /> : null}
                    </div>
                    {messages}
                    <div ref={end} />
                </div>
            </div>
            <div className="shrink-0 border-t border-[#E9E9E9]">
                <ThingBox
                    key={thing.address}
                    thing={thing}
                    people={people}
                    isParent={isParent}
                    outbox={outbox}
                    attempt={attempt}
                    onSent={() => {
                        holdsEnd.current = true;
                        end.current?.scrollIntoView({ block: 'end' });
                    }}
                />
            </div>
        </>
    );
}
