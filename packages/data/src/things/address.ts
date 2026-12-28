// How a message names what it is about (docs/discuss-anything.md, "What can be pointed at"): the kind of thing, and which.
// The web, the phone and the server all read and write addresses here, and nowhere else.

import type { Day } from '../chores/types';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const DAY = '[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])';

/** The pages that can be talked about as a whole, with everything in them. */
export const PAGES = ['tasks', 'chores', 'calendar', 'money'] as const;
export type ThingPage = (typeof PAGES)[number];

const ONE = new RegExp(`^${UUID}$`);
const ONE_TIME = new RegExp(`^${UUID}\\.${DAY}$`);

/** Each kind of thing, and what names one of them. */
const NAMED_BY = {
    task_file: ONE,
    task: ONE,
    series: ONE,
    chore: ONE,
    chore_on: ONE_TIME,
    event: ONE,
    event_on: ONE_TIME,
    all: new RegExp(`^(${PAGES.join('|')})$`),
} as const;

export type ThingKind = keyof typeof NAMED_BY;
export const THING_KINDS = Object.keys(NAMED_BY) as ThingKind[];

/** What each kind that is one time of something is a time of: today's turn at a chore, one Saturday of soccer. */
export const TIME_OF = { chore_on: 'chore', event_on: 'event' } as const satisfies Partial<Record<ThingKind, ThingKind>>;
export type TimeKind = keyof typeof TIME_OF;

/** `task:<id>`, `chore_on:<id>.2027-03-01`, `all:tasks` and so on. */
export type Address = `${ThingKind}:${string}`;

export const addressOf = (kind: Exclude<ThingKind, TimeKind>, id: string): Address => `${kind}:${id}`;
/** One time of something. An event's day is the one it has on the event's own clock, and stays that if it is moved. */
export const addressOn = (kind: TimeKind, id: string, day: Day): Address => `${kind}:${id}.${day}`;
export const allOf = (page: ThingPage): Address => `all:${page}`;

/** What an address names, with the day of one time of something, or `null` for anything that is not an address. */
export function readAddress(text: unknown): { kind: ThingKind; id: string; day?: Day } | null {
    if (typeof text !== 'string') return null;
    const colon = text.indexOf(':');
    const named = text.slice(colon + 1);
    const kind = THING_KINDS.find((each) => each === text.slice(0, colon));
    if (!kind || !NAMED_BY[kind].test(named)) return null;
    if (!(kind in TIME_OF)) return { kind, id: named };
    const [id = '', day] = named.split('.');
    return { kind, id, day };
}

export const isAddress = (text: unknown): text is Address => readAddress(text) !== null;

/** What a message says it is about: the thing, with what it was called and what it was in then, for once it is gone. */
export interface Pointer {
    address: Address;
    name: string;
    /** From the nearest to the furthest. */
    within: readonly Address[];
}

/** A name on a pointer is no longer than this, and a thing is in no more than this many others. */
export const LONGEST_NAME = 200;
export const MOST_WITHIN = 20;

/** What someone sent as a pointer, held to its form, or `null` for something that is not one. */
export function checkedPointer(value: unknown): Pointer | null {
    const { address, name, within } = (value ?? {}) as Record<string, unknown>;
    const called = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, LONGEST_NAME) : '';
    if (!isAddress(address) || !called || !Array.isArray(within) || within.length > MOST_WITHIN || !within.every(isAddress)) return null;
    return { address, name: called, within };
}
