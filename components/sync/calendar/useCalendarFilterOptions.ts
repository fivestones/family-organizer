'use client';

import { useMemo } from 'react';
import { useCalendarTags, useChores, useFamilyMembers } from '@/lib/data';

export interface CalendarFilterFamilyMember {
    id: string;
    name?: string | null;
}

export interface CalendarFilterChoreOption {
    id: string;
    title?: string | null;
}

export interface CalendarFilterTagOption {
    id: string;
    name?: string | null;
}

/** `enabled: false` holds the reads back, for the header off the calendar, where the controls are not drawn. */
export const useCalendarFilterOptions = ({ enabled = true }: { enabled?: boolean } = {}) => {
    const familyQuery = useFamilyMembers({ enabled });
    const choresQuery = useChores({ enabled });
    const tagsQuery = useCalendarTags({ enabled });
    const query = {
        isLoading: familyQuery.isLoading || choresQuery.isLoading || tagsQuery.isLoading,
        error: familyQuery.error || choresQuery.error || tagsQuery.error,
    };

    const familyMembers = useMemo(
        () =>
            (familyQuery.data as CalendarFilterFamilyMember[]).filter(
                (member) => Boolean(member?.id)
            ),
        [familyQuery.data]
    );

    const familyMemberIds = useMemo(() => familyMembers.map((member) => member.id), [familyMembers]);

    const chores = useMemo(
        () =>
            ((choresQuery.data as CalendarFilterChoreOption[])
                .filter((chore) => Boolean(chore?.id))
                .sort((left, right) => {
                    const leftTitle = String(left?.title || '').trim() || 'Untitled chore';
                    const rightTitle = String(right?.title || '').trim() || 'Untitled chore';
                    return leftTitle.localeCompare(rightTitle);
                })),
        [choresQuery.data]
    );

    const choreIds = useMemo(() => chores.map((chore) => chore.id), [chores]);
    const tags = useMemo(
        () =>
            ((tagsQuery.data as CalendarFilterTagOption[])
                .filter((tag) => Boolean(tag?.id))
                .sort((left, right) => {
                    const leftName = String(left?.name || '').trim() || 'Untitled tag';
                    const rightName = String(right?.name || '').trim() || 'Untitled tag';
                    return leftName.localeCompare(rightName);
                })),
        [tagsQuery.data]
    );
    const tagIds = useMemo(() => tags.map((tag) => tag.id), [tags]);

    return {
        ...query,
        familyMembers,
        familyMemberIds,
        chores,
        choreIds,
        tags,
        tagIds,
    };
};
