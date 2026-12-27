'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronUp, Lock, Mic } from 'lucide-react';
import { toast } from '@/components/ui/use-toast';
import { LONGEST_VOICE_MS, playingTime, SHORTEST_VOICE_MS, slidTo } from '@/lib/data';
import { cn } from '@/lib/utils';
import { stopPlaying } from './MessageFiles';
import type { PickedFile } from './outbox';
import { voiceFile } from './voice-file';

const LOOK_MS = 100;
const HINT_MS = 3000;

/** A browser gives the microphone only to a page that came over a secure connection. */
export const canRecord = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/** `held` while the microphone is, and `locked` once it goes on without that. */
type Phase = 'held' | 'locked';

interface Run {
    recorder: MediaRecorder;
    since: number;
    /** All that it recorded, once it has stopped. */
    recorded: Promise<Blob>;
}

export interface Voice {
    phase: Phase | null;
    seconds: number;
    hasHint: boolean;
    begin: (how: Phase) => Promise<void>;
    lock: () => void;
    cancel: () => void;
    send: () => Promise<void>;
}

const release = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

function sayWhyNot(problem: unknown) {
    const name = problem instanceof Error || problem instanceof DOMException ? problem.name : '';
    const [title, description] =
        name === 'NotAllowedError'
            ? ['The microphone is off', 'To record voice messages, let this site use the microphone in your browser’s settings.']
            : name === 'NotFoundError'
              ? ['No microphone', 'This device has none to record with.']
              : ['Unable to record', (problem instanceof Error && problem.message) || 'Please try again.'];
    toast({ title, description, variant: 'destructive' });
}

/**
 * Records a voice message. `onRecorded` is given it, and whether it is to go now: one that ended by itself, when the
 * microphone was taken away or it was as long as it may be, is for its speaker to send.
 */
export function useVoice(onRecorded: (file: PickedFile, isToSend: boolean) => void): Voice {
    const [phase, setPhase] = useState<Phase | null>(null);
    const [seconds, setSeconds] = useState(0);
    const [hasHint, setHint] = useState(false);
    /** The one being recorded, which is empty until the browser has given the microphone. */
    const current = useRef<{ run: Run | null } | null>(null);

    const end = () => {
        const run = current.current?.run ?? null;
        current.current = null;
        setPhase(null);
        if (run && run.recorder.state !== 'inactive') run.recorder.stop();
        return run;
    };
    const finish = async (isToSend: boolean) => {
        if (!current.current) return;
        const run = end();
        if (!run || Date.now() - run.since < SHORTEST_VOICE_MS) return setHint(true);
        try {
            onRecorded(await voiceFile(await run.recorded), isToSend);
        } catch (problem) {
            sayWhyNot(problem);
        }
    };
    const latest = useRef(finish);
    latest.current = finish;

    const begin = async (how: Phase) => {
        if (current.current) return;
        const mine: { run: Run | null } = { run: null };
        current.current = mine;
        setSeconds(0);
        setHint(false);
        setPhase(how);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            // It was let go before it could begin, as it is to answer the browser's question.
            if (current.current !== mine) return release(stream);
            stopPlaying();
            const recorder = new MediaRecorder(stream);
            const parts: Blob[] = [];
            const recorded = new Promise<Blob>((resolve) => {
                recorder.addEventListener('dataavailable', ({ data }) => parts.push(data));
                recorder.addEventListener('stop', () => {
                    release(stream);
                    resolve(new Blob(parts, { type: recorder.mimeType }));
                    // The microphone was taken away.
                    if (current.current === mine) void latest.current(false);
                });
            });
            recorder.start();
            mine.run = { recorder, since: Date.now(), recorded };
        } catch (problem) {
            if (current.current === mine) end();
            sayWhyNot(problem);
        }
    };

    useEffect(() => {
        if (!phase) return undefined;
        const timer = setInterval(() => {
            const since = current.current?.run?.since;
            if (!since) return;
            const lasted = Date.now() - since;
            setSeconds(Math.floor(lasted / 1000));
            if (lasted >= LONGEST_VOICE_MS) void latest.current(false);
        }, LOOK_MS);
        return () => clearInterval(timer);
    }, [phase]);
    useEffect(() => {
        if (!hasHint) return undefined;
        const timer = setTimeout(() => setHint(false), HINT_MS);
        return () => clearTimeout(timer);
    }, [hasHint]);
    // The page was left.
    useEffect(
        () => () => {
            const run = current.current?.run;
            current.current = null;
            if (run && run.recorder.state !== 'inactive') run.recorder.stop();
        },
        []
    );

    return { phase, seconds, hasHint, begin, lock: () => setPhase('locked'), cancel: () => void end(), send: () => finish(true) };
}

