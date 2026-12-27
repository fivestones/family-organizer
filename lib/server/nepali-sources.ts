import 'server-only';

import { addDays, daysBetween } from '@family-organizer/data/chores/family-day';
import type { Day } from '@family-organizer/data/chores/types';

// The published Nepali calendars the server reads. Nobody publishes the committee's calendar as data, so these are the
// pages people look at, each kept by somebody else. A page is only believed as far as it holds together: every date of
// the month once, each on the day after the one before, and each month beginning where the last one ended.

/** What a published calendar says of a year. */
export interface PublishedYear {
    /** Baisakh 1. */
    first: Day;
    /** From Baisakh to Chait. */
    lengths: number[];
}

/** Gets a page as text. Throws when it cannot be had. */
export type GetPage = (url: string) => Promise<string>;

export interface NepaliSource {
    name: string;
    /** `expected` is where the app has each month begin, from 0 to 11. `null` when the pages do not make sense. */
    read(year: number, expected: readonly Day[], get: GetPage): Promise<PublishedYear | null>;
}

/** A date in a month's page: the Nepali one, and which day of its own month the Gregorian one is. */
interface Cell {
    date: number;
    on: number;
}

/** A calendar can be a day out from what was expected, or two. Further than this it is not the month that was asked for. */
const FURTHEST_DAYS = 3;

/** Where a month begins and how long it is, if its page gives each of its dates once and in order. */
export function monthOf(cells: readonly Cell[], expected: Day): { first: Day; length: number } | null {
    const dates = [...cells].sort((left, right) => left.date - right.date);
    if (dates.length < 29 || dates.length > 32 || dates.some(({ date }, index) => date !== index + 1)) return null;
    for (let off = -FURTHEST_DAYS; off <= FURTHEST_DAYS; off += 1) {
        const first = addDays(expected, off);
        if (dates.every(({ on }, index) => Number(addDays(first, index).slice(8)) === on)) return { first, length: dates.length };
    }
    return null;
}

/** A year from its twelve months, if each begins the day after the last one ended. */
export function yearOf(months: ReadonlyArray<ReturnType<typeof monthOf>>): PublishedYear | null {
    const read = months.filter((month) => month !== null);
    if (read.length !== 12 || read.some((month, index) => index > 0 && daysBetween(read[index - 1]!.first, month.first) !== read[index - 1]!.length)) return null;
    return { first: read[0]!.first, lengths: read.map(({ length }) => length) };
}

const plain = (html: string) => html.replace(/<[^>]*>|&nbsp;|\s/g, '').replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
const asCell = (nepali: string | undefined, gregorian: string | undefined): Cell[] => {
    const [date, on] = [plain(nepali ?? ''), plain(gregorian ?? '')];
    return /^\d{1,2}$/.test(date) && /^\d{1,2}$/.test(on) ? [{ date: Number(date), on: Number(on) }] : [];
};

/** Its page for a month carries the data of the one before and the one after as well, so four pages hold a year. */
export const hamroPatro: NepaliSource = {
    name: 'Hamro Patro',
    async read(year, expected, get) {
        const months: Cell[][] = Array.from({ length: 12 }, () => []);
        for (const middle of [2, 5, 8, 11]) {
            const page = await get(`https://www.hamropatro.com/en/calendar/${year}/${middle}`);
            for (const [, on, bsYear, month, date] of Array.from(page.matchAll(/"year_ad":\d+,"month_ad":\d+,"day_ad":(\d+),"year_bs":(\d+),"month_bs":(\d+),"day_bs":(\d+)/g))) {
                const held = Number(bsYear) === year ? months[Number(month) - 1] : undefined;
                // The days a month shares a page with are given again in their own.
                if (held && !held.some((cell) => cell.date === Number(date))) held.push({ date: Number(date), on: Number(on) });
            }
        }
        return yearOf(months.map((cells, month) => monthOf(cells, expected[month]!)));
    },
};

export const rat32: NepaliSource = {
    name: 'nepalicalendar.rat32.com',
    async read(year, expected, get) {
        const months: Array<ReturnType<typeof monthOf>> = [];
        for (let month = 1; month <= 12; month += 1) {
            const page = await get(`https://nepalicalendar.rat32.com/index_nep.php?year=${year}&month=${month}`);
            const cells = page
                .split('class="cells"')
                .slice(1)
                .flatMap((cell) => asCell(/id="nday"\s*>([\s\S]*?)<\/div>/.exec(cell)?.[1], /id="eday"\s*>([\s\S]*?)<\/div>/.exec(cell)?.[1]));
            months.push(monthOf(cells, expected[month - 1]!));
        }
        return yearOf(months);
    },
};

const ASHESH_MONTHS = ['Baishakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];
export const ashesh: NepaliSource = {
    name: 'ashesh.com.np',
    async read(year, expected, get) {
        const months: Array<ReturnType<typeof monthOf>> = [];
        for (const [month, name] of Array.from(ASHESH_MONTHS.entries())) {
            const page = await get(`https://www.ashesh.com.np/nepali-calendar/?year=${year}&month=${name}`);
            const cells = page
                .split(/class='date_np'[^>]*>/)
                .slice(1)
                .flatMap((cell) => asCell(/^([\s\S]*?)<\/div>/.exec(cell)?.[1], /class='date_en'[^>]*>([\s\S]*?)<\/div>/.exec(cell)?.[1]));
            months.push(monthOf(cells, expected[month]!));
        }
        return yearOf(months);
    },
};

export const NEPALI_SOURCES: readonly NepaliSource[] = [hamroPatro, rat32, ashesh];

/** What at least two of them say. `null` when no two say the same. */
export function agreedYear(said: ReadonlyArray<PublishedYear | null>): PublishedYear | null {
    const same = (left: PublishedYear, right: PublishedYear) => left.first === right.first && left.lengths.join() === right.lengths.join();
    return said.find((one, index) => one !== null && said.some((other, at) => at > index && other !== null && same(one, other))) ?? null;
}

// Fetching them, as a considerate visitor: one page at a time with a pause between, and giving up on one that is slow or
// far larger than it should be. They are told nothing of who is asking.

const PAUSE_MS = 1500;
const TIMEOUT_MS = 30_000;
const LARGEST_PAGE = 8 * 1024 * 1024;

export async function fetchPage(url: string, { fetchImpl = fetch, pauseMs = PAUSE_MS }: { fetchImpl?: typeof fetch; pauseMs?: number } = {}): Promise<string> {
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
    const response = await fetchImpl(url, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; calendar-check)', Accept: 'text/html' } });
    if (!response.ok || !response.body) throw new Error(`${new URL(url).hostname} answered ${response.status}.`);
    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let text = '';
    for (let size = 0; ; ) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > LARGEST_PAGE) {
            await reader.cancel();
            throw new Error(`${new URL(url).hostname} sent far more than a page.`);
        }
        text += decoder.decode(value, { stream: true });
    }
}
