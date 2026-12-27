'use client';

import { useMemo } from 'react';
import { Users } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useFamilyMembers, useSetting, type MessageThread, type ThreadInWords } from '@/lib/data';
import { getPhotoUrl, type PhotoUrls } from '@/lib/photo-urls';
import { cn } from '@/lib/utils';

// Whose messages they are: the family's names and faces, and each one's color in a conversation of several.

/** Signal's colors for a name on a gray bubble, given out in the family's order so that each keeps theirs. */
const NAME_COLORS = ['#336BA3', '#C13215', '#067906', '#8F2AF4', '#067589', '#B814B8', '#866118', '#D00B4D', '#5151F6', '#3B7845'];

export interface People {
    me: string;
    names: ReadonlyMap<string, string>;
    /** Everyone, in the family's order. */
    ids: readonly string[];
    /** What someone is called: "You" for whoever is reading. */
    called: (id: string | null) => string;
    photoOf: (id: string | null) => string | undefined;
    colorOf: (id: string | null) => string;
}

export function usePeople(me: string): People {
    const { data: members } = useFamilyMembers();
    return useMemo(() => {
        const names = new Map(members.map(({ id, name }) => [id, name || 'Unknown']));
        const photos = new Map(members.map(({ id, photoUrls }) => [id, getPhotoUrl(photoUrls as PhotoUrls | null, '64')]));
        const ids = members.map(({ id }) => id);
        return {
            me,
            names,
            ids,
            called: (id) => (id === me ? 'You' : (id && names.get(id)) || 'Unknown'),
            photoOf: (id) => (id ? photos.get(id) : undefined),
            colorOf: (id) => NAME_COLORS[Math.max(0, ids.indexOf(id ?? '')) % NAME_COLORS.length],
        };
    }, [me, members]);
}

/** Someone's photo, or the letter their name begins with. `size` is its Tailwind height, width and text size. */
export function Face({ id, people, className = 'h-7 w-7 text-xs' }: { id: string | null; people: People; className?: string }) {
    const name = (id && people.names.get(id)) || '?';
    return (
        <Avatar className={cn('shrink-0', className)}>
            <AvatarImage src={people.photoOf(id)} alt="" />
            <AvatarFallback className="text-white" style={{ backgroundColor: people.colorOf(id), fontSize: 'inherit' }}>
                {name.charAt(0).toUpperCase()}
            </AvatarFallback>
        </Avatar>
    );
}

const SIZES = {
    small: { whole: 'h-9 w-9 text-sm', half: 'h-6 w-6 text-[11px]' },
    list: { whole: 'h-12 w-12 text-lg', half: 'h-8 w-8 text-sm' },
    large: { whole: 'h-20 w-20 text-3xl', half: 'h-14 w-14 text-xl' },
} as const;

/** What stands for a thread: the other person, two of a group, or the family's own photo. */
export function ThreadFace({ thread, words, people, size = 'list' }: { thread: MessageThread; words: ThreadInWords; people: People; size?: keyof typeof SIZES }) {
    const { data: familyPhoto } = useSetting('familyPhoto');
    const { whole, half } = SIZES[size];
    if (thread.threadType === 'direct' && words.others.length === 1) return <Face id={words.others[0]} people={people} className={whole} />;
    if ((thread.threadType === 'group' || thread.threadType === 'direct') && words.others.length > 1) {
        const [front, back] = words.others;
        return (
            <span className={cn('relative shrink-0', whole)}>
                <Face id={back} people={people} className={cn('absolute right-0 top-0', half)} />
                <Face id={front} people={people} className={cn('absolute bottom-0 left-0 ring-2 ring-white', half)} />
            </span>
        );
    }
    const photo = thread.threadType === 'family' ? getPhotoUrl(familyPhoto, size === 'large' ? '320' : '64') : undefined;
    return (
        <Avatar className={cn('shrink-0', whole)}>
            <AvatarImage src={photo} alt="" />
            <AvatarFallback className={thread.threadType === 'parents_only' ? 'bg-[#E3E3FE] text-[#3838F5]' : 'bg-[#D8E8F0] text-[#086DA0]'}>
                <Users className="h-1/2 w-1/2" aria-hidden />
            </AvatarFallback>
        </Avatar>
    );
}
