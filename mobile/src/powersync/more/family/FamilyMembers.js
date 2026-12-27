import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { buildMemberColorMap } from '../../../../../lib/family-member-colors';
import { AvatarPhotoImage } from '../../../components/AvatarPhotoImage';
import { removeFamilyMember, reorderFamilyMembers } from '../../../lib/data';
import { radii, spacing, withAlpha } from '../../../theme/tokens';
import { confirm } from '../../checkoff';
import { createInitials } from '../../names';
import { useSession } from '../../session';
import { Button, Pill } from '../../tasks/pieces';
import { Facts, MorePage, ParentOnly, useMoreStyles } from '../pieces';
import { MemberForm } from './MemberForm';
import { forgetPhoto } from './photo';

// Who is in the family, in the order every page lists them, with adding, changing and removing someone.

const NAME = 'Family Members';

export function FamilyMembers() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to add someone, or to change names, photos, roles, and PINs.">
      <Roster />
    </ParentOnly>
  );
}

const tell = (problem) => Alert.alert('Could not do that', problem?.message || 'Please try again.');

function Roster() {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const { family, frozen, snapshot } = useSession();
  const memberColors = useMemo(() => buildMemberColorMap(family), [family]);
  const [open, setOpen] = useState(null);

  function move(index, by) {
    const ids = family.map(({ id }) => id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    void reorderFamilyMembers(ids).catch(tell);
  }

  async function remove(member) {
    if (!(await confirm(`Delete ${member.name}?`, 'This removes them from the family for good. It cannot be undone.', 'Delete'))) return;
    try {
      await removeFamilyMember(member.id);
    } catch (problem) {
      tell(problem);
      return;
    }
    await forgetPhoto(snapshot.device, member.photoUrls);
  }

  return (
    <MorePage
      title={NAME}
      subtitle="Every page lists the family in this order."
      chips={[{ label: family.length === 1 ? '1 member' : `${family.length} members`, tone: 'accent' }]}
      action={<Button label="Add Member" kind="primary" disabled={frozen} onPress={() => setOpen({ member: null })} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {family.map((member, index) => {
          const color = memberColors[member.id];
          return (
            <View key={member.id} testID={`family-member-${member.id}`} style={styles.card}>
              <View style={[styles.cardTop, own.top]}>
                <AvatarPhotoImage
                  photoUrls={member.photoUrls}
                  preferredSize="320"
                  style={own.avatar}
                  fallback={
                    <View style={[own.avatar, own.noPhoto, { backgroundColor: withAlpha(color, 0.18) }]}>
                      <Text style={own.initials}>{createInitials(member.name)}</Text>
                    </View>
                  }
                />
                <View style={styles.copy}>
                  <Text style={styles.cardTitle}>{member.name}</Text>
                  <View style={styles.line}>
                    <Pill label={member.role === 'parent' ? 'Parent' : 'Kid'} tone={member.role === 'parent' ? 'accent' : undefined} />
                    {member.showOnLogin ? null : <Pill label="Not on the login screen" />}
                  </View>
                </View>
                <View style={own.moves}>
                  {[[-1, 'up', index === 0], [1, 'down', index === family.length - 1]].map(([by, way, isEnd]) => (
                    <Pressable
                      key={way}
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${member.name} ${way}`}
                      accessibilityState={{ disabled: isEnd || frozen }}
                      disabled={isEnd || frozen}
                      hitSlop={6}
                      onPress={() => move(index, by)}
                      style={[own.move, (isEnd || frozen) && own.moveHeld]}
                    >
                      <Ionicons name={`chevron-${way}`} size={18} color={colors.ink} />
                    </Pressable>
                  ))}
                </View>
              </View>
              <Facts facts={[['PIN', member.hasPin ? 'Set' : 'Not set'], ['Email', member.email || 'None']]} />
              <View style={[styles.between, own.bottom]}>
                <View style={styles.line}>
                  <View style={[own.color, { backgroundColor: color }]} />
                  <Text style={styles.meta}>Calendar color</Text>
                </View>
                <Button label="Edit" accessibilityLabel={`Edit ${member.name}`} disabled={frozen} onPress={() => setOpen({ member })} />
              </View>
            </View>
          );
        })}
      </ScrollView>
      {open ? <MemberForm member={open.member} onRemove={remove} onClose={() => setOpen(null)} /> : null}
    </MorePage>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    top: { alignItems: 'center', gap: spacing.md },
    avatar: { width: 56, height: 56, borderRadius: 28 },
    noPhoto: { alignItems: 'center', justifyContent: 'center' },
    initials: { color: colors.ink, fontSize: 18, fontWeight: '800' },
    moves: { flexDirection: 'row', gap: spacing.xs },
    move: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel },
    moveHeld: { opacity: 0.3 },
    bottom: { marginTop: spacing.xs },
    color: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: colors.line },
  });
