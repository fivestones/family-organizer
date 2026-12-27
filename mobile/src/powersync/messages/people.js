import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AvatarPhotoImage } from '../../components/AvatarPhotoImage';
import { useSetting } from '../../lib/data';
import { createInitials, memberName } from '../names';
import { useSession } from '../session';
import { FACE_COLORS, useLook } from './look';

// Whose messages they are: the family's names and faces, and each one's color in a conversation of several.

export const namesOf = (family) => new Map(family.map(({ id }) => [id, memberName(family, id)]));

/** The family, to whoever is logged in: `me`, their `names` by id, what each is `called`, and whose `place` is which. */
export function usePeople() {
  const { family, member } = useSession();
  const me = member.id;
  return useMemo(() => {
    const names = namesOf(family);
    const ids = family.map(({ id }) => id);
    return {
      me,
      names,
      ids,
      called: (id) => (id === me ? 'You' : names.get(id) || 'Unknown'),
      find: (id) => family.find((person) => person.id === id),
      /** Which of the colors is theirs. */
      place: (id) => Math.max(0, ids.indexOf(id)) % FACE_COLORS.length,
    };
  }, [family, me]);
}

export function Face({ id, people, size }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <AvatarPhotoImage
      photoUrls={people.find(id)?.photoUrls}
      preferredSize={size > 64 ? '320' : '64'}
      style={shape}
      fallback={
        <View style={[shape, { alignItems: 'center', justifyContent: 'center', backgroundColor: FACE_COLORS[people.place(id)] }]}>
          <Text allowFontScaling={false} style={{ color: '#FFFFFF', fontWeight: '600', fontSize: Math.round(size * 0.42) }}>{createInitials(people.names.get(id)).slice(0, 1)}</Text>
        </View>
      }
    />
  );
}

/** What stands for a thread: the other person, two of a group, or the family's own photo. */
export function ThreadFace({ thread, words, people, size }) {
  const { c } = useLook();
  const { data: familyPhoto } = useSetting('familyPhoto');
  const [front, back] = words.others;
  const goesByPeople = thread.threadType === 'direct' || thread.threadType === 'group';
  if (goesByPeople && back) {
    const half = Math.round(size * 0.68);
    return (
      <View style={{ width: size, height: size }}>
        <View style={{ position: 'absolute', top: 0, right: 0 }}><Face id={back} people={people} size={half} /></View>
        <View style={{ position: 'absolute', bottom: -2, left: -2, borderWidth: 2, borderColor: c.back, borderRadius: size }}><Face id={front} people={people} size={half} /></View>
      </View>
    );
  }
  if (goesByPeople && front) return <Face id={front} people={people} size={size} />;
  const shape = { width: size, height: size, borderRadius: size / 2 };
  const isParents = thread.threadType === 'parents_only';
  return (
    <AvatarPhotoImage
      photoUrls={thread.threadType === 'family' ? familyPhoto : null}
      preferredSize={size > 64 ? '320' : '64'}
      style={shape}
      fallback={
        <View style={[shape, { alignItems: 'center', justifyContent: 'center', backgroundColor: isParents ? '#E3E3FE' : '#D8E8F0' }]}>
          <Ionicons name="people" size={Math.round(size * 0.52)} color={isParents ? '#3838F5' : '#086DA0'} />
        </View>
      }
    />
  );
}
