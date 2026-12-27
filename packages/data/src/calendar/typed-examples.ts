// What the field that takes an event in words shows while it is empty: an example of what can be said there, another
// each time, with the family's own names in it.

interface Example {
    /** `one` and `other` are two of the family. */
    says: (one: string, other: string) => string;
    /** It is about a Nepali date, for whoever has that calendar on. */
    isNepali?: boolean;
}

export const TYPED_EXAMPLES: readonly Example[] = [
    { says: (one) => `Dentist Friday at 3 for ${one}` },
    { says: (one) => `${one} has a game Saturday at 10` },
    { says: () => 'Rent the last day of every Nepali month', isNepali: true },
    { says: (one, other) => `${one} and ${other} have piano every Tuesday at 4` },
    { says: () => 'Water the plants every 3 days but not on Saturday' },
    { says: () => 'Prayer walk the first Saturday of the Nepali month at 3pm', isNepali: true },
    { says: () => 'Camping March 19-21' },
    { says: (one) => `Medicine every 8 hours for 5 days for ${one}` },
    { says: () => 'Book club first and third Monday of the month at 7pm' },
    { says: () => 'Puja every year on Magh 5 at 7am', isNepali: true },
    { says: (one) => `${one} needs a haircut tomorrow at 4:30` },
    { says: () => 'Trash every other Tuesday' },
    { says: (one) => `Swim every Monday and Wednesday 5-6pm until June for ${one}` },
    { says: () => 'Bill the 5th of every month BS', isNepali: true },
    { says: () => 'Movie night Friday at 7 #family' },
    { says: (one) => `Pick up ${one} tomorrow at 3:15` },
    { says: () => 'Flight Friday 9:15pm - Saturday 6am' },
    { says: () => 'Family dinner every Sunday at 6 except January 3' },
];

let turn = Math.floor(Math.random() * TYPED_EXAMPLES.length);
/** A number for `typedExample` that is the next one each time. */
export const nextExample = (): number => (turn += 1);

/**
 * One of the examples, by such a number. `people` are the family, less whoever is asking. Children are named where there
 * are any, by a first name that is theirs alone, and "Mom" and "Dad" where there is nobody to name.
 */
export function typedExample(turn: number, people: ReadonlyArray<{ name: string; role?: string | null }>, { showsNepali }: { showsNepali: boolean }): string {
    const examples = TYPED_EXAMPLES.filter(({ isNepali }) => showsNepali || !isNepali);
    const called = people.map(({ name, role }) => ({ name: name.trim().split(/\s+/)[0] ?? '', isParent: role === 'parent' }));
    const own = called.filter(({ name }, index) => name !== '' && !called.some((other, at) => at !== index && other.name === name));
    const children = own.filter(({ isParent }) => !isParent);
    const names = (children.length > 0 ? children : own).map(({ name }) => name);
    const [one, other] = [names[turn % Math.max(1, names.length)] ?? 'Mom', names[(turn + 1) % Math.max(1, names.length)] ?? 'Dad'];
    return examples[turn % examples.length]!.says(one, other === one ? own.find(({ name }) => name !== one)?.name ?? 'Dad' : other);
}
