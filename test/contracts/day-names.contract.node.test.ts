import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The new screens write a day one way: `dayName` and the names made from it, in packages/data. This finds a screen
// that writes one with options of its own, which is how forty of them came to disagree.

const ROOT = path.resolve(__dirname, '../..');

/** What writes a date out, whatever it is called on. A time of day on its own, and a number, are not dates. */
const WAYS = [
    /\.toLocaleDateString\(/,
    /\.toLocaleString\((?!undefined, \{ (?:minimum|maximum)FractionDigits)/,
    /\b(?:weekday|dateStyle)\s*:\s*'/,
    /\bmonth\s*:\s*'(?:long|short|narrow|numeric)'/,
    // date-fns, with a month's or a weekday's name or one of its own ready-made dates.
    /\bformat\(.*'[^']*(?:MMM|EEE|PP|\bdo\b)[^']*'\)/,
    /\bformatDay\b/,
];

/** A calendar's own month labels, which name no day. */
const MONTH_LABELS: Record<string, RegExp> = {
    'components/sync/calendar/Calendar.tsx': /toLocaleDateString\(undefined, \{ month: '(?:long|short)' \}\)|format\([^']*'MMMM'\)/g,
    'components/sync/chores/ChoreCalendarView.tsx': /toLocaleString\('default', \{ month: 'short', timeZone: 'UTC' \}\)/g,
};

function filesUnder(directory: string): string[] {
    return readdirSync(path.join(ROOT, directory), { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.(?:tsx?|js)$/.test(file))
        .map((file) => path.join(directory, file));
}

const ownWays = (source: string) => source.split('\n').flatMap((line, index) => (WAYS.some((way) => way.test(line)) ? [`${index + 1}: ${line.trim()}`] : []));

describe('a day on a new screen', () => {
    it('is written by the shared names, in every file', () => {
        const files = [...filesUnder('components/sync'), ...filesUnder('app/sync'), ...filesUnder('mobile/src/powersync'), ...filesUnder('mobile/app/sync')];
        expect(files.length).toBeGreaterThan(150);
        const found = files.flatMap((file) => {
            const source = readFileSync(path.join(ROOT, file), 'utf8');
            const labels = MONTH_LABELS[file];
            return ownWays(labels ? source.replace(labels, '') : source).map((line) => `${file}:${line}`);
        });
        expect(found).toEqual([]);
    });

    it('would be caught in each of the ways the screens used to write one', () => {
        for (const line of [
            "date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })",
            'new Date(entry.createdAt).toLocaleString()',
            "    weekday: 'long',",
            "format(new Date(day + 'T00:00:00'), 'EEE, MMM d')",
            "format(day, 'PPP')",
            "formatDay(day, { day: 'numeric' })",
        ])
            expect(ownWays(line), line).toHaveLength(1);
        for (const line of ["format(day, 'yyyy-MM-dd')", 'value.toLocaleString(undefined, { maximumFractionDigits: 2 })', "date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })"])
            expect(ownWays(line), line).toEqual([]);
    });
});
