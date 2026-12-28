import { useMemo } from 'react';
import { currentDevice } from '../powersync/current';
import { toFamilyMember } from '../powersync/family';
import { useLiveRead } from '../powersync/live';
import { all, sqlFor } from '../powersync/sql';
import type { QueryResult, ReadOptions } from '../query-result';
import type { FamilyMember } from './types';

const EMPTY_ROSTER: FamilyMember[] = [];

/** Live. Everyone in the family, in the family's own order. */
export function useFamilyMembers(options?: ReadOptions): QueryResult<FamilyMember[]> {
    return useLiveRead(
        currentDevice().db,
        ['family_members'],
        (reader) => all(reader, sqlFor.selectFrom('family_members').selectAll().orderBy('sort_order').orderBy('id')),
        (rows) => rows.map(toFamilyMember),
        EMPTY_ROSTER,
        [],
        options
    );
}

/** Live. One member of the family, or `null` when there is no such member or no id was given. */
export function useFamilyMember(memberId: string | null | undefined, options?: ReadOptions): QueryResult<FamilyMember | null> {
    const roster = useFamilyMembers(options);
    const member = useMemo(() => (memberId ? roster.data.find((entry) => entry.id === memberId) ?? null : null), [roster.data, memberId]);
    return { data: member, isLoading: roster.isLoading, error: roster.error };
}
