// Chores put straight into Postgres for a test: each with its first version, which says when it falls due, who it is
// for and what it is worth.

type Value = string | number | boolean | null;

export interface ChoreSeed {
    id: string;
    title: string;
    startDate: string;
    /** An RFC 5545 rule, or none for once. */
    rrule?: string | null;
    /** In the order of its rotation. */
    people?: readonly string[];
    rotation?: 'none' | 'daily' | 'weekly' | 'monthly';
    joint?: boolean;
    upForGrabs?: boolean;
    weight?: number | null;
    /** A fixed reward for whoever wins it. */
    reward?: { amount: number; currency: string };
    /** Any other columns of `chores`, such as `sort_order` or `timing_mode`. */
    columns?: Record<string, Value>;
}

const literal = (value: Value): string => (value === null ? 'NULL' : typeof value === 'string' ? `'${value.replace(/'/g, "''")}'` : String(value));

/** One statement that adds the chores. */
export function choresSql(chores: readonly ChoreSeed[]): string {
    const extra = Array.from(new Set(chores.flatMap((chore) => Object.keys(chore.columns ?? {}))));
    const facts = chores.map(({ id, title, columns = {} }) => `(${[literal(id), literal(title), ...extra.map((column) => (column in columns ? literal(columns[column]!) : 'DEFAULT'))].join(', ')})`);
    const terms = chores.map(
        ({ id, startDate, rrule = null, people = [], rotation = 'none', joint = false, upForGrabs = false, weight = null, reward }) =>
            `(${[
                literal(id), `${literal(startDate)}::date`, `${literal(startDate)}::date`, literal(rrule), 'false', `ARRAY[${people.map(literal).join(', ')}]::uuid[]`,
                literal(rotation), literal(joint), literal(upForGrabs), literal(reward ? 'fixed' : 'weight'), literal(weight), literal(reward?.amount ?? null), literal(reward?.currency ?? null),
            ].join(', ')})`
    );
    return `WITH made AS (INSERT INTO chores (${['id', 'title', ...extra].join(', ')}) VALUES ${facts.join(', ')})
        INSERT INTO chore_versions (chore_id, effective_from, start_date, rrule, is_ended, assignee_ids, rotation_type, is_joint, is_up_for_grabs, reward_type, weight, reward_amount, reward_currency)
        VALUES ${terms.join(', ')}`;
}
