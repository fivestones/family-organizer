'use client';

import { useMemo, useRef, useState, type SyntheticEvent } from 'react';
import dynamic from 'next/dynamic';
import { Pause, Play } from 'lucide-react';
import { getAttachmentKind, getProtectedAttachmentPath, normalizeAttachment } from '@family-organizer/shared-core';
import { fileSize, loudness, playingTime, type MessageFile } from '@/lib/data';
import { cn } from '@/lib/utils';

// What a message carries, in its bubble: photos and videos edge to edge, a recording to play where it is, and any other
// file to open.

const PhotoViewer = dynamic(() => import('./PhotoViewer'), { ssr: false });
const AttachmentPreviewDialog = dynamic(() => import('@/components/attachments/AttachmentCollection').then((module) => module.AttachmentPreviewDialog), { ssr: false });

/** A file still being sent is shown from this browser, and any other from the server. */
export const whereOf = (url: string) => (url.startsWith('blob:') ? url : getProtectedAttachmentPath(url));

const BARS = 34;
/** A photo is as wide as its bubble may be, unless that makes it taller than this. */
const MOST_TALL = 360;
const WIDE = 300;

/** As wide as a photo with words under it is at the least, so that they can be read. */
const LEAST_WIDE = 210;
const widthAlone = ({ width, height }: MessageFile) => (width && height ? Math.min(WIDE, Math.round((MOST_TALL * width) / height)) : null);
/** How wide a bubble with a photo and words in it is: as the photo, so that the words stay under it. */
export function widthOf({ body, attachments: [first, ...more] }: { body: string; attachments: MessageFile[] }): number | undefined {
    const alone = body && first && more.length === 0 && getAttachmentKind(first) === 'image' ? widthAlone(first) : null;
    return alone === null ? undefined : Math.max(LEAST_WIDE, alone);
}

/** One recording at a time: starting one stops the other. */
let playing: HTMLAudioElement | null = null;
/** Quiets whichever is playing. */
export const stopPlaying = () => playing?.pause();

