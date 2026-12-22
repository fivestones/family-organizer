'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { addDays, choreStart, formatDay, nextDayWithoutPause, pauseStatus, repeats, type Chore, type Day, type ScheduleChange } from '@/lib/data';
import { useFamilyDay } from '../useFamilyDay';

// Pausing, ending and resuming a repeating chore, from its form. The rules are in the data layer and count in family
// days; this asks for the days and says where the pause stands.

interface ChoreScheduleActionsProps {
    chore: Chore;
    onChange: (change: ScheduleChange) => Promise<void> | void;
}

const formatDateLabel = (day: Day) => formatDay(day, { month: 'short', day: 'numeric', year: 'numeric' });

export default function ChoreScheduleActions({ chore, onChange }: ChoreScheduleActionsProps) {
    const { today } = useFamilyDay();
    // The next day it would be due, from tomorrow on: the day a pause most likely ends.
    const usualReturn = useMemo(() => nextDayWithoutPause(chore, addDays(today, 1), today) ?? addDays(today, 1), [chore, today]);
    const [pauseDialogOpen, setPauseDialogOpen] = useState(false);
    const [resumeDialogOpen, setResumeDialogOpen] = useState(false);
    const [pauseIntent, setPauseIntent] = useState<'paused' | 'ended'>('paused');
    const [pauseStartDate, setPauseStartDate] = useState<Day>(today);
    const [resumeAutomatically, setResumeAutomatically] = useState(false);
    const [pauseResumeDate, setPauseResumeDate] = useState<Day>(usualReturn);
    const [resumeOnDate, setResumeOnDate] = useState<Day>(usualReturn);
    const [isSaving, setIsSaving] = useState(false);

    const { kind, pauseState, endsFrom } = pauseStatus(chore, today);
    const title = chore.title || 'this chore';

    useEffect(() => {
        if (!pauseDialogOpen) return;
        const existing = chore.pauseState;
        if (pauseIntent === 'ended') {
            setPauseStartDate(endsFrom ? addDays(endsFrom, -1) : today);
            setResumeAutomatically(false);
            setPauseResumeDate(usualReturn);
            return;
        }
        setPauseStartDate(existing?.pauseStartDate || today);
        setResumeAutomatically(Boolean(existing?.resumeOnDate));
        setPauseResumeDate(existing?.resumeOnDate || usualReturn);
    }, [chore, endsFrom, pauseDialogOpen, pauseIntent, today, usualReturn]);

    useEffect(() => {
        if (resumeDialogOpen) setResumeOnDate(usualReturn);
    }, [resumeDialogOpen, usualReturn]);

    if (!repeats(chore)) return null;

    const statusDescription = (() => {
        if (kind === 'ends_later') return `Scheduled to end after ${formatDateLabel(addDays(endsFrom!, -1))}.`;
        if (kind === 'ended') return `This chore is ended as of ${formatDateLabel(endsFrom!)}.`;
        if (!pauseState) return 'This recurring chore is active.';
        const { pauseStartDate: from, resumeOnDate: back } = pauseState;
        if (kind === 'pauses_later') return back ? `Scheduled pause from ${formatDateLabel(from)} to ${formatDateLabel(addDays(back, -1))}.` : `Scheduled pause beginning ${formatDateLabel(from)}.`;
        if (kind === 'paused') return back ? `Paused until ${formatDateLabel(back)}.` : `Paused since ${formatDateLabel(from)}.`;
        return 'The current pause window has completed.';
    })();

    const save = async (change: ScheduleChange, close?: () => void) => {
        try {
            setIsSaving(true);
            await onChange(change);
            close?.();
        } finally {
            setIsSaving(false);
        }
    };
    const handlePauseSave = () =>
        save(
            pauseIntent === 'ended' ? { kind: 'end', lastDay: pauseStartDate } : { kind: 'pause', from: pauseStartDate, backOn: resumeAutomatically ? pauseResumeDate : null },
            () => setPauseDialogOpen(false)
        );
    const handleResumeSave = () => save({ kind: kind === 'ended' ? 'restart' : 'resume', on: resumeOnDate }, () => setResumeDialogOpen(false));
    const handleCancelScheduled = () => save({ kind: endsLater ? 'cancel-end' : 'cancel-pause' });

    const openPauseEditor = (intent: 'paused' | 'ended') => {
        setPauseIntent(intent);
        setPauseDialogOpen(true);
    };

    const endsLater = kind === 'ends_later';
    const showActiveActions = kind === 'none' || kind === 'pause_over';
    const showPausedActions = kind === 'paused' || kind === 'ended';
    const showScheduledActions = kind === 'pauses_later' || endsLater;
    const resumeLabel = kind === 'ended' ? 'Restart chore' : 'Unpause';

    return (
        <>
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="space-y-1">
                    <Label className="text-sm">Schedule Status</Label>
                    <p className="text-xs text-muted-foreground">{statusDescription}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {showActiveActions ? (
                        <>
                            <Button type="button" variant="outline" onClick={() => openPauseEditor('paused')}>
                                Pause chore
                            </Button>
                            <Button type="button" variant="outline" onClick={() => openPauseEditor('ended')}>
                                End chore
                            </Button>
                        </>
                    ) : null}
                    {showScheduledActions ? (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => openPauseEditor(endsLater ? 'ended' : 'paused')}
                            >
                                {endsLater ? 'Edit end' : 'Edit pause'}
                            </Button>
                            <Button type="button" variant="outline" onClick={handleCancelScheduled} disabled={isSaving}>
                                {endsLater ? 'Cancel end' : 'Cancel pause'}
                            </Button>
                        </>
                    ) : null}
                    {showPausedActions ? (
                        <>
                            {pauseState?.mode === 'bounded' ? (
                                <Button type="button" variant="outline" onClick={() => openPauseEditor('paused')} disabled={isSaving}>
                                    Edit pause
                                </Button>
                            ) : null}
                            <Button type="button" variant="outline" onClick={() => setResumeDialogOpen(true)} disabled={isSaving}>
                                {resumeLabel}
                            </Button>
                        </>
                    ) : null}
                </div>
            </div>

            <Dialog open={pauseDialogOpen} onOpenChange={setPauseDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{pauseIntent === 'ended' ? `End ${title}` : `Pause ${title}`}</DialogTitle>
                        <DialogDescription>
                            {pauseIntent === 'ended'
                                ? 'Choose the last day this chore should still appear.'
                                : 'Choose when the pause begins and, optionally, when it should resume automatically.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div>
                            <Label htmlFor="chore-pause-start">{pauseIntent === 'ended' ? 'Last active day' : 'Pause begins'}</Label>
                            <Input
                                id="chore-pause-start"
                                type="date"
                                value={pauseStartDate}
                                min={choreStart(chore)}
                                onChange={(event) => setPauseStartDate(event.target.value)}
                            />
                        </div>
                        {pauseIntent === 'paused' ? (
                            <>
                                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                                    <div className="space-y-1">
                                        <Label htmlFor="chore-resume-automatically">Resume automatically</Label>
                                        <p className="text-xs text-muted-foreground">Leave this off for an open-ended pause.</p>
                                    </div>
                                    <Switch
                                        id="chore-resume-automatically"
                                        checked={resumeAutomatically}
                                        onCheckedChange={setResumeAutomatically}
                                    />
                                </div>
                                {resumeAutomatically ? (
                                    <div>
                                        <Label htmlFor="chore-pause-resume-date">Resume on</Label>
                                        <Input
                                            id="chore-pause-resume-date"
                                            type="date"
                                            value={pauseResumeDate}
                                            min={pauseStartDate || undefined}
                                            onChange={(event) => setPauseResumeDate(event.target.value)}
                                        />
                                    </div>
                                ) : null}
                            </>
                        ) : null}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setPauseDialogOpen(false)} disabled={isSaving}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={handlePauseSave} disabled={isSaving}>
                            {pauseIntent === 'ended' ? 'Save end' : 'Save pause'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={resumeDialogOpen} onOpenChange={setResumeDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{kind === 'ended' ? `Restart ${title}` : `Resume ${title}`}</DialogTitle>
                        <DialogDescription>
                            Choose the first day this chore should be active again. By default, it resumes on the next scheduled occurrence.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div>
                            <Label htmlFor="chore-resume-date">Resume on</Label>
                            <Input
                                id="chore-resume-date"
                                type="date"
                                value={resumeOnDate}
                                min={today}
                                onChange={(event) => setResumeOnDate(event.target.value)}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setResumeDialogOpen(false)} disabled={isSaving}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleResumeSave} disabled={isSaving}>
                            {resumeLabel}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
