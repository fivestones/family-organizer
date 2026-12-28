import { useMemo } from 'react';
import { currentDevice } from '../powersync/current';
import { useLiveRead } from '../powersync/live';
import { all, sqlFor, type Reader } from '../powersync/sql';
import { readDiscussed, saidIn } from './about';
import { isAddress, PAGES, allOf, type Address, type Pointer } from './address';
import { describeThing, type Thing } from './describe';
import { toPointer } from './pointer';
import { readThings, THING_TABLES, toThingRows, type RawThings } from './rows';
import { LINE_NAMES } from './ways-up';

// Narrowing a conversation down to what was said about something (docs/discuss-anything.md, "The filter"). All of a
// conversation is read once, and only what each message is about, so that choosing a step reads nothing.

/** How far up the filter looks: a thing, a message about anything at all, or every message. */
export type FilterStep = Address | 'anything' | 'all';

export interface MessageFilter {
    /** What it was opened from, whose ways up are its lines. `null` where nothing is chosen yet. */
    thing: Address | null;
    step: FilterStep;
    /** Whether messages about something in it count. */
    withInside: boolean;
    /** Whose messages, or `null` for anyone's. */
    authorId: string | null;
    /** Whether the matches stand alone, or in the conversation among everything else. */
    isAlone: boolean;
}

const COUNT = new Intl.NumberFormat('en-US');
/** How many messages, as a number and in words. */
export const countOf = (count: number): string => COUNT.format(count);
export const inMessages = (count: number): string => `${countOf(count)} message${count === 1 ? '' : 's'}`;

export const filterOn = (thing: Address | null): MessageFilter => ({ thing, step: thing ?? 'all', withInside: true, authorId: null, isAlone: true });

/** Whether it leaves anything out. */
export const isNarrowed = ({ step, authorId }: MessageFilter): boolean => step !== 'all' || authorId !== null;

export interface FilterChoice {
    step: FilterStep;
    /** What it is called on its line, and what it is called by itself: "Every time", and the chore's name. */
    name: string;
    called: string;
    /** How many messages choosing it shows. */
    count: number;
}

/** One line of the filter. */
export interface FilterLine {
    name: string;
    choices: FilterChoice[];
    /** Whether each is a step up from the one before it. Otherwise each is a thing to start from. */
    isWay: boolean;
}

export const chooseFrom = (filter: MessageFilter, { isWay }: FilterLine, step: FilterStep): MessageFilter => (isWay || !isAddress(step) ? { ...filter, step } : { ...filter, thing: step, step });

/** Everything said in a conversation, oldest first, as far as a filter needs to know. */
export interface Outline {
    said: ReadonlyArray<{ id: string; authorId: string | null; about: Address | null }>;
    /** What it has been about, as it is now, the latest first. */
    things: ReadonlyMap<string, Thing>;
}

interface RawOutline {
    said: Array<[id: string, authorId: string | null, about: string | null]>;
    pointers: Pointer[];
    rows: RawThings;
}

export async function readOutline(reader: Reader, threadId: string, thing: Address | null): Promise<RawOutline> {
    const said = await all<{ id: string; author_id: string | null; about: string | null }>(reader, saidIn().clearSelect().select(['id', 'author_id', 'about']).where('thread_id', '=', threadId).orderBy('created_at').orderBy('id'));
    const pointers = (await readDiscussed(reader, threadId)).flatMap((row) => toPointer(row) ?? []);
    // It can be opened from a thing nobody has said anything about here.
    if (thing && !pointers.some(({ address }) => address === thing)) pointers.push({ address: thing, name: '…', within: [] });
    return { said: said.map(({ id, author_id, about }) => [id, author_id, about]), pointers, rows: await readThings(reader, pointers.flatMap(({ address, within }) => [address, ...within])) };
}

export function toOutline({ said, pointers, rows }: RawOutline): Outline {
    const things = toThingRows(rows);
    return {
        said: said.map(([id, authorId, about]) => ({ id, authorId, about: isAddress(about) ? about : null })),
        things: new Map(pointers.map((pointer) => [pointer.address, describeThing(pointer, things)])),
    };
}

/** Whether a message about `about` is one of those at a step. `within` is what that thing is in. */
function isAt(step: FilterStep, withInside: boolean, about: Address | null, within: readonly Address[]): boolean {
    if (step === 'all') return true;
    if (about === null) return false;
    return step === 'anything' || step === about || (withInside && within.includes(step));
}

const withinOf = (things: Outline['things'], about: Address | null, otherwise: readonly Address[] = []) => (about && things.get(about)?.within) || otherwise;

