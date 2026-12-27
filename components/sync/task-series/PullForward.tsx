'use client';

import { useState } from 'react';
import { FastForward, PartyPopper, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useCheckingOff } from '@/components/sync/auth/CheckingOff';
import { useSession } from '@/components/sync/session';
import { mayPullForward, pullForwardOf, pullSeriesForward, undoSeriesPullForward, type Chore, type PullForward as Offer, type Task, type TaskSeries } from '@/lib/data';
import { cn } from '@/lib/utils';

interface PullForwardProps {
    series: TaskSeries;
    tasks: readonly Task[];
    chore: Chore;
    today: string;
    /** Says beforehand, to a parent, when it will be possible. Otherwise nothing shows until it can be used. */
    tellsLater?: boolean;
    className?: string;
}

/** Doing a series' next tasks today, once today's own are done, and putting them back while nobody has begun them. */
export function PullForward({ tellsLater = false, ...props }: PullForwardProps) {
    const offer = pullForwardOf(props.series, props.chore, props.tasks, props.today);
    if (!offer || (offer.kind === 'later' && !tellsLater)) return null;
    return <Offered offer={offer} {...props} />;
}

function Offered({ offer, series, chore, className }: Omit<PullForwardProps, 'tellsLater'> & { offer: Offer }) {
    const { member, marker } = useSession();
    const { askWho, names } = useCheckingOff();
    const { toast } = useToast();
    const [isSaving, setIsSaving] = useState(false);
    if (offer.kind === 'later') return member?.role === 'parent' ? <p className={cn('text-sm text-muted-foreground', className)}>{offer.detail}</p> : null;
    if (!mayPullForward(member ?? marker, series)) return null;
    const isReady = offer.kind === 'ready';

    const act = async () => {
        const who = await askWho({ title: series.name || 'This series', kind: 'series', ownerId: series.familyMemberId });
        if (!who) return;
        if (!mayPullForward(who, series)) {
            toast({ title: `These are ${names.get(series.familyMemberId!) ?? 'someone else'}’s tasks`, description: 'Only they or a parent can do them early.' });
            return;
        }
        setIsSaving(true);
        try {
            if (isReady) await pullSeriesForward(series.id, offer.next, chore.id);
            else await undoSeriesPullForward(series.id);
        } catch (error) {
            toast({ title: 'Could not change the tasks', description: (error instanceof Error && error.message) || 'Please try again.', variant: 'destructive' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div
            data-testid={`pull-forward-${series.id}`}
            className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-3 py-2.5', isReady ? 'border-emerald-200 bg-emerald-50' : 'border-blue-200 bg-blue-50', className)}
        >
            <div className="min-w-[12rem] flex-1">
                <p className={cn('flex items-center gap-1.5 text-sm font-medium', isReady ? 'text-emerald-900' : 'text-blue-900')}>
                    {isReady ? <PartyPopper className="h-4 w-4 shrink-0" aria-hidden /> : <FastForward className="h-4 w-4 shrink-0" aria-hidden />}
                    {offer.title}
                </p>
                <p className={cn('mt-0.5 text-xs leading-5', isReady ? 'text-emerald-800' : 'text-blue-800')}>{offer.detail}</p>
            </div>
            <Button
                size="sm"
                variant={isReady ? 'default' : 'outline'}
                className={isReady ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-white'}
                disabled={isSaving}
                onClick={(event) => {
                    event.stopPropagation();
                    void act();
                }}
            >
                {isReady ? <FastForward className="mr-1.5 h-3.5 w-3.5" aria-hidden /> : <Undo2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
                {offer.action}
            </Button>
        </div>
    );
}
