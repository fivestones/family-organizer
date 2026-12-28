'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUp, Check, FileText, Flag, Image as Photo, Link2, Pencil, Plus, X } from 'lucide-react';
import { ThingIcon, ThingLabel } from '@/components/sync/things/ThingLabel';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MESSAGE_MARKS, pointerAt, type Message, type MessageImportance, type Pointer, type ShownMessage, type Thing } from '@/lib/data';
import { cn } from '@/lib/utils';
import { MARK_ICONS, Quote } from './MessageBubble';
import { letGo, pickFiles, type Outgoing, type PickedFile } from './outbox';
import type { People } from './people';
import { canRecord, Microphone, useVoice, VoiceBar } from './Voice';

/** The field grows with what is in it, to about this many lines. */
const MOST_TALL = 200;

/** What has been written and is ready to go. */
export type Said = Pick<Outgoing, 'body' | 'files' | 'importance'>;

/** What the message being written is about, and how that is changed. */
export interface Pointing {
    thing: Thing | null;
    /** What to point at with a tap, where it is about nothing yet. */
    offered: readonly Thing[];
    onPoint: (pointer: Pointer | null) => void;
    /** Opens what it is about. */
    onOpen: (thing: Thing) => void;
    /** To choose from everything in the app. */
    onPick: () => void;
}

interface ComposerProps {
    people: People;
    /** A parent can ask for a message to be acknowledged, and say that it is urgent or an announcement. */
    isParent: boolean;
    text: string;
    onText: (text: string) => void;
    /** Left out where every message is about the one thing. */
    pointing?: Pointing;
    /** Who it goes to, where that is chosen here, and whether anyone is. */
    to?: ReactNode;
    isToSomeone?: boolean;
    /** What the field is called. */
    label?: string;
    replyTo?: Message | null;
    onEndReply?: () => void;
    /** The message being changed: its words are in the field in place of what was being written, which waits. */
    editing?: ShownMessage | null;
    onEndEdit?: () => void;
    onSaveEdit?: (message: ShownMessage, body: string) => Promise<boolean>;
    /** Takes a message. One that answers `false` in the end did not take it, and it stays here. */
    onSend: (said: Said) => void | Promise<boolean>;
    onTyping?: (isTyping: boolean) => void;
}

const nothing = () => undefined;

