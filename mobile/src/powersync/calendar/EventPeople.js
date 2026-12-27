import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AvatarPhotoImage } from '../../components/AvatarPhotoImage';
import { useAppTheme } from '../../theme/ThemeProvider';
import { withAlpha } from '../../theme/tokens';
import { createInitials, memberName } from '../names';

// Whom an event is for, on its row in a list: a face for each of the first few, and their names.

const FACES = 3;
const FACE = 18;

/** "Ann", "Ann and Ben", "Everyone", or nothing for an event that is for nobody in particular. */
export function peopleInWords(people, family) {
  if (people.length === 0) return '';
  if (people.length > 2 && people.length === family.length) return 'Everyone';
  const names = people.map((person) => memberName(family, person.id));
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

export function EventPeople({ people, family }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (people.length === 0) return null;
  return (
    <View style={styles.people} testID="calendar-event-people">
      <View style={styles.faces}>
        {people.slice(0, FACES).map(({ id }, index) => (
          <View key={id} style={[styles.face, index > 0 && styles.faceBehind, { zIndex: FACES - index }]}>
            <AvatarPhotoImage
              photoUrls={family.find((member) => member.id === id)?.photoUrls}
              preferredSize="64"
              style={styles.photo}
              fallback={<Text style={styles.initials}>{createInitials(memberName(family, id)).slice(0, 1)}</Text>}
            />
          </View>
        ))}
      </View>
      <Text style={styles.names} numberOfLines={1}>{peopleInWords(people, family)}</Text>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    // A long time beside them gives way first.
    people: { maxWidth: '55%', flexDirection: 'row', alignItems: 'center', gap: 4 },
    faces: { flexDirection: 'row' },
    face: {
      width: FACE,
      height: FACE,
      borderRadius: FACE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.panelElevated,
      backgroundColor: withAlpha(colors.accentCalendar, 0.18),
    },
    faceBehind: { marginLeft: -6 },
    photo: { width: '100%', height: '100%' },
    initials: { color: colors.accentCalendar, fontSize: 9, fontWeight: '800' },
    names: { flexShrink: 1, color: colors.ink, fontSize: 11, fontWeight: '700' },
  });
