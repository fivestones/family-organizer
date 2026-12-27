import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AvatarPhotoImage } from '../components/AvatarPhotoImage';
import { membersOnLogin } from '../lib/data';
import { useAppTheme } from '../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../theme/tokens';
import { Household } from './Household';
import { createInitials, memberName } from './names';
import { useSession } from './session';

// Who is doing something on this device. With someone logged in it is them. With nobody logged in, a chore asks who is
// checking it off, and whatever needs a login opens the household's names to log in from. On the web this is
// components/sync/auth/CheckingOff.tsx.

const CheckingOffContext = createContext(null);

export function useCheckingOff() {
  const value = useContext(CheckingOffContext);
  if (!value) throw new Error('This has to be inside CheckingOffProvider.');
  return value;
}

export function CheckingOffProvider({ children }) {
  const session = useSession();
  const [asking, setAsking] = useState(null);
  const [isHouseholdOpen, setHouseholdOpen] = useState(false);

  // Read at the moment of asking, since what asks may have been drawn before the last pick.
  const latest = useRef({ session, asking });
  latest.current = { session, asking };

  const settle = useCallback(person => {
    const { asking: open, session: now } = latest.current;
    if (!open) return;
    latest.current.asking = null;
    if (person) now.manager.pick(person.id);
    setAsking(null);
    open.answer(person);
  }, []);
  useEffect(() => () => latest.current.asking?.answer(null), []);

  /**
   * Who is doing this: `title` is what was tapped, `ownerId` whose it is, and `kind` what it is, a chore unless it says
   * `task`, `series` or `countdown`. Answers at once with whoever is logged in or picked, and otherwise asks. The one picked stays picked. `null` if the names are closed with nobody picked.
   */
  const askWho = useCallback(async about => {
    const { member, manager, family } = latest.current.session;
    if (member) return member;
    const picked = manager.getSnapshot().marker;
    const marker = picked && family.find(person => person.id === picked);
    if (marker) return marker;
    settle(null);
    return new Promise(answer => {
      const next = { ...about, answer };
      latest.current.asking = next;
      setAsking(next);
    });
  }, [settle]);
  const openHousehold = useCallback(() => setHouseholdOpen(true), []);

  const value = useMemo(() => ({ askWho, openHousehold }), [askWho, openHousehold]);
  return (
    <CheckingOffContext.Provider value={value}>
      {children}
      {asking && <WhoIsIt asking={asking} onPick={settle} />}
      {isHouseholdOpen && <Household onClose={() => setHouseholdOpen(false)} />}
    </CheckingOffContext.Provider>
  );
}

/** A person's photo, or their initials. */
export function Face({ person, name, size, preferredSize = '64' }) {
  const { colors } = useAppTheme();
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <AvatarPhotoImage
      photoUrls={person.photoUrls}
      preferredSize={preferredSize}
      style={shape}
      fallback={
        <View style={[shape, { alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(colors.ink, 0.1) }]}>
          <Text style={{ color: colors.ink, fontWeight: '800', fontSize: Math.round(size * 0.38) }}>{createInitials(name)}</Text>
        </View>
      }
    />
  );
}

/** The names, over the screen, for a chore that was tapped with nobody logged in or picked. */
function WhoIsIt({ asking, onPick }) {
  const { family } = useSession();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { title, ownerId, kind = 'chore' } = asking;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onPick(null)}>
      <Pressable style={styles.overlay} accessibilityLabel="Close" onPress={() => onPick(null)}>
        <View style={styles.sheet} onStartShouldSetResponder={() => true}>
          <Text style={styles.sheetHeading}>{kind === 'countdown' ? 'Who’s starting this?' : kind === 'series' ? 'Who’s getting ahead?' : 'Who’s checking this off?'}</Text>
          <Text style={styles.sheetMeta}>{ownerId ? `${title} is ${memberName(family, ownerId)}’s ${kind}.` : title}</Text>
          <ScrollView style={styles.sheetList}>
            {membersOnLogin(family).map(person => {
              const name = memberName(family, person.id);
              return (
                <Pressable
                  key={person.id}
                  testID={'ask-who-' + person.id}
                  accessibilityRole="button"
                  accessibilityLabel={name}
                  onPress={() => onPick(person)}
                  style={[styles.sheetRow, person.id === ownerId && styles.sheetRowOwner]}
                >
                  <Face person={person} name={name} size={32} />
                  <Text style={styles.sheetName}>{name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  );
}

/**
 * Above the day's chores with nobody logged in: who is checking them off, and the names to pick from. Whoever is logged
 * in is in the tab bar, so for them there is nothing to show here.
 */
export function CheckingOffStrip({ onPick }) {
  const { family, manager, marker, member } = useSession();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const people = membersOnLogin(family);
  if (member || people.length === 0) return null;
  return (
    <View style={styles.strip}>
      <View style={styles.stripTop}>
        <Text style={styles.stripHeading} accessibilityLiveRegion="polite" numberOfLines={1}>
          {marker ? `${memberName(family, marker.id)} is checking off chores` : 'Who’s checking off chores?'}
        </Text>
        {marker && (
          <Pressable testID="checking-off-done" accessibilityRole="button" accessibilityLabel="Done checking off chores" hitSlop={10} onPress={() => manager.pick(null)}>
            <Text style={styles.stripDone}>Done</Text>
          </Pressable>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.names}>
        {people.map(person => {
          const name = memberName(family, person.id);
          const picked = person.id === marker?.id;
          return (
            <Pressable
              key={person.id}
              testID={'checking-off-' + person.id}
              accessibilityRole="button"
              accessibilityState={{ selected: picked }}
              accessibilityLabel={name}
              onPress={() => {
                manager.pick(person.id);
                onPick?.(person);
              }}
              style={[styles.name, picked && styles.namePicked]}
            >
              <Face person={person} name={name} size={28} />
              <Text style={[styles.nameText, picked && styles.nameTextPicked]}>{name}</Text>
              {picked && <Ionicons name="checkmark-circle" size={16} color={colors.accentChores} />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = colors =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-start',
      paddingTop: 100,
      paddingBottom: spacing.xl,
      paddingHorizontal: spacing.lg,
      backgroundColor: withAlpha(colors.canvasStrong, 0.48),
    },
    sheet: {
      flexShrink: 1,
      backgroundColor: colors.panel,
      borderRadius: 20,
      padding: spacing.md,
      gap: spacing.xs,
      ...shadows.float,
    },
    sheetHeading: { color: colors.ink, fontSize: 17, fontWeight: '800' },
    sheetMeta: { color: colors.inkMuted, fontSize: 13, marginBottom: spacing.xs },
    sheetList: { flexGrow: 0, flexShrink: 1 },
    sheetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 10,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    sheetRowOwner: { borderColor: withAlpha(colors.warning, 0.4), backgroundColor: withAlpha(colors.warning, 0.08) },
    sheetName: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '700' },
    strip: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panelElevated,
      paddingVertical: spacing.sm,
      gap: spacing.sm,
    },
    stripTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    stripHeading: { flexShrink: 1, color: colors.ink, fontSize: 14, fontWeight: '800' },
    stripDone: { color: colors.accentChores, fontSize: 14, fontWeight: '800' },
    names: { gap: spacing.xs, paddingHorizontal: spacing.md },
    name: {
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingLeft: 5,
      paddingRight: 12,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
    },
    namePicked: { borderColor: withAlpha(colors.accentChores, 0.5), backgroundColor: withAlpha(colors.accentChores, 0.1) },
    nameText: { color: colors.ink, fontSize: 14, fontWeight: '700' },
    nameTextPicked: { color: colors.accentChores },
  });