export function Composer({
    people,
    isParent,
    text: draft,
    onText: setDraft,
    pointing,
    to,
    isToSomeone = true,
    label = 'Message',
    replyTo = null,
    onEndReply = nothing,
    editing = null,
    onEndEdit = nothing,
    onSaveEdit,
    onSend,
    onTyping = nothing,
}: ComposerProps) {
    const [reworded, setReworded] = useState('');
    const [isSaving, setSaving] = useState(false);
    const [files, setFiles] = useState<PickedFile[]>([]);
    const [importance, setImportance] = useState<MessageImportance>('normal');
    const [slide, setSlide] = useState(0);
    const field = useRef<HTMLTextAreaElement>(null);
    const picker = useRef<HTMLInputElement>(null);

    const text = editing ? reworded : draft;
    const mark = editing ? undefined : MESSAGE_MARKS.find((one) => one.importance === importance);
    const MarkIcon = mark ? MARK_ICONS[mark.importance] : null;
    const canSend = editing ? Boolean(reworded.trim()) && !isSaving : isToSomeone && !isSaving && (Boolean(draft.trim()) || files.length > 0);

    useEffect(() => {
        if (editing) setReworded(editing.body);
    }, [editing]);
    useEffect(() => {
        if (editing || replyTo) field.current?.focus();
    }, [editing, replyTo]);
    useLayoutEffect(() => {
        const box = field.current;
        if (!box) return;
        box.style.height = 'auto';
        box.style.height = `${Math.min(MOST_TALL, box.scrollHeight)}px`;
    }, [text]);
    // The pictures of files that were picked and not sent.
    const unsent = useRef(files);
    unsent.current = files;
    useEffect(() => () => letGo(unsent.current), []);

    const add = (picked: Iterable<File>) => setFiles((current) => [...current, ...pickFiles(picked)]);
    const drop = (file: PickedFile) => {
        letGo([file]);
        setFiles((current) => current.filter(({ id }) => id !== file.id));
    };

    const send = async () => {
        if (!canSend) return;
        onTyping(false);
        if (editing) {
            setSaving(true);
            const isSaved = reworded.trim() === editing.body || (await onSaveEdit?.(editing, reworded.trim()));
            setSaving(false);
            if (isSaved) onEndEdit();
            return;
        }
        void say(draft.trim(), files);
        field.current?.focus();
    };
    const say = async (body: string, carried: PickedFile[]) => {
        const taking = onSend({ body, files: carried, importance });
        if (taking) {
            setSaving(true);
            const isTaken = await taking;
            setSaving(false);
            if (!isTaken) {
                // A voice message has nowhere else to wait.
                setFiles(carried);
                return;
            }
        }
        setDraft('');
        setFiles([]);
        setImportance('normal');
    };

    const voice = useVoice((recorded, isToSend) => {
        if (isToSend && isToSomeone) void say('', [recorded]);
        else setFiles((current) => [...current, recorded]);
    });
    // The microphone is where Send is while there is nothing to send.
    const canSpeak = !editing && !draft.trim() && files.length === 0 && canRecord();

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && (editing || replyTo)) {
            event.preventDefault();
            if (editing) onEndEdit();
            else onEndReply();
            return;
        }
        // On a touch keyboard Return is a new line, as it is in Signal, and the arrow sends. An Enter that ends a word
        // being composed is not one to send with.
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
        event.preventDefault();
        void send();
    };
    const onPaste = (event: ClipboardEvent) => {
        const pasted = editing ? [] : Array.from(event.clipboardData.files);
        if (pasted.length === 0) return;
        event.preventDefault();
        add(pasted);
    };

    const round = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#2C6BED] focus-visible:ring-offset-1';
    const quiet = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5E5E5E] outline-none hover:bg-[#E9E9E9] focus-visible:ring-2 focus-visible:ring-[#2C6BED]';

    return (
        <div className="space-y-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
            {editing ? (
                <div className="flex items-center gap-2 text-sm font-medium text-[#1B1B1B]">
                    <Pencil className="h-4 w-4 text-[#5E5E5E]" aria-hidden />
                    <span className="flex-1">Edit message</span>
                    <button type="button" onClick={onEndEdit} className="rounded-full px-3 py-1 text-sm font-medium text-[#2C6BED] outline-none hover:bg-[#F0F0F0] focus-visible:ring-2 focus-visible:ring-[#2C6BED]">
                        Cancel
                    </button>
                </div>
            ) : replyTo ? (
                <div className="flex items-center gap-2">
                    <Quote message={replyTo} people={people} look="field" />
                    <button type="button" aria-label="Stop replying" onClick={onEndReply} className={quiet}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
            ) : null}
            {editing ? null : to}
            {editing || !pointing ? null : pointing.thing ? (
                <div role="group" aria-label="What it is about" className="flex">
                    <ThingLabel thing={pointing.thing} look="field" onOpen={() => pointing.onOpen(pointing.thing!)} onTakeOff={() => pointing.onPoint(null)} />
                </div>
            ) : pointing.offered.length > 0 ? (
                <div role="group" aria-label="What it is about" className="flex items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]">
                    <span className="shrink-0 text-xs text-[#5E5E5E]">About</span>
                    {pointing.offered.map((thing) => (
                        <button
                            key={thing.address}
                            type="button"
                            onClick={() => pointing.onPoint(pointerAt(thing))}
                            className="flex max-w-[14rem] shrink-0 items-center gap-1.5 rounded-full border border-[#D0D0D0] py-1 pl-2 pr-3 text-xs font-medium text-[#1B1B1B] outline-none hover:border-[#2C6BED] hover:bg-[#E3ECFD] focus-visible:ring-2 focus-visible:ring-[#2C6BED]"
                        >
                            <ThingIcon thing={thing} className="h-3.5 w-3.5 text-[#2C6BED]" />
                            <span className="truncate">{thing.name}</span>
                        </button>
                    ))}
                </div>
            ) : null}
            {mark && MarkIcon ? (
                <div className="flex items-center gap-2 rounded-lg bg-[#E3ECFD] py-1.5 pl-3 pr-1.5 text-[13px] text-[#1B1B1B]">
                    <MarkIcon className="h-4 w-4 shrink-0 text-[#2C6BED]" aria-hidden />
                    <span className="min-w-0 flex-1">
                        <span className="font-semibold">{mark.sent}.</span> {mark.about}
                    </span>
                    <button type="button" aria-label="Send it as a normal message" onClick={() => setImportance('normal')} className={quiet}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
            ) : null}
            {!editing && files.length > 0 ? (
                <ul className="flex gap-2 overflow-x-auto pb-1 pt-1.5" aria-label="Files to send">
                    {files.map((picked) => (
                        <li key={picked.id} className="relative shrink-0">
                            {picked.file.type.startsWith('image/') ? (
                                // eslint-disable-next-line @next/next/no-img-element -- It is still only in this browser.
                                <img src={picked.url} alt={picked.file.name} className="h-20 w-20 rounded-xl object-cover" />
                            ) : (
                                <span className="flex h-20 w-32 flex-col justify-between rounded-xl bg-[#F0F0F0] p-2.5 text-xs text-[#1B1B1B]">
                                    <FileText className="h-5 w-5 text-[#5E5E5E]" aria-hidden />
                                    <span className="truncate">{picked.file.name}</span>
                                </span>
                            )}
                            <button
                                type="button"
                                aria-label={`Leave out ${picked.file.name}`}
                                onClick={() => drop(picked)}
                                className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#5E5E5E] text-white outline-none hover:bg-[#1B1B1B] focus-visible:ring-2 focus-visible:ring-[#2C6BED]"
                            >
                                <X className="h-3.5 w-3.5" strokeWidth={3} />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}

            {voice.hasHint ? (
                <p role="status" className="text-center text-xs text-[#5E5E5E]">
                    Hold to record, and let go to send.
                </p>
            ) : null}
            <div className="relative flex items-end gap-1.5">
                {voice.phase ? <VoiceBar voice={voice} slide={slide} /> : null}
                {editing ? null : (
                    <>
                        {pointing ? (
                            <DropdownMenu>
                                <DropdownMenuTrigger aria-label="Add something" title="Add something" className={cn(round, 'text-[#1B1B1B] hover:bg-[#F0F0F0]')}>
                                    <Plus className="h-5 w-5" />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top" className="min-w-[14rem] rounded-xl p-1.5">
                                    <DropdownMenuItem onSelect={() => picker.current?.click()} className="rounded-lg p-2.5">
                                        <Photo className="mr-2.5 h-4 w-4 text-[#2C6BED]" />
                                        Photos and files
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onSelect={pointing.onPick} className="rounded-lg p-2.5">
                                        <Link2 className="mr-2.5 h-4 w-4 text-[#2C6BED]" />
                                        Something in the app
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : (
                            <button type="button" aria-label="Add photos and files" title="Add photos and files" onClick={() => picker.current?.click()} className={cn(round, 'text-[#1B1B1B] hover:bg-[#F0F0F0]')}>
                                <Plus className="h-5 w-5" />
                            </button>
                        )}
                        <input
                            ref={picker}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(event) => {
                                add(Array.from(event.target.files ?? []));
                                event.target.value = '';
                            }}
                        />
                    </>
                )}
                <textarea
                    ref={field}
                    value={text}
                    readOnly={isSaving}
                    rows={1}
                    placeholder="Message"
                    aria-label={label}
                    onChange={(event) => {
                        (editing ? setReworded : setDraft)(event.target.value);
                        if (!editing) onTyping(Boolean(event.target.value));
                    }}
                    onBlur={() => onTyping(false)}
                    onKeyDown={onKeyDown}
                    onPaste={onPaste}
                    // Under 16px, an iPhone zooms the whole page in on a field as it is pressed.
                    className="min-h-9 min-w-0 flex-1 resize-none rounded-[18px] bg-[#F0F0F0] px-4 py-[7px] text-base leading-[22px] text-[#1B1B1B] outline-none placeholder:text-[#6E6E6E] focus:ring-1 focus:ring-[#C6C6C6]"
                />
                {isParent && !editing ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger aria-label="Ask for an acknowledgment, or mark as urgent" title="Ask for an acknowledgment, or mark as urgent" className={cn(round, mark ? 'bg-[#E3ECFD] text-[#2C6BED]' : 'text-[#1B1B1B] hover:bg-[#F0F0F0]')}>
                            <Flag className="h-[18px] w-[18px]" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" side="top" className="w-80 rounded-xl p-1.5" onCloseAutoFocus={(event) => { event.preventDefault(); field.current?.focus(); }}>
                            {MESSAGE_MARKS.map((one) => {
                                const Icon = MARK_ICONS[one.importance];
                                const isOn = one.importance === importance;
                                return (
                                    <DropdownMenuItem key={one.importance} onSelect={() => setImportance(isOn ? 'normal' : one.importance)} className="items-start gap-3 rounded-lg p-2.5">
                                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#2C6BED]" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium">{one.name}</span>
                                            <span className="block text-xs text-[#5E5E5E]">{one.about}</span>
                                        </span>
                                        {isOn ? <Check className="mt-0.5 h-4 w-4 shrink-0" aria-label="Chosen" /> : null}
                                    </DropdownMenuItem>
                                );
                            })}
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}
                {voice.phase === 'held' || (canSpeak && !voice.phase) ? (
                    <Microphone voice={voice} onSlide={setSlide} className={round} />
                ) : (
                    <button
                        type="button"
                        aria-label={voice.phase ? 'Send voice message' : editing ? 'Save changes' : 'Send message'}
                        onClick={() => void (voice.phase ? voice.send() : send())}
                        // Pressing it does not put the keyboard away.
                        onPointerDown={(event) => event.preventDefault()}
                        disabled={!voice.phase && !canSend}
                        className={cn(round, 'bg-[#2C6BED] text-white hover:bg-[#1851B4] disabled:bg-[#E9E9E9] disabled:text-[#9A9A9A]')}
                    >
                        {editing && !voice.phase ? <Check className="h-5 w-5" strokeWidth={2.5} /> : <ArrowUp className="h-5 w-5" strokeWidth={2.5} />}
                    </button>
                )}
            </div>
        </div>
    );
}
