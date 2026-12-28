// How a message names what it is about (docs/discuss-anything.md, "What can be pointed at"): the kind of thing, and which.
// The web, the phone and the server all read and write addresses here, and nowhere else.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** The pages that can be talked about as a whole, with everything in them. */
export const PAGES = ['tasks', 'chores', 'calendar', 'money'] as const;
export type ThingPage = (typeof PAGES)[number];

/** Each kind of thing, and what names one of them. */
const NAMED_BY = {
    task_file: new RegExp(`^${UUID}$`),
    task: new RegExp(`^${UUID}$`),
    series: new RegExp(`^${UUID}$`),
    all: new RegExp(`^(${PAGES.join('|')})$`),
} as const;

export type ThingKind = keyof typeof NAMED_BY;
export const THING_KINDS = Object.keys(NAMED_BY) as ThingKind[];

/** `task:<id>`, `all:tasks` and so on. */
export type Address = `${ThingKind}:${string}`;

export const addressOf = (kind: ThingKind, id: string): Address => `${kind}:${id}`;
export const allOf = (page: ThingPage): Address => `all:${page}`;

/** What an address names, or `null` for anything that is not one. */
export function readAddress(text: unknown): { kind: ThingKind; id: string } | null {
    if (typeof text !== 'string') return null;
    const colon = text.indexOf(':');
    const id = text.slice(colon + 1);
    const kind = THING_KINDS.find((each) => each === text.slice(0, colon));
    return kind && NAMED_BY[kind].test(id) ? { kind, id } : null;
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
