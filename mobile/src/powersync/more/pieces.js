import React, { useMemo } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { ParentAccessNotice, SubscreenScaffold } from '../../components/SubscreenScaffold';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { AccentContext } from '../finance/look';
import { useSession } from '../session';

// What the pages under More are drawn with, as the old ones were.

export function useMoreStyles() {
  const { colors } = useAppTheme();
  return useMemo(() => ({ colors, styles: createStyles(colors) }), [colors]);
}

/** Whether this phone is online, and whether a parent is on it. */
export function useMoreChips() {
  const { isOnline } = useNetworkStatus();
  const { member } = useSession();
  return [
    { label: isOnline ? 'Online' : 'Offline', tone: isOnline ? 'success' : 'warning' },
    member?.role === 'parent' ? { label: 'Parent mode', tone: 'accent' } : { label: member ? 'Kid mode' : 'Nobody logged in', tone: 'neutral' },
  ];
}

/** A page under More. `chips` are added to what every page says of the phone. */
export function MorePage({ title, subtitle, chips = [], action, children }) {
  const { colors } = useMoreStyles();
  const standing = useMoreChips();
  return (
    <SubscreenScaffold title={title} subtitle={subtitle} accent={colors.accentMore} statusChips={[...standing, ...chips]} action={action}>
      <AccentContext.Provider value="accentMore">{children}</AccentContext.Provider>
    </SubscreenScaffold>
  );
}

/**
 * A page only a parent may use: for anyone else, `why`, and a way to log in that comes back here. What `children`
 * draws is mounted only for a parent, so a page may read whatever it likes.
 */
export function ParentOnly({ title, why, children }) {
  const { member } = useSession();
  const { openHousehold } = useCheckingOff();
  if (member?.role === 'parent') return children;
  return (
    <MorePage title={title}>
      <ParentAccessNotice body={why} onContinue={openHousehold} />
    </MorePage>
  );
}

/** What a page is for, at its top. */
export function Intro({ eyebrow, title, children }) {
  const { styles } = useMoreStyles();
  return (
    <View style={styles.intro}>
      <Text style={styles.introEyebrow}>{eyebrow}</Text>
      <Text style={styles.introTitle}>{title}</Text>
      <Text style={styles.introBody}>{children}</Text>
    </View>
  );
}

/** In place of what would be listed: that it is on its way, that there is none, or what went wrong. */
export function Notice({ title, children }) {
  const { styles } = useMoreStyles();
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children ? <Text style={styles.body}>{children}</Text> : null}
    </View>
  );
}

/** A part of a page, with a line on what it is. `action` is at its top. */
export function Section({ title, about, action, testID, children }) {
  const { styles } = useMoreStyles();
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.cardTop}>
        <View style={styles.copy}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
          {about ? <Text style={styles.body}>{about}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Something that is on or off, with what it means. */
export function Toggle({ title, about, value, onChange, disabled, testID }) {
  const { colors, styles } = useMoreStyles();
  return (
    <View style={styles.between}>
      <View style={styles.copy}>
        <Text style={styles.label}>{title}</Text>
        {about ? <Text style={styles.meta}>{about}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={title}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        thumbColor={value ? colors.accentMore : colors.panelElevated}
        trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentMore, 0.42) }}
      />
    </View>
  );
}

/** Things known, each a name and what it is. */
export function Facts({ facts }) {
  const { styles } = useMoreStyles();
  return facts.map(([name, value]) => (
    <View key={name} style={styles.fact}>
      <Text style={styles.factName}>{name}</Text>
      <Text style={styles.factValue} selectable>{value}</Text>
    </View>
  ));
}

const createStyles = (colors) =>
  StyleSheet.create({
    content: { gap: spacing.md, paddingBottom: spacing.xl },
    intro: {
      backgroundColor: withAlpha(colors.accentMore, 0.1),
      borderWidth: 1,
      borderColor: withAlpha(colors.accentMore, 0.22),
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.xs,
    },
    introEyebrow: { color: colors.accentMore, textTransform: 'uppercase', fontWeight: '800', fontSize: 12, letterSpacing: 0.8 },
    introTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '800' },
    introBody: { color: colors.inkMuted, lineHeight: 18 },
    card: { backgroundColor: colors.panelElevated, borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    cardTitle: { color: colors.ink, fontWeight: '800', fontSize: 16 },
    sectionTitle: { color: colors.ink, fontWeight: '800', fontSize: 18 },
    copy: { flex: 1, minWidth: 0, gap: 4 },
    body: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    meta: { color: colors.inkMuted, fontSize: 12, lineHeight: 17 },
    error: { color: colors.danger, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    factName: { color: colors.inkMuted, fontSize: 13 },
    factValue: { flexShrink: 1, color: colors.ink, fontWeight: '700', fontSize: 13, textAlign: 'right' },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    label: { color: colors.ink, fontWeight: '700', fontSize: 14 },
    input: {
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      color: colors.ink,
      paddingHorizontal: spacing.md,
      paddingVertical: 11,
      fontSize: 15,
    },
  });