function Recording({ file, isOwn }: { file: MessageFile; isOwn: boolean }) {
    const audio = useRef<HTMLAudioElement>(null);
    const [isPlaying, setPlaying] = useState(false);
    const [at, setAt] = useState(0);
    const [length, setLength] = useState(file.durationSec ?? 0);
    const bars = useMemo(() => loudness(file.waveformPeaks, BARS), [file.waveformPeaks]);
    const learnLength = ({ currentTarget: { duration } }: SyntheticEvent<HTMLAudioElement>) => {
        if (Number.isFinite(duration) && duration > 0) setLength(duration);
    };
    const toggle = () => {
        const player = audio.current;
        if (!player) return;
        if (!player.paused) return player.pause();
        if (playing !== player) stopPlaying();
        playing = player;
        void player.play().catch(() => setPlaying(false));
    };
    const seek = (to: number) => {
        setAt(to);
        if (audio.current) audio.current.currentTime = to;
    };

    return (
        <div className="flex w-[17rem] max-w-full items-center gap-3 px-3 py-2">
            <audio
                ref={audio}
                src={whereOf(file.url)}
                preload="none"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={({ currentTarget }) => setAt(currentTarget.currentTime)}
                onLoadedMetadata={learnLength}
                onDurationChange={learnLength}
                onEnded={() => {
                    setPlaying(false);
                    seek(0);
                }}
            />
            <button
                type="button"
                aria-label={`${isPlaying ? 'Pause' : 'Play'} ${file.name}`}
                onClick={toggle}
                className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2', isOwn ? 'bg-white/25 text-white focus-visible:ring-white' : 'bg-white text-[#1B1B1B] focus-visible:ring-[#2C6BED]')}
            >
                {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 translate-x-0.5 fill-current" />}
            </button>
            <div className="min-w-0 flex-1" title={file.name}>
                <div className="relative flex h-8 items-center gap-[2px]">
                    {bars.map((loud, index) => (
                        <span
                            key={index}
                            aria-hidden
                            className={cn('flex-1 rounded-full', isOwn ? 'bg-white' : 'bg-[#1B1B1B]', length > 0 && (index + 0.5) / BARS <= at / length ? 'opacity-100' : 'opacity-35')}
                            style={{ height: `${Math.max(12, Math.round(loud * 100))}%` }}
                        />
                    ))}
                    <input
                        type="range"
                        aria-label={`Where in ${file.name}`}
                        aria-valuetext={playingTime(at)}
                        min={0}
                        max={length || 1}
                        step={0.1}
                        value={Math.min(at, length || 1)}
                        disabled={length === 0}
                        onChange={(event) => seek(Number(event.target.value))}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                    />
                </div>
                <div className="text-[11px] tabular-nums opacity-75">{playingTime(isPlaying || at > 0 ? at : length)}</div>
            </div>
        </div>
    );
}

function Photos({ files, hasWords, onOpen }: { files: MessageFile[]; hasWords: boolean; onOpen: (index: number) => void }) {
    const shown = files.slice(0, 4);
    const isOne = files.length === 1;
    return (
        <div className={cn('grid gap-[2px]', isOne ? 'grid-cols-1' : 'w-[300px] max-w-full grid-cols-2')}>
            {shown.map((file, index) => {
                const alone = isOne ? widthAlone(file) : null;
                // Its place is kept while it loads, so that the conversation does not move under whoever reads it.
                const place = alone === null ? undefined : { width: hasWords ? '100%' : alone, aspectRatio: `${file.width} / ${file.height}` };
                const more = files.length - shown.length;
                return (
                    <button
                        key={file.id}
                        type="button"
                        aria-label={`Open ${file.name}`}
                        onClick={() => onOpen(index)}
                        style={place}
                        className={cn('relative block min-w-[8rem] max-w-full overflow-hidden bg-black/5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white', !isOne && 'aspect-square min-w-0', shown.length === 3 && index === 0 && 'col-span-2 aspect-[2/1]')}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element -- It is served by a route that asks who is reading. */}
                        <img src={whereOf(file.url)} alt={file.name} loading="lazy" className={cn('h-full w-full object-cover', isOne && !place && 'max-h-[360px] max-w-[300px]')} />
                        {more > 0 && index === shown.length - 1 ? <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-2xl font-semibold text-white">+{more}</span> : null}
                    </button>
                );
            })}
        </div>
    );
}

/** Documents, and whatever else there is no way to show. */
function OtherFile({ file, isOwn, onOpen }: { file: MessageFile; isOwn: boolean; onOpen: () => void }) {
    const kind = getAttachmentKind(file);
    const inside = (
        <>
            <span className={cn('flex h-11 w-9 shrink-0 items-end justify-center rounded-md rounded-tr-xl pb-1.5 text-[9px] font-bold uppercase', isOwn ? 'bg-white/90 text-[#2C6BED]' : 'bg-white text-[#5E5E5E]')} aria-hidden>
                {(file.name.includes('.') ? file.name.split('.').pop() : kind)?.slice(0, 4)}
            </span>
            <span className="min-w-0 text-left">
                <span className="block truncate text-sm font-medium">{file.name}</span>
                <span className="block text-xs opacity-75">{fileSize(file.sizeBytes)}</span>
            </span>
        </>
    );
    const look = 'flex w-full min-w-[12rem] items-center gap-3 px-3 py-2 outline-none focus-visible:underline';
    return kind === 'pdf' || kind === 'text' ? (
        <button type="button" onClick={onOpen} className={look}>
            {inside}
        </button>
    ) : (
        <a href={whereOf(file.url)} target="_blank" rel="noreferrer" className={look}>
            {inside}
        </a>
    );
}

export function MessageFiles({ files, hasWords, isOwn }: { files: MessageFile[]; hasWords: boolean; isOwn: boolean }) {
    const [photo, setPhoto] = useState<number | null>(null);
    const [opened, setOpened] = useState<MessageFile | null>(null);
    const photos = files.filter((file) => getAttachmentKind(file) === 'image');

    return (
        <>
            {photos.length > 0 ? <Photos files={photos} hasWords={hasWords} onOpen={setPhoto} /> : null}
            {files.map((file) => {
                const kind = getAttachmentKind(file);
                if (kind === 'image') return null;
                if (kind === 'audio') return <Recording key={file.id} file={file} isOwn={isOwn} />;
                if (kind === 'video') {
                    return (
                        <video
                            key={file.id}
                            controls
                            playsInline
                            preload={file.thumbnailUrl ? 'none' : 'metadata'}
                            poster={file.thumbnailUrl ? whereOf(file.thumbnailUrl) : undefined}
                            src={whereOf(file.url)}
                            aria-label={file.name}
                            className="block max-h-[360px] w-[300px] max-w-full bg-black"
                        />
                    );
                }
                return <OtherFile key={file.id} file={file} isOwn={isOwn} onOpen={() => setOpened(file)} />;
            })}
            {photo !== null ? <PhotoViewer photos={photos.map(({ name, url }) => ({ name, src: whereOf(url) }))} index={photo} onClose={() => setPhoto(null)} /> : null}
            {opened ? <AttachmentPreviewDialog attachment={normalizeAttachment(opened)} onClose={() => setOpened(null)} /> : null}
        </>
    );
}