/** Whether a message is one the filter shows, for one that is not in the outline: it is still on its way. */
export const passes = ({ things }: Outline, { step, withInside, authorId }: MessageFilter, message: { authorId: string | null; about: Pointer | null }): boolean =>
    (authorId === null || message.authorId === authorId) && isAt(step, withInside, message.about?.address ?? null, withinOf(things, message.about?.address ?? null, message.about?.within));

/** How many of the things talked about lately are offered to start from. */
const LATELY = 5;

export interface Filtered {
    lines: FilterLine[];
    /** What is being shown, in a word or two. */
    name: string;
    /** The messages it shows, oldest first. */
    ids: string[];
}

export function applyFilter({ said, things }: Outline, filter: MessageFilter): Filtered {
    const { thing, step, withInside, authorId } = filter;
    const theirs = authorId === null ? said : said.filter((each) => each.authorId === authorId);
    // Counted by what they are about first: a conversation has thousands of messages, and is about dozens of things.
    const about = new Map<Address | null, number>();
    for (const each of theirs) about.set(each.about, (about.get(each.about) ?? 0) + 1);
    const tally = Array.from(about, ([address, count]) => ({ address, count, within: withinOf(things, address) }));
    const choice = (at: FilterStep, name: string, called = name): FilterChoice => ({ step: at, name, called, count: tally.reduce((sum, { address, count, within }) => (isAt(at, withInside, address, within) ? sum + count : sum), 0) });

    const start = thing && things.get(thing);
    const lines: FilterLine[] = start
        ? [{ name: 'Just this', choices: [choice(start.address, start.inFull)], isWay: true }, ...start.ways.map(({ name, steps }) => ({ name, choices: steps.map((each) => choice(each.address, each.name, each.called)), isWay: true }))]
        : [
              { name: 'Lately', choices: Array.from(things.values()).filter(({ kind }) => kind !== null && kind !== 'all').slice(0, LATELY).map((each) => choice(each.address, each.inFull)), isWay: false },
              { name: 'Kinds', choices: PAGES.map((page) => choice(allOf(page), LINE_NAMES[page])), isWay: false },
          ].filter(({ choices }) => choices.length > 0);
    lines.push({ name: 'Everything', choices: [choice('anything', 'Anything in the app'), choice('all', 'All messages')], isWay: true });

    const chosen = lines.flatMap(({ choices }) => choices).find((each) => each.step === step);
    const shown = new Set(tally.filter(({ address, within }) => isAt(step, withInside, address, within)).map(({ address }) => address));
    return { lines, name: chosen?.called ?? things.get(step)?.inFull ?? '…', ids: theirs.filter((each) => shown.has(each.about)).map(({ id }) => id) };
}

/** Who has said anything in a conversation, whoever said the most first. */
export function authorsIn({ said }: Outline): string[] {
    const counts = new Map<string, number>();
    for (const { authorId } of said) if (authorId) counts.set(authorId, (counts.get(authorId) ?? 0) + 1);
    return Array.from(counts).sort(([, left], [, right]) => right - left).map(([id]) => id);
}

const NOTHING_SAID_YET: Outline = { said: [], things: new Map() };

export interface FilterRead extends Filtered {
    outline: Outline;
    isLoading: boolean;
}

const NOT_FILTERED: Filtered = { lines: [], name: '', ids: [] };

/** Live, while there is a filter. What it shows of a conversation, and what each step of it would. */
export function useMessageFilter(threadId: string, filter: MessageFilter | null): FilterRead {
    const thing = filter?.thing ?? null;
    const { data: outline, isLoading } = useLiveRead(currentDevice().db, ['messages', ...THING_TABLES], (reader) => readOutline(reader, threadId, thing), toOutline, NOTHING_SAID_YET, [threadId, thing], { enabled: filter !== null });
    const filtered = useMemo(() => (filter ? applyFilter(outline, filter) : NOT_FILTERED), [filter, outline]);
    return { ...filtered, outline, isLoading };
}

/** How many messages of its conversation are as new as this one, or newer: what must be read for it to be there. `null` where it is not in it. */
export async function readDistance(reader: Reader, threadId: string, messageId: string): Promise<number | null> {
    const [found] = await all<{ created_at: string | null }>(reader, sqlFor.selectFrom('messages').select('created_at').where('id', '=', messageId).where('thread_id', '=', threadId));
    if (!found) return null;
    const [counted] = await all<{ count: number }>(reader, sqlFor.selectFrom('messages').select((each) => each.fn.countAll<number>().as('count')).where('thread_id', '=', threadId).where('created_at', '>=', found.created_at));
    return Number(counted?.count ?? 0);
}

/** Asks this device how far back in its conversation a message is. */
export const distanceTo = (threadId: string, messageId: string): Promise<number | null> => currentDevice().db.readTransaction((transaction) => readDistance(transaction, threadId, messageId));
