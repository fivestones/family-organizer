import type { FamilyMember } from '@/lib/data';

/** What each person is called where there is little room: their first name, or the whole of it where two share a first name. */
export function shortNames(family: readonly Pick<FamilyMember, 'id' | 'name'>[]): Map<string, string> {
    const first = (name: string) => name.trim().split(/\s+/)[0] ?? '';
    const counts = new Map<string, number>();
    for (const { name } of family) counts.set(first(name), (counts.get(first(name)) ?? 0) + 1);
    return new Map(family.map(({ id, name }) => [id, (counts.get(first(name)) ?? 0) > 1 ? name.trim() : first(name)]));
}