/** The microphone. Held, it records; let go, it sends; slid left, it throws away; slid up, it goes on by itself. */
export function Microphone({ voice, onSlide, className }: { voice: Voice; onSlide: (across: number) => void; className: string }) {
    const from = useRef<{ x: number; y: number } | null>(null);
    const isHeld = voice.phase === 'held';
    const letGo = () => {
        if (!from.current) return false;
        from.current = null;
        onSlide(0);
        return true;
    };
    return (
        <div className="relative shrink-0">
            {isHeld ? (
                <div aria-hidden className="pointer-events-none absolute bottom-14 left-0 flex h-14 w-9 flex-col items-center justify-evenly rounded-full bg-[#F0F0F0] text-[#5E5E5E]">
                    <Lock className="h-4 w-4" />
                    <ChevronUp className="h-4 w-4" />
                </div>
            ) : null}
            <button
                type="button"
                aria-label="Record a voice message"
                title="Hold to record, and let go to send"
                // A finger that stays on it neither scrolls the page nor selects anything.
                style={{ touchAction: 'none', WebkitTouchCallout: 'none' }}
                className={cn(className, 'relative select-none transition-transform', isHeld ? 'z-10 scale-150 bg-[#D32F2F] text-white' : 'text-[#1B1B1B] hover:bg-[#F0F0F0]')}
                onContextMenu={(event) => event.preventDefault()}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    from.current = { x: event.clientX, y: event.clientY };
                    void voice.begin('held');
                }}
                onPointerMove={(event) => {
                    if (!from.current) return;
                    const across = event.clientX - from.current.x;
                    const to = slidTo(across, event.clientY - from.current.y);
                    onSlide(Math.min(0, across));
                    if (!to) return;
                    letGo();
                    if (to === 'lock') voice.lock();
                    else voice.cancel();
                }}
                onPointerUp={() => void (letGo() && voice.send())}
                onPointerCancel={() => void (letGo() && voice.send())}
                // Pressed with a key it is not held, and records until it is sent.
                onClick={(event) => void (event.detail === 0 && voice.begin('locked'))}
            >
                <Mic className="h-5 w-5" />
            </button>
        </div>
    );
}

/** Lies over the field while something is recorded. */
export function VoiceBar({ voice, slide }: { voice: Voice; slide: number }) {
    return (
        <div data-testid="voice-bar" className="absolute inset-y-0 left-0 right-[42px] z-10 flex items-center gap-2 bg-white pl-3 text-sm">
            <span aria-hidden className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#D32F2F]" />
            <span role="timer" aria-label="Recording" className="min-w-10 text-base tabular-nums text-[#1B1B1B]">
                {playingTime(voice.seconds)}
            </span>
            {voice.phase === 'held' ? (
                <span className="flex flex-1 items-center justify-center gap-1 text-[#5E5E5E]" style={{ transform: `translateX(${slide}px)`, opacity: Math.max(0.2, 1 + slide / 90) }}>
                    <ChevronLeft className="h-4 w-4" aria-hidden />
                    Slide to cancel
                </span>
            ) : (
                <span className="flex-1 text-right">
                    <button type="button" aria-label="Cancel the recording" onClick={voice.cancel} className="h-9 rounded-full px-3 font-medium text-[#D32F2F] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                        Cancel
                    </button>
                </span>
            )}
        </div>
    );
}
