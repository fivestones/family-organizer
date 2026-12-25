// What this device changed on InstantDB and has not seen confirmed (docs/powersync-migration.md, "The cutover
// protocol"). InstantDB holds unsent changes itself but cannot say how many there are, or what they were. So each is
// written down here as it is made and crossed out when it is confirmed, and what is left over is counted, shown, and
// made again by hand. It is read on PowerSync too, for what a device had not sent when the family moved.

/** Where lines are kept: `localStorage`, or what a phone has like it. Each is a key of its own, so tabs never overwrite each other. */
export interface JournalStore {
    entries(): Array<[key: string, value: string]>;
    set(key: string, value: string): void;
    remove(key: string): void;
}

export interface JournalLine {
    /** The id InstantDB gave the change. */
    id: string;
    /** When it was made, ISO 8601. */
    at: string;
    by: string | null;
    /** What it was, in words for a person. */
    what: string;
    /**
     * waiting: not confirmed yet. kept: not confirmed, and the screen was told it is safe, as with no network.
     * refused: turned down after that. unknown: neither confirmed nor waiting any more.
     */
    state: 'waiting' | 'kept' | 'refused' | 'unknown';
}

export const JOURNAL_PREFIX = 'family-organizer.journal.';

export class Journal {
    private readonly listeners = new Set<() => void>();
    /** Compares the lines with what InstantDB is still holding. Set by whoever attaches the journal to it. */
    reconcile: () => Promise<void> = async () => undefined;

    constructor(private readonly store: JournalStore) {}

    /** Every line, the oldest first. */
    lines(): JournalLine[] {
        const lines: JournalLine[] = [];
        for (const [key, value] of this.store.entries()) {
            if (!key.startsWith(JOURNAL_PREFIX)) continue;
            try {
                lines.push(JSON.parse(value) as JournalLine);
            } catch {
                this.store.remove(key);
            }
        }
        return lines.sort((a, b) => a.at.localeCompare(b.at));
    }

    line(id: string): JournalLine | null {
        return this.lines().find((line) => line.id === id) ?? null;
    }

    write(line: JournalLine): void {
        try {
            this.store.set(JOURNAL_PREFIX + line.id, JSON.stringify(line));
        } catch {
            // No room to keep it. The change itself matters more than the note of it.
        }
        this.announce();
    }

    cross(id: string): void {
        this.store.remove(JOURNAL_PREFIX + id);
        this.announce();
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** For a change made to the store by another tab. */
    announce(): void {
        this.listeners.forEach((listener) => listener());
    }
}

/** What will not be sent, and has to be made again: on PowerSync that is every line, since nothing goes to InstantDB. */
export const leftOver = (lines: readonly JournalLine[], onInstant: boolean): JournalLine[] => lines.filter(({ state }) => !onInstant || state === 'refused' || state === 'unknown');

/** A line's worth of each change a transaction makes: `['update', 'chores', id, { title }]`. */
export type InstantOperation = [action: string, entity: string, id: unknown, value?: unknown];

const NOUNS: Record<string, string> = {
    allowanceEnvelopes: 'an envelope', allowanceTransactions: 'money', calendarItems: 'a calendar event', choreCompletions: 'a chore being checked off', chores: 'a chore',
    countdownRuns: 'a countdown', dashboardConfigs: 'a dashboard', familyMembers: 'a family member', gradeTypes: 'a kind of grade', routines: 'a routine', routineSteps: 'a routine',
    settings: 'a setting', taskAttachments: 'a file on a task', tasks: 'a task', taskSeries: 'a task series', unitDefinitions: 'a currency or unit', messages: 'a message',
};
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null);
const quoted = (value: string | null) => (value ? ` “${value}”` : '');

/**
 * A transaction in words. The app writes most changes into the family's history in the same transaction, and that
 * already says it: `Completed "Dishes"`. Otherwise it is said from what kind of thing was changed, and its name.
 * Nothing else of what was written is kept, a PIN least of all.
 */
export function describeOperations(operations: readonly InstantOperation[]): string {
    const field = (value: unknown, name: string) => (value && typeof value === 'object' ? text((value as Record<string, unknown>)[name]) : null);
    const told = operations.map(([, entity, , value]) => (entity === 'historyEvents' ? field(value, 'summary') : null)).filter((summary): summary is string => summary !== null);
    if (told.length) return told.length === 1 ? told[0]! : `${told[0]}, and ${told.length - 1} more`;

    const things = operations.filter(([action, entity]) => entity !== 'historyEvents' && action !== 'link' && action !== 'unlink');
    const [action, entity, , value] = things.find(([, kind]) => kind in NOUNS) ?? things[0] ?? operations[0] ?? [];
    if (!action || !entity) return 'A change';
    const verb = action === 'delete' ? 'Deleted' : action === 'create' ? 'Added' : 'Changed';
    return `${verb} ${NOUNS[entity] ?? 'something'}${quoted(field(value, 'title') ?? field(value, 'name') ?? (entity === 'tasks' ? field(value, 'text') : null))}`;
}
